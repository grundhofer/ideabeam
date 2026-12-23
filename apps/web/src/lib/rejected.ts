// rejected.ts: why a change was not taken, as a sentence: its key in the string tables (`reject.*`). One for every
// reason a change to a wall's notes and groups, or a step of the moderation (revealing, the clock, arranging), can
// meet: the wall's own reject codes (protocol.ts), the rate limit, a change that waited for a connection behind too
// many others, and every way „Ordnen“ ends without a proposal (lib/api.ts, store/arrange.ts), at the app's own
// service and at the moderation's provider.
import { providerOf, type KeyProviderId, type ProviderFailure } from "@ideabeam/arrange";
import type { ArrangeFailure } from "./api";
import type { Rejected } from "../store/wall";

export type RejectKey =
  | "notAuthorEdit"
  | "notAuthorDelete"
  | "notFound"
  | "notFoundGroup"
  | "limit"
  | "limitGroups"
  | "conflict"
  | "invalid"
  | "phaseGroups"
  | "phaseClock"
  | "phaseArrange"
  | "staleClock"
  | "staleStep"
  | "staleUndo"
  | "phaseBallot"
  | "staleBallot"
  | "phaseTeams"
  | "staleTeams"
  | "invalidTeams"
  | "invalidAgenda"
  | "staleAgenda"
  | "phaseSheet"
  | "staleSheet"
  | "daySpent"
  | "notAdmin"
  | "rateLimit"
  | "lost"
  | "applyChanged"
  | "arrangeNothing"
  | "arrangeBudget"
  | "arrangeBudgetNoTime"
  | "arrangeRuns"
  | "arrangeFailed"
  | "arrangeUnavailable"
  | "arrangeNetwork"
  | "arrangeTimeout"
  | "arrangeUnknown"
  | "arrangeNothingLeft"
  | "fieldsNone"
  | "fieldsNonePlaced"
  | "invalidTemplate"
  | "keyRefused"
  | "keyRefusedBrowser"
  | "keyNoCredit"
  | "keyRateLimited"
  | "keyRejected"
  | "keyDeclined"
  | "keyUnreachable"
  | "keyUnusable"
  | "keyTimeout"
  | "keyLoad"
  | "duplicatesNothing"
  | "duplicatesPhase"
  | "duplicatesRuns"
  | "duplicatesFailed"
  | "duplicatesUnavailable"
  | "duplicatesTimeout"
  | "duplicatesUnknown"
  | "mergeChanged"
  | "phaseMerge"
  | "staleMergeUndo"
  | "limitMergeUndo"
  | "undoGone"
  | "undoPhase"
  | "summaryNoGroups"
  | "summaryPhase"
  | "summaryBudget"
  | "summaryBudgetNoTime"
  | "summaryRuns"
  | "summaryFailed"
  | "summaryUnavailable"
  | "summaryTimeout"
  | "summaryUnknown"
  | "summaryKeyNoCredit"
  | "summaryKeyRejected"
  | "summaryKeyDeclined"
  | "summaryKeyUnusable"
  | "summaryKeyTimeout"
  | "summaryKeyLoad";

