// duplicates.ts: „Doppelte Zettel erkennen“ in the moderation's browser (PLAN.md 7.2, no. 41), the parts that are
// worked out from the wall as it stands: which notes may go to the AI, whether the moderation may ask now, and the
// command „Zusammenlegen“ sends, made from the sets the moderation chose and laid against the wall as it is by then
// (a note deleted meanwhile is left out; a set with fewer than two notes left is no set). The rules themselves are
// packages/shared, domain/merge.ts; the wall decides again.
import {
  boundNotes,
  duplicatesRefusal,
  mergeable,
  NOTE_TEXT_MAX,
  shown,
  stepContextOf,
  type ArrangeSource,
  type MergeCommand,
  type ParticipantRole,
  type WallContent,
  type WallState,
} from "@ideabeam/shared";
import type { KeyProviderId, ProviderFailure } from "@ideabeam/arrange";
import type { ArrangeFailure } from "./api";

/** „Doppelte suchen“ that gave no sets, as the wall says it (store/wall.ts, `Rejected`): what the Worker said or the
 *  app's own reason (`TIMEOUT`); with the moderation's own key, what its provider's answers said, and whom it asked. */
export type DuplicatesFailure =
  | {
      code: ArrangeFailure | "TIMEOUT";
      command: "duplicates";
      /** as with „Ordnen“: when a run fits again, and this device's clock when that was heard */
      resetsAt?: number;
      at?: number;
      min?: number;
    }
  | { code: ProviderFailure | "TIMEOUT" | "LOAD"; command: "duplicates.key"; provider: KeyProviderId };

/** A set as the moderation sees it in the preview: its notes, the text the note that stays gets (the AI's, or one the
 *  moderation typed or took from a note), and whether it is merged (`on`). */
export interface Choice {
  noteIds: string[];
  text: string;
  /** the AI's text, for „Vorschlag der KI“ */
  proposed: string;
  on: boolean;
}

/** The notes that may go to the AI, in the wall's order, as the Worker reads them: every note this browser shows
 *  that carries no record, no idea of a sheet, is no option of a vote and lies in no locked group. Id and text. */
export function duplicateNotes(state: WallState): Array<{ id: string; text: string }> {
  const content = shown(state);
  return mergeable(content.notes, state.votes, content.groups).map((note) => ({ id: note.id, text: note.text }));
}

/** Whether the moderation may ask now: where „Ordnen“ may run, every note seen by everybody, a few notes or more. */
export function mayFindDuplicates(state: WallState, role: ParticipantRole | undefined): boolean {
  if (role === undefined || state.hidden > 0) return false;
  return duplicatesRefusal(stepContextOf(state), role, duplicateNotes(state).length) === null;
}

/** The sets laid against the wall as it stands: each with the notes still on it that a merge may touch; a set with
 *  fewer than two left is gone. */
export function standing<T extends { noteIds: string[] }>(
  sets: readonly T[],
  content: WallContent,
  votes: WallState["votes"],
): T[] {
  const there = new Set(content.notes.map((note) => note.id));
  const bound = boundNotes(content.notes, votes, content.groups);
  return sets
    .map((set) => ({ ...set, noteIds: set.noteIds.filter((noteId) => there.has(noteId) && !bound.has(noteId)) }))
    .filter((set) => set.noteIds.length >= 2);
}

/** A text as a note may carry it, or null: empty, or longer than a note may be. */
export function noteText(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === "" || trimmed.length > NOTE_TEXT_MAX ? null : trimmed;
}

/** Why „Zusammenlegen“ sends nothing, as the key of its sentence (`duplicates.*`): no set is chosen, a chosen text
 *  is no note's text, or of the chosen sets none has two notes left that a merge may touch (deleted meanwhile, or
 *  bound by now). */
export type MergeHold = "chosenNone" | "textsWrong" | "chosenGone";

/** „Zusammenlegen“: the command for the chosen sets with their texts, laid against the wall as it stands, or why
 *  nothing is sent (`MergeHold`). */
export function mergeCommandOf(
  choices: readonly Choice[],
  state: WallState,
  opId: string,
  source: ArrangeSource,
): MergeCommand | MergeHold {
  const chosen = choices.filter((choice) => choice.on);
  if (chosen.length === 0) return "chosenNone";
  const texts = chosen.map((choice) => noteText(choice.text));
  if (texts.some((text) => text === null)) return "textsWrong";
  const sets = standing(
    chosen.map((choice, at) => ({ noteIds: choice.noteIds, text: texts[at] ?? "" })),
    shown(state),
    state.votes,
  );
  return sets.length === 0 ? "chosenGone" : { type: "admin.notes.merge", opId, source, sets };
}
