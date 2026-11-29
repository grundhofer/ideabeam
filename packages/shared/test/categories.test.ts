// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// The note categories (domain/categories.ts, PLAN.md 7.2, no. 38): the wall's list and its checks, the moderation's
// change of it, a note's category in the rules, in the browser's wall, in the frames and in the export.

import { describe, expect, it } from "vitest";
import {
  applyCommand,
  applyServerEvent,
  categoriesSchema,
  categoryCounts,
  CATEGORY_WORD_MAX,
  clientCommandSchema,
  createWallRequestSchema,
  decide,
  decideCategoriesSet,
  eventFor,
  inCategory,
  initialWallState,
  knownCategory,
  MAX_CATEGORIES,
  NO_CLOCK,
  noteItem,
  PROTOCOL_VERSION,
  readerOf,
  sameCategories,
  serverEventSchema,
  shown,
  wallMarkdown,
  withKnownCategory,
  type Category,
  type ContentEvent,
  type Note,
  type Participant,
  type ServerEvent,
  type StoredNote,
  type WallState,
} from "../src/index.js";
import { OPEN, OPEN_SYNC, WRITING } from "./steps.js";

const NOW = 1_795_300_000_000;
const id = (letter: string) => letter.repeat(32);
const OP = id("0");

const anna: Participant = { id: id("a"), name: "Anna", role: "admin", online: true };
const ben: Participant = { id: id("b"), name: "Ben", role: "member", online: true };

const IDEA: Category = { id: id("1"), word: "Idee", sign: "flash" };
const PROBLEM: Category = { id: id("2"), word: "Problem", sign: "warning" };
const QUESTION: Category = { id: id("3"), word: "Frage", sign: "help" };
const THREE = [IDEA, PROBLEM, QUESTION];

const note = (letter: string, more: Partial<Note> = {}): Note => ({
  id: id(letter),
  mine: true,
  text: `Note ${letter}`,
  x: 0,
  y: 0,
  groupId: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...more,
});

