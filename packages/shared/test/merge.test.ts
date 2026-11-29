// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// „Doppelte Zettel erkennen“ (domain/merge.ts, PLAN.md 7.2, no. 41): which notes may be merged, when the moderation may
// ask, what a merge and its undo make of the wall, the frames, and the browser's wall.

import { describe, expect, it } from "vitest";
import {
  agendaOf,
  applyServerEvent,
  boundNotes,
  clientCommandSchema,
  decideMerge,
  decideUnmerge,
  duplicatesRefusal,
  duplicatesResponseSchema,
  DUPLICATES_MIN_NOTES,
  initialWallState,
  MAX_NOTES,
  mergeable,
  mergeNumbers,
  MERGE_SET_MAX,
  NO_CLOCK,
  NOTE_TEXT_MAX,
  PROTOCOL_VERSION,
  serverEventSchema,
  stepContext,
  unmergedFor,
  type Category,
  type MergeRecord,
  type Note,
  type Participant,
  type ServerEvent,
  type StoredNote,
} from "../src/index.js";
import { OPEN, OPEN_SYNC, WRITING } from "./steps.js";

const NOW = 1_795_300_000_000;
const id = (letter: string) => letter.repeat(32);
const anna: Participant = { id: id("a"), name: "Anna", role: "admin", online: true };
const ben: Participant = { id: id("b"), name: "Ben", role: "member", online: true };

const stored = (letter: string, author: string, more: Partial<StoredNote> = {}): StoredNote => ({
  id: id(letter),
  authorId: author,
  text: `Note ${letter}`,
  x: 10,
  y: 20,
  groupId: null,
  createdAt: NOW + letter.charCodeAt(0),
  updatedAt: NOW + letter.charCodeAt(0),
  ...more,
});

const NOTES = [
  stored("1", ben.id, { text: "Mehr Pausen", groupId: id("g"), category: id("c") }),
  stored("2", anna.id, { text: "Pausen fehlen" }),
  stored("3", ben.id, { text: "Zu viele Meetings", x: 300, y: 400, groupId: id("h") }),
  stored("4", anna.id, { text: "Meetings kürzen" }),
  stored("5", ben.id, { text: "Kaffee" }),
];

const merge = (sets: Array<{ noteIds: string[]; text: string }>, opId = id("e")) => ({ opId, sets });

describe("which notes may be merged", () => {
  it("not a note with a record, an idea of a sheet, an option of a vote, or in a locked group", () => {
    const notes = [
      { id: id("1"), createdAt: 3, groupId: id("a") },
      { id: id("2"), createdAt: 2, groupId: null, action: { who: "", due: "" } },
      { id: id("3"), createdAt: 1, groupId: null, sheet: { n: 1, row: 1 } },
      { id: id("4"), createdAt: 4, groupId: null },
      { id: id("5"), createdAt: 0, groupId: null },
      // a group a person made or renamed (or a field): its notes are a person's, as with „Ordnen“, and stay away
      { id: id("6"), createdAt: 5, groupId: id("b") },
    ];
    const groups = [
      { id: id("a"), locked: false },
      { id: id("b"), locked: true },
    ];
    const votes = [
      {
        options: [
          { id: id("4"), kind: "note" as const },
          { id: id("1"), kind: "group" as const },
        ],
      },
    ];
    expect([...boundNotes(notes, votes, groups)].sort()).toEqual([id("2"), id("3"), id("4"), id("6")]);
    // the others, in the wall's order
    expect(mergeable(notes, votes, groups).map((note) => note.id)).toEqual([id("5"), id("1")]);
  });

  it("are asked about by the moderation alone, once everybody sees every note, from a few notes on", () => {
    expect(duplicatesRefusal(OPEN, "member", 10)).toBe("NOT_ADMIN");
    expect(duplicatesRefusal(WRITING, "admin", 10)).toBe("PHASE");
    expect(duplicatesRefusal(OPEN, "admin", DUPLICATES_MIN_NOTES - 1)).toBe("NOTHING_TO_ARRANGE");
    expect(duplicatesRefusal(OPEN, "admin", DUPLICATES_MIN_NOTES)).toBeNull();
    // a step that sorts, gone back to from a later round of hidden writing: some notes are hidden from somebody
    const agenda = agendaOf("still-sammeln");
    const teamsSight = { ...stepContext(agenda, { step: 1, reach: 1 }), seen: "team" as const };
    expect(duplicatesRefusal(teamsSight, "admin", 10)).toBe("PHASE");
  });
});

