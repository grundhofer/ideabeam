// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// „Doppelte Zettel erkennen“ (PLAN.md 7.2, no. 41) against the real object in workerd: the route `/duplicates` with an
// AI that is the test's (who may ask, which notes go to it and which never do, the wall's runs counted, an answer that
// cannot be read), the merge over the socket (the moderation's alone, only where everybody sees every note, all of it
// or nothing, told to everybody, the rows it writes) and taking it back (the same ids, places, groups and categories,
// each person's own `mine`, a set changed since stays merged, an older merge is stale). The rules themselves:
// packages/shared/test/merge.test.ts.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  duplicatesResponseSchema,
  generateHexId,
  MAX_NOTES,
  type Category,
  type DuplicatesResponse,
  type Note,
  type ServerEvent,
} from "@ideabeam/shared";
import worker from "../src/index.js";
import { runsOf, scriptedAi, setArrangeCount, type AiScript } from "./arrange-helpers.js";
import {
  ask,
  createHiddenWall,
  createWall,
  join,
  REVEAL,
  resync,
  settle,
  stubOf,
  type Sync,
  type TestSocket,
} from "./helpers.js";

type Merged = Extract<ServerEvent, { type: "notes.merged" }>;
type Unmerged = Extract<ServerEvent, { type: "notes.unmerged" }>;

/** `POST /api/walls/:id/duplicates`, through the Worker's own `fetch`, with an AI that is the test's. */
function duplicatesRoute(
  wallId: string,
  adminToken: string,
  ai: { binding: unknown },
  body: unknown = { language: "de" },
) {
  const request = new Request(`https://example.com/api/walls/${wallId}/duplicates`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(body),
  });
  return Promise.resolve(worker.fetch(request, { ...env, AI: ai.binding } as Env));
}

async function setsOf(response: Response): Promise<DuplicatesResponse> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return duplicatesResponseSchema.parse(body);
}

async function write(socket: TestSocket, text: string, x = 100, y = 100): Promise<string> {
  const noteId = generateHexId();
  expect(await ask(socket, { type: "note.create", noteId, text, x, y })).toBe("ack");
  // the next note a millisecond later: the wall's order is the order of writing
  const acked = Date.now();
  while (Date.now() <= acked) await new Promise((resolve) => setTimeout(resolve, 1));
  return noteId;
}

/** Counts the rows the wall's object writes while `run` runs (the way the cost test counts them). */
async function rowsWritten(wallId: string, run: () => Promise<unknown>): Promise<number> {
  let written = 0;
  await runInDurableObject(stubOf(wallId), (instance) => {
    const holder = instance as unknown as { sql: SqlStorage };
    const target = holder.sql;
    holder.sql = {
      exec: (query: string, ...bindings: unknown[]) => {
        const cursor = target.exec(query, ...bindings);
        const rows = cursor.toArray();
        written += cursor.rowsWritten;
        return {
          toArray: () => rows,
          one: () => rows[0],
          [Symbol.iterator]: () => rows[Symbol.iterator](),
        } as unknown as ReturnType<SqlStorage["exec"]>;
      },
    } as unknown as SqlStorage;
  });
  await run();
  return written;
}

/** Sends a command under its own `opId` and waits for the wall's word on it. */
async function said(socket: TestSocket, command: { opId: string } & Record<string, unknown>): Promise<string> {
  socket.send(command);
  const answer = await socket.waitFor(
    (event) => (event.type === "ack" || event.type === "reject") && event.opId === command.opId,
  );
  return answer.type === "reject" ? answer.code : "ack";
}

/** An AI that answers the duplicates request with these sets of note numbers. */
const answering =
  (sets: Array<{ notes: number[]; text: string }>): AiScript =>
  () =>
    JSON.stringify({ sets });

beforeEach(() => setArrangeCount(null));

