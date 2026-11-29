// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as z from "zod/mini";
import { hexIdSchema } from "../ids.js";
import type { RejectCode } from "../protocol.js";

// „KI-Zusammenfassung“ (PLAN.md 7.2, no. 39): the AI sums up what a wall found. The moderation asks for it once the
// wall holds groups with notes and every note is seen by everybody; the AI writes one or two sentences for each group
// and two to four for the whole wall, from the question, the groups' titles and the notes' texts alone (never a name:
// a note goes to the AI without its writer, as with „Ordnen“). The texts stand as a preview in the moderation's
// browser, where each can be changed; „Übernehmen“ stores them in the wall and tells everybody
// (`admin.summary.set`, `summary.changed`), and the moderation can take the summary away again (the same command with
// none).
//
// A summary is one row of the wall (`meta 'summary'`, with the number of the change that wrote it). Beside its texts it
// keeps a fingerprint of the groups it was made from (`summaryFingerprint`): their ids, their titles and their notes.
// Every browser works the fingerprint of the wall as it holds it out for itself and says, in a quiet line, that the
// summary is older than the wall once the two differ. That costs no row: nothing is written when a note changes.

/** How long the sentences about one group are at most, in characters. The AI is asked for one or two. */
export const SUMMARY_GROUP_MAX = 400;
/** How long the summary of the whole wall is at most, in characters. The AI is asked for two to four sentences. */
export const SUMMARY_OVERALL_MAX = 1000;
/** How many groups a summary speaks of at most: as many as a wall may have (MAX_GROUPS, protocol.ts; a test holds the
 *  two equal, since this file cannot read the protocol's values without a cycle of imports). */
export const SUMMARY_GROUPS_MAX = 80;

/** A text of a summary: one line, no control characters, at least one character, at most `max`. */
const summaryText = (max: number) =>
  z.string().check(z.trim(), z.minLength(1), z.maxLength(max), z.regex(/^[^\p{Cc}\u2028\u2029]*$/u));

/** The fingerprint of the groups a summary was made from: 14 hex digits (`summaryFingerprint`). */
export const summaryFingerprintSchema = z.string().check(z.regex(/^[0-9a-f]{14}$/));

/** A wall's summary: the whole wall in a few sentences, the sentences about each group that got some (by the group's
 *  id, each group once), and the fingerprint of the groups it was made from. */
export const wallSummarySchema = z.object({
  overall: summaryText(SUMMARY_OVERALL_MAX),
  groups: z.array(z.object({ groupId: hexIdSchema, text: summaryText(SUMMARY_GROUP_MAX) })).check(
    z.maxLength(SUMMARY_GROUPS_MAX),
    z.refine((groups) => new Set(groups.map((group) => group.groupId)).size === groups.length),
  ),
  fingerprint: summaryFingerprintSchema,
});
export type WallSummary = z.infer<typeof wallSummarySchema>;

