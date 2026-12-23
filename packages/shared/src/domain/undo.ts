// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MAX_GROUPS, MAX_NOTES, type Group, type RejectCode } from "../protocol.js";
import type { StepContext } from "./flow.js";
import type { StoredNote } from "./visibility.js";

// „Rückgängig“ of a deleted note or group (`delete.undo`). Both go at once, without a question before, so the wall
// keeps what one person deleted for a short while and brings it back whole when that person asks: the note with its
// writer, its text, its place, its group, its category, its step and its action; the group with its title and its
// lock. What is kept is read by this command alone: no snapshot, no frame, no export and no AI ever sees it, so
// nobody hears that it is there. Only who deleted it brings it back, under the gates of deleting it: a note that was
// hidden comes back hidden, for its writer alone. When the time is over the object's one alarm erases it.

/** How long the wall keeps what was deleted. The privacy notice names it. */
export const UNDO_WINDOW_MS = 5 * 60 * 1000;

/** How many deletions of one person are kept at once; the oldest makes room. */
export const UNDO_MAX = 10;

/** A deleted note or group, kept: who deleted it, and until when it is kept. */
export type Held = { by: string; until: number } & (
  { kind: "note"; note: StoredNote } | { kind: "group"; group: Group }
);

const idOf = (held: Held): string => (held.kind === "note" ? held.note.id : held.group.id);

/** What is still kept at `now`. */
export function heldAt(held: readonly Held[], now: number): Held[] {
  return held.filter((one) => one.until > now);
}

/** What is kept once one more deletion is. */
export function holdOneMore(held: readonly Held[], next: Held, now: number): Held[] {
  const kept = heldAt(held, now).filter((one) => idOf(one) !== idOf(next));
  const own = kept.filter((one) => one.by === next.by);
  const oldest = own.slice(0, Math.max(0, own.length - (UNDO_MAX - 1)));
  return [...kept.filter((one) => !oldest.includes(one)), next];
}

/** What is kept once the wall has forgotten a person: nothing they deleted, and nothing they wrote. */
export function heldWithout(held: readonly Held[], person: string): Held[] {
  return held.filter((one) => one.by !== person && !(one.kind === "note" && one.note.authorId === person));
}

/** When the next of them is to be erased, or null: nothing is kept. */
export function heldUntil(held: readonly Held[]): number | null {
  return held.length === 0 ? null : Math.min(...held.map((one) => one.until));
}

export type UndoDecision =
  | { kind: "refused"; code: RejectCode }
  /** It is on the wall already: the command came twice. */
  | { kind: "unchanged" }
  | { kind: "changed"; held: Held };

/** What „Rückgängig“ of `by` brings back. `there`: whether the wall holds the note or group the command names. */
export function decideUndo(
  wall: { there: (id: string) => boolean; notes: () => number; groups: () => number },
  held: readonly Held[],
  id: string,
  by: string,
  now: number,
  ctx: StepContext,
): UndoDecision {
  const found = heldAt(held, now).find((one) => one.by === by && idOf(one) === id);
  if (found === undefined) return wall.there(id) ? { kind: "unchanged" } : { kind: "refused", code: "NOT_FOUND" };
  if (found.kind === "group") {
    if (!ctx.can.group) return { kind: "refused", code: "PHASE" };
    if (wall.groups() >= MAX_GROUPS) return { kind: "refused", code: "LIMIT" };
    return { kind: "changed", held: found };
  }
  // as `note.delete` (rules.ts): not in a step that votes, and not into another method's step
  const step = found.note.step ?? 0;
  if (!ctx.can.write || (ctx.keepsSteps && (step < ctx.method.from || step >= ctx.method.end))) {
    return { kind: "refused", code: "PHASE" };
  }
  if (wall.notes() >= MAX_NOTES) return { kind: "refused", code: "LIMIT" };
  return { kind: "changed", held: found };
}