export function rejectKey(rejected: Rejected): RejectKey {
  // „Ordnen“ gave no proposal: the Worker's reasons, and the app's own
  if (rejected.command === "arrange") return arrangeKey(rejected.code, rejected.resetsAt !== undefined);
  // the same with the moderation's own key: what its provider said, and the app's own reasons
  if (rejected.command === "arrange.key") return ownKeyKey(rejected);
  // „Doppelte suchen“ gave no sets (PLAN.md 7.2, no. 41): its own sentences where „Ordnen“'s would speak of ordering,
  // the same ones where they speak of the AI's budget or the connection; with the moderation's own key, its provider's
  if (rejected.command === "duplicates") return duplicatesKey(rejected.code, rejected.resetsAt !== undefined);
  if (rejected.command === "duplicates.key") {
    return rejected.code === "TIMEOUT" || rejected.code === "UNUSABLE"
      ? "duplicatesFailed"
      : ownKeyKey({ ...rejected, command: "arrange.key" });
  }
  const { code, command } = rejected;
  // a merge the wall did not take, or did not take back
  const merging = command === "admin.notes.merge" || command === "admin.merge.undo";
  // an arrangement the wall did not take, or did not take back
  const applying = command === "admin.arrange.apply" || command === "admin.fields.apply";
  const undoing = command === "admin.arrange.undo";
  // „Rückgängig“ of a deletion: the wall no longer keeps it, or it is in a step that takes no notes by now
  if (command === "delete.undo" && code === "NOT_FOUND") return "undoGone";
  if (command === "delete.undo" && code === "PHASE") return "undoPhase";
  switch (code) {
    case "NOT_AUTHOR":
      // deleting is the author's or the moderation's, the text the author's alone
      return command === "note.delete" ? "notAuthorDelete" : "notAuthorEdit";
    case "NOT_FOUND":
      // An arrangement named a note that is gone: the browser lays the proposal out again and sends it once more
      // (store/arrange.ts); this is the second refusal. A group that is gone: only a change to the group itself
      // meets this (a note dropped into it simply has none).
      if (merging) return "mergeChanged";
      if (applying) return "applyChanged";
      return command === "group.update" ? "notFoundGroup" : "notFound";
    case "LIMIT":
      // taking a merge back would bring the wall over its notes' limit: others wrote notes since
      if (command === "admin.merge.undo") return "limitMergeUndo";
      // an arrangement makes groups, never notes: the limit it can meet is the groups'
      return command === "group.create" || applying ? "limitGroups" : "limit";
    case "CONFLICT":
      // an arrangement touched what is a person's by then (a note in a group made by hand or renamed): refused
      // twice, as above
      // a merge named a note a vote or a record names by now: refused twice, as above
      if (merging) return "mergeChanged";
      return applying ? "applyChanged" : "conflict";
    case "INVALID":
      // teams that are not the same people (the moderation's view was behind)
      if (command === "admin.agenda.set") return "invalidAgenda";
      // a template for a method with fields of its own (the wall does not offer it)
      if (command === "admin.template.set") return "invalidTemplate";
      return command === "admin.teams.set" ? "invalidTeams" : "invalid";
    case "PHASE":
      // The step does not take it: a group or an arrangement while the notes are hidden (the wall offers neither
      // then), or a control of the clock that crossed somebody else's step move.
      if (command?.startsWith("group.")) return "phaseGroups";
      // a ballot after the moderation counted, or counting that crossed a step move
      if (command === "ballot.cast" || command === "admin.step.count") return "phaseBallot";
      if (applying || undoing) return "phaseArrange";
      // a merge, or its undo, that crossed a step into which not everybody sees every note
      if (merging) return "phaseMerge";
      // the teams crossed a step move: the wall is in a step without teams by now
      if (command === "admin.teams.set") return "phaseTeams";
      // „Nächster Zettel“ that crossed a step move, „Nächste Runde“ that crossed the last round or a step move
      if (command === "admin.turn.next" || command === "admin.round.next") return "staleStep";
      // ideas for a sheet that is no longer in front of the writer: the wall left the rounds meanwhile
      if (command === "sheet.write") return "phaseSheet";
      // a summary taken over while notes are hidden from somebody (the wall went back meanwhile)
      if (command === "admin.summary.set") return "summaryPhase";
      return command?.startsWith("admin.clock.") ? "phaseClock" : "invalid";
    case "STALE":
      // An arrangement that is no longer the wall's last one cannot be taken back. A step move made for a step the
      // wall has left meanwhile (another tab of the moderation moved first). Else: a control of the clock that was
      // made for a clock another control has changed meanwhile.
      if (undoing) return "staleUndo";
      // a merge that is no longer the wall's last one
      if (command === "admin.merge.undo") return "staleMergeUndo";
      // a ballot made in a step the wall has left meanwhile
      if (command === "ballot.cast") return "staleBallot";
      // teams made for teams that changed meanwhile (somebody came late, another tab of the moderation swapped)
      if (command === "admin.teams.set") return "staleTeams";
      // an agenda made for one the wall has left: it began a method meanwhile, or another tab changed it (stage M7)
      if (command === "admin.agenda.set") return "staleAgenda";
      if (command === "admin.step.count" || command === "admin.turn.next") return "staleStep";
      // ideas made in a round the wall has left meanwhile („Brainwriting 6-3-5“), or „Nächste Runde“ pressed twice
      if (command === "sheet.write") return "staleSheet";
      if (command === "admin.round.next") return "staleStep";
      return command === "admin.step.go" ? "staleStep" : "staleClock";
    case "DAY_SPENT":
      // the wall's brake: its day's changes are written; the sentence names the time it goes on (`resetsAt`)
      return "daySpent";
    case "NOT_ADMIN":
      return "notAdmin";
    case "RATE_LIMIT":
      return "rateLimit";
    case "LOST":
      return "lost";
  }
}

/** The sentence of „Ordnen“ that gave no proposal. Each names what now: when it goes on, to try again, or to
 *  arrange by hand, which always works. An answer the app does not know (a wall the Worker does not find, a request
 *  it calls malformed or too large, anything else) shares one sentence that is true of all of them. `timed`: the
 *  answer says when it goes on (`resetsAt`). */
function arrangeKey(code: Extract<Rejected, { command: "arrange" }>["code"], timed: boolean): RejectKey {
  switch (code) {
    case "NOTHING_TO_ARRANGE":
      return "arrangeNothing";
    case "AI_BUDGET_SPENT":
      // The product's own budget of 24 hours says when the run fits again. Without a time it was Cloudflare that
      // refused, whose allowance all products of the account share: the app does not know when that frees up, and
      // says so
      return timed ? "arrangeBudget" : "arrangeBudgetNoTime";
    case "WALL_RUNS_SPENT":
      return "arrangeRuns";
    case "AI_FAILED":
      return "arrangeFailed";
    case "AI_UNAVAILABLE":
      return "arrangeUnavailable";
    case "PHASE":
      return "phaseArrange";
    case "NOT_ADMIN":
      return "notAdmin";
    case "NETWORK":
      return "arrangeNetwork";
    case "TIMEOUT":
      return "arrangeTimeout";
    case "NOTHING_LEFT":
      return "arrangeNothingLeft";
    // „In Felder ordnen“ (PLAN.md 7.2, no. 36): the wall has no fields any more, or the AI put no note into one
    case "NO_FIELDS":
      return "fieldsNone";
    case "NONE_PLACED":
      return "fieldsNonePlaced";
    // a reason of „Zusammenfassen“ alone (summaryKey): never the answer of „Ordnen“
    case "NO_GROUPS":
    case "WALL_NOT_FOUND":
    case "INVALID_REQUEST":
    case "UNKNOWN":
      return "arrangeUnknown";
  }
}

