// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Clock, Note, RejectCode, SheetView } from "../protocol.js";
import type { Step } from "./method.js";
import { estimateNoteHeight, NOTE_WIDTH } from "./note-size.js";
import { formTeams } from "./teams.js";

// „Brainwriting 6-3-5“ (PLAN.md 7.2, no. 37; PLAN-METHODEN.md, „Brainwriting 6-3-5“): sheets passed on in rounds. A
// step with `sheets` (domain/method.ts) does it.
//
// When the wall enters the step for the first time, the people present are split into groups of at most six, at
// random, the sizes as even as possible (`formTeams` of stage M4 with the count of groups said here: seven people
// make a four and a three, thirteen a five and two fours; fewer than three are one group all the same). Every person
// has a seat in their group and a sheet in front of them. A round: everybody writes up to three ideas on the sheet in
// front of them, reading the earlier rows of that sheet (the ideas of the people who had it before, without names)
// and nothing of any other sheet. Then the sheets pass on, each to the next seat of its group. A wall has as many
// rounds as its largest group has seats, so in a full group of six every sheet comes to everybody once: six rounds
// of three ideas, eighteen on a sheet.
//
// What the wall stores of it is part of its flow (`Flow.sheets`, one row, written with the step move, with every
// round and with a latecomer's seat): the groups with their seats and where each sheet lies now. Ids of participants:
// it never leaves the worker. A browser learns its own sheet and the counts (`SheetView`, protocol.ts).
//
// The rules about people coming and going, decided here and held by test/sheets.test.ts:
//
//  - **Somebody leaves:** their seat stays. The sheet in front of an empty seat is not written on in that round
//    (the writer is skipped), and passes on with the others: no sheet is lost, and the seat's own sheet goes round
//    like every other. Coming back, they take up their seat again.
//  - **Somebody comes late** (joins while the wall is in the step, or was not present when the groups were formed):
//    they are seated at once, at the end of the group with the fewest seats that has fewer than six (the first of
//    them; a new group where every group is full or there is none), and a new blank sheet lies in front of them,
//    on which they write from the current round on. From the next round on the sheets of that group pass through
//    their seat as through every other. A group that grows past the largest one makes the wall's rounds one more.
//  - **A sheet comes back** to somebody who wrote on it before (their group is smaller than the wall's largest, or a
//    latecomer made a group larger): they rest in that round. Nobody writes twice on one sheet.
//
// The rounds move on by themselves when the round's time is up, through the object's one alarm (`decideSheetAuto`),
// and by the moderation's „Nächste Runde“ (`admin.round.next`, `decideRoundNext`); the last round waits for the
// moderation's „Weiter“ into the next step, which shows every idea to everybody (domain/agenda.ts, `noteLevel`).

/** The largest group: six people, the six of 6-3-5. */
export const SHEET_GROUP_MAX = 6;
/** How many ideas a person writes on a sheet in one round: the three of 6-3-5. */
export const SHEET_IDEAS = 3;
/** The time of one round the moderation may set when it makes the wall or changes its agenda, in minutes, and the
 *  time the method's catalogue entry has: the five of 6-3-5. */
export const SHEET_MINUTES_MIN = 2;
export const SHEET_MINUTES_MAX = 10;
export const SHEET_MINUTES_DEFAULT = 5;
/** The most rounds a wall can have: a group never has more than six seats. */
export const SHEET_ROUNDS_MAX = SHEET_GROUP_MAX;

/** Where the sheets of a step stand, as the wall's flow holds it from the moment the wall entered the step. Never
 *  sent. */
export interface SheetRound {
  /** The step of writing rounds. */
  step: number;
  /** The round the wall is in, from 0. */
  round: number;
  /** The seed of the forming (32 bits, from `crypto.getRandomValues`), stored so a forming can be told again. */
  seed: number;
  /** The groups, each its participants in the order of their seats. A group's number is its place, from 1. */
  groups: string[][];
  /** Every sheet, by its number less one: its group and the seat of that group it lies in front of now. */
  sheets: Array<{ group: number; at: number }>;
}

/** Where an idea stands: on which sheet (its number, from 1) and in which row (the round it was written in, from 1). */
export interface SheetPlace {
  n: number;
  row: number;
}

/** A note as these rules read it: who wrote it, and where on a sheet it stands (left out: on none). */
export interface SheetNote {
  id: string;
  authorId: string;
  text: string;
  createdAt: number;
  sheet?: SheetPlace | undefined;
}

