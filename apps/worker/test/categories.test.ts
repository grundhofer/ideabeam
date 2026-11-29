// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// The note categories (PLAN.md 7.2, no. 38) against the real object in workerd, read from the frames and the rows:
//  - a wall made with categories says them in every snapshot; a note is written and changed with one, and a
//    category the wall does not know is none;
//  - the moderation's `admin.categories.set`: nobody else's, told to everyone, one row; a category taken away leaves
//    its notes without one and writes no note's row;
//  - while the notes are hidden, the category of somebody else's note leaves the object in no frame and no export;
//  - a category costs no row of its own: a note with one is the note's one row;
//  - a wall of an older build gets its notes' column with its first categories.
// The rules themselves: packages/shared/test/categories.test.ts.

import { runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { generateHexId, type Category, type CreateWallResponse, type ServerEvent } from "@ideabeam/shared";
import { ask, join, postWall, resync, REVEAL, settle, stubOf, type TestSocket } from "./helpers.js";

const IDEA: Category = { id: generateHexId(), word: "Idee", sign: "flash" };
const PROBLEM: Category = { id: generateHexId(), word: "Problem", sign: "warning" };
const QUESTION: Category = { id: generateHexId(), word: "Frage", sign: "help" };
const THREE = [IDEA, PROBLEM, QUESTION];

async function wallWith(body: Record<string, unknown>): Promise<CreateWallResponse> {
  const response = await postWall({ question: "What slows us down?", ...body });
  expect(response.status).toBe(200);
  return (await response.json()) as CreateWallResponse;
}

async function write(socket: TestSocket, text: string, category?: string): Promise<string> {
  const noteId = generateHexId();
  const command = { type: "note.create", noteId, text, x: 0, y: 0, ...(category === undefined ? {} : { category }) };
  expect(await ask(socket, command)).toBe("ack");
  return noteId;
}

function exportOf(wallId: string, sessionKey: string): Promise<string> {
  return SELF.fetch(`https://example.com/api/walls/${wallId}/export?lang=de`, {
    headers: { authorization: `Session ${sessionKey}` },
  }).then((response) => response.text());
}

/** Counts the rows the wall's object writes while `run` runs: every statement through its SqlStorage. */
async function rowsWritten(wallId: string, run: () => Promise<void>): Promise<number> {
  let written = 0;
  await runInDurableObject(stubOf(wallId), (instance) => {
    const holder = instance as unknown as { sql: SqlStorage; uncounted?: SqlStorage };
    const target = holder.sql;
    holder.uncounted = target;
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
  try {
    await run();
  } finally {
    await runInDurableObject(stubOf(wallId), (instance) => {
      const holder = instance as unknown as { sql: SqlStorage; uncounted?: SqlStorage };
      if (holder.uncounted !== undefined) holder.sql = holder.uncounted;
    });
  }
  return written;
}

describe("a wall with categories", () => {
  it("says them in the snapshot; a note is written and changed with one, and one the wall does not know is none", async () => {
    const { wallId, adminToken } = await wallWith({ hidden: false, categories: THREE });
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    expect(anna.sync.categories).toEqual(THREE);
    expect(ben.sync.categories).toEqual(THREE);

    const idea = await write(ben.socket, "Smaller tickets", IDEA.id);
    const created = (await anna.socket.waitFor(
      (event) => event.type === "note.created" && event.note.id === idea,
    )) as Extract<ServerEvent, { type: "note.created" }>;
    expect(created.note.category).toBe(IDEA.id);

    expect(
      await ask(ben.socket, { type: "note.update", noteId: idea, text: "Smaller tickets", category: PROBLEM.id }),
    ).toBe("ack");
    const updated = (await anna.socket.waitFor(
      (event) => event.type === "note.updated" && event.noteId === idea,
    )) as Extract<ServerEvent, { type: "note.updated" }>;
    expect(updated.category).toBe(PROBLEM.id);
    // the text alone: the category stays
    expect(await ask(ben.socket, { type: "note.update", noteId: idea, text: "Much smaller tickets" })).toBe("ack");
    expect((await resync(anna.socket)).notes[0]).toMatchObject({ text: "Much smaller tickets", category: PROBLEM.id });
    // null: none any more
    expect(
      await ask(ben.socket, { type: "note.update", noteId: idea, text: "Much smaller tickets", category: null }),
    ).toBe("ack");
    expect((await resync(anna.socket)).notes[0]?.category).toBeUndefined();
    // only its writer changes it
    expect(
      await ask(anna.socket, { type: "note.update", noteId: idea, text: "Much smaller tickets", category: IDEA.id }),
    ).toBe("NOT_AUTHOR");

    const stray = await write(ben.socket, "A stray one", generateHexId());
    const seen = await resync(anna.socket);
    expect(seen.notes.find((note) => note.id === stray)).not.toHaveProperty("category");
  });

  it("belong to the moderation: told to everyone, one row; one taken away leaves its notes without, writing no note", async () => {
    const { wallId, adminToken } = await wallWith({ hidden: false, categories: THREE });
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    const first = await write(ben.socket, "One", PROBLEM.id);
    await write(ben.socket, "Two", IDEA.id);

    expect(await ask(ben.socket, { type: "admin.categories.set", categories: [IDEA] })).toBe("NOT_ADMIN");

    const renamed = [{ ...IDEA, word: "Vorschlag" }, QUESTION];
    const rows = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.categories.set", categories: renamed })).toBe("ack");
    });
    expect(rows).toBe(1);
    const told = (await ben.socket.waitFor((event) => event.type === "categories.changed")) as Extract<
      ServerEvent,
      { type: "categories.changed" }
    >;
    expect(told.categories).toEqual(renamed);
    const after = await resync(ben.socket);
    expect(after.categories).toEqual(renamed);
    expect(after.seq).toBe(told.seq);
    expect(after.notes.find((note) => note.id === first)).not.toHaveProperty("category");
    expect(after.notes.find((note) => note.id !== first)?.category).toBe(IDEA.id);

    // the same list again: nothing stored, nobody told
    const before = ben.socket.events.length;
    const unchanged = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.categories.set", categories: renamed })).toBe("ack");
    });
    expect(unchanged).toBe(0);
    await settle();
    expect(ben.socket.events.slice(before).some((event) => event.type === "categories.changed")).toBe(false);

    // too many, or two of the same word: no command the wall takes
    const seven = Array.from({ length: 7 }, (_, n) => ({ id: generateHexId(), word: `W${n}`, sign: "pin" }));
    expect(await ask(anna.socket, { type: "admin.categories.set", categories: seven })).toBe("INVALID");
    expect(
      await ask(anna.socket, { type: "admin.categories.set", categories: [IDEA, { ...QUESTION, word: "idee" }] }),
    ).toBe("INVALID");
  });

  it("a note with a category is the note's one row, as without", async () => {
    const { wallId } = await wallWith({ hidden: false, categories: THREE });
    const ben = await join(wallId, "Ben");
    // the first change of a day writes the wall's mark of the day beside it (domain/budget.ts)
    await write(ben.socket, "First of the day");
    const plain = await rowsWritten(wallId, async () => void (await write(ben.socket, "Plain")));
    const sorted = await rowsWritten(wallId, async () => void (await write(ben.socket, "Sorted", IDEA.id)));
    expect(sorted).toBe(plain);
    const noteId = await write(ben.socket, "Third");
    const changed = await rowsWritten(wallId, async () => {
      expect(await ask(ben.socket, { type: "note.update", noteId, text: "Third", category: QUESTION.id })).toBe("ack");
    });
    expect(changed).toBe(1);
  });

  it("a wall made without them gets them later, in any step, and its export names each note's category", async () => {
    const { wallId, adminToken } = await wallWith({ hidden: false });
    const anna = await join(wallId, "Anna", { adminToken });
    expect(anna.sync.categories).toEqual([]);
    await write(anna.socket, "Before");
    expect(await ask(anna.socket, { type: "admin.categories.set", categories: THREE })).toBe("ack");
    await write(anna.socket, "After", QUESTION.id);
    const text = await exportOf(wallId, anna.sessionKey);
    expect(text).toContain("_Kategorien: Idee, Problem, Frage._");
    expect(text).toContain("- Before\n- **Frage:** After\n");
  });
});

