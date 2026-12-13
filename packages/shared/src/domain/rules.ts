// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  GROUP_FIELDS,
  MAX_GROUPS,
  MAX_NOTES,
  type Change,
  type ContentCommand,
  type Group,
  type Note,
  type NoteAction,
  type NoteMove,
  type Participant,
  type RejectCode,
} from "../protocol.js";
import { decideArrangeApply, decideArrangeUndo, type ArrangeRecord } from "./arrange.js";
import { decideFieldsApply } from "./fields.js";
import { knownCategory, type Category } from "./categories.js";
import type { StepContext } from "./flow.js";
import { maySeeNote } from "./visibility.js";

// What a command does to a wall: the one place that decides it, for the worker that stores the answer and for the
// browser that shows it before the worker has answered (domain/wall.ts). Whether a frame is a command at all, with
// a text of the right length and a place on the surface, the schemas of protocol.ts have decided before.
//
// Who may do what, in which step (PLAN.md 2.1, 3.4; PLAN-METHODEN.md 4). The step the wall is in says what may be
// done (`ctx.can`, domain/agenda.ts, `capabilities`); the furthest step reached says what is seen of the others'
// notes (`ctx.sight`). What a step does not allow is refused with `PHASE`.
//
// Once the notes are shown: everyone on the wall writes notes, moves any note, and, in a step that sorts, makes,
// renames, moves, resizes and deletes groups. A note's text is its writer's alone; deleting a note is its writer's
// or an admin's. Applying an arrangement and taking it back are the moderation's (domain/arrange.ts).
//
// In a step of teams (stage M4) a person's team's notes are there for them as on a revealed wall (`shared`): they
// move them, and change and delete their own; everybody else's are not on the wall for them, as while hidden.
//
// While they are hidden: everyone writes, and a person's notes are theirs alone. Nobody reads, changes, moves or
// deletes a note of somebody else, the moderation included: to a command, such a note is not on the wall
// (domain/visibility.ts), so the answer never says that it is. A hidden step does not sort: a command about a group
// is refused with `PHASE`.
//
// Whose a note is, the rules ask as `mine`: the browser knows no more than that about a note, and the worker
// answers it for whoever sent the command.
//
// A note is written in the step the wall is in (`Note.step`, stage M5). In a step of type `decide` the moderation
// agrees on an action (a note written in a step that takes actions) with who does it and by when (`note.action`), or
// takes that back; nobody else does, and nothing else is an action. Stage M6: in the same way it records a decision
// (with its reasons, the objections still open and a date to look at it again: `why`, `open`, `due`) and a measurable
// result (who answers for it, its target, its goal and the date to check it: `who`, `target`, `goal`, `due`); each
// kind of note takes its own fields of the record and no other.
//
// A note carries one of the wall's categories or none (domain/categories.ts): its writer gives it one when writing it
// and changes it with its text (`note.update`), in every step that takes notes. A category the wall does not know (taken
// away meanwhile) is none: the note is still written, without it, rather than refused.

/** Who sent the command. */
export type Actor = Pick<Participant, "id" | "role">;

/** Where a note lies, and the group it belongs to or none. */
export type Placement = Pick<Note, "x" | "y" | "groupId">;

/** What the rules ask about the wall as it stands. They ask for single things, never for the whole wall: the
 *  worker answers each question with a look into its storage, and reads nothing the command does not need. `mine`
 *  is asked for whoever sent the command. */
export interface WallReader {
  /** A note's text and whether it is the sender's, or null: the wall holds no such note. `shared`: in a step of
   *  teams, the note's writer shares a team with the sender that lets them read it (domain/teams.ts). `seen`: where
   *  what is seen differs from note to note (stage M5), whether the sender reads it. `step` and `action`: the step it
   *  was written in, and the action agreed on (stage M5). `category`: the one it carries, of the wall's. */
  note(
    id: string,
  ): (Pick<Note, "mine" | "text" | "step" | "action" | "category"> & { shared?: boolean; seen?: boolean }) | null;
  /** Where a note lies and whether it is the sender's, or null: the wall holds no such note. */
  placement(id: string): (Placement & Pick<Note, "mine"> & { shared?: boolean; seen?: boolean }) | null;
  group(id: string): Group | null;
  /** How many notes the wall holds. */
  noteCount(): number;
  /** The `ord` of every group the wall holds. */
  groupOrds(): number[];
  /** Every group the wall holds. */
  groups(): Group[];
  /** The ids of the notes that lie in a group. */
  members(groupId: string): string[];
  /** The run that arranged the wall last, while it can be taken back, or null. The worker answers with all the wall
   *  remembers of it; a browser knows which run it was and no more. */
  arranged(): ArrangeRecord | Pick<ArrangeRecord, "runId"> | null;
  /** The groups that stand for a field of the wall's template (domain/template.ts, `fieldGroupIds`). Left out: the
   *  wall has none. */
  fields?(): readonly string[];
  /** The wall's note categories (domain/categories.ts). */
  categories(): readonly Category[];
}