/** How many groups `people` people make: as few as hold them at six at most. */
export function sheetGroupCount(people: number): number {
  return people <= 0 ? 0 : Math.ceil(people / SHEET_GROUP_MAX);
}

/** The groups and sheets when the wall enters step `step` with these people present, at random by `seed`: one sheet
 *  for every person, in front of them; the sheets numbered group by group, seat by seat. Nobody present, no group:
 *  everybody who comes is seated as a latecomer. */
export function formSheets(step: number, present: readonly string[], seed: number): SheetRound {
  const people = [...new Set(present)];
  const groups = people.length === 0 ? [] : formTeams(people, SHEET_GROUP_MAX, seed, sheetGroupCount(people.length));
  return {
    step,
    round: 0,
    seed,
    groups,
    sheets: groups.flatMap((group, at) => group.map((_, seat) => ({ group: at, at: seat }))),
  };
}

/** How many rounds the wall has: as many as its largest group has seats (at least one). */
export function roundsOf(round: Pick<SheetRound, "groups">): number {
  return Math.max(1, ...round.groups.map((group) => group.length));
}

/** The sheet in front of a person now: its index (its number less one), their group and their seat; or null: they
 *  have no seat. */
export function sheetAt(
  round: Pick<SheetRound, "groups" | "sheets">,
  person: string,
): { sheet: number; group: number; seat: number } | null {
  for (const [group, members] of round.groups.entries()) {
    const seat = members.indexOf(person);
    if (seat < 0) continue;
    const sheet = round.sheets.findIndex((one) => one.group === group && one.at === seat);
    return sheet < 0 ? null : { sheet, group, seat };
  }
  return null;
}

/** Whether `person` may write on sheet `n` (its number) in round `round`: they have written no row on it in an
 *  earlier round. Nobody writes twice on one sheet. */
export function mayWrite(notes: readonly SheetNote[], n: number, person: string, round: number): boolean {
  return !notes.some((note) => note.sheet?.n === n && note.authorId === person && note.sheet.row < round + 1);
}

/** The sheets one round on: each to the next seat of its group, the last seat's to the first. */
export function passSheets(round: SheetRound): SheetRound {
  return {
    ...round,
    round: round.round + 1,
    sheets: round.sheets.map(({ group, at }) => ({
      group,
      at: (at + 1) % Math.max(1, round.groups[group]?.length ?? 1),
    })),
  };
}

/** Somebody who has no seat comes (late, or was not present at the forming): they sit down at the end of the group
 *  with the fewest seats that has fewer than six (the first of those), or in a new group where there is none, and a
 *  new blank sheet lies in front of them. null: they have a seat already. */
export function seatLatecomer(round: SheetRound, person: string): SheetRound | null {
  if (round.groups.some((group) => group.includes(person))) return null;
  let smallest = -1;
  round.groups.forEach((group, at) => {
    if (group.length >= SHEET_GROUP_MAX) return;
    if (smallest < 0 || group.length < (round.groups[smallest]?.length ?? 0)) smallest = at;
  });
  const group = smallest < 0 ? round.groups.length : smallest;
  const seat = round.groups[group]?.length ?? 0;
  const groups =
    smallest < 0
      ? [...round.groups.map((members) => [...members]), [person]]
      : round.groups.map((members, at) => (at === group ? [...members, person] : [...members]));
  return { ...round, groups, sheets: [...round.sheets, { group, at: seat }] };
}

/** The ideas of a step's sheets: the notes that stand on a sheet. */
function onSheets(notes: readonly SheetNote[]): Array<SheetNote & { sheet: SheetPlace }> {
  return notes.filter((note): note is SheetNote & { sheet: SheetPlace } => note.sheet !== undefined);
}

/** How many seats write in this round (a sheet in front of them on which they have not written before), present or
 *  not, and how many of them have written at least one idea in it. */
export function sheetCounts(round: SheetRound, notes: readonly SheetNote[]): { written: number; writers: number } {
  const ideas = onSheets(notes);
  let writers = 0;
  let written = 0;
  round.groups.forEach((members) => {
    for (const person of members) {
      const at = sheetAt(round, person);
      if (at === null || !mayWrite(ideas, at.sheet + 1, person, round.round)) continue;
      writers += 1;
      if (ideas.some((note) => note.sheet.n === at.sheet + 1 && note.sheet.row === round.round + 1)) written += 1;
    }
  });
  return { written, writers };
}

