// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  agendaOf,
  applyServerEvent,
  autoAt,
  capabilities,
  CATALOGUE,
  checkAgenda,
  COORD_LIMIT,
  decideAgendaSet,
  decideAuto,
  decideRoundNext,
  decideSheetAuto,
  decideSheetWrite,
  decideStep,
  formSheets,
  initialWallState,
  keepsSteps,
  layoutSheets,
  levelFor,
  mayWrite,
  maySeeStored,
  methodTexts,
  nextAlarm,
  notesFor,
  parseClientCommand,
  passSheets,
  requestOf,
  resolveAgenda,
  revealedFor,
  roundsOf,
  seatLatecomer,
  sheetAt,
  sheetCounts,
  sheetGroupCount,
  sheetViewFor,
  sheetsShown,
  sheetSpot,
  sightOf,
  stepContext,
  stepReveals,
  wallMarkdown,
  writingFrom,
  type Clock,
  type ResolvedAgenda,
  type SheetNote,
  type SheetRound,
  type StoredNote,
} from "../src/index.js";

// „Brainwriting 6-3-5“ (PLAN.md 7.2, no. 37, domain/sheets.ts): groups of at most six, a sheet each, rounds in which
// everybody writes up to three ideas on the sheet in front of them and sees only that sheet's earlier rows, the sheets
// passed on within the group; people who leave and come late; the rounds moved on by the moderation and by the one
// alarm; the reveal, the export. The frames on the server: apps/worker/test/sheets.test.ts.

const person = (n: number) => n.toString(16).padStart(32, "0");
const people = (count: number) => Array.from({ length: count }, (_, n) => person(n + 1));
const AGENDA: ResolvedAgenda = agendaOf("brainwriting");
const ROUNDS = 1;
const NO_CLOCK: Clock = { rev: 0, endsAt: null, leftMs: null };
let made = 0;
/** An idea of `author` on sheet `n` in row `row`. */
const idea = (author: string, n: number, row: number, text = `idea ${n}.${row}.${made}`): SheetNote & StoredNote => {
  made += 1;
  return {
    id: made.toString(16).padStart(32, "e"),
    authorId: author,
    text,
    x: 0,
    y: 0,
    groupId: null,
    createdAt: 1000 + made,
    updatedAt: 1000 + made,
    step: ROUNDS,
    sheet: { n, row },
  };
};

