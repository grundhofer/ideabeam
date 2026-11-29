// duplicates.ts: „Doppelte Zettel erkennen“ in the moderation's browser (PLAN.md 7.2, no. 41), as it goes: „Doppelte
// suchen“ asks the Worker (or, with the moderation's own key, its provider straight from this browser: lib/key-run.ts,
// loaded with import() alone) which notes say the same; the sets stand as a preview for the moderation alone, each
// with a checkbox and the text the note that stays gets; „Zusammenlegen“ sends the chosen sets as one command
// (`admin.notes.merge`, store/wall.ts), „Verwerfen“ lets them go. Nothing here is stored, in the browser or anywhere
// else: the sets live in this tab's memory until they are merged or discarded.
//
// The way of „Ordnen“ (store/arrange.ts), on its own: the two never run at once (the wall offers neither while the
// other is out), and „Ordnen“'s preview over the surface has no counterpart here: the sets are a form in the surface's
// place (components/Duplicates.tsx).
import { create } from "zustand";
import { generateHexId, promptOf, type ArrangeLanguage, type ArrangeSource, type DuplicateSet } from "@ideabeam/shared";
import type { KeyProviderId } from "@ideabeam/arrange";
import { proposeDuplicates } from "../lib/api";
import {
  duplicateNotes,
  mergeCommandOf,
  standing,
  type Choice,
  type DuplicatesFailure,
  type MergeHold,
} from "../lib/duplicates";
import { ARRANGE_WAIT_MS } from "./arrange";
import type { OwnKey } from "./key";
import { useWall } from "./wall";

/** Where „Doppelte suchen“ stands in this browser.
 *  - `running`: the Worker or the moderation's provider (`provider`; null: the Worker) is asked; `notes`: how many.
 *  - `preview`: the sets stand, for this browser alone, as the moderation chooses them.
 *  - `applying`: the chosen sets are on their way to the wall as the command `opId`; `again`: the second time, after
 *    the wall refused the first because notes had gone meanwhile. */
export type Finding =
  | { is: "idle" }
  | { is: "running"; since: number; notes: number; provider: KeyProviderId | null }
  | { is: "preview"; choices: Choice[]; source: ArrangeSource }
  | { is: "applying"; choices: Choice[]; source: ArrangeSource; opId: string; again: boolean };

type Duplicates = {
  finding: Finding;
  /** What the last search found when it found nothing (`none`), until the next one; null: nothing to say. */
  found: "none" | null;
  /** The merge this browser sent and the wall took: its run and how many notes went into it, for the state's „3 Zettel
   *  zusammengelegt“. null: none on this visit. */
  merged: { runId: string; notes: number } | null;
  /** „Doppelte suchen“ at the Worker. */
  ask(wallId: string, adminToken: string, language: ArrangeLanguage): void;
  /** „Doppelte suchen“ with the moderation's own key, with the notes as this browser shows them. */
  askWithKey(wallId: string, own: OwnKey, language: ArrangeLanguage): void;
  /** „Abbrechen“: ends the waiting. At the Worker the run goes on and counts. */
  cancel(): void;
  /** A set's checkbox. */
  toggle(at: number, on: boolean): void;
  /** A set's text, as typed or taken from one of its notes. */
  setText(at: number, text: string): void;
  /** „Verwerfen“. */
  discard(): void;
  /** „Zusammenlegen“: the chosen sets, laid against the wall as it stands, as one command. Null: sent, or no preview
   *  stands (a merge is on its way already); else why nothing is sent (`MergeHold`). */
  apply(): MergeHold | null;
  /** The wall was left. */
  reset(): void;
};

const IDLE: Finding = { is: "idle" };

// the request that is out: the handle that ends the waiting, and the timer that ends it by itself
let waiting: { stop: AbortController; timer: ReturnType<typeof setTimeout> } | null = null;

/** The sets as the preview starts them: every one chosen, with the AI's text. */
const choicesOf = (sets: readonly DuplicateSet[]): Choice[] =>
  sets.map((set) => ({ noteIds: [...set.noteIds], text: set.text, proposed: set.text, on: true }));