/** What one person is told of the sheets (`SheetView`, protocol.ts): the round, the counts, and the sheet in front of
 *  them with its earlier rows (the texts alone, in the order they were written: no name, no id but the person's own)
 *  and the ideas they wrote on it in this round. Nothing of any other sheet. The moderation is told the same: the
 *  counts are its view of the progress. */
export function sheetViewFor(round: SheetRound, notes: readonly SheetNote[], viewer: string): SheetView {
  const ideas = onSheets(notes).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  const at = sheetAt(round, viewer);
  const counts = sheetCounts(round, ideas);
  const base = {
    step: round.step,
    round: round.round,
    rounds: roundsOf(round),
    ...counts,
    group: at?.group ?? null,
    groups: round.groups.length,
  };
  if (at === null) return { ...base, sheet: null, rest: false };
  const n = at.sheet + 1;
  if (!mayWrite(ideas, n, viewer, round.round)) return { ...base, sheet: null, rest: true };
  const rows = new Map<number, string[]>();
  for (const note of ideas) {
    if (note.sheet.n !== n || note.sheet.row >= round.round + 1) continue;
    rows.set(note.sheet.row, [...(rows.get(note.sheet.row) ?? []), note.text]);
  }
  return {
    ...base,
    sheet: {
      n,
      rows: [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([row, texts]) => ({ row, ideas: texts })),
      mine: ideas
        .filter((note) => note.sheet.n === n && note.sheet.row === round.round + 1 && note.authorId === viewer)
        .map((note) => ({ id: note.id, text: note.text })),
    },
    rest: false,
  };
}

/** The round of a step, from a flow's rounds, or null: the wall has not entered it. */
export function sheetRoundOf(rounds: readonly SheetRound[] | undefined, step: number): SheetRound | null {
  return rounds?.find((round) => round.step === step) ?? null;
}

/** The rounds of a flow with one of them as it stands now. */
export function withSheetRound(rounds: readonly SheetRound[] | undefined, round: SheetRound): SheetRound[] {
  return [...(rounds ?? []).filter((known) => known.step !== round.step), round];
}

/** The clock of a round that begins at `now`: the step's time, running; a step without a time stops the clock. */
export function roundClock(clock: Clock, durationSec: number | null, now: number): Clock {
  // a step without a time: the clock stops, as a step move stops it (domain/clock.ts, `stoppedClock`)
  if (durationSec === null) return { rev: clock.rev, endsAt: null, leftMs: null };
  return { rev: clock.rev + 1, endsAt: now + durationSec * 1000, leftMs: null };
}

export type RoundDecision =
  | { kind: "refused"; code: RejectCode }
  /** The round moved on already: the command sent a second time. */
  | { kind: "unchanged" }
  /** The sheets one round on, and the round's clock. */
  | { kind: "changed"; round: SheetRound; clock: Clock };

interface FlowOfSheets {
  step: number;
  clock: Clock;
  manual?: readonly number[] | undefined;
  sheets?: readonly SheetRound[] | undefined;
}

/** What the moderation's „Nächste Runde“ (`admin.round.next`) makes of the sheets: the moderation's alone
 *  (`NOT_ADMIN`), in the step the wall is in (`STALE` for one it has left), in a step of writing rounds the wall has
 *  entered (`PHASE`), not in the last round (`PHASE`: the next is the next step, `admin.step.go`). `round` is the round
 *  the browser knew: sent a second time, the wall is a round further, and nothing changes; made for a round the wall
 *  has not reached, `STALE`. The new round's clock starts with the step's time at `now`. `shown`: the step's ideas
 *  are shown to everybody already (the wall went back into the rounds after the step that reveals them,
 *  domain/flow.ts, `sheetsShown`): the rounds are over, `PHASE`. */
export function decideRoundNext(
  flow: FlowOfSheets,
  steps: ReadonlyArray<Pick<Step, "durationSec"> & Partial<Pick<Step, "sheets">>>,
  command: { step: number; round: number },
  by: { role: "admin" | "member" },
  now: number,
  shown = false,
): RoundDecision {
  if (by.role !== "admin") return { kind: "refused", code: "NOT_ADMIN" };
  if (command.step !== flow.step) return { kind: "refused", code: "STALE" };
  const step = steps[flow.step];
  const round = sheetRoundOf(flow.sheets, flow.step);
  if (step?.sheets !== true || round === null || shown) return { kind: "refused", code: "PHASE" };
  if (command.round < round.round) return { kind: "unchanged" };
  if (command.round > round.round) return { kind: "refused", code: "STALE" };
  if (round.round + 1 >= roundsOf(round)) return { kind: "refused", code: "PHASE" };
  return { kind: "changed", round: passSheets(round), clock: roundClock(flow.clock, step.durationSec, now) };
}