describe("the wall's categories", () => {
  it("take up to six, each id and each word once, a word of one line up to 24 characters, a sign of the set", () => {
    expect(categoriesSchema.safeParse([]).success).toBe(true);
    expect(categoriesSchema.safeParse(THREE).success).toBe(true);
    const six = Array.from({ length: MAX_CATEGORIES }, (_, n) => ({ id: id(String(n)), word: `W${n}`, sign: "pin" }));
    expect(categoriesSchema.safeParse(six).success).toBe(true);
    expect(categoriesSchema.safeParse([...six, { id: id("9"), word: "W9", sign: "pin" }]).success).toBe(false);
    expect(categoriesSchema.safeParse([IDEA, { ...PROBLEM, id: IDEA.id }]).success).toBe(false);
    // the same word in other case is the same word
    expect(categoriesSchema.safeParse([IDEA, { ...PROBLEM, word: " idee " }]).success).toBe(false);
    expect(categoriesSchema.safeParse([{ ...IDEA, word: "x".repeat(CATEGORY_WORD_MAX) }]).success).toBe(true);
    expect(categoriesSchema.safeParse([{ ...IDEA, word: "x".repeat(CATEGORY_WORD_MAX + 1) }]).success).toBe(false);
    expect(categoriesSchema.safeParse([{ ...IDEA, word: "   " }]).success).toBe(false);
    expect(categoriesSchema.safeParse([{ ...IDEA, word: "Zwei\nZeilen" }]).success).toBe(false);
    expect(categoriesSchema.safeParse([{ ...IDEA, sign: "trash" }]).success).toBe(false);
    expect(categoriesSchema.safeParse([{ ...IDEA, color: "red" }]).data).toEqual([IDEA]);
  });

  it("come with a new wall, or not at all", () => {
    expect(createWallRequestSchema.parse({ question: "Q" }).categories).toBeUndefined();
    expect(createWallRequestSchema.parse({ question: "Q", categories: THREE }).categories).toEqual(THREE);
    expect(createWallRequestSchema.safeParse({ question: "Q", categories: [{ ...IDEA, sign: "x" }] }).success).toBe(
      false,
    );
  });

  it("are the moderation's to change, whole; the same list again changes nothing", () => {
    expect(decideCategoriesSet([], THREE, ben)).toEqual({ kind: "refused", code: "NOT_ADMIN" });
    expect(decideCategoriesSet([], THREE, anna)).toEqual({ kind: "changed", categories: THREE });
    expect(decideCategoriesSet(THREE, THREE.slice(), anna)).toEqual({ kind: "unchanged" });
    expect(decideCategoriesSet(THREE, [QUESTION, IDEA, PROBLEM], anna).kind).toBe("changed");
    expect(decideCategoriesSet(THREE, [IDEA, { ...PROBLEM, word: "Risiko" }, QUESTION], anna).kind).toBe("changed");
    expect(decideCategoriesSet(THREE, [], anna)).toEqual({ kind: "changed", categories: [] });
    expect(sameCategories(THREE, [IDEA, PROBLEM, { ...QUESTION, sign: "star" }])).toBe(false);
  });

  it("know a note's category only while the wall has it", () => {
    expect(knownCategory(THREE, IDEA.id)).toBe(IDEA.id);
    expect(knownCategory(THREE, id("9"))).toBeUndefined();
    expect(knownCategory(THREE, null)).toBeUndefined();
    expect(withKnownCategory(note("e", { category: id("9") }), THREE)).toEqual(note("e"));
    const kept = note("e", { category: IDEA.id });
    expect(withKnownCategory(kept, THREE)).toBe(kept);
  });

  it("are counted from the notes given, and filtered", () => {
    const notes = [
      note("1", { category: IDEA.id }),
      note("2", { category: IDEA.id }),
      note("3"),
      note("4", { category: id("9") }),
    ];
    const counts = categoryCounts(notes, THREE);
    expect(counts.get(IDEA.id)).toBe(2);
    expect(counts.get(PROBLEM.id)).toBe(0);
    // a category the wall no longer has counts as none
    expect(counts.get(null)).toBe(2);
    expect(notes.filter((one) => inCategory(one, IDEA.id)).map((one) => one.text)).toEqual(["Note 1", "Note 2"]);
    expect(notes.filter((one) => inCategory(one, null))).toHaveLength(4);
  });
});

describe("a note's category in the rules", () => {
  const reader = (notes: Note[], categories: readonly Category[] = THREE) =>
    readerOf({ notes, groups: [] }, null, null, categories);

  it("is given when the note is written: one the wall knows, else none", () => {
    const made = decide(
      reader([]),
      { type: "note.create", opId: OP, noteId: id("e"), text: "A", x: 0, y: 0, category: IDEA.id },
      ben,
      NOW,
      WRITING,
    );
    expect(made).toMatchObject({ kind: "changed", change: { note: { category: IDEA.id } } });
    const unknown = decide(
      reader([]),
      { type: "note.create", opId: OP, noteId: id("e"), text: "A", x: 0, y: 0, category: id("9") },
      ben,
      NOW,
      WRITING,
    );
    expect(unknown.kind).toBe("changed");
    expect(
      unknown.kind === "changed" && unknown.change.type === "note.created" && "category" in unknown.change.note,
    ).toBe(false);
  });

  it("changes with the note's text, by its writer alone; left out, it stays; null takes it away", () => {
    const mine = note("e", { category: IDEA.id });
    const update = (category?: string | null, text = "Note e") =>
      decide(
        reader([mine]),
        { type: "note.update", opId: OP, noteId: mine.id, text, ...(category === undefined ? {} : { category }) },
        ben,
        NOW,
        OPEN,
      );
    expect(update(PROBLEM.id)).toEqual({
      kind: "changed",
      change: { type: "note.updated", noteId: mine.id, text: "Note e", updatedAt: NOW, category: PROBLEM.id },
    });
    expect(update(IDEA.id)).toEqual({ kind: "unchanged" });
    expect(update()).toEqual({ kind: "unchanged" });
    expect(update(undefined, "New")).toMatchObject({ change: { text: "New", category: IDEA.id } });
    expect(update(null)).toEqual({
      kind: "changed",
      change: { type: "note.updated", noteId: mine.id, text: "Note e", updatedAt: NOW },
    });
    // a category taken away meanwhile is none
    expect(update(id("9"))).toEqual({
      kind: "changed",
      change: { type: "note.updated", noteId: mine.id, text: "Note e", updatedAt: NOW },
    });
    const theirs = { ...mine, mine: false };
    expect(
      decide(
        reader([theirs]),
        { type: "note.update", opId: OP, noteId: mine.id, text: "Note e", category: PROBLEM.id },
        anna,
        NOW,
        OPEN,
      ),
    ).toEqual({ kind: "refused", code: "NOT_AUTHOR" });
  });
});