export type Decision =
  /** Not allowed, or not possible: nothing is stored, the sender is told why. */
  | { kind: "refused"; code: RejectCode }
  /** The wall is already as the command wants it: the command sent a second time, or one that asks for what is so.
   *  Nothing is stored and nobody is told; the sender gets its `ack`. */
  | { kind: "unchanged" }
  /** What to store and to tell everyone, once it has its number. With an arrangement: what the wall has to remember
   *  of it (`record`), so that it can be taken back. */
  | { kind: "changed"; change: Change; record?: ArrangeRecord };

const refused = (code: RejectCode): Decision => ({ kind: "refused", code });
const changed = (change: Change): Decision => ({ kind: "changed", change });
const UNCHANGED: Decision = { kind: "unchanged" };

/** Only its writer changes a note's text. */
export function mayEditNote(note: Pick<Note, "mine">): boolean {
  return note.mine;
}

/** Its writer takes a note off the wall, or an admin. */
export function mayDeleteNote(note: Pick<Note, "mine">, by: Pick<Actor, "role">): boolean {
  return note.mine || by.role === "admin";
}

/** The fields each kind of record takes (stage M6): an action who and by when; a decision its reasons, the objections
 *  still open and the date to look at it again (by whom is the moderation's, in v1: no `who`); a measurable result who
 *  answers for it, its target, its goal and the date to check it. */
function fitsRecord(kind: "action" | "decision" | "result", record: NoteAction): boolean {
  const said = (value: string | undefined) => value !== undefined && value !== "";
  if (kind !== "decision" && (said(record.why) || said(record.open))) return false;
  if (kind !== "result" && (said(record.target) || record.goal !== undefined)) return false;
  return kind !== "decision" || !said(record.who);
}

/** Whether two records say the same. */
function sameRecord(a: NoteAction, b: NoteAction): boolean {
  return (["who", "due", "why", "open", "target", "goal"] as const).every(
    (field) => (a[field] ?? "") === (b[field] ?? ""),
  );
}

/** What the command of `by` makes of the wall in the step it is in. `now` is the clock of whoever asks: the
 *  worker's when it stores, the browser's for what it shows meanwhile. */