/** When the round of the step the wall is in moves on by itself, or null: the step is no step of writing rounds, the
 *  wall is in its last round (that one waits for „Weiter“), the clock does not run, the moderation switched the
 *  step's moving on off, or the step's ideas are shown to everybody already (`shown`, as in `decideRoundNext`). */
export function sheetAutoAt(
  flow: FlowOfSheets,
  steps: ReadonlyArray<Partial<Pick<Step, "sheets" | "advance">>>,
  shown = false,
): number | null {
  const step = steps[flow.step];
  const round = sheetRoundOf(flow.sheets, flow.step);
  if (step?.sheets !== true || step.advance !== "auto" || round === null || shown) return null;
  if (round.round + 1 >= roundsOf(round) || (flow.manual ?? []).includes(flow.step)) return null;
  if (flow.clock.leftMs !== null || flow.clock.endsAt === null) return null;
  return flow.clock.endsAt;
}

/** What the alarm makes of the sheets at `now`: the next round, as if the moderation had pressed „Nächste Runde“, or
 *  null: nothing is due. An alarm that rings late or twice finds the new round's time running, and does nothing. */
export function decideSheetAuto(
  flow: FlowOfSheets,
  steps: ReadonlyArray<Pick<Step, "durationSec"> & Partial<Pick<Step, "sheets" | "advance">>>,
  now: number,
  shown = false,
): Extract<RoundDecision, { kind: "changed" }> | null {
  const at = sheetAutoAt(flow, steps, shown);
  if (at === null || now < at) return null;
  const round = sheetRoundOf(flow.sheets, flow.step) as SheetRound;
  return {
    kind: "changed",
    round: passSheets(round),
    clock: roundClock(flow.clock, steps[flow.step]?.durationSec ?? null, now),
  };
}

export type SheetWriteDecision =
  | { kind: "refused"; code: RejectCode }
  /** The person's ideas of the round stand so already: the command sent a second time. */
  | { kind: "unchanged" }
  /** Where the ideas go (the sheet in front of the person and the row of the round), and what changes: new ideas in
   *  the order of the fields, changed texts, ideas taken away. */
  | {
      kind: "changed";
      place: SheetPlace;
      create: Array<{ noteId: string; text: string }>;
      update: Array<{ noteId: string; text: string }>;
      remove: string[];
    };

/** What a person's „Fertig für diese Runde“ (`sheet.write`) makes of their ideas of the round: the whole of them, up
 *  to three, each with an id the browser minted, written on the sheet in front of them. Absolute: an idea the command
 *  names that stands there is changed where its text differs, a new id is a new idea, an idea of theirs of the round
 *  it leaves out is taken away. Refused: in another step or round than the wall's (`STALE`), outside a step of
 *  writing rounds (`PHASE`), without a sheet to write on (no seat, or resting this round: `PHASE`), with an id that
 *  is another note of the wall (`CONFLICT`), past the wall's notes (`LIMIT`, `max` is how many it may hold; `count`
 *  how many it holds). `notes` are the ideas of the step's sheets; `exists` says whether an id is any note of the
 *  wall's. `shown`: the step's ideas are shown to everybody already (the wall went back into the rounds after the step
 *  that reveals them, domain/flow.ts, `sheetsShown`): nothing more is written on the sheets, `PHASE`. */
export function decideSheetWrite(
  flow: Pick<FlowOfSheets, "step" | "sheets">,
  steps: ReadonlyArray<Partial<Pick<Step, "sheets">>>,
  command: { step: number; round: number; ideas: ReadonlyArray<{ noteId: string; text: string }> },
  person: string,
  notes: readonly SheetNote[],
  exists: (id: string) => boolean,
  limit: { count: number; max: number },
  shown = false,
): SheetWriteDecision {
  if (command.step !== flow.step) return { kind: "refused", code: "STALE" };
  const round = sheetRoundOf(flow.sheets, flow.step);
  if (steps[flow.step]?.sheets !== true || round === null || shown) return { kind: "refused", code: "PHASE" };
  if (command.round !== round.round) return { kind: "refused", code: "STALE" };
  const at = sheetAt(round, person);
  const ideas = onSheets(notes);
  if (at === null || !mayWrite(ideas, at.sheet + 1, person, round.round)) return { kind: "refused", code: "PHASE" };
  const place = { n: at.sheet + 1, row: round.round + 1 };
  const own = new Map(
    ideas
      .filter((note) => note.authorId === person && note.sheet.n === place.n && note.sheet.row === place.row)
      .map((note) => [note.id, note.text]),
  );
  const create: Array<{ noteId: string; text: string }> = [];
  const update: Array<{ noteId: string; text: string }> = [];
  for (const idea of command.ideas) {
    const known = own.get(idea.noteId);
    if (known === undefined) {
      if (exists(idea.noteId)) return { kind: "refused", code: "CONFLICT" };
      create.push({ noteId: idea.noteId, text: idea.text });
    } else if (known !== idea.text) update.push({ noteId: idea.noteId, text: idea.text });
  }
  const named = new Set(command.ideas.map((idea) => idea.noteId));
  const remove = [...own.keys()].filter((id) => !named.has(id));
  if (create.length === 0 && update.length === 0 && remove.length === 0) return { kind: "unchanged" };
  if (limit.count - remove.length + create.length > limit.max) return { kind: "refused", code: "LIMIT" };
  return { kind: "changed", place, create, update, remove };
}

