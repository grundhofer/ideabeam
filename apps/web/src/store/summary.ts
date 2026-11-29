// summary.ts: „Zusammenfassen“ in the moderation's browser (PLAN.md 7.2, no. 39), as it goes: the moderation asks for a
// summary of the wall's groups and waits; the AI's texts stand as a preview in a dialog, in this browser alone, each one
// editable; „Übernehmen“ sends them to the wall as one command (`admin.summary.set`, store/wall.ts), „Verwerfen“ lets
// them go. Nothing here is stored, in the browser or anywhere else: the preview lives in this tab's memory until it is
// taken over or discarded, and a reload forgets it.
//
// The AI is asked as „Ordnen“ asks it (store/arrange.ts): the Worker's route `/summary`, which counts one of the wall's
// runs; or, with the moderation's own key (store/key.ts), its provider straight from this browser (lib/key-run.ts,
// loaded only then), with the groups as this browser shows them. Both give the same: the sentences about the whole wall
// and each group, and the fingerprint of the groups they were made from (domain/summary.ts).
//
// From „Mehr“ the dialog asks first (`asking`): it says where the wall's texts go before anything is sent. The text
// action in the wall's state says that under itself and starts at once.
import { create } from "zustand";
import {
  fieldGroupIds,
  promptOf,
  shown,
  stepContextOf,
  summaryFingerprint,
  summaryLine,
  summarySource,
  type ArrangeLanguage,
  type WallState,
  type WallSummary,
} from "@ideabeam/shared";
import type { KeyProviderId } from "@ideabeam/arrange";
import { proposeSummary } from "../lib/api";
import type { SummaryFailure } from "../lib/rejected";
import { ARRANGE_WAIT_MS } from "./arrange";
import type { OwnKey } from "./key";
import { useWall } from "./wall";

/** The texts of a preview as the moderation edits them: the whole wall's, and each group's by its id, in the order of
 *  the list. */
export type SummaryDraft = { overall: string; groups: Array<{ groupId: string; text: string }> };

/** Where „Zusammenfassen“ stands in this browser.
 *  - `asking`: the dialog says where the texts go, before anything is sent (from „Mehr“).
 *  - `running`: the Worker or the moderation's provider (`provider`; null: the Worker) has been asked. `since` is this
 *    browser's clock then, `groups` and `notes` what the AI sums up.
 *  - `preview`: the AI's texts, as the moderation has edited them so far, and the fingerprint of the groups they were
 *    made from.
 *  - `failed`: no summary, and why. */
export type Summarising =
  | { is: "idle" }
  | { is: "asking" }
  | { is: "running"; since: number; groups: number; notes: number; provider: KeyProviderId | null }
  | { is: "preview"; draft: SummaryDraft; fingerprint: string }
  | { is: "failed"; failure: SummaryFailure };

type Summary = {
  summarising: Summarising;
  /** „Zusammenfassen“ under „Mehr“: the dialog opens and asks first. */
  offer(): void;
  /** Asks the Worker for a summary of the wall this tab is on, in `language`. */
  ask(wallId: string, adminToken: string, language: ArrangeLanguage): void;
  /** The same with the moderation's own key: its provider, asked from this browser with the wall as it shows it. */
  askWithKey(wallId: string, own: OwnKey, language: ArrangeLanguage): void;
  /** „Abbrechen“: ends the waiting. A run at the Worker goes on and counts; with the own key the calls end. */
  cancel(): void;
  /** The moderation changed a text of the preview. */
  edit(draft: SummaryDraft): void;
  /** „Übernehmen“: the preview, each text on one line, goes to the wall; the sentences about a group that is gone, holds
   *  no note or was locked (made by hand or renamed) meanwhile are left out, and so are empty ones. False: the whole wall's text is empty, nothing was sent. */
  take(): boolean;
  /** „Verwerfen“, „Schließen“, „Abbrechen“ of the question first: nothing of it stays. */
  close(): void;
  /** Nothing of a run stays: the wall was left. */
  reset(): void;
};

const IDLE: Summarising = { is: "idle" };

// the request that is out: the handle that ends the waiting, and the timer that ends it by itself
let waiting: { stop: AbortController; timer: ReturnType<typeof setTimeout> } | null = null;

/** What the AI is asked about, from the wall as this browser shows it: the question of the step the wall is in, and
 *  the groups that hold notes with their notes (as the Worker reads them, `summarySource`). */
function sourceOf(state: WallState) {
  const content = shown(state);
  const question =
    state.agenda === null
      ? (state.wall?.question ?? "")
      : promptOf(state.agenda, state.step, state.wall?.question ?? "");
  return {
    question,
    groups: summarySource(content.groups, content.notes, fieldGroupIds(state.template, content.groups)),
  };
}

/** The texts of an answer as a preview: every group asked about, with the AI's sentences or none. */
function draftOf(summary: WallSummary, groupIds: readonly string[]): SummaryDraft {
  const said = new Map(summary.groups.map((group) => [group.groupId, group.text]));
  return { overall: summary.overall, groups: groupIds.map((groupId) => ({ groupId, text: said.get(groupId) ?? "" })) };
}

