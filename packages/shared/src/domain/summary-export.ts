// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ArrangeLanguage } from "../protocol.js";
import { summarySource, summaryStale, type WallSummary } from "./summary.js";

// The summary in the export (domain/export.ts, PLAN.md 7.2, no. 39): a section „Zusammenfassung“ under the head of
// the file, which says that the AI wrote it and the moderation took it over, and the sentences about a group under its
// heading. Where the groups have changed since the summary was made, a line says so, as the wall does. The texts are
// the AI's as the moderation left them: escaped like every text a person typed.

const WORDS = {
  de: {
    heading: "Zusammenfassung",
    made: "Von der KI geschrieben und von der Moderation übernommen.",
    stale:
      "Die Zusammenfassung ist älter als der Stand der Wand: Gruppen oder ihre Zettel haben sich seitdem geändert.",
    group: (text: string) => `Zusammenfassung der KI: ${text}`,
  },
  en: {
    heading: "Summary",
    made: "Written by the AI and taken over by the moderation.",
    stale: "The summary is older than the wall: groups or their notes have changed since.",
    group: (text: string) => `AI summary: ${text}`,
  },
} as const;

/** The section of the summary, with an empty line after it; none without a summary. The groups and notes are those of
 *  the file (what its reader may see): from them the line that the summary is older than the wall. */
export function summaryLines(
  summary: WallSummary | null | undefined,
  groups: ReadonlyArray<{ id: string; title: string; ord: number; locked?: boolean }>,
  notes: ReadonlyArray<{ id: string; text: string; groupId: string | null; createdAt: number }>,
  language: ArrangeLanguage,
  escape: (text: string) => string,
  fields: readonly string[] = [],
): string[] {
  if (summary === null || summary === undefined) return [];
  const words = WORDS[language];
  const lines = [`## ${words.heading}`, "", `_${words.made}_`, ""];
  if (summaryStale(summary, summarySource(groups, notes, fields))) lines.push(`_${words.stale}_`, "");
  lines.push(escape(summary.overall), "");
  return lines;
}

/** The line under a group's heading with the summary's sentences about it, and an empty line; none where the summary
 *  says nothing about the group. */
export function groupSummaryLines(
  summary: WallSummary | null | undefined,
  groupId: string,
  language: ArrangeLanguage,
  escape: (text: string) => string,
): string[] {
  const text = summary?.groups.find((group) => group.groupId === groupId)?.text;
  return text === undefined ? [] : [`_${WORDS[language].group(escape(text))}_`, ""];
}