describe("while the notes are hidden", () => {
  it("the category of somebody else's note leaves the object in no frame and no export; revealing brings it", async () => {
    const { wallId, adminToken } = await wallWith({ categories: THREE });
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    // the snapshots name the wall's categories, which are no secret: what follows them is read
    const from = anna.socket.raw.length;
    const secret = await write(ben.socket, "A secret worry", PROBLEM.id);
    expect(
      await ask(ben.socket, { type: "note.update", noteId: secret, text: "A secret worry", category: QUESTION.id }),
    ).toBe("ack");
    await settle();
    for (const frame of anna.socket.raw.slice(from)) {
      expect(frame).not.toContain(secret);
      expect(frame).not.toContain(QUESTION.id);
      expect(frame).not.toContain(PROBLEM.id);
    }
    const snapshot = await resync(anna.socket);
    expect(snapshot.notes).toEqual([]);
    expect(snapshot.hidden).toBe(1);
    // the wall's categories are no secret: the snapshot names them all, and no note says it carries one
    expect(JSON.stringify(snapshot.notes)).not.toContain(QUESTION.id);
    const file = await exportOf(wallId, anna.sessionKey);
    expect(file).not.toContain("**Frage:**");
    expect(file).not.toContain("secret");
    // its writer has it, with its category
    expect((await resync(ben.socket)).notes[0]?.category).toBe(QUESTION.id);

    expect(await ask(anna.socket, REVEAL)).toBe("ack");
    const revealed = (await anna.socket.waitFor((event) => event.type === "notes.revealed")) as Extract<
      ServerEvent,
      { type: "notes.revealed" }
    >;
    expect(revealed.notes[0]).toMatchObject({ id: secret, category: QUESTION.id });
  });
});