export const useSummary = create<Summary>()((set, get) => {
  /** A run begins; null: one is out already, or the wall is another one. */
  const begin = (wallId: string, provider: KeyProviderId | null) => {
    const now = get().summarising;
    const wall = useWall.getState();
    if ((now.is !== "idle" && now.is !== "asking" && now.is !== "failed") || wall.wallId !== wallId) return null;
    const stop = new AbortController();
    const asked = { stop, timer: setTimeout(() => stop.abort(), ARRANGE_WAIT_MS) };
    waiting = asked;
    const { groups } = sourceOf(wall.state);
    const notes = groups.reduce((sum, group) => sum + group.notes.length, 0);
    set({ summarising: { is: "running", since: Date.now(), groups: groups.length, notes, provider } });
    return asked;
  };
  /** The request is over. Whether its answer still counts: not after „Abbrechen“, not once the wall was left. */
  const over = (asked: NonNullable<typeof waiting>) => {
    clearTimeout(asked.timer);
    if (waiting !== asked) return false;
    waiting = null;
    return true;
  };
  const failed = (failure: SummaryFailure) => set({ summarising: { is: "failed", failure } });
  /** Whether the wall can be summed up as this browser sees it; else why not, said at once and nobody asked. */
  const refusedHere = (): SummaryFailure | null => {
    const { state } = useWall.getState();
    if (stepContextOf(state).seen !== "all" || state.hidden > 0) return { code: "PHASE" };
    return sourceOf(state).groups.length === 0 ? { code: "NO_GROUPS" } : null;
  };

  return {
    summarising: IDLE,
    offer() {
      if (get().summarising.is === "idle") set({ summarising: { is: "asking" } });
    },
    ask(wallId, adminToken, language) {
      const refused = refusedHere();
      if (refused !== null) return failed(refused);
      const asked = begin(wallId, null);
      if (asked === null) return;
      proposeSummary(wallId, adminToken, language, asked.stop.signal).then(
        (answered) => {
          if (!over(asked)) return;
          if (!answered.ok) {
            const { why, resetsAt } = answered;
            return failed({ code: why, ...(resetsAt === undefined ? {} : { resetsAt, at: Date.now() }) });
          }
          const { summary } = answered.answer;
          const groupIds = sourceOf(useWall.getState().state).groups.map((group) => group.groupId);
          // the groups the Worker read first, then any this browser holds that the answer does not name
          const ordered = [
            ...summary.groups.map((group) => group.groupId),
            ...groupIds.filter((groupId) => !summary.groups.some((group) => group.groupId === groupId)),
          ];
          set({ summarising: { is: "preview", draft: draftOf(summary, ordered), fingerprint: summary.fingerprint } });
        },
        () => {
          // the waiting was ended: by „Abbrechen“, which has said so itself, or by the time it may take
          if (over(asked)) failed({ code: "TIMEOUT" });
        },
      );
    },
    askWithKey(wallId, own, language) {
      const refused = refusedHere();
      if (refused !== null) return failed(refused);
      const { question, groups } = sourceOf(useWall.getState().state);
      const asked = begin(wallId, own.provider);
      if (asked === null) return;
      const { signal } = asked.stop;
      const input = {
        question,
        language,
        groups: groups.map((group) => ({ title: group.title, notes: group.notes.map((note) => note.text) })),
      };
      import("../lib/key-run")
        .then(
          ({ summariseWithKey }) => summariseWithKey(own, input, signal),
          () => "LOAD" as const,
        )
        .then(
          (run) => {
            if (!over(asked)) return;
            if (run === "LOAD") return failed({ code: "LOAD", provider: own.provider });
            if (!run.ok) return failed({ code: run.why, provider: own.provider });
            const draft: SummaryDraft = {
              overall: run.texts.overall,
              groups: groups.map((group, at) => ({ groupId: group.groupId, text: run.texts.groups[at] ?? "" })),
            };
            set({ summarising: { is: "preview", draft, fingerprint: summaryFingerprint(groups) } });
          },
          () => {
            if (over(asked)) failed({ code: signal.aborted ? "TIMEOUT" : "UNUSABLE", provider: own.provider });
          },
        );
    },
    cancel() {
      if (get().summarising.is !== "running") return;
      const asked = waiting;
      waiting = null;
      if (asked !== null) {
        clearTimeout(asked.timer);
        asked.stop.abort();
      }
      set({ summarising: IDLE });
    },
    edit(draft) {
      const now = get().summarising;
      if (now.is === "preview") set({ summarising: { ...now, draft } });
    },
    take() {
      const now = get().summarising;
      if (now.is !== "preview") return false;
      const overall = summaryLine(now.draft.overall);
      if (overall === "") return false;
      const wall = useWall.getState();
      // the groups a summary may speak of as they are now: not one deleted, emptied, or made by hand or renamed
      // (locked) while the preview stood; a field of the template stays (summarySource, fieldGroupIds)
      const present = new Set(sourceOf(wall.state).groups.map((group) => group.groupId));
      const groups = now.draft.groups
        .map((group) => ({ groupId: group.groupId, text: summaryLine(group.text) }))
        .filter((group) => group.text !== "" && present.has(group.groupId));
      wall.setSummary({ overall, groups, fingerprint: now.fingerprint });
      set({ summarising: IDLE });
      return true;
    },
    close() {
      const now = get().summarising;
      if (now.is === "running") return get().cancel();
      set({ summarising: IDLE });
    },
    reset() {
      const asked = waiting;
      waiting = null;
      if (asked !== null) {
        clearTimeout(asked.timer);
        asked.stop.abort();
      }
      set({ summarising: IDLE });
    },
  };
});

// The wall was left or is gone, or it has forgotten this person: nothing of a run stays.
useWall.subscribe((wall, before) => {
  if (wall.wallId !== before.wallId || wall.state.deleted || wall.erased) {
    if (useSummary.getState().summarising.is !== "idle") useSummary.getState().reset();
  }
});