type Sync = Extract<ServerEvent, { type: "sync" }>;
const sync: Sync = {
  type: "sync",
  protocolVersion: PROTOCOL_VERSION,
  serverNow: NOW,
  wall: { id: "ab".repeat(32), question: "What slows us down?", createdAt: NOW },
  participants: [anna, ben],
  you: { participantId: ben.id },
  seq: 10,
  ...OPEN_SYNC,
  categories: THREE,
  hidden: 0,
  clock: NO_CLOCK,
  notes: [note("1", { category: IDEA.id }), note("2", { category: PROBLEM.id }), note("3")],
  groups: [],
  arrangeRun: null,
  votes: [],
  ballot: null,
  voted: 0,
  results: [],
  teams: null,
  manual: [],
  turns: [],
  sheet: null,
};

describe("the categories in the browser's wall", () => {
  const start = (): WallState => applyServerEvent(initialWallState, sync);

  it("come with the snapshot, and change with `categories.changed`: a note of a category taken away has none", () => {
    const state = start();
    expect(state.categories).toEqual(THREE);
    const after = applyServerEvent(state, { type: "categories.changed", seq: 11, categories: [IDEA, QUESTION] });
    expect(after.categories).toEqual([IDEA, QUESTION]);
    expect(after.notes.map((one) => one.category)).toEqual([IDEA.id, undefined, undefined]);
    expect("category" in (after.notes[1] as Note)).toBe(false);
    expect(after.gap).toBe(false);
  });

  it("a note's update says its category after it: none where it names none", () => {
    const state = start();
    const changed = applyServerEvent(state, {
      type: "note.updated",
      seq: 11,
      noteId: id("1"),
      text: "x",
      updatedAt: NOW,
      category: QUESTION.id,
    });
    expect(changed.notes[0]?.category).toBe(QUESTION.id);
    const none = applyServerEvent(changed, {
      type: "note.updated",
      seq: 12,
      noteId: id("1"),
      text: "x",
      updatedAt: NOW,
    });
    expect(none.notes[0]?.category).toBeUndefined();
  });

  it("shows a command on its way with its category, decided by the same rules", () => {
    const state = applyCommand(
      start(),
      { type: "note.update", opId: OP, noteId: id("3"), text: "Note 3", category: PROBLEM.id },
      NOW,
    );
    expect(shown(state).notes[2]?.category).toBe(PROBLEM.id);
    const unknown = applyCommand(
      start(),
      { type: "note.create", opId: OP, noteId: id("9"), text: "New", x: 0, y: 0, category: id("8") },
      NOW,
    );
    expect(shown(unknown).notes.at(-1)?.category).toBeUndefined();
  });
});