describe("a wall that an older build made", () => {
  it("gets its notes' column with its first categories, in the same transaction, and keeps its notes", async () => {
    const { wallId, adminToken } = await wallWith({ hidden: false });
    // what a wall of schema 5 is: the notes' table without the column for a category
    await runInDurableObject(stubOf(wallId), (_instance, state) => {
      state.storage.sql.exec("ALTER TABLE notes DROP COLUMN category");
      state.storage.sql.exec("UPDATE meta SET value = '5' WHERE key = 'schemaVersion'");
    });
    const anna = await join(wallId, "Anna", { adminToken });
    const old = await write(anna.socket, "From before");
    expect(await ask(anna.socket, { type: "note.update", noteId: old, text: "Still from before" })).toBe("ack");
    // a category the wall does not know is none, and needs no column
    await write(anna.socket, "Not sorted", IDEA.id);

    const rows = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.categories.set", categories: THREE })).toBe("ack");
    });
    // the categories' row, and the one row adding the column writes (the table's schema), once
    expect(rows).toBe(2);
    const sorted = await write(anna.socket, "Sorted", IDEA.id);
    expect(
      await ask(anna.socket, { type: "note.update", noteId: old, text: "Still from before", category: QUESTION.id }),
    ).toBe("ack");
    const after = await resync(anna.socket);
    expect(after.notes.map((note) => [note.text, note.category])).toEqual([
      ["Still from before", QUESTION.id],
      ["Not sorted", undefined],
      ["Sorted", IDEA.id],
    ]);
    expect(after.notes.find((note) => note.id === sorted)?.step).toBeUndefined();
  });
});