describe("a merge", () => {
  const input = (sets: Array<{ noteIds: string[]; text: string }>, more = {}) => ({
    command: merge(sets),
    role: "admin" as const,
    ctx: OPEN,
    notes: NOTES,
    bound: new Set<string>(),
    last: null,
    now: NOW + 1000,
    ...more,
  });

  it("keeps the earliest note of each set with its writer, place, group and category, and deletes the others", () => {
    const decision = decideMerge(
      input([
        { noteIds: [id("2"), id("1")], text: "Mehr Pausen einplanen" },
        { noteIds: [id("4"), id("3")], text: "Weniger, kürzere Meetings" },
      ]),
    );
    expect(decision).toEqual({
      kind: "changed",
      kept: [
        { noteId: id("1"), text: "Mehr Pausen einplanen", updatedAt: NOW + 1000 },
        { noteId: id("3"), text: "Weniger, kürzere Meetings", updatedAt: NOW + 1000 },
      ],
      deleted: [id("2"), id("4")],
      record: {
        runId: id("e"),
        sets: [
          {
            kept: {
              noteId: id("1"),
              text: "Mehr Pausen",
              updatedAt: NOTES[0]?.updatedAt,
              merged: "Mehr Pausen einplanen",
              at: NOW + 1000,
            },
            gone: [NOTES[1]],
          },
          {
            kept: {
              noteId: id("3"),
              text: "Zu viele Meetings",
              updatedAt: NOTES[2]?.updatedAt,
              merged: "Weniger, kürzere Meetings",
              at: NOW + 1000,
            },
            gone: [NOTES[3]],
          },
        ],
      },
    });
  });

  it("is the moderation's, in a step that arranges with every note seen by all", () => {
    expect(decideMerge(input([{ noteIds: [id("1"), id("2")], text: "x" }], { role: "member" }))).toEqual({
      kind: "refused",
      code: "NOT_ADMIN",
    });
    expect(decideMerge(input([{ noteIds: [id("1"), id("2")], text: "x" }], { ctx: WRITING }))).toEqual({
      kind: "refused",
      code: "PHASE",
    });
  });

  it("is all or nothing: a note that is gone, or that carries a vote, record or sheet, refuses it", () => {
    expect(decideMerge(input([{ noteIds: [id("1"), id("9")], text: "x" }]))).toEqual({
      kind: "refused",
      code: "NOT_FOUND",
    });
    expect(
      decideMerge(
        input(
          [
            { noteIds: [id("1"), id("2")], text: "x" },
            { noteIds: [id("3"), id("4")], text: "y" },
          ],
          { bound: new Set([id("4")]) },
        ),
      ),
    ).toEqual({ kind: "refused", code: "CONFLICT" });
  });

  it("sent again finds itself the wall's last merge", () => {
    expect(decideMerge(input([{ noteIds: [id("1"), id("2")], text: "x" }], { last: { runId: id("e") } }))).toEqual({
      kind: "unchanged",
    });
  });

  it("takes a row for each note it keeps or deletes, the layout row and the record", () => {
    expect(
      mergeNumbers({
        type: "notes.merged",
        kept: [{ noteId: id("1"), text: "x", updatedAt: 0 }],
        deleted: [id("2"), id("3")],
      }),
    ).toBe(5);
    expect(mergeNumbers({ type: "notes.unmerged", kept: [], notes: [] })).toBe(2);
  });
});