// ───────────────────────── the surface after the rounds ─────────────────────────

/** The gap between two columns of sheets, and between two ideas of a column, in world units. */
const SHEET_GAP = 32;
/** How many columns of sheets stand side by side before the next sheets begin a band below: four full groups. So a
 *  wall of 200 people (MAX_PARTICIPANTS, a sheet each) stays within the surface's coordinates (COORD_LIMIT). */
export const SHEET_COLUMNS = 24;

/** The column of a sheet within its band, and its band, from its number. */
function sheetColumn(n: number): { column: number; band: number } {
  const at = Math.max(0, n - 1);
  return { column: at % SHEET_COLUMNS, band: Math.floor(at / SHEET_COLUMNS) };
}

/** Where an idea is put when it is written: at the top of its sheet's column, `top` below what the wall holds. The
 *  revealing lays the column out (`layoutSheets`); nobody sees an idea before. */
export function sheetSpot(place: SheetPlace, top: number): { x: number; y: number } {
  return { x: sheetColumn(place.n).column * (NOTE_WIDTH + SHEET_GAP), y: top };
}

/** Where the ideas go when they are revealed: a column for every sheet, in the order of the sheets, and in it the
 *  ideas row by row, each row in the order its ideas were written, one under the other at their own height; the
 *  columns begin at `top`. So the surface shows the sheets side by side as they were passed on. Past SHEET_COLUMNS
 *  sheets the next ones begin a band below the longest column of the band before. One movement, one row written (the
 *  layout row), in the transaction of the step move that reveals them. */
export function layoutSheets(
  notes: ReadonlyArray<Pick<Note, "id" | "text" | "createdAt"> & { sheet?: SheetPlace | undefined }>,
  top: number,
): Array<{ noteId: string; x: number; y: number; groupId: null }> {
  const ideas = notes
    .filter((note): note is typeof note & { sheet: SheetPlace } => note.sheet !== undefined)
    .sort(
      (a, b) =>
        a.sheet.n - b.sheet.n || a.sheet.row - b.sheet.row || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1),
    );
  // the height of every column, band by band: a band begins below the longest column of the band before
  const height = new Map<number, number>();
  const bandHeight = new Map<number, number>();
  for (const note of ideas) {
    const { band } = sheetColumn(note.sheet.n);
    const h = (height.get(note.sheet.n) ?? 0) + estimateNoteHeight(note.text) + SHEET_GAP;
    height.set(note.sheet.n, h);
    bandHeight.set(band, Math.max(bandHeight.get(band) ?? 0, h));
  }
  const bandTop = new Map<number, number>();
  let y = top;
  for (const band of [...bandHeight.keys()].sort((a, b) => a - b)) {
    bandTop.set(band, y);
    y += bandHeight.get(band) ?? 0;
  }
  const below = new Map<number, number>();
  return ideas.map((note) => {
    const at = below.get(note.sheet.n) ?? bandTop.get(sheetColumn(note.sheet.n).band) ?? top;
    below.set(note.sheet.n, at + estimateNoteHeight(note.text) + SHEET_GAP);
    return { noteId: note.id, x: sheetSpot(note.sheet, top).x, y: at, groupId: null };
  });
}

/** The time of a round in seconds for the minutes the moderation named, within SHEET_MINUTES_MIN and
 *  SHEET_MINUTES_MAX. */
export function roundSeconds(minutes: number): number {
  return Math.min(SHEET_MINUTES_MAX, Math.max(SHEET_MINUTES_MIN, Math.round(minutes))) * 60;
}