export const useDuplicates = create<Duplicates>()((set, get) => {
  const failed = (rejected: DuplicatesFailure) => {
    set({ finding: IDLE });
    useWall.setState({ rejected });
  };

  /** A search begins. Null: one is out already, sets stand, or the wall is another one. */
  const begin = (wallId: string, provider: KeyProviderId | null, notes: number) => {
    const wall = useWall.getState();
    if (get().finding.is !== "idle" || wall.wallId !== wallId) return null;
    const stop = new AbortController();
    const asked = { stop, timer: setTimeout(() => stop.abort(), ARRANGE_WAIT_MS) };
    waiting = asked;
    wall.dismissRejected();
    set({ finding: { is: "running", since: Date.now(), notes, provider }, found: null });
    return asked;
  };
  const over = (asked: NonNullable<typeof waiting>) => {
    clearTimeout(asked.timer);
    if (waiting !== asked) return false;
    waiting = null;
    return true;
  };
  /** Sets have come: laid against the wall as it stands now (notes may have gone while the AI worked). None left:
   *  the AI found nothing, and the wall says so. */
  const found = (sets: readonly DuplicateSet[], source: ArrangeSource) => {
    const { state } = useWall.getState();
    const left = standing(choicesOf(sets), { notes: state.notes, groups: state.groups }, state.votes);
    set(left.length === 0 ? { finding: IDLE, found: "none" } : { finding: { is: "preview", choices: left, source } });
  };
  /** A change of one set of the preview. */
  const edit = (at: number, change: (choice: Choice) => Choice) => {
    const now = get().finding;
    if (now.is !== "preview") return;
    set({ finding: { ...now, choices: now.choices.map((choice, n) => (n === at ? change(choice) : choice)) } });
  };

  return {
    finding: IDLE,
    found: null,
    merged: null,
    ask(wallId, adminToken, language) {
      const asked = begin(wallId, null, duplicateNotes(useWall.getState().state).length);
      if (asked === null) return;
      proposeDuplicates(wallId, adminToken, language, asked.stop.signal).then(
        (answer) => {
          if (!over(asked)) return;
          if (!answer.ok) {
            const { why, resetsAt, min } = answer;
            failed({
              code: why,
              command: "duplicates",
              ...(resetsAt === undefined ? {} : { resetsAt, at: Date.now() }),
              ...(min === undefined ? {} : { min }),
            });
            return;
          }
          found(answer.answer.sets, "service");
        },
        () => {
          if (over(asked)) failed({ code: "TIMEOUT", command: "duplicates" });
        },
      );
    },
    askWithKey(wallId, own, language) {
      const wall = useWall.getState();
      const notes = duplicateNotes(wall.state);
      const question =
        wall.state.agenda === null
          ? (wall.state.wall?.question ?? "")
          : promptOf(wall.state.agenda, wall.state.step, wall.state.wall?.question ?? "");
      const asked = begin(wallId, own.provider, notes.length);
      if (asked === null) return;
      const { signal } = asked.stop;
      import("../lib/key-run")
        .then(
          ({ duplicatesWithKey }) => duplicatesWithKey(own, { question, notes, language }, signal),
          () => "LOAD" as const,
        )
        .then(
          (run) => {
            if (!over(asked)) return;
            if (run === "LOAD") failed({ code: "LOAD", command: "duplicates.key", provider: own.provider });
            else if (!run.ok) failed({ code: run.why, command: "duplicates.key", provider: own.provider });
            else found(run.sets, "key");
          },
          () => {
            if (over(asked)) {
              failed({
                code: signal.aborted ? "TIMEOUT" : "UNUSABLE",
                command: "duplicates.key",
                provider: own.provider,
              });
            }
          },
        );
    },
    cancel() {
      if (get().finding.is !== "running") return;
      const asked = waiting;
      waiting = null;
      if (asked !== null) {
        clearTimeout(asked.timer);
        asked.stop.abort();
      }
      set({ finding: IDLE });
    },
    toggle(at, on) {
      edit(at, (choice) => ({ ...choice, on }));
    },
    setText(at, text) {
      edit(at, (choice) => ({ ...choice, text }));
    },
    discard() {
      if (get().finding.is === "preview") set({ finding: IDLE });
    },
    apply() {
      const now = get().finding;
      if (now.is !== "preview") return null;
      const wall = useWall.getState();
      const command = mergeCommandOf(now.choices, wall.state, generateHexId(), now.source);
      if (typeof command === "string") return command;
      set({ finding: { ...now, is: "applying", opId: command.opId, again: false } });
      wall.mergeNotes(command);
      return null;
    },
    reset() {
      const asked = waiting;
      waiting = null;
      if (asked !== null) {
        clearTimeout(asked.timer);
        asked.stop.abort();
      }
      set({ finding: IDLE, found: null, merged: null });
    },
  };
});

// What the wall says about a merge on its way, and the wall's end: heard in the same step the wall's store changes.
useWall.subscribe((wall, before) => {
  const { finding, found, merged, reset } = useDuplicates.getState();
  if (wall.wallId !== before.wallId || wall.state.deleted || wall.erased) {
    if (finding.is !== "idle" || found !== null || merged !== null) reset();
    return;
  }
  if (finding.is !== "applying") return;
  // the wall's event has come: the merge is the wall's last one, and everybody has it
  if (wall.state.mergeRun === finding.opId) {
    const notes = finding.choices.filter((choice) => choice.on).reduce((sum, choice) => sum + choice.noteIds.length, 0);
    useDuplicates.setState({ finding: IDLE, merged: { runId: finding.opId, notes } });
    return;
  }
  const refused = wall.rejected;
  if (refused === null || refused === before.rejected || refused.command !== "admin.notes.merge") return;
  const { choices, source } = finding;
  // A note of a set is gone, or a vote or a record names it by now: the sets are laid against the wall again and sent
  // once more, under a new name.
  if ((refused.code === "NOT_FOUND" || refused.code === "CONFLICT") && !finding.again) {
    const command = mergeCommandOf(choices, wall.state, generateHexId(), source);
    if (typeof command !== "string") {
      useDuplicates.setState({ finding: { is: "applying", choices, source, opId: command.opId, again: true } });
      useWall.getState().mergeNotes(command);
      return;
    }
  }
  // refused for good: the wall says why, and the sets stand as they stood
  useDuplicates.setState({ finding: { is: "preview", choices, source } });
});
