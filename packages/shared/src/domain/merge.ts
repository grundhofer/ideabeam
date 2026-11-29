// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DUPLICATES_MIN_NOTES,
  MAX_NOTES,
  type Group,
  type MergeCommand,
  type Note,
  type ParticipantRole,
  type RejectCode,
  type ServerEvent,
  type UnmergeCommand,
} from "../protocol.js";
import { knownCategory, type Category } from "./categories.js";
import type { StepContext } from "./flow.js";
import type { VoteRound } from "./vote.js";
import { noteFor, type StoredNote } from "./visibility.js";

// „Doppelte Zettel erkennen“ (PLAN.md 7.2, no. 41): the AI finds notes that say essentially the same, the moderation
// chooses which sets to merge and with which text, and the wall merges them in one command. The rules here:
//
//  - **When.** Only where „Ordnen“ may run, and only while every note is seen by everybody (`ctx.seen === "all"`):
//    every note goes to the AI, and a merge that deleted a note somebody cannot see would tell them it was there.
//    And only from DUPLICATES_MIN_NOTES notes on that may be merged (`duplicatesRefusal`).
//  - **Which notes.** Not a note that carries something beside its text that a merge would lose (`bound`): a vote's
//    option (its ballots and its result name it), a record of the moderation (an action, a decision, a result:
//    `Note.action`), an idea on a sheet of „Brainwriting 6-3-5“ (`Note.sheet`). Nor a note in a locked group (one a
//    person made or renamed, or a field of a template): as with „Ordnen“, such a group and its notes are a person's,
//    and their notes never go to the AI (privacy notice 3.4, „Ohne KI“). Such notes never go to the AI, and a merge
//    that names one is refused as a whole (`CONFLICT`).
//  - **What a merge does** (`decideMerge`). Per set the earliest note stays (by `createdAt`, then by id: the order of
//    the wall), with its writer, its place, its group and its category; its text becomes the chosen one. The other
//    notes of the set are deleted. All of it or nothing: a note that is gone (`NOT_FOUND`) or bound (`CONFLICT`)
//    refuses the whole merge, and the moderation's browser works it out again from the wall as it stands.
//  - **A power over the others' notes.** Deleting anybody's note is the moderation's already (domain/rules.ts,
//    `mayDeleteNote`); writing the text of somebody else's note is not, and a merge is the one way it does: the note
//    that stays keeps its writer (it is still „Deiner“ to them, and they may change its text again), and gets the text
//    the moderation chose. PLAN.md 7.2, no. 41 states it.
//  - **Taking it back** (`decideUnmerge`). The wall remembers its last merge (`MergeRecord`, one row): the notes that
//    went, whole, with their writers, and the text the notes that stayed had. `admin.merge.undo` brings the notes back
//    under their ids, at their places, into their groups (where a group is gone, without one), with their categories,
//    and gives the notes that stayed their text again; but only for a set whose note that stayed nobody has changed or
//    deleted since: such a set stays merged. Only the last merge: another one writes over the record, and an undo made
//    for an older one is refused (`STALE`), as with „Ordnen“. A note that comes back has the category it had where the
//    wall still offers it, and none where the moderation took it away since (`knownCategory`). An undo that would bring
//    the wall over MAX_NOTES (others wrote notes since the merge) is refused (`LIMIT`): it keeps the record, and the
//    moderation can take it back once there is room.

/** What the wall remembers of its last merge, so that it can be taken back. Never leaves the wall's object: the notes
 *  that went carry their writer. */
export interface MergeRecord {
  /** The merge: the `opId` of its `admin.notes.merge`. */
  runId: string;
  sets: Array<{
    /** The note that stayed: its text and `updatedAt` before the merge (`text`, `updatedAt`) and after it (`merged`,
     *  `at`). */
    kept: { noteId: string; text: string; updatedAt: number; merged: string; at: number };
    /** The notes that went, as they were, at the place they lay and in the group they were in. */
    gone: StoredNote[];
  }>;
}

/** A note as the rules of merging ask about it. */
export type MergeNote = Pick<Note, "id" | "createdAt" | "groupId"> & Partial<Pick<Note, "action" | "sheet">>;

/** The notes a merge must not touch: those that carry a record (an action, a decision, a result), an idea of a sheet,
 *  that a vote of the wall has as an option, or that lie in a locked group. */