describe("the method", () => {
  it("stands in the catalogue with its name in both languages, and runs: present, rounds, reveal, group, vote, result", () => {
    expect(CATALOGUE.brainwriting.purpose).toBe("collect");
    expect(methodTexts("de", "brainwriting").name).toBe("Brainwriting 6-3-5");
    expect(methodTexts("en", "brainwriting").name).toBe("Brainwriting 6-3-5");
    expect(AGENDA.steps.map((step) => step.key)).toEqual(["intro", "rounds", "reveal", "cluster", "vote", "discuss"]);
    expect(AGENDA.steps[1]).toMatchObject({ sheets: true, advance: "auto", visibility: "hidden", durationSec: 300 });
    expect(AGENDA.steps[4]?.vote?.kind).toBe("dots");
    expect(checkAgenda(AGENDA)).toEqual([]);
  });

  it("the rounds take no note of the surface; they have the clock and the sheets", () => {
    expect(capabilities(AGENDA.steps[1] as never)).toEqual({
      write: false,
      move: false,
      group: false,
      arrange: false,
      clock: true,
      ballot: false,
      turn: false,
      decide: false,
      sheet: true,
    });
    // the step before presents (nobody writes), the one after reveals and the next sorts with „Ordnen“
    expect(capabilities(AGENDA.steps[0] as never)).toMatchObject({ write: false, sheet: false });
    expect(capabilities(AGENDA.steps[3] as never)).toMatchObject({ group: true, arrange: true, sheet: false });
  });

  it("its ideas are hidden through the rounds and shown to everybody by the next step, which asks first", () => {
    expect(keepsSteps(AGENDA.steps)).toBe(true);
    expect(writingFrom(AGENDA.steps, 1)).toBe(1);
    expect(stepReveals(AGENDA, { reach: 1 }, 2)).toBe(true);
    const seen = sightOf(AGENDA, { reach: 1 });
    expect(levelFor(seen, { step: 1 })).toBe("hidden");
    expect(levelFor(sightOf(AGENDA, { reach: 2 }), { step: 1 })).toBe("all");
  });

  it("a step of writing rounds must be hidden writing that moves its rounds on by its time", () => {
    const steps = AGENDA.steps.map((step, at) => (at === 1 ? { ...step, visibility: "all" as const } : step));
    expect(checkAgenda({ steps })).toContainEqual({ kind: "sheetShape", step: 1 });
    const manual = AGENDA.steps.map((step, at) => (at === 1 ? { ...step, advance: "moderation" as const } : step));
    expect(checkAgenda({ steps: manual })).toContainEqual({ kind: "sheetShape", step: 1 });
  });

  it("the moderation's minutes for a round go into the step, 2 to 10; the agenda gives them back and compares them", () => {
    const agenda = resolveAgenda({ items: [{ methodId: "brainwriting", minutes: 3 }] });
    expect(agenda.steps[1]?.durationSec).toBe(180);
    expect(requestOf(agenda)).toEqual([{ methodId: "brainwriting", minutes: 3 }]);
    // the catalogue's five need not be named
    expect(requestOf(AGENDA)).toEqual([{ methodId: "brainwriting" }]);
    const flow = { reach: 0 };
    const admin = { role: "admin" };
    expect(decideAgendaSet(AGENDA, flow, [{ methodId: "brainwriting", minutes: 5 }], admin)).toEqual({
      kind: "unchanged",
    });
    // a method of the agenda not reached yet may change its minutes
    const two = resolveAgenda({ items: [{ methodId: "free" }, { methodId: "brainwriting" }] });
    const changed = decideAgendaSet(two, flow, [{ methodId: "free" }, { methodId: "brainwriting", minutes: 8 }], admin);
    expect(changed.kind === "changed" && changed.agenda.steps[2]?.durationSec).toBe(480);
    // the request refuses minutes past the bounds
    expect(
      parseClientCommand(
        JSON.stringify({
          type: "admin.agenda.set",
          opId: "1".repeat(32),
          items: [{ methodId: "brainwriting", minutes: 11 }],
        }),
      ),
    ).toBeNull();
  });
});