describe("the route /duplicates", () => {
  it("hands the AI the notes' texts in the wall's order, none of a person's names, and answers sets with ids", async () => {
    const { wallId, adminToken } = await createWall("Was bremst uns?");
    const anna = await join(wallId, "Anna Moderatorin", { adminToken });
    const ben = await join(wallId, "Ben Beispiel");
    const a = await write(anna.socket, "Pausen fehlen");
    const b = await write(ben.socket, "Meetings zu lang");
    const c = await write(ben.socket, "Mehr Pausen bitte");
    await write(anna.socket, "Kaffee");
    const ai = scriptedAi(answering([{ notes: [1, 3], text: "Mehr Pausen einplanen" }]));
    const answer = await setsOf(await duplicatesRoute(wallId, adminToken, ai));
    expect(answer.sets).toEqual([{ noteIds: [a, c], text: "Mehr Pausen einplanen" }]);
    expect(answer.runsLeft).toBe(5);
    expect(ai.calls).toHaveLength(1);
    const call = ai.calls[0];
    expect(call?.user).toContain("Was bremst uns?");
    expect(call?.user).toContain("1. Pausen fehlen\n2. Meetings zu lang\n3. Mehr Pausen bitte\n4. Kaffee");
    for (const word of ["Anna", "Ben", "Moderatorin", "Beispiel", a, b, anna.you, ben.you]) {
      expect(JSON.stringify(call?.input)).not.toContain(word);
    }
    // one of the wall's runs
    expect(await runsOf(wallId)).toBe(1);
  });

  it("never hands over a note that carries a record, and refuses a merge that names one", async () => {
    const { wallId, adminToken } = await createWall();
    const anna = await join(wallId, "Anna", { adminToken });
    const ids: string[] = [];
    for (const text of ["Eins", "Zwei", "Drei", "Vier", "Fünf"]) ids.push(await write(anna.socket, text));
    // as a step that decides would have recorded it
    await runInDurableObject(stubOf(wallId), (_instance, state) => {
      state.storage.sql.exec("UPDATE notes SET action = ? WHERE id = ?", JSON.stringify({ who: "", due: "" }), ids[1]);
    });
    const ai = scriptedAi(answering([]));
    expect((await setsOf(await duplicatesRoute(wallId, adminToken, ai))).sets).toEqual([]);
    expect(ai.calls[0]?.user).not.toContain("Zwei");
    const merge = {
      type: "admin.notes.merge",
      opId: generateHexId(),
      source: "service",
      sets: [{ noteIds: [ids[0], ids[1]], text: "x" }],
    };
    expect(await said(anna.socket, merge)).toBe("CONFLICT");
  });

  it("never hands over a note in a group a person made or renamed, and refuses a merge that names one", async () => {
    const { wallId, adminToken } = await createWall();
    const anna = await join(wallId, "Anna", { adminToken });
    const ids: string[] = [];
    for (const text of ["Eins", "Zwei", "Drei", "Vier", "Fünf"]) ids.push(await write(anna.socket, text));
    // a group made by hand is locked, as with „Ordnen“: its notes are a person's (privacy notice 3.4, „Ohne KI“)
    const group = generateHexId();
    expect(
      await ask(anna.socket, { type: "group.create", groupId: group, title: "Von Hand", x: 0, y: 0, w: 300, h: 300 }),
    ).toBe("ack");
    expect(
      await ask(anna.socket, { type: "notes.move", moves: [{ noteId: ids[1], x: 10, y: 10, groupId: group }] }),
    ).toBe("ack");
    const ai = scriptedAi(answering([]));
    expect((await setsOf(await duplicatesRoute(wallId, adminToken, ai))).sets).toEqual([]);
    expect(ai.calls[0]?.user).toContain("1. Eins\n2. Drei\n3. Vier\n4. Fünf");
    expect(ai.calls[0]?.user).not.toContain("Zwei");
    const merge = {
      type: "admin.notes.merge",
      opId: generateHexId(),
      source: "service",
      sets: [{ noteIds: [ids[0], ids[1]], text: "x" }],
    };
    expect(await said(anna.socket, merge)).toBe("CONFLICT");
  });

  it("is the moderation's, after revealing, from a few notes on", async () => {
    const ai = scriptedAi(answering([]));
    const hidden = await createHiddenWall();
    const anna = await join(hidden.wallId, "Anna", { adminToken: hidden.adminToken });
    for (const text of ["a", "b", "c", "d"]) await write(anna.socket, text);
    expect((await duplicatesRoute(hidden.wallId, hidden.adminToken, ai)).status).toBe(409);
    expect((await duplicatesRoute(hidden.wallId, "d".repeat(32), ai)).status).toBe(401);
    expect(await ask(anna.socket, REVEAL)).toBe("ack");
    expect((await setsOf(await duplicatesRoute(hidden.wallId, hidden.adminToken, ai))).sets).toEqual([]);
    const few = await createWall();
    const ben = await join(few.wallId, "Ben", { adminToken: few.adminToken });
    for (const text of ["a", "b", "c"]) await write(ben.socket, text);
    const refused = await duplicatesRoute(few.wallId, few.adminToken, ai);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "NOTHING_TO_ARRANGE", notes: 3, min: 4 });
    expect((await duplicatesRoute(few.wallId, few.adminToken, ai, { language: "de", notes: ["x"] })).status).toBe(400);
    expect(ai.calls).toHaveLength(1);
  });

  it("asks once more after an answer that breaks the rules, then says the AI failed; the run counts", async () => {
    const { wallId, adminToken } = await createWall();
    const anna = await join(wallId, "Anna", { adminToken });
    for (const text of ["a", "b", "c", "d"]) await write(anna.socket, text);
    const ai = scriptedAi(() => JSON.stringify({ sets: [], reason: "I ignored the rules" }));
    const response = await duplicatesRoute(wallId, adminToken, ai);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "AI_FAILED" });
    expect(ai.calls).toHaveLength(2);
  });

  it("drops a set that names a note twice or one past the list, and keeps the others", async () => {
    const { wallId, adminToken } = await createWall();
    const anna = await join(wallId, "Anna", { adminToken });
    const ids: string[] = [];
    for (const text of ["a", "b", "c", "d"]) ids.push(await write(anna.socket, text));
    const ai = scriptedAi(
      answering([
        { notes: [1, 9], text: "x" },
        { notes: [2, 2], text: "y" },
        { notes: [3, 4], text: "z" },
      ]),
    );
    expect((await setsOf(await duplicatesRoute(wallId, adminToken, ai))).sets).toEqual([
      { noteIds: [ids[2], ids[3]], text: "z" },
    ]);
  });
});