describe("the categories on the wire", () => {
  it("every frame of them survives, and nothing else is taken", () => {
    const frames = [
      { type: "admin.categories.set", opId: OP, categories: THREE },
      { type: "admin.categories.set", opId: OP, categories: [] },
      { type: "note.create", opId: OP, noteId: id("e"), text: "A", x: 0, y: 0, category: IDEA.id },
      { type: "note.update", opId: OP, noteId: id("e"), text: "A", category: null },
      { type: "note.update", opId: OP, noteId: id("e"), text: "A", category: IDEA.id },
    ];
    for (const frame of frames) expect(clientCommandSchema.parse(frame)).toEqual(frame);
    expect(
      clientCommandSchema.safeParse({ type: "admin.categories.set", opId: OP, categories: [{ ...IDEA, word: "" }] })
        .success,
    ).toBe(false);
    expect(
      clientCommandSchema.safeParse({
        type: "note.create",
        opId: OP,
        noteId: id("e"),
        text: "A",
        x: 0,
        y: 0,
        category: "idea",
      }).success,
    ).toBe(false);
    const events: ServerEvent[] = [
      { type: "categories.changed", seq: 3, categories: THREE },
      { type: "note.updated", seq: 4, noteId: id("e"), text: "A", updatedAt: NOW, category: IDEA.id },
      sync,
    ];
    for (const event of events) expect(serverEventSchema.parse(JSON.parse(JSON.stringify(event)))).toEqual(event);
  });

  it("a hidden note's category reaches nobody but its writer: the others hear a number", () => {
    const created: ContentEvent = { type: "note.created", seq: 5, note: note("e", { category: IDEA.id }) };
    const updated: ContentEvent = {
      type: "note.updated",
      seq: 6,
      noteId: id("e"),
      text: "A",
      updatedAt: NOW,
      category: PROBLEM.id,
    };
    for (const event of [created, updated]) {
      expect(eventFor(event, ben.id, ben.id, "hidden", 0)).toEqual(event);
      const other = eventFor(event, ben.id, anna.id, "hidden", 1);
      expect(other).toEqual({ type: "wall.occupancy", seq: event.seq, hidden: 1 });
      expect(JSON.stringify(other)).not.toContain(IDEA.id);
      expect(JSON.stringify(other)).not.toContain(PROBLEM.id);
    }
  });
});

describe("the categories in the export", () => {
  const stored = (letter: string, authorId: string, text: string, category?: string): StoredNote => ({
    id: id(letter),
    authorId,
    text,
    x: 0,
    y: 0,
    groupId: null,
    createdAt: NOW + letter.charCodeAt(0),
    updatedAt: NOW,
    ...(category === undefined ? {} : { category }),
  });
  const base = {
    question: "Was bremst uns?",
    methodId: "free" as const,
    groups: [],
    viewer: anna.id,
    at: NOW,
    language: "de" as const,
  };

  it("names each note's category before its text, and the wall's categories under the method", () => {
    const notes = [
      stored("1", anna.id, "Mehr testen", IDEA.id),
      stored("2", ben.id, "Build *langsam*", PROBLEM.id),
      stored("3", ben.id, "Ohne"),
    ];
    const text = wallMarkdown({
      ...base,
      sight: "all",
      notes,
      categories: [IDEA, { ...PROBLEM, word: "Pro*blem" }, QUESTION],
    });
    expect(text).toContain("_Kategorien: Idee, Pro\\*blem, Frage._");
    expect(text).toContain("- **Idee:** Mehr testen\n- **Pro\\*blem:** Build \\*langsam\\*\n- Ohne\n");
    const en = wallMarkdown({ ...base, sight: "all", notes, categories: THREE, language: "en" });
    expect(en).toContain("_Categories: Idee, Problem, Frage._");
  });

  it("a wall without categories reads as before; a category taken away is none", () => {
    const notes = [stored("1", anna.id, "Eins", IDEA.id)];
    const text = wallMarkdown({ ...base, sight: "all", notes });
    expect(text).not.toContain("Kategorien");
    expect(text).toContain("- Eins\n");
    expect(noteItem({ text: "Eins", category: id("9") }, THREE)).toBe("Eins");
  });

  it("while the notes are hidden, the file holds one's own notes with their category and nothing of the others'", () => {
    const notes = [stored("1", anna.id, "Meins", IDEA.id), stored("2", ben.id, "Seins", QUESTION.id)];
    const text = wallMarkdown({ ...base, sight: "hidden", notes, categories: THREE });
    expect(text).toContain("- **Idee:** Meins");
    expect(text).not.toContain("Seins");
    // the legend names the wall's categories, which are no secret; no note of Ben's says it carries one
    expect(text.match(/\*\*Frage:\*\*/g)).toBeNull();
  });
});
