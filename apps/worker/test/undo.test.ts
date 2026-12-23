// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// „Rückgängig“ of a deleted note or group (`delete.undo`) against the real object in workerd: it comes back whole,
// for whoever deleted it and for nobody else; a hidden note stays hidden; and what the wall keeps for it is told to
// nobody and gone after five minutes.

import { evictAllDurableObjects, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { generateHexId, UNDO_WINDOW_MS } from "@ideabeam/shared";
import {
  ask,
  createHiddenWall,
  createWall,
  join,
  postWall,
  resync,
  REVEAL,
  setDailyRows,
  settle,
  stubOf,
  type TestSocket,
} from "./helpers.js";

async function wall(hidden = false) {
  const { wallId, adminToken } = await (hidden ? createHiddenWall() : createWall());
  const anna = await join(wallId, "Anna", { adminToken });
  const ben = await join(wallId, "Ben");
  return { wallId, anna, ben };
}

async function write(socket: TestSocket, text: string, more: Record<string, unknown> = {}): Promise<string> {
  const noteId = generateHexId();
  expect(await ask(socket, { type: "note.create", noteId, text, x: 10, y: 20, ...more })).toBe("ack");
  return noteId;
}

const undo = (socket: TestSocket, id: string) => ask(socket, { type: "delete.undo", id });

/** The row of what is kept, and when the alarm rings. */
function kept(wallId: string): Promise<{ row: string; alarm: number | null; retentionAt: number }> {
  return runInDurableObject(stubOf(wallId), async (_instance, state) => {
    const read = (key: string) => state.storage.sql.exec("SELECT value FROM meta WHERE key = ?", key).toArray()[0];
    return {
      row: String(read("undo")?.value),
      alarm: await state.storage.getAlarm(),
      retentionAt: Number(read("retentionAt")?.value),
    };
  });
}

/** Five minutes pass for what the wall keeps. */
function fiveMinutesLater(wallId: string): Promise<void> {
  return runInDurableObject(stubOf(wallId), (_instance, state) => {
    const row = state.storage.sql.exec("SELECT value FROM meta WHERE key = 'undo'").one();
    const stored = JSON.parse(String(row.value)) as { held: Array<{ until: number }> };
    for (const one of stored.held) one.until -= UNDO_WINDOW_MS;
    state.storage.sql.exec("UPDATE meta SET value = ? WHERE key = 'undo'", JSON.stringify(stored));
  });
}

describe("„Rückgängig“ of a deletion", () => {
  it("brings a note back whole: its writer, its text, its place, its group and its category", async () => {
    const categories = [{ id: generateHexId(), word: "Idee", sign: "flash" }];
    const response = await postWall({ question: "What next?", hidden: false, categories });
    expect(response.status).toBe(200);
    const { wallId, adminToken } = (await response.json()) as { wallId: string; adminToken: string };
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    const noteId = await write(ben.socket, "Fokuszeit am Vormittag", { category: categories[0]!.id });
    const groupId = generateHexId();
    await ask(anna.socket, { type: "group.create", groupId, title: "Zeit", x: 0, y: 0, w: 600, h: 400 });
    await ask(anna.socket, { type: "notes.move", moves: [{ noteId, x: 40, y: 80, groupId }] });
    const before = await resync(ben.socket);

    // the moderation deletes Ben's note, and brings it back
    expect(await ask(anna.socket, { type: "note.delete", noteId })).toBe("ack");
    expect((await resync(ben.socket)).notes).toEqual([]);
    expect(await undo(anna.socket, noteId)).toBe("ack");

    const told = await ben.socket.waitFor((event) => event.type === "note.created" && event.seq > before.seq);
    expect(told).toMatchObject({ note: { id: noteId, mine: true, groupId, x: 40, y: 80 } });
    const after = await resync(ben.socket);
    expect(after.notes).toEqual(before.notes);
    expect(after.groups).toEqual(before.groups);
    expect((await resync(anna.socket)).notes).toMatchObject([{ id: noteId, mine: false }]);
    // a second time it is there already, and nothing is written
    expect(await undo(anna.socket, noteId)).toBe("ack");
    expect((await resync(anna.socket)).seq).toBe(after.seq);
    expect(JSON.parse((await kept(wallId)).row)).toEqual({ seq: after.seq, held: [] });
  });

  it("brings a group back with its title and its lock; a note whose group is gone comes back without one", async () => {
    const { anna } = await wall();
    const groupId = generateHexId();
    await ask(anna.socket, { type: "group.create", groupId, title: "Zeit", x: 0, y: 0, w: 600, h: 400 });
    const noteId = await write(anna.socket, "Weniger Termine");
    await ask(anna.socket, { type: "notes.move", moves: [{ noteId, x: 40, y: 80, groupId }] });
    const before = await resync(anna.socket);
    await ask(anna.socket, { type: "note.delete", noteId });
    await ask(anna.socket, { type: "group.delete", groupId });

    expect(await undo(anna.socket, noteId)).toBe("ack");
    expect((await resync(anna.socket)).notes).toMatchObject([{ id: noteId, x: 40, y: 80, groupId: null }]);
    expect(await undo(anna.socket, groupId)).toBe("ack");
    expect((await resync(anna.socket)).groups).toEqual(before.groups);
  });

  it("is only for whoever deleted it", async () => {
    const { anna, ben } = await wall();
    const noteId = await write(ben.socket, "Fokuszeit am Vormittag");
    await ask(ben.socket, { type: "note.delete", noteId });
    expect(await undo(anna.socket, noteId)).toBe("NOT_FOUND");
    expect(await undo(ben.socket, noteId)).toBe("ack");
  });

  it("keeps a hidden note hidden: the others hear a number, and never a word of it", async () => {
    const { anna, ben } = await wall(true);
    const noteId = await write(ben.socket, "geheim:Ben");
    await ask(ben.socket, { type: "note.delete", noteId });
    expect((await resync(anna.socket)).hidden).toBe(0);
    expect(await undo(ben.socket, noteId)).toBe("ack");
    const last = await anna.socket.waitFor((event) => event.type === "wall.occupancy" && event.hidden === 1);
    expect(last).toMatchObject({ hidden: 1 });
    expect((await resync(anna.socket)).hidden).toBe(1);
    await settle();
    expect(JSON.stringify(anna.socket.events)).not.toContain("geheim:Ben");
    expect((await resync(ben.socket)).notes).toMatchObject([{ id: noteId, mine: true }]);
  });

  it("does not reach into a step that takes no notes", async () => {
    const { anna } = await wall(true);
    const noteId = await write(anna.socket, "Weniger Termine");
    await write(anna.socket, "Fokuszeit");
    expect(await ask(anna.socket, REVEAL)).toBe("ack");
    await ask(anna.socket, { type: "note.delete", noteId });
    const { steps } = anna.sync.agenda;
    const voting = steps.findIndex((step) => step.vote !== undefined);
    expect(await ask(anna.socket, { type: "admin.step.go", from: 1, to: voting })).toBe("ack");
    expect(await undo(anna.socket, noteId)).toBe("PHASE");
  });

  it("is held by the brake of the wall's day", async () => {
    const { wallId, anna } = await wall();
    const noteId = await write(anna.socket, "Weniger Termine");
    await ask(anna.socket, { type: "note.delete", noteId });
    await setDailyRows(wallId, 1);
    expect(await undo(anna.socket, noteId)).toBe("DAY_SPENT");
  });
});

describe("what the wall keeps for it", () => {
  it("is told to nobody, survives the object's eviction, and is erased after five minutes", async () => {
    const { wallId, anna, ben } = await wall();
    const noteId = await write(ben.socket, "Fokuszeit am Vormittag");
    await ask(ben.socket, { type: "note.delete", noteId });
    const held = await kept(wallId);
    expect(held.row).toContain("Fokuszeit am Vormittag");
    expect(Math.abs((held.alarm ?? 0) - (Date.now() + UNDO_WINDOW_MS))).toBeLessThan(5000);
    expect(JSON.stringify(await resync(anna.socket))).not.toContain("Fokuszeit am Vormittag");
    expect(JSON.stringify(await resync(ben.socket))).not.toContain("Fokuszeit am Vormittag");

    await evictAllDurableObjects();
    // an alarm that rings early erases nothing, and arms itself again
    await runDurableObjectAlarm(stubOf(wallId));
    expect((await kept(wallId)).row).toBe(held.row);
    expect((await kept(wallId)).alarm).toBe(held.alarm);

    await fiveMinutesLater(wallId);
    await runDurableObjectAlarm(stubOf(wallId));
    const after = await kept(wallId);
    // emptied; the number of the delete stays, so the wall's number never runs backwards
    expect(JSON.parse(after.row)).toMatchObject({ held: [] });
    // the alarm is the wall's last day again
    expect(after.alarm).toBe(after.retentionAt);
    const back = await join(wallId, "Ben", { sessionKey: ben.sessionKey });
    expect(await undo(back.socket, noteId)).toBe("NOT_FOUND");
  });

  it("goes at once when the person has the wall forget them, also what the moderation deleted of theirs", async () => {
    const { wallId, anna, ben } = await wall();
    const own = await write(ben.socket, "von Ben gelöscht");
    const taken = await write(ben.socket, "von Anna gelöscht");
    const annas = await write(anna.socket, "Annas eigener");
    await ask(ben.socket, { type: "note.delete", noteId: own });
    await ask(anna.socket, { type: "note.delete", noteId: taken });
    await ask(anna.socket, { type: "note.delete", noteId: annas });
    expect(await ask(ben.socket, { type: "me.erase" })).toBe("ack");
    const { row } = await kept(wallId);
    expect(row).toContain("Annas eigener");
    expect(row).not.toContain("von Ben gelöscht");
    expect(row).not.toContain("von Anna gelöscht");
  });
});