export function boundNotes(
  notes: readonly MergeNote[],
  votes: readonly Pick<VoteRound, "options">[],
  groups: readonly Pick<Group, "id" | "locked">[],
): Set<string> {
  const locked = new Set(groups.filter((group) => group.locked).map((group) => group.id));
  const bound = new Set<string>();
  for (const note of notes) {
    if (note.action !== undefined || note.sheet !== undefined) bound.add(note.id);
    else if (note.groupId !== null && locked.has(note.groupId)) bound.add(note.id);
  }
  for (const round of votes) {
    for (const option of round.options) if (option.kind === "note") bound.add(option.id);
  }
  return bound;
}

/** The notes that may be merged, and go to the AI: every note that is not bound, in the wall's order. */
export function mergeable<T extends MergeNote>(
  notes: readonly T[],
  votes: readonly Pick<VoteRound, "options">[],
  groups: readonly Pick<Group, "id" | "locked">[],
): T[] {
  const bound = boundNotes(notes, votes, groups);
  return notes.filter((note) => !bound.has(note.id)).sort(earlier);
}

/** The wall's order: by when a note was made, then by its id. */
export function earlier(a: Pick<Note, "id" | "createdAt">, b: Pick<Note, "id" | "createdAt">): number {
  return a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Why the moderation may not ask for duplicates now, or null: it may. `notes` is how many notes may be merged. */
export function duplicatesRefusal(
  ctx: Pick<StepContext, "can" | "seen">,
  role: ParticipantRole,
  notes: number,
): "NOT_ADMIN" | "PHASE" | "NOTHING_TO_ARRANGE" | null {
  if (role !== "admin") return "NOT_ADMIN";
  if (!ctx.can.arrange || ctx.seen !== "all") return "PHASE";
  return notes < DUPLICATES_MIN_NOTES ? "NOTHING_TO_ARRANGE" : null;
}

/** What `admin.notes.merge` makes of the wall. */
export type MergeDecision =
  | { kind: "refused"; code: RejectCode }
  | { kind: "unchanged" }
  | {
      kind: "changed";
      /** The notes that stay, with their new text. */
      kept: Array<{ noteId: string; text: string; updatedAt: number }>;
      /** The notes that go. */
      deleted: string[];
      record: MergeRecord;
    };

export interface MergeInput {
  command: Pick<MergeCommand, "opId" | "sets">;
  role: ParticipantRole;
  ctx: Pick<StepContext, "can" | "seen">;
  /** Every note of the wall, with its writer, its place and its group. */
  notes: readonly StoredNote[];
  /** The notes no merge may touch (`boundNotes`). */
  bound: ReadonlySet<string>;
  /** The merge the wall remembers, or null. */
  last: Pick<MergeRecord, "runId"> | null;
  /** The worker's clock. */
  now: number;
}

/** What the moderation's `admin.notes.merge` makes of the wall: see the head of this file. Sent again, it finds itself
 *  the wall's last merge and changes nothing. */
export function decideMerge(input: MergeInput): MergeDecision {
  const { command, role, ctx, now } = input;
  if (role !== "admin") return { kind: "refused", code: "NOT_ADMIN" };
  if (!ctx.can.arrange || ctx.seen !== "all") return { kind: "refused", code: "PHASE" };
  if (input.last?.runId === command.opId) return { kind: "unchanged" };
  const byId = new Map(input.notes.map((note) => [note.id, note]));
  const kept: Array<{ noteId: string; text: string; updatedAt: number }> = [];
  const deleted: string[] = [];
  const sets: MergeRecord["sets"] = [];
  for (const set of command.sets) {
    const notes: StoredNote[] = [];
    for (const noteId of set.noteIds) {
      const note = byId.get(noteId);
      if (note === undefined) return { kind: "refused", code: "NOT_FOUND" };
      if (input.bound.has(noteId)) return { kind: "refused", code: "CONFLICT" };
      notes.push(note);
    }
    const [stays, ...goes] = notes.sort(earlier);
    if (stays === undefined) return { kind: "refused", code: "INVALID" };
    kept.push({ noteId: stays.id, text: set.text, updatedAt: now });
    deleted.push(...goes.map((note) => note.id));
    sets.push({
      kept: { noteId: stays.id, text: stays.text, updatedAt: stays.updatedAt, merged: set.text, at: now },
      gone: goes,
    });
  }
  return { kind: "changed", kept, deleted, record: { runId: command.opId, sets } };
}

/** What `admin.merge.undo` makes of the wall. */
export type UnmergeDecision =
  | { kind: "refused"; code: RejectCode }
  | { kind: "unchanged" }
  | {
      kind: "changed";
      /** The notes that come back, as stored: their place and group as they get them now. */
      restored: StoredNote[];
      /** The notes that stayed, with their text and `updatedAt` from before the merge. */
      kept: Array<{ noteId: string; text: string; updatedAt: number }>;
    };

export interface UnmergeInput {
  command: Pick<UnmergeCommand, "runId">;
  role: ParticipantRole;
  ctx: Pick<StepContext, "can" | "seen">;
  /** The merge the wall remembers, or null. */
  record: MergeRecord | null;
  /** A note's text and when it was changed last, or null: the wall holds no such note. */
  note(id: string): Pick<Note, "text" | "updatedAt"> | null;
  /** Whether the wall holds a group. */
  group(id: string): boolean;
  /** How many notes the wall holds now. */
  count: number;
  /** The categories the wall offers now. */
  categories: readonly Category[];
}

/** What the moderation's `admin.merge.undo` makes of the wall: see the head of this file. Nothing to take back (the
 *  command sent a second time): nothing changes. A merge that nothing can be taken back of any more (every note that
 *  stayed was changed or deleted since) is still taken back: it changes no note, and the wall forgets it. */
export function decideUnmerge(input: UnmergeInput): UnmergeDecision {
  const { command, role, ctx, record } = input;
  if (role !== "admin") return { kind: "refused", code: "NOT_ADMIN" };
  if (!ctx.can.arrange || ctx.seen !== "all") return { kind: "refused", code: "PHASE" };
  if (record === null) return { kind: "unchanged" };
  if (record.runId !== command.runId) return { kind: "refused", code: "STALE" };
  const restored: StoredNote[] = [];
  const kept: Array<{ noteId: string; text: string; updatedAt: number }> = [];
  for (const set of record.sets) {
    const now = input.note(set.kept.noteId);
    // changed or deleted since: the set stays as it is
    if (now === null || now.text !== set.kept.merged || now.updatedAt !== set.kept.at) continue;
    kept.push({ noteId: set.kept.noteId, text: set.kept.text, updatedAt: set.kept.updatedAt });
    for (const note of set.gone) {
      // an id that is taken again (it never is: ids are 128 random bits) is not written over
      if (input.note(note.id) !== null) continue;
      const { category, ...rest } = note;
      const known = knownCategory(input.categories, category);
      restored.push({
        ...rest,
        ...(known === undefined ? {} : { category: known }),
        groupId: note.groupId !== null && input.group(note.groupId) ? note.groupId : null,
      });
    }
  }
  if (input.count + restored.length > MAX_NOTES) return { kind: "refused", code: "LIMIT" };
  return { kind: "changed", restored, kept };
}

/** How many numbers a merge or its undo takes (protocol.ts, `seq`): the rows it writes. A merge: a row for every note
 *  that stays, one for every note that goes, the layout row, and the row of what the wall remembers. Its undo: a row
 *  for every note that comes back and every note that gets its text again, the layout row (written also where no note
 *  comes back: it carries the undo's number, which the forgotten row cannot), and the row that is forgotten. */
export function mergeNumbers(
  event:
    | { type: "notes.merged"; kept: readonly unknown[]; deleted: readonly unknown[] }
    | { type: "notes.unmerged"; kept: readonly unknown[]; notes: readonly unknown[] },
): number {
  if (event.type === "notes.merged") return event.kept.length + event.deleted.length + 2;
  return event.notes.length + event.kept.length + 2;
}

/** The undo of a merge as one person gets it: the notes that come back with their `mine`, never their writer. */
export function unmergedFor(
  runId: string,
  seq: number,
  restored: readonly StoredNote[],
  kept: Array<{ noteId: string; text: string; updatedAt: number }>,
  viewer: string,
): Extract<ServerEvent, { type: "notes.unmerged" }> {
  return { type: "notes.unmerged", seq, runId, notes: restored.map((note) => noteFor(note, viewer)), kept };
}