describe("groups and sheets", () => {
  it("splits the people present into groups of at most six, as even as possible; fewer than three are one group", () => {
    const sizes = (count: number) =>
      formSheets(1, people(count), 7)
        .groups.map((group) => group.length)
        .sort((a, b) => b - a);
    expect(sizes(1)).toEqual([1]);
    expect(sizes(2)).toEqual([2]);
    expect(sizes(3)).toEqual([3]);
    expect(sizes(6)).toEqual([6]);
    expect(sizes(7)).toEqual([4, 3]);
    expect(sizes(12)).toEqual([6, 6]);
    expect(sizes(13)).toEqual([5, 4, 4]);
    expect(sizes(30)).toEqual([6, 6, 6, 6, 6]);
    expect(sheetGroupCount(0)).toBe(0);
    for (const count of [3, 4, 5, 7, 8, 9, 10, 11, 13, 17, 25]) {
      const round = formSheets(1, people(count), count);
      // every group from three to six, and each person a sheet of their own in front of them
      expect(round.groups.every((group) => group.length >= 3 && group.length <= 6)).toBe(true);
      expect(round.sheets).toHaveLength(count);
      const fronts = people(count).map((one) => sheetAt(round, one)?.sheet);
      expect(new Set(fronts).size).toBe(count);
    }
    expect(formSheets(1, [], 1)).toMatchObject({ groups: [], sheets: [] });
  });

  it("in a full group of six every sheet comes to everybody once, in six rounds", () => {
    let round = formSheets(1, people(6), 3);
    expect(roundsOf(round)).toBe(6);
    const seen = new Map(people(6).map((one) => [one, new Set<number>()]));
    for (let r = 0; r < 6; r += 1) {
      expect(round.round).toBe(r);
      for (const one of people(6)) seen.get(one)?.add(sheetAt(round, one)?.sheet ?? -1);
      round = passSheets(round);
    }
    for (const sheets of seen.values()) expect([...sheets].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("a sheet passes to the next seat of its group, the last seat's to the first", () => {
    const round = formSheets(1, people(4), 9);
    const [first, second] = round.groups[0] as string[];
    const before = sheetAt(round, first as string)?.sheet;
    expect(sheetAt(passSheets(round), second as string)?.sheet).toBe(before);
  });
});

describe("what a person sees", () => {
  const round0 = formSheets(ROUNDS, people(6), 11);
  const seat = (round: SheetRound, one: string) => (sheetAt(round, one)?.sheet ?? -1) + 1;

  it("in round 1 a blank sheet, and their own ideas of the round; nothing of any other sheet, nor any name", () => {
    const [anna, ben] = round0.groups[0] as [string, string];
    const notes = [idea(anna, seat(round0, anna), 1, "Anna's idea"), idea(ben, seat(round0, ben), 1, "Ben's idea")];
    const view = sheetViewFor(round0, notes, anna);
    expect(view).toMatchObject({ round: 0, rounds: 6, written: 2, writers: 6, groups: 1, rest: false });
    expect(view.sheet?.rows).toEqual([]);
    expect(view.sheet?.mine.map((one) => one.text)).toEqual(["Anna's idea"]);
    expect(JSON.stringify(view)).not.toContain("Ben");
    expect(JSON.stringify(view)).not.toContain(ben);
  });

  it("in a later round the earlier rows of the sheet in front of them, texts alone, and nothing of the sheet they had", () => {
    const [anna, ben] = round0.groups[0] as [string, string];
    const annaFirst = idea(anna, seat(round0, anna), 1, "Anna wrote first");
    const benFirst = idea(ben, seat(round0, ben), 1, "Ben wrote first");
    const round1 = passSheets(round0);
    // Ben now holds the sheet Anna wrote on
    expect(seat(round1, ben)).toBe(seat(round0, anna));
    const view = sheetViewFor(round1, [annaFirst, benFirst], ben);
    expect(view.sheet?.rows).toEqual([{ row: 1, ideas: ["Anna wrote first"] }]);
    expect(view.sheet?.mine).toEqual([]);
    expect(JSON.stringify(view)).not.toContain("Ben wrote first");
    expect(JSON.stringify(view)).not.toContain(anna);
    // the counts of the new round start at nothing
    expect(view).toMatchObject({ round: 1, written: 0, writers: 6 });
  });

  it("nobody gets an idea as a note while the rounds last, its writer neither; the next step shows each to everybody", () => {
    const [anna] = round0.groups[0] as [string];
    const notes = [idea(anna, seat(round0, anna), 1, "Mine")];
    const during = sightOf(AGENDA, { reach: 1 });
    expect(maySeeStored(notes[0] as StoredNote, during, anna)).toBe(false);
    expect(notesFor(notes, during, anna)).toEqual({ notes: [], hidden: 1 });
    const after = sightOf(AGENDA, { reach: 2 });
    const revealed = revealedFor(notes, anna, { level: during }, { level: after });
    expect(revealed).toEqual([expect.objectContaining({ text: "Mine", mine: true, sheet: { n: 1, row: 1 } })]);
    expect(revealedFor(notes, person(99), { level: during }, { level: after })[0]?.mine).toBe(false);
  });
});

describe("people who come and go", () => {
  it("somebody who leaves keeps their seat: the sheet in front of it is skipped and passes on, none is lost", () => {
    const round0 = formSheets(ROUNDS, people(4), 5);
    const group = round0.groups[0] as string[];
    const gone = group[1] as string;
    const others = group.filter((one) => one !== gone);
    const notes = others.map((one) => idea(one, (sheetAt(round0, one)?.sheet ?? 0) + 1, 1));
    // the seat that wrote nothing counts as a seat that writes: the moderation sees one missing
    expect(sheetCounts(round0, notes)).toEqual({ written: 3, writers: 4 });
    const round1 = passSheets(round0);
    // the gone person's blank sheet lies in front of the next seat now
    const next = group[2] as string;
    expect(sheetAt(round1, next)?.sheet).toBe(sheetAt(round0, gone)?.sheet);
    expect(sheetViewFor(round1, notes, next).sheet?.rows).toEqual([]);
    expect(round1.sheets).toHaveLength(4);
  });

  it("somebody who comes late sits down in the smallest group with a blank sheet, and the sheets pass through their seat", () => {
    const round0 = passSheets(formSheets(ROUNDS, people(7), 2));
    const late = person(50);
    const seated = seatLatecomer(round0, late) as SheetRound;
    const group = seated.groups.findIndex((one) => one.includes(late));
    // the group of three, now four, the latecomer at its end
    expect(round0.groups[group]).toHaveLength(3);
    expect(seated.groups[group]).toHaveLength(4);
    expect(seated.groups[group]?.at(-1)).toBe(late);
    const own = sheetAt(seated, late);
    expect(own?.sheet).toBe(7);
    expect(sheetViewFor(seated, [], late)).toMatchObject({ sheet: { n: 8, rows: [], mine: [] }, rest: false });
    // seated once
    expect(seatLatecomer(seated, late)).toBeNull();
    // next round: the sheet of the seat before the latecomer comes to them, theirs goes to the first seat
    const before = seated.groups[group]?.[2] as string;
    const first = seated.groups[group]?.[0] as string;
    const next = passSheets(seated);
    expect(sheetAt(next, late)?.sheet).toBe(sheetAt(seated, before)?.sheet);
    expect(sheetAt(next, first)?.sheet).toBe(7);
  });

  it("a latecomer starts a new group where every group has six, or where there is none; a larger group means more rounds", () => {
    const full = formSheets(ROUNDS, people(6), 1);
    const seated = seatLatecomer(full, person(70)) as SheetRound;
    expect(seated.groups.map((group) => group.length)).toEqual([6, 1]);
    const empty = seatLatecomer(formSheets(ROUNDS, [], 1), person(71)) as SheetRound;
    expect(empty.groups).toEqual([[person(71)]]);
    expect(roundsOf(empty)).toBe(1);
    const small = formSheets(ROUNDS, people(3), 1);
    expect(roundsOf(small)).toBe(3);
    expect(roundsOf(seatLatecomer(small, person(72)) as SheetRound)).toBe(4);
  });

  it("a sheet that comes back to somebody who wrote on it: they rest in that round", () => {
    // seven people: a group of four and a group of three; the wall has four rounds
    let round = formSheets(ROUNDS, people(7), 4);
    expect(roundsOf(round)).toBe(4);
    const three = round.groups.find((group) => group.length === 3) as string[];
    const notes: Array<SheetNote & StoredNote> = [];
    for (let r = 0; r < 3; r += 1) {
      for (const one of three) notes.push(idea(one, (sheetAt(round, one)?.sheet ?? 0) + 1, r + 1));
      round = passSheets(round);
    }
    const one = three[0] as string;
    expect(round.round).toBe(3);
    expect(mayWrite(notes, (sheetAt(round, one)?.sheet ?? 0) + 1, one, 3)).toBe(false);
    expect(sheetViewFor(round, notes, one)).toMatchObject({ sheet: null, rest: true });
    expect(sheetViewFor(round, notes, person(99))).toMatchObject({ sheet: null, rest: false, group: null });
  });
});

describe("writing ideas", () => {
  const flowAt = (round: SheetRound) => ({ step: ROUNDS, sheets: [round] });
  const never = () => false;
  const limit = { count: 0, max: 500 };

  it("up to three ideas on the sheet in front of you, in the row of the round; sent again, nothing changes", () => {
    const round = formSheets(ROUNDS, people(3), 6);
    const anna = round.groups[0]?.[0] as string;
    const ideas = [
      { noteId: "a".repeat(32), text: "One" },
      { noteId: "b".repeat(32), text: "Two" },
    ];
    const decision = decideSheetWrite(
      flowAt(round),
      AGENDA.steps,
      { step: 1, round: 0, ideas },
      anna,
      [],
      never,
      limit,
    );
    expect(decision).toEqual({
      kind: "changed",
      place: { n: (sheetAt(round, anna)?.sheet ?? 0) + 1, row: 1 },
      create: ideas,
      update: [],
      remove: [],
    });
    const stored = ideas.map((one, at) => ({
      ...idea(anna, (sheetAt(round, anna)?.sheet ?? 0) + 1, 1, one.text),
      id: one.noteId,
      createdAt: at,
    }));
    expect(
      decideSheetWrite(flowAt(round), AGENDA.steps, { step: 1, round: 0, ideas }, anna, stored, never, limit),
    ).toEqual({ kind: "unchanged" });
    // changed, taken away and new, all in one
    const next = [
      { noteId: "a".repeat(32), text: "One, better" },
      { noteId: "c".repeat(32), text: "Three" },
    ];
    expect(
      decideSheetWrite(flowAt(round), AGENDA.steps, { step: 1, round: 0, ideas: next }, anna, stored, never, limit),
    ).toMatchObject({
      kind: "changed",
      create: [{ noteId: "c".repeat(32), text: "Three" }],
      update: [{ noteId: "a".repeat(32), text: "One, better" }],
      remove: ["b".repeat(32)],
    });
  });

  it("refuses another round or step, a step without sheets, a person without a sheet, a taken id and a full wall", () => {
    const round = formSheets(ROUNDS, people(3), 6);
    const anna = round.groups[0]?.[0] as string;
    const ideas = [{ noteId: "a".repeat(32), text: "One" }];
    const write = (over: Partial<{ step: number; round: number }>, who = anna, exists = never, room = limit) =>
      decideSheetWrite(flowAt(round), AGENDA.steps, { step: 1, round: 0, ideas, ...over }, who, [], exists, room);
    expect(write({ round: 1 })).toEqual({ kind: "refused", code: "STALE" });
    expect(write({ step: 2 })).toEqual({ kind: "refused", code: "STALE" });
    expect(write({}, person(99))).toEqual({ kind: "refused", code: "PHASE" });
    expect(write({}, anna, () => true)).toEqual({ kind: "refused", code: "CONFLICT" });
    expect(write({}, anna, never, { count: 500, max: 500 })).toEqual({ kind: "refused", code: "LIMIT" });
    expect(
      decideSheetWrite(
        { step: 3, sheets: [round] },
        AGENDA.steps,
        { step: 3, round: 0, ideas },
        anna,
        [],
        never,
        limit,
      ),
    ).toEqual({ kind: "refused", code: "PHASE" });
  });

  it("the frame takes three ideas at most, each a note's text, each id once", () => {
    const frame = (ideas: unknown[]) =>
      parseClientCommand(JSON.stringify({ type: "sheet.write", opId: "1".repeat(32), step: 1, round: 0, ideas }));
    const one = (letter: string) => ({ noteId: letter.repeat(32), text: "An idea" });
    expect(frame([one("a"), one("b"), one("c")])).not.toBeNull();
    expect(frame([])).not.toBeNull();
    expect(frame([one("a"), one("b"), one("c"), one("d")])).toBeNull();
    expect(frame([one("a"), one("a")])).toBeNull();
    expect(frame([{ noteId: "a".repeat(32), text: "   " }])).toBeNull();
    expect(frame([{ noteId: "a".repeat(32), text: "x".repeat(301) }])).toBeNull();
  });
});

describe("rounds that move on", () => {
  const entered = () => {
    const decision = decideStep(
      { v: 2, step: 0, reach: 0, clock: NO_CLOCK, seq: 0 },
      AGENDA,
      { from: 0, to: 1 },
      { role: "admin" },
      10_000,
    );
    if (decision.kind !== "changed") throw new Error("no move");
    return decision;
  };

  it("entering the rounds forms the sheets and starts the round's clock", () => {
    const decision = entered();
    expect(decision.sheets).toBe(true);
    expect(decision.flow.clock).toEqual({ rev: 1, endsAt: 10_000 + 300_000, leftMs: null });
  });

  it("the moderation's „Nächste Runde“: the sheets pass on and the clock starts again; sent twice, once", () => {
    const round = formSheets(ROUNDS, people(4), 1);
    const clock = { rev: 1, endsAt: 50_000, leftMs: null };
    const flow = { step: ROUNDS, clock, sheets: [round] };
    const admin = { role: "admin" as const };
    const next = decideRoundNext(flow, AGENDA.steps, { step: 1, round: 0 }, admin, 20_000);
    expect(next).toEqual({
      kind: "changed",
      round: passSheets(round),
      clock: { rev: 2, endsAt: 20_000 + 300_000, leftMs: null },
    });
    const moved = { ...flow, sheets: [passSheets(round)] };
    expect(decideRoundNext(moved, AGENDA.steps, { step: 1, round: 0 }, admin, 21_000)).toEqual({ kind: "unchanged" });
    expect(decideRoundNext(flow, AGENDA.steps, { step: 1, round: 1 }, admin, 21_000)).toEqual({
      kind: "refused",
      code: "STALE",
    });
    expect(decideRoundNext(flow, AGENDA.steps, { step: 1, round: 0 }, { role: "member" }, 21_000)).toEqual({
      kind: "refused",
      code: "NOT_ADMIN",
    });
    // the last round: the next is the next step
    let last = round;
    for (let r = 0; r < 3; r += 1) last = passSheets(last);
    expect(decideRoundNext({ ...flow, sheets: [last] }, AGENDA.steps, { step: 1, round: 3 }, admin, 0)).toEqual({
      kind: "refused",
      code: "PHASE",
    });
  });

  it("the alarm moves the round on when its time is up, not before, not paused, not switched off, never the last", () => {
    const round = formSheets(ROUNDS, people(3), 1);
    const flow = {
      v: 2 as const,
      step: ROUNDS,
      reach: ROUNDS,
      seq: 0,
      clock: { rev: 1, endsAt: 50_000, leftMs: null },
      sheets: [round],
    };
    expect(autoAt(AGENDA, flow)).toBe(50_000);
    expect(nextAlarm(99_000_000, AGENDA, flow)).toBe(50_000);
    expect(decideSheetAuto(flow, AGENDA.steps, 49_999)).toBeNull();
    expect(decideSheetAuto(flow, AGENDA.steps, 50_000)).toMatchObject({ kind: "changed", round: { round: 1 } });
    // the step itself never moves on by the alarm
    expect(decideAuto(flow, AGENDA, 60_000)).toBeNull();
    expect(
      decideSheetAuto({ ...flow, clock: { rev: 2, endsAt: null, leftMs: 3000 } }, AGENDA.steps, 60_000),
    ).toBeNull();
    expect(decideSheetAuto({ ...flow, manual: [ROUNDS] }, AGENDA.steps, 60_000)).toBeNull();
    const last = { ...flow, sheets: [passSheets(passSheets(round))] };
    expect(decideSheetAuto(last, AGENDA.steps, 60_000)).toBeNull();
    expect(autoAt(AGENDA, last)).toBeNull();
    expect(nextAlarm(99_000_000, AGENDA, last)).toBe(99_000_000);
  });
});

describe("after the rounds", () => {
  it("the ideas stand side by side, a column a sheet, row by row in the order they were written", () => {
    const a = person(1);
    const notes = [idea(a, 2, 1, "second sheet"), idea(a, 1, 2, "first sheet, row 2"), idea(a, 1, 1, "first sheet")];
    const moves = layoutSheets(notes, 400);
    const at = new Map(moves.map((move) => [move.noteId, move]));
    const [s2, s1r2, s1] = notes.map((note) => at.get(note.id));
    expect(s1?.x).toBe(0);
    expect(s2?.x).toBeGreaterThan(0);
    expect(s1?.y).toBe(400);
    expect(s2?.y).toBe(400);
    expect(s1r2?.y).toBeGreaterThan(400);
    expect(moves.map((move) => move.noteId)).toEqual([notes[2]?.id, notes[1]?.id, notes[0]?.id]);
  });

  it("the export lists the sheets with their rows in order, without names, then the result of the vote", () => {
    const anna = person(1);
    const ben = person(2);
    const notes = [idea(anna, 1, 1, "Anna, sheet 1"), idea(ben, 2, 1, "Ben, sheet 2"), idea(ben, 1, 2, "Ben, sheet 1")];
    const file = wallMarkdown({
      question: "Was bauen wir?",
      methodId: "brainwriting",
      sight: sightOf(AGENDA, { reach: 4 }),
      steps: AGENDA.steps,
      notes,
      groups: [],
      results: [
        {
          step: 4,
          kind: "dots",
          limit: 2,
          voters: 2,
          rows: [{ id: notes[0]?.id as string, kind: "note", label: "Anna, sheet 1", points: 3, rank: 1, by: 2 }],
        },
      ],
      viewer: anna,
      at: Date.UTC(2026, 10, 28),
      language: "de",
    });
    expect(file).toContain(
      "## Blätter\n\n### Blatt 1\n\n- Runde 1\n  - Anna, sheet 1\n- Runde 2\n  - Ben, sheet 1\n\n### Blatt 2\n\n- Runde 1\n  - Ben, sheet 2\n",
    );
    expect(file.indexOf("## Blätter")).toBeLessThan(file.indexOf("## Ergebnis der Wahl"));
    expect(file).not.toContain(anna);
    expect(file).not.toContain("## Schreibrunden");
    // during the rounds: hidden, and a line says how many
    const during = wallMarkdown({
      question: "Was bauen wir?",
      methodId: "brainwriting",
      sight: sightOf(AGENDA, { reach: 1 }),
      steps: AGENDA.steps,
      notes,
      groups: [],
      viewer: anna,
      at: Date.UTC(2026, 10, 28),
      language: "en",
    });
    expect(during).not.toContain("Anna, sheet 1");
    expect(during).toContain("3 notes are still hidden and left out here.");
  });

  it("a browser follows its sheet, the counts, and leaves the sheet behind with the step", () => {
    const view = sheetViewFor(formSheets(ROUNDS, people(3), 1), [], person(1));
    let state = applyServerEvent(
      { ...initialWallState, seq: 4 },
      { type: "sheet.changed", seq: 5, sheet: view, hidden: 0, clock: { rev: 3, endsAt: 9, leftMs: null } },
    );
    expect(state).toMatchObject({ sheet: view, clock: { rev: 3 }, seq: 5, gap: false });
    state = applyServerEvent(state, {
      type: "sheet.count",
      seq: 6,
      step: view.step,
      round: view.round,
      rounds: 4,
      written: 2,
      writers: 4,
      hidden: 5,
    });
    expect(state.sheet).toMatchObject({ written: 2, writers: 4, rounds: 4 });
    expect(state.hidden).toBe(5);
    state = applyServerEvent(state, { type: "step.changed", seq: 7, step: 2, reach: 2 });
    expect(state.sheet).toBeNull();
    expect(stepContext(AGENDA, { step: 1, reach: 1 }).can.sheet).toBe(true);
  });

  it("200 sheets stand in bands of columns, every place within the surface's coordinates", () => {
    const writer = person(1);
    const notes = Array.from({ length: 200 }, (_, at) => [idea(writer, at + 1, 1), idea(writer, at + 1, 2)]).flat();
    const moves = layoutSheets(notes, 1000);
    expect(moves).toHaveLength(400);
    for (const move of moves) {
      expect(Math.abs(move.x)).toBeLessThanOrEqual(COORD_LIMIT);
      expect(Math.abs(move.y)).toBeLessThanOrEqual(COORD_LIMIT);
    }
    for (const note of notes) {
      const spot = sheetSpot(note.sheet as { n: number; row: number }, 0);
      expect(Math.abs(spot.x)).toBeLessThanOrEqual(COORD_LIMIT);
    }
    // sheet 25 begins the second band: in the first column, below the first band
    const at = new Map(moves.map((move) => [move.noteId, move]));
    const first = at.get(notes[0]?.id as string);
    const second = at.get(notes[1]?.id as string);
    const band = at.get(notes[48]?.id as string);
    expect(band?.x).toBe(first?.x);
    expect(band?.y).toBeGreaterThan(second?.y ?? 0);
  });
});

describe("back in the rounds after their ideas were shown", () => {
  it("the rounds are over: nothing is written, passed on or moved by the alarm, and the browser shows no sheet", () => {
    const round = formSheets(ROUNDS, people(3), 1);
    const back = {
      v: 2 as const,
      step: ROUNDS,
      reach: ROUNDS + 1,
      seq: 0,
      clock: { rev: 1, endsAt: 50_000, leftMs: null },
      sheets: [round],
    };
    expect(sheetsShown(AGENDA, { step: ROUNDS, reach: ROUNDS })).toBe(false);
    expect(sheetsShown(AGENDA, back)).toBe(true);
    expect(sheetsShown(AGENDA, { step: ROUNDS + 1, reach: ROUNDS + 1 })).toBe(false);
    const shown = sheetsShown(AGENDA, back);
    const ideas = [{ noteId: "f".repeat(32), text: "Too late" }];
    const limit = { count: 0, max: 500 };
    const never = () => false;
    expect(
      decideSheetWrite(back, AGENDA.steps, { step: 1, round: 0, ideas }, person(1), [], never, limit, shown),
    ).toEqual({ kind: "refused", code: "PHASE" });
    expect(decideRoundNext(back, AGENDA.steps, { step: 1, round: 0 }, { role: "admin" }, 0, shown)).toEqual({
      kind: "refused",
      code: "PHASE",
    });
    expect(decideSheetAuto(back, AGENDA.steps, 60_000, shown)).toBeNull();
    expect(autoAt(AGENDA, back)).toBeNull();
    expect(stepContext(AGENDA, back).can.sheet).toBe(false);
  });
});