describe("taking a merge back", () => {
  const record: MergeRecord = {
    runId: id("e"),
    sets: [
      {
        kept: { noteId: id("1"), text: "Mehr Pausen", updatedAt: NOW + 49, merged: "Pausen!", at: NOW + 1000 },
        gone: [stored("2", anna.id, { text: "Pausen fehlen", groupId: id("g"), category: id("c") })],
      },
      {
        kept: { noteId: id("3"), text: "Zu viele Meetings", updatedAt: NOW + 51, merged: "Meetings!", at: NOW + 1000 },
        gone: [stored("4", anna.id, { groupId: id("gone") })],
      },
    ],
  };
  const now: Record<string, Pick<Note, "text" | "updatedAt">> = {
    [id("1")]: { text: "Pausen!", updatedAt: NOW + 1000 },
    [id("3")]: { text: "Meetings!", updatedAt: NOW + 1000 },
  };
  const input = (more = {}) => ({
    command: { runId: id("e") },
    role: "admin" as const,
    ctx: OPEN,
    record,
    note: (noteId: string) => now[noteId] ?? null,
    group: (groupId: string) => groupId === id("g"),
    count: 10,
    categories: [{ id: id("c"), word: "Zeit", sign: "flash" }] satisfies Category[],
    ...more,
  });

  it("brings the notes back under their ids, into their groups where they stand, and the old texts", () => {
    const decision = decideUnmerge(input());
    expect(decision).toEqual({
      kind: "changed",
      restored: [record.sets[0]?.gone[0], { ...record.sets[1]?.gone[0], groupId: null }],
      kept: [
        { noteId: id("1"), text: "Mehr Pausen", updatedAt: NOW + 49 },
        { noteId: id("3"), text: "Zu viele Meetings", updatedAt: NOW + 51 },
      ],
    });
  });

  it("brings a note back without a category the moderation took away since", () => {
    const decision = decideUnmerge(input({ categories: [] }));
    const { category, ...rest } = record.sets[0]?.gone[0] as StoredNote;
    expect(category).toBe(id("c"));
    expect(decision.kind === "changed" && decision.restored[0]).toEqual(rest);
    expect(decision.kind === "changed" && "category" in (decision.restored[0] ?? {})).toBe(false);
  });

  it("is refused where the notes that come back would bring the wall over its limit", () => {
    // two come back: up to MAX_NOTES - 2 there is room, one more and there is not
    expect(decideUnmerge(input({ count: MAX_NOTES - 2 })).kind).toBe("changed");
    expect(decideUnmerge(input({ count: MAX_NOTES - 1 }))).toEqual({ kind: "refused", code: "LIMIT" });
    // a set that stays merged brings nobody back, and needs no room
    const changed = (noteId: string) => (noteId === id("1") ? null : (now[noteId] ?? null));
    expect(decideUnmerge(input({ count: MAX_NOTES - 1, note: changed })).kind).toBe("changed");
    expect(decideUnmerge(input({ count: MAX_NOTES, note: changed }))).toEqual({ kind: "refused", code: "LIMIT" });
  });

  it("leaves a set merged whose note that stayed was changed or deleted since", () => {
    const changed = { ...now, [id("1")]: { text: "Pausen!", updatedAt: NOW + 2000 } };
    const decision = decideUnmerge(
      input({ note: (noteId: string) => (noteId === id("3") ? null : (changed[noteId] ?? null)) }),
    );
    expect(decision).toEqual({ kind: "changed", restored: [], kept: [] });
  });

  it("is the moderation's; an older merge is stale; none at all changes nothing", () => {
    expect(decideUnmerge(input({ role: "member" }))).toEqual({ kind: "refused", code: "NOT_ADMIN" });
    expect(decideUnmerge(input({ ctx: WRITING }))).toEqual({ kind: "refused", code: "PHASE" });
    expect(decideUnmerge(input({ command: { runId: id("d") } }))).toEqual({ kind: "refused", code: "STALE" });
    expect(decideUnmerge(input({ record: null }))).toEqual({ kind: "unchanged" });
  });

  it("tells each person whether a note that comes back is theirs, never its writer", () => {
    const event = unmergedFor(id("e"), 9, [NOTES[1] as StoredNote], [], anna.id);
    expect(event.notes[0]?.mine).toBe(true);
    expect(unmergedFor(id("e"), 9, [NOTES[1] as StoredNote], [], ben.id).notes[0]?.mine).toBe(false);
    expect(JSON.stringify(event)).not.toContain(anna.id);
    expect(serverEventSchema.safeParse(event).success).toBe(true);
  });
});