/** A group as the AI is told of it: its id (which never enters a prompt), its title, and its notes' ids and texts. */
export interface SummaryGroup {
  groupId: string;
  title: string;
  notes: Array<{ id: string; text: string }>;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** What a summary is made from: every group that holds a note, in the order of the list (`ord`, then id), each with
 *  its notes in the order they were made (then id). A note whose group is not on the wall lies in none. A locked
 *  group, one a person made by hand or renamed, is left out with its notes: its notes never go to the AI (the privacy
 *  notice, 3.4 „Ohne KI“; the owner's word of 2026-11-29, PLAN.md 7.2, no. 39). The fields of the wall's template
 *  (`fields`, `fieldGroupIds`) are locked too, but made by the template, not by hand: they are summed up. The Worker
 *  reads it from the wall, a browser with its own key from the wall as it shows it: both through this, so both send
 *  the same and get the same fingerprint. */
export function summarySource(
  groups: ReadonlyArray<{ id: string; title: string; ord: number; locked?: boolean }>,
  notes: ReadonlyArray<{ id: string; text: string; groupId: string | null; createdAt: number }>,
  fields: readonly string[] = [],
): SummaryGroup[] {
  const members = new Map<string, Array<{ id: string; text: string; createdAt: number }>>();
  for (const note of notes) {
    if (note.groupId === null) continue;
    members.set(note.groupId, [...(members.get(note.groupId) ?? []), note]);
  }
  return [...groups]
    .sort((a, b) => a.ord - b.ord || byId(a, b))
    .flatMap((group) => {
      if (group.locked === true && !fields.includes(group.id)) return [];
      const held = members.get(group.id);
      if (held === undefined || held.length === 0) return [];
      const sorted = [...held].sort((a, b) => a.createdAt - b.createdAt || byId(a, b));
      return [{ groupId: group.id, title: group.title, notes: sorted.map(({ id, text }) => ({ id, text })) }];
    });
}

/** cyrb53: a fast 53-bit hash of a text. Not a protection against anybody: it tells two states of a wall apart, and a
 *  person who could forge a collision gains a missing line at most. */
function hash53(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** The fingerprint of the groups a summary speaks of: which groups hold notes, their titles, and which notes they hold
 *  with what text. Not their order or their places: moving a group on the surface or in the list leaves a summary as
 *  true as it was. 14 hex digits. */
export function summaryFingerprint(source: readonly SummaryGroup[]): string {
  const parts = [...source]
    .sort((a, b) => (a.groupId < b.groupId ? -1 : a.groupId > b.groupId ? 1 : 0))
    .map((group) => [group.groupId, group.title, [...group.notes].sort(byId).map((note) => [note.id, note.text])]);
  return hash53(JSON.stringify(parts)).toString(16).padStart(14, "0");
}

/** Whether a summary is older than the wall: the groups it was made from are not the groups the wall holds now. */
export function summaryStale(summary: Pick<WallSummary, "fingerprint">, source: readonly SummaryGroup[]): boolean {
  return summary.fingerprint !== summaryFingerprint(source);
}

/** Whether two summaries say the same. */
export function sameSummary(a: WallSummary | null, b: WallSummary | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.overall === b.overall &&
    a.fingerprint === b.fingerprint &&
    a.groups.length === b.groups.length &&
    a.groups.every((group, at) => b.groups[at]?.groupId === group.groupId && b.groups[at]?.text === group.text)
  );
}

/** What the moderation's `admin.summary.set` makes of the wall's summary. */
export type SummaryDecision =
  { kind: "refused"; code: RejectCode } | { kind: "unchanged" } | { kind: "changed"; summary: WallSummary | null };

/** The moderation's alone. A summary is taken only while every note is seen by everybody (`seenByAll`): it goes to
 *  everybody, and it speaks of every group. Its sentences about a group the wall no longer has are left out (the group
 *  was deleted while the moderation looked at the preview); the fingerprint then tells everybody that the summary is
 *  older than the wall. So are its sentences about a locked group that is no field of the wall's template (`fields`,
 *  `fieldGroupIds`): a person made it by hand or renamed it, maybe while the preview stood, and the AI's sentences
 *  never speak of such a group (`summarySource`). Taking it away (none) is always allowed to the moderation. */
export function decideSummarySet(
  current: WallSummary | null,
  next: WallSummary | null,
  by: { role: "admin" | "member" },
  wall: { seenByAll: boolean; groups: ReadonlyArray<{ id: string; locked?: boolean }>; fields: readonly string[] },
): SummaryDecision {
  if (by.role !== "admin") return { kind: "refused", code: "NOT_ADMIN" };
  if (next === null) return current === null ? { kind: "unchanged" } : { kind: "changed", summary: null };
  if (!wall.seenByAll) return { kind: "refused", code: "PHASE" };
  const allowed = new Set(
    wall.groups.filter((group) => group.locked !== true || wall.fields.includes(group.id)).map((group) => group.id),
  );
  const summary: WallSummary = {
    overall: next.overall.trim(),
    groups: next.groups
      .filter((group) => allowed.has(group.groupId))
      .map((group) => ({ groupId: group.groupId, text: group.text.trim() })),
    fingerprint: next.fingerprint,
  };
  return sameSummary(current, summary) ? { kind: "unchanged" } : { kind: "changed", summary };
}

/** A text of the moderation's as a summary keeps it: on one line, without control characters, trimmed. A textarea
 *  lets a person break lines; the summary is one paragraph per group. */
export function summaryLine(text: string): string {
  return text
    .replace(/[\p{Cc}\u2028\u2029]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}
