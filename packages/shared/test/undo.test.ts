// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// What the wall keeps of a deletion for „Rückgängig“, and who brings what back (domain/undo.ts).

import { describe, expect, it } from "vitest";
import {
  agendaOf,
  decideUndo,
  generateHexId,
  heldAt,
  heldUntil,
  heldWithout,
  holdOneMore,
  MAX_NOTES,
  stepContext,
  UNDO_MAX,
  UNDO_WINDOW_MS,
  type Held,
} from "../src/index.js";
import { OPEN, WRITING } from "./steps.js";

const NOW = 1_800_000_000_000;

function note(by: string, over: { until?: number; author?: string; step?: number } = {}): Held {
  return {
    kind: "note",
    by,
    until: over.until ?? NOW + UNDO_WINDOW_MS,
    note: {
      id: generateHexId(),
      authorId: over.author ?? by,
      text: "Weniger Termine",
      x: 0,
      y: 0,
      groupId: null,
      createdAt: NOW,
      updatedAt: NOW,
      ...(over.step === undefined ? {} : { step: over.step }),
    },
  };
}
const id = (held: Held) => (held.kind === "note" ? held.note.id : held.group.id);
const empty = { there: () => false, notes: () => 0, groups: () => 0 };

describe("what is kept", () => {
  it("is kept for five minutes", () => {
    expect(UNDO_WINDOW_MS).toBe(5 * 60 * 1000);
    const held = [note("anna", { until: NOW }), note("anna", { until: NOW + 1 })];
    expect(heldAt(held, NOW)).toEqual([held[1]]);
    expect(heldUntil(held)).toBe(NOW);
    expect(heldUntil([])).toBeNull();
  });

  it("is ten deletions of one person at most, the oldest makes room, nobody else's does", () => {
    let held: Held[] = [note("ben")];
    const own = Array.from({ length: UNDO_MAX + 2 }, () => note("anna"));
    for (const one of own) held = holdOneMore(held, one, NOW);
    expect(held.filter((one) => one.by === "anna")).toEqual(own.slice(2));
    expect(held.filter((one) => one.by === "ben")).toHaveLength(1);
  });

  it("goes with the person who deleted it and with the person who wrote it", () => {
    const held = [note("anna"), note("anna", { author: "ben" }), note("ben"), note("cem")];
    expect(heldWithout(held, "ben")).toEqual([held[0], held[3]]);
  });
});

describe("„Rückgängig“", () => {
  it("is for whoever deleted it, while it is kept, and safe to arrive twice", () => {
    const held = [note("anna", { author: "ben" })];
    const noteId = id(held[0]!);
    expect(decideUndo(empty, held, noteId, "anna", NOW, OPEN)).toEqual({ kind: "changed", held: held[0] });
    // not even its writer, when somebody else deleted it
    expect(decideUndo(empty, held, noteId, "ben", NOW, OPEN)).toEqual({ kind: "refused", code: "NOT_FOUND" });
    expect(decideUndo(empty, held, noteId, "anna", NOW + UNDO_WINDOW_MS, OPEN)).toMatchObject({ kind: "refused" });
    expect(decideUndo({ ...empty, there: () => true }, [], noteId, "anna", NOW, OPEN)).toEqual({ kind: "unchanged" });
  });

  it("stands under the gates of deleting", () => {
    const held = [note("anna")];
    const noteId = id(held[0]!);
    const agenda = agendaOf("still-sammeln");
    const voting = agenda.steps
      .map((_, step) => stepContext(agenda, { step, reach: step }))
      .find((context) => !context.can.write)!;
    expect(decideUndo(empty, held, noteId, "anna", NOW, voting)).toEqual({ kind: "refused", code: "PHASE" });
    expect(decideUndo({ ...empty, notes: () => MAX_NOTES }, held, noteId, "anna", NOW, OPEN)).toEqual({
      kind: "refused",
      code: "LIMIT",
    });
    const group: Held = {
      kind: "group",
      by: "anna",
      until: NOW + 1,
      group: {
        id: generateHexId(),
        title: "",
        titleSource: "person",
        locked: true,
        x: 0,
        y: 0,
        w: 400,
        h: 400,
        ord: 1,
      },
    };
    expect(decideUndo(empty, [group], id(group), "anna", NOW, WRITING)).toEqual({ kind: "refused", code: "PHASE" });
    expect(decideUndo(empty, [group], id(group), "anna", NOW, OPEN)).toMatchObject({ kind: "changed" });
  });
});