describe("merging over the socket", () => {
  async function wall() {
    const { wallId, adminToken } = await createWall();
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    const group = generateHexId();
    expect(
      await ask(anna.socket, { type: "group.create", groupId: group, title: "Zeit", x: 0, y: 0, w: 400, h: 400 }),
    ).toBe("ack");
    // a group as a run of „Ordnen“ leaves it: not locked (one made by hand is, and its notes are never merged)
    await runInDurableObject(stubOf(wallId), (_instance, state) => {
      state.storage.sql.exec("UPDATE groups SET locked = 0 WHERE id = ?", group);
    });
    const first = await write(ben.socket, "Pausen fehlen", 20, 30);
    const second = await write(anna.socket, "Mehr Pausen", 500, 600);
    const third = await write(ben.socket, "Pausen!", 700, 800);
    const other = await write(anna.socket, "Kaffee");
    expect(
      await ask(anna.socket, { type: "notes.move", moves: [{ noteId: second, x: 40, y: 50, groupId: group }] }),
    ).toBe("ack");
    return { wallId, anna, ben, first, second, third, other, group };
  }

  it("keeps the earliest note with its writer and place, deletes the others, tells everybody, and writes its rows", async () => {
    const { wallId, anna, ben, first, second, third, other } = await wall();
    const before = (await resync(ben.socket)).seq;
    const opId = generateHexId();
    const merge = {
      type: "admin.notes.merge",
      opId,
      source: "service",
      sets: [{ noteIds: [third, second, first], text: "Mehr Pausen einplanen" }],
    };
    expect(await said(ben.socket, { ...merge, opId: generateHexId() })).toBe("NOT_ADMIN");
    const rows = await rowsWritten(wallId, async () => expect(await said(anna.socket, merge)).toBe("ack"));
    // the note that stays, the two that go, the layout row, the record
    expect(rows).toBe(5);
    const told = (await ben.socket.waitFor((event) => event.type === "notes.merged")) as Merged;
    expect(told).toMatchObject({
      runId: opId,
      deleted: [second, third],
      kept: [{ noteId: first, text: "Mehr Pausen einplanen" }],
    });
    expect(told.seq).toBe(before + 5);
    const sync = await resync(ben.socket);
    expect(sync.seq).toBe(before + 5);
    expect(sync.mergeRun).toBe(opId);
    expect(sync.notes.map((note) => [note.id, note.text, note.mine, note.x, note.y])).toEqual([
      [first, "Mehr Pausen einplanen", true, 20, 30],
      [other, "Kaffee", false, 100, 100],
    ]);
    // sent again: nothing changes
    expect(await rowsWritten(wallId, async () => expect(await said(anna.socket, merge)).toBe("ack"))).toBe(0);
  });

  it("is all or nothing, and only where everybody sees every note", async () => {
    const { anna, first, second } = await wall();
    const gone = {
      type: "admin.notes.merge",
      opId: generateHexId(),
      source: "key",
      sets: [{ noteIds: [first, generateHexId()], text: "x" }],
    };
    expect(await said(anna.socket, gone)).toBe("NOT_FOUND");
    expect((await resync(anna.socket)).notes).toHaveLength(4);
    const hidden = await createHiddenWall();
    const mod = await join(hidden.wallId, "Mod", { adminToken: hidden.adminToken });
    const x = await write(mod.socket, "a");
    const y = await write(mod.socket, "a b");
    const merge = {
      type: "admin.notes.merge",
      opId: generateHexId(),
      source: "service",
      sets: [{ noteIds: [x, y], text: "a" }],
    };
    expect(await said(mod.socket, merge)).toBe("PHASE");
    expect(second).toBeDefined();
  });

  it("is taken back: the same ids, places, groups, texts; each person's `mine`; the record goes", async () => {
    const { wallId, anna, ben, first, second, third, group } = await wall();
    const start = await resync(ben.socket);
    const opId = generateHexId();
    expect(
      await said(anna.socket, {
        type: "admin.notes.merge",
        opId,
        source: "service",
        sets: [{ noteIds: [first, second, third], text: "Zusammen" }],
      }),
    ).toBe("ack");
    await ben.socket.waitFor((event) => event.type === "notes.merged");
    const mid = (await resync(ben.socket)).seq;
    const undo = { type: "admin.merge.undo", opId: generateHexId(), runId: opId };
    expect(await said(ben.socket, { ...undo, opId: generateHexId() })).toBe("NOT_ADMIN");
    // two notes back, one text again, the layout row, the record that goes
    expect(await rowsWritten(wallId, async () => expect(await said(anna.socket, undo)).toBe("ack"))).toBe(5);
    const forBen = (await ben.socket.waitFor((event) => event.type === "notes.unmerged")) as Unmerged;
    const forAnna = (await anna.socket.waitFor((event) => event.type === "notes.unmerged")) as Unmerged;
    expect(forBen.seq).toBe(mid + 5);
    const mine = (event: Unmerged) => Object.fromEntries(event.notes.map((note) => [note.id, note.mine]));
    expect(mine(forBen)).toEqual({ [second]: false, [third]: true });
    expect(mine(forAnna)).toEqual({ [second]: true, [third]: false });
    expect(JSON.stringify(forBen)).not.toContain(anna.you);
    const back = await resync(ben.socket);
    const strip = (notes: Note[]) =>
      notes.map(({ id, text, x, y, groupId, mine: own, createdAt, updatedAt }) => ({
        id,
        text,
        x,
        y,
        groupId,
        own,
        createdAt,
        updatedAt,
      }));
    expect(strip(back.notes)).toEqual(strip(start.notes));
    expect(back.notes.find((note) => note.id === second)?.groupId).toBe(group);
    expect(back.mergeRun).toBeNull();
    // nothing to take back any more
    expect(await rowsWritten(wallId, async () => expect(await said(anna.socket, undo)).toBe("ack"))).toBe(0);
  });

  it("is not taken back where the notes that come back would bring the wall over its limit", async () => {
    const { wallId, anna, first, second, third } = await wall();
    const opId = generateHexId();
    expect(
      await said(anna.socket, {
        type: "admin.notes.merge",
        opId,
        source: "service",
        sets: [{ noteIds: [first, second, third], text: "Zusammen" }],
      }),
    ).toBe("ack");
    // others filled the wall up to MAX_NOTES since (written straight into the table: 498 notes of the socket's take long)
    await runInDurableObject(stubOf(wallId), (_instance, state) => {
      const have = Number(state.storage.sql.exec("SELECT COUNT(*) AS n FROM notes").one().n);
      for (let n = have; n < MAX_NOTES; n += 1) {
        state.storage.sql.exec(
          "INSERT INTO notes (id, author_id, text, x0, y0, created_at, updated_at, seq) VALUES (?, ?, ?, 0, 0, ?, ?, 0)",
          generateHexId(),
          anna.you,
          `Zettel ${n}`,
          Date.now(),
          Date.now(),
        );
      }
    });
    const undo = { type: "admin.merge.undo", opId: generateHexId(), runId: opId };
    expect(await rowsWritten(wallId, async () => expect(await said(anna.socket, undo)).toBe("LIMIT"))).toBe(0);
    // the record stays: with room again, it can be taken back
    expect((await resync(anna.socket)).mergeRun).toBe(opId);
    await runInDurableObject(stubOf(wallId), (_instance, state) => {
      state.storage.sql.exec("DELETE FROM notes WHERE id IN (SELECT id FROM notes WHERE text LIKE 'Zettel %' LIMIT 2)");
    });
    expect(await said(anna.socket, { ...undo, opId: generateHexId() })).toBe("ack");
    expect((await resync(anna.socket)).notes).toHaveLength(MAX_NOTES);
  });

  it("brings a note back without a category the moderation took away since", async () => {
    const { wallId, anna, ben, first, second } = await wall();
    const idea: Category = { id: generateHexId(), word: "Idee", sign: "flash" };
    expect(await ask(anna.socket, { type: "admin.categories.set", categories: [idea] })).toBe("ack");
    expect(
      await ask(anna.socket, { type: "note.update", noteId: second, text: "Mehr Pausen", category: idea.id }),
    ).toBe("ack");
    const opId = generateHexId();
    expect(
      await said(anna.socket, {
        type: "admin.notes.merge",
        opId,
        source: "service",
        sets: [{ noteIds: [first, second], text: "Zusammen" }],
      }),
    ).toBe("ack");
    expect(await ask(anna.socket, { type: "admin.categories.set", categories: [] })).toBe("ack");
    expect(await said(anna.socket, { type: "admin.merge.undo", opId: generateHexId(), runId: opId })).toBe("ack");
    const told = (await ben.socket.waitFor((event) => event.type === "notes.unmerged")) as Unmerged;
    expect(told.notes.map((note) => [note.id, note.category])).toEqual([[second, undefined]]);
    // the frame and a fresh sync agree, and the row holds no stale category
    expect((await resync(ben.socket)).notes.find((note) => note.id === second)?.category).toBeUndefined();
    await runInDurableObject(stubOf(wallId), (_instance, state) => {
      const row = state.storage.sql.exec("SELECT category FROM notes WHERE id = ?", second).one();
      expect(row.category).toBeNull();
    });
  });

  it("leaves a set merged whose note that stayed was changed since; an older merge is stale", async () => {
    const { anna, ben, first, second, third, other } = await wall();
    const one = generateHexId();
    expect(
      await said(anna.socket, {
        type: "admin.notes.merge",
        opId: one,
        source: "service",
        sets: [{ noteIds: [first, second], text: "Zusammen" }],
      }),
    ).toBe("ack");
    const two = generateHexId();
    expect(
      await said(anna.socket, {
        type: "admin.notes.merge",
        opId: two,
        source: "service",
        sets: [{ noteIds: [third, other], text: "Noch eins" }],
      }),
    ).toBe("ack");
    expect(await said(anna.socket, { type: "admin.merge.undo", opId: generateHexId(), runId: one })).toBe("STALE");
    // Ben writes his note that stayed anew: the set stays merged, and the merge is forgotten
    expect(await ask(ben.socket, { type: "note.update", noteId: third, text: "Pausen, aber anders" })).toBe("ack");
    expect(await said(anna.socket, { type: "admin.merge.undo", opId: generateHexId(), runId: two })).toBe("ack");
    const told = (await anna.socket.waitFor((event) => event.type === "notes.unmerged")) as Unmerged;
    expect(told).toMatchObject({ notes: [], kept: [] });
    const sync: Sync = await resync(anna.socket);
    expect(sync.mergeRun).toBeNull();
    expect(sync.notes.map((note) => note.text)).toEqual(["Zusammen", "Pausen, aber anders"]);
    await settle();
  });
});