/** The sentence of „Doppelte suchen“ that gave no sets. Where it is the same as for „Ordnen“ (the AI's budget, the
 *  connection, the moderation's token), „Ordnen“'s sentence. `timed`: the answer says when it goes on. */
function duplicatesKey(code: Extract<Rejected, { command: "duplicates" }>["code"], timed: boolean): RejectKey {
  switch (code) {
    case "NOTHING_TO_ARRANGE":
      return "duplicatesNothing";
    case "PHASE":
      return "duplicatesPhase";
    case "WALL_RUNS_SPENT":
      return "duplicatesRuns";
    case "AI_FAILED":
      return "duplicatesFailed";
    case "AI_UNAVAILABLE":
      return "duplicatesUnavailable";
    case "TIMEOUT":
      return "duplicatesTimeout";
    case "AI_BUDGET_SPENT":
      return timed ? "arrangeBudget" : "arrangeBudgetNoTime";
    case "NOT_ADMIN":
      return "notAdmin";
    case "NETWORK":
      return "arrangeNetwork";
    case "NO_FIELDS":
    case "NO_GROUPS":
    case "WALL_NOT_FOUND":
    case "INVALID_REQUEST":
    case "UNKNOWN":
      return "duplicatesUnknown";
  }
}

/** The sentence of „Ordnen“ with the moderation's own key that gave no proposal. Each names the provider and what
 *  now, and nothing of what the provider wrote: its words may quote the key or a note. A key that is refused has
 *  two sentences: Anthropic also refuses a valid key of an account that keeps no data there, when it comes from a
 *  browser, and the sentence for Anthropic says so. */
function ownKeyKey({ code, provider }: Extract<Rejected, { command: "arrange.key" }>): RejectKey {
  switch (code) {
    case "KEY_REFUSED":
      return provider !== "custom" && providerOf(provider).facts.refusesBrowserWithoutRetention
        ? "keyRefusedBrowser"
        : "keyRefused";
    case "NO_CREDIT":
      return "keyNoCredit";
    case "RATE_LIMITED":
      return "keyRateLimited";
    case "REJECTED":
      return "keyRejected";
    case "DECLINED":
      return "keyDeclined";
    case "UNREACHABLE":
      return "keyUnreachable";
    case "UNUSABLE":
      return "keyUnusable";
    case "TIMEOUT":
      return "keyTimeout";
    case "LOAD":
      return "keyLoad";
  }
}

/** Why „Zusammenfassen“ gave no summary (PLAN.md 7.2, no. 39, store/summary.ts): at the app's own service, with what
 *  the Worker said beside the reason (`resetsAt`, where a budget is spent and the product knows when it frees up), or
 *  at the moderation's provider, named. */
export type SummaryFailure =
  | { code: ArrangeFailure | "TIMEOUT"; resetsAt?: number; at?: number }
  | { code: ProviderFailure | "TIMEOUT" | "LOAD"; provider: KeyProviderId };

/** The sentence of „Zusammenfassen“ that gave no summary. Its own words where those of „Ordnen“ would say to arrange by
 *  hand; those of „Ordnen“ where they are true of any request (the connection, the key, the provider's limits). */
export function summaryKey(failure: SummaryFailure): RejectKey {
  if ("provider" in failure) {
    switch (failure.code) {
      case "NO_CREDIT":
        return "summaryKeyNoCredit";
      case "REJECTED":
        return "summaryKeyRejected";
      case "DECLINED":
        return "summaryKeyDeclined";
      case "UNUSABLE":
        return "summaryKeyUnusable";
      case "TIMEOUT":
        return "summaryKeyTimeout";
      case "LOAD":
        return "summaryKeyLoad";
      default:
        return ownKeyKey({ code: failure.code, command: "arrange.key", provider: failure.provider });
    }
  }
  switch (failure.code) {
    case "NO_GROUPS":
      return "summaryNoGroups";
    case "PHASE":
      return "summaryPhase";
    case "AI_BUDGET_SPENT":
      return failure.resetsAt === undefined ? "summaryBudgetNoTime" : "summaryBudget";
    case "WALL_RUNS_SPENT":
      return "summaryRuns";
    case "AI_FAILED":
      return "summaryFailed";
    case "AI_UNAVAILABLE":
      return "summaryUnavailable";
    case "NOT_ADMIN":
      return "notAdmin";
    case "NETWORK":
      return "arrangeNetwork";
    case "TIMEOUT":
      return "summaryTimeout";
    default:
      return "summaryUnknown";
  }
}