describe("the frames of merging", () => {
  it("protocol 14", () => expect(PROTOCOL_VERSION).toBe(14));

  it("a merge names disjoint sets of two or more notes, each with a note's text", () => {
    const ok = {
      type: "admin.notes.merge",
      opId: id("e"),
      source: "service",
      sets: [{ noteIds: [id("1"), id("2")], text: "x" }],
    };
    expect(clientCommandSchema.safeParse(ok).success).toBe(true);
    const sets = (value: unknown) => clientCommandSchema.safeParse({ ...ok, sets: value }).success;
    expect(sets([])).toBe(false);
    expect(sets([{ noteIds: [id("1")], text: "x" }])).toBe(false);
    expect(sets([{ noteIds: [id("1"), id("1")], text: "x" }])).toBe(false);
    expect(sets([{ noteIds: [id("1"), id("2")], text: "" }])).toBe(false);
    expect(sets([{ noteIds: [id("1"), id("2")], text: "x".repeat(NOTE_TEXT_MAX + 1) }])).toBe(false);
    expect(
      sets([
        { noteIds: Array.from({ length: MERGE_SET_MAX + 1 }, (_, n) => n.toString(16).padStart(32, "0")), text: "x" },
      ]),
    ).toBe(false);
    expect(
      sets([
        { noteIds: [id("1"), id("2")], text: "x" },
        { noteIds: [id("2"), id("3")], text: "y" },
      ]),
    ).toBe(false);
    expect(clientCommandSchema.safeParse({ type: "admin.merge.undo", opId: id("d"), runId: id("e") }).success).toBe(
      true,
    );
  });

  it("the route's answer is disjoint sets too", () => {
    const answer = {
      sets: [{ noteIds: [id("1"), id("2")], text: "x" }],
      cost: { neurons: 1, calls: 1, inputTokens: 1, outputTokens: 1 },
      runsLeft: 5,
      model: "m",
    };
    expect(duplicatesResponseSchema.safeParse(answer).success).toBe(true);
    expect(duplicatesResponseSchema.safeParse({ ...answer, sets: [...answer.sets, ...answer.sets] }).success).toBe(
      false,
    );
  });
});

describe("a merge in the browser's wall", () => {
  const note = (letter: string, mine: boolean, more: Partial<Note> = {}): Note => ({
    id: id(letter),
    mine,
    text: `Note ${letter}`,
    x: 0,
    y: 0,
    groupId: null,
    createdAt: NOW + letter.charCodeAt(0),
    updatedAt: NOW,
    ...more,
  });
  const sync: ServerEvent = {
    type: "sync",
    protocolVersion: PROTOCOL_VERSION,
    serverNow: NOW,
    wall: { id: "ab".repeat(32), question: "Q", createdAt: NOW },
    participants: [anna, ben],
    you: { participantId: ben.id },
    seq: 10,
    ...OPEN_SYNC,
    hidden: 0,
    clock: NO_CLOCK,
    notes: [note("1", true), note("2", false), note("3", false)],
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

  it("an older wall's snapshot names no merge; one that does, keeps it", () => {
    expect(applyServerEvent(initialWallState, sync).mergeRun).toBeNull();
    expect(applyServerEvent(initialWallState, { ...sync, mergeRun: id("e") } as ServerEvent).mergeRun).toBe(id("e"));
  });

  it("changes the notes that stay, takes the others away, and takes as many numbers as rows; the undo brings them back", () => {
    const start = applyServerEvent(initialWallState, sync);
    const merged = applyServerEvent(start, {
      type: "notes.merged",
      seq: 14,
      runId: id("e"),
      source: "service",
      kept: [{ noteId: id("1"), text: "Zusammen", updatedAt: NOW + 5 }],
      deleted: [id("2")],
    });
    expect(merged.notes.map((one) => [one.id, one.text])).toEqual([
      [id("1"), "Zusammen"],
      [id("3"), "Note 3"],
    ]);
    expect(merged.mergeRun).toBe(id("e"));
    expect(merged.gap).toBe(false);
    const back = applyServerEvent(merged, {
      type: "notes.unmerged",
      seq: 18,
      runId: id("e"),
      notes: [note("2", false)],
      kept: [{ noteId: id("1"), text: "Note 1", updatedAt: NOW }],
    });
    expect(back.notes).toEqual(start.notes);
    expect(back.mergeRun).toBeNull();
    expect(back.gap).toBe(false);
  });
});