export function decide(wall: WallReader, command: ContentCommand, by: Actor, now: number, ctx: StepContext): Decision {
  // A note the sender may not read is not on the wall for them: no answer tells them otherwise.
  const seen = <T extends Pick<Note, "mine"> & { shared?: boolean; seen?: boolean }>(note: T | null): T | null =>
    note !== null && maySeeNote(ctx.sight, note) ? note : null;
  // a note of an earlier (or later) method of the agenda is that method's: its text is not changed nor the note
  // taken away from another method's step (stage M7; the reason beside an estimate is the note of its own step)
  const ofThisMethod = (note: Pick<Note, "step">): boolean =>
    !ctx.keepsSteps || ((note.step ?? 0) >= ctx.method.from && (note.step ?? 0) < ctx.method.end);
  switch (command.type) {
    case "note.create": {
      if (!ctx.can.write) return refused("PHASE");
      const existing = wall.note(command.noteId);
      // The same note again (the answer to the first frame was lost): it is there. Somebody else's id is no retry,
      // hidden or not: an id is 128 random bits and never told while its note is hidden, so nobody can ask for one.
      if (existing !== null) return existing.mine ? UNCHANGED : refused("CONFLICT");
      if (wall.noteCount() >= MAX_NOTES) return refused("LIMIT");
      // the wall's categories are read only where the command names one
      const category = command.category === undefined ? undefined : knownCategory(wall.categories(), command.category);
      return changed({
        type: "note.created",
        note: {
          id: command.noteId,
          // as its writer gets it: the worker says `mine` anew for everyone else (domain/visibility.ts)
          mine: true,
          text: command.text,
          x: command.x,
          y: command.y,
          groupId: null,
          createdAt: now,
          updatedAt: now,
          // the step it is written in, where that is not the first (stage M5)
          ...(ctx.keepsSteps && ctx.at > 0 ? { step: ctx.at } : {}),
          ...(category === undefined ? {} : { category }),
        },
      });
    }
    case "note.update": {
      if (!ctx.can.write) return refused("PHASE");
      const existing = seen(wall.note(command.noteId));
      if (existing === null) return refused("NOT_FOUND");
      if (!mayEditNote(existing)) return refused("NOT_AUTHOR");
      if (!ofThisMethod(existing)) return refused("PHASE");
      // left out, the note keeps its category (a reader names a note's category only where the wall knows it); one the
      // wall does not know (any more) is none
      const category =
        command.category === undefined ? existing.category : knownCategory(wall.categories(), command.category);
      if (existing.text === command.text && (existing.category ?? undefined) === category) return UNCHANGED;
      return changed({
        type: "note.updated",
        noteId: command.noteId,
        text: command.text,
        updatedAt: now,
        ...(category === undefined ? {} : { category }),
      });
    }
    case "note.delete": {
      // not in a step that votes: its options are frozen (domain/agenda.ts, `capabilities`)
      if (!ctx.can.write) return refused("PHASE");
      const existing = seen(wall.note(command.noteId));
      // Gone already, by this command sent before or by somebody else: what the command wants is so.
      if (existing === null) return UNCHANGED;
      if (!mayDeleteNote(existing, by)) return refused("NOT_AUTHOR");
      if (!ofThisMethod(existing)) return refused("PHASE");
      return changed({ type: "note.deleted", noteId: command.noteId });
    }
    case "note.action": {
      if (!ctx.can.decide) return refused("PHASE");
      if (by.role !== "admin") return refused("NOT_ADMIN");
      const existing = seen(wall.note(command.noteId));
      if (existing === null) return refused("NOT_FOUND");
      // only a note written in a step that takes actions, decisions or results is one, and each takes its own fields
      const at = existing.step ?? 0;
      const kind = ctx.actionSteps.includes(at)
        ? "action"
        : ctx.decisionSteps.includes(at)
          ? "decision"
          : ctx.resultSteps.includes(at)
            ? "result"
            : null;
      if (kind === null) return refused("INVALID");
      const after = command.action;
      if (after !== null && !fitsRecord(kind, after)) return refused("INVALID");
      const before = existing.action ?? null;
      if (before === null ? after === null : after !== null && sameRecord(before, after)) return UNCHANGED;
      return changed({ type: "note.action", noteId: command.noteId, action: after });
    }
    case "notes.move": {
      if (!ctx.can.move) return refused("PHASE");
      // A selection is dragged while somebody else deletes one of its notes, or the group it is dropped into: the
      // rest of the movement still happens. A note that is gone is left out, a group that is gone is no group.
      // While the notes are hidden a person moves their own only: the others' are not there for them.
      const known = new Map<string, boolean>();
      const groupExists = (id: string): boolean => {
        let exists = known.get(id);
        if (exists === undefined) {
          exists = wall.group(id) !== null;
          known.set(id, exists);
        }
        return exists;
      };
      const moves: NoteMove[] = [];
      for (const move of command.moves) {
        const from = seen(wall.placement(move.noteId));
        if (from === null) continue;
        const groupId = move.groupId !== null && groupExists(move.groupId) ? move.groupId : null;
        if (from.x === move.x && from.y === move.y && from.groupId === groupId) continue;
        moves.push({ noteId: move.noteId, x: move.x, y: move.y, groupId });
      }
      return moves.length === 0 ? UNCHANGED : changed({ type: "notes.moved", moves });
    }
    case "group.create": {
      if (!ctx.can.group) return refused("PHASE");
      // A group has no author: whoever names an id that exists means that group, and it is there.
      if (wall.group(command.groupId) !== null) return UNCHANGED;
      const ords = wall.groupOrds();
      if (ords.length >= MAX_GROUPS) return refused("LIMIT");
      return changed({
        type: "group.created",
        group: {
          id: command.groupId,
          title: command.title,
          // made by hand: the title is a person's, and arranging leaves the group alone (PLAN.md 4.3)
          titleSource: "person",
          locked: true,
          x: command.x,
          y: command.y,
          w: command.w,
          h: command.h,
          ord: Math.max(0, ...ords) + 1,
        },
      });
    }
    case "group.update": {
      if (!ctx.can.group) return refused("PHASE");
      const existing = wall.group(command.groupId);
      if (existing === null) return refused("NOT_FOUND");
      const group: Group = {
        ...existing,
        title: command.title ?? existing.title,
        x: command.x ?? existing.x,
        y: command.y ?? existing.y,
        w: command.w ?? existing.w,
        h: command.h ?? existing.h,
      };
      if (GROUP_FIELDS.every((field) => group[field] === existing[field])) return UNCHANGED;
      // A group a person renames is theirs from then on, like one made by hand: the title is a person's, and
      // arranging leaves the group and its notes alone (the owner's decision 16, PLAN.md 7.2). Moving or resizing
      // the frame locks nothing.
      if (group.title !== existing.title) {
        group.titleSource = "person";
        group.locked = true;
      }
      return changed({ type: "group.updated", group });
    }
    case "group.delete":
      if (!ctx.can.group) return refused("PHASE");
      if (wall.group(command.groupId) === null) return UNCHANGED;
      return changed({ type: "group.deleted", groupId: command.groupId });
    case "admin.arrange.apply":
      return decideArrangeApply(wall, command, by, ctx);
    case "admin.fields.apply":
      return decideFieldsApply(wall, command, by, ctx);
    case "admin.arrange.undo":
      return decideArrangeUndo(wall, command, by, ctx);
  }
}
