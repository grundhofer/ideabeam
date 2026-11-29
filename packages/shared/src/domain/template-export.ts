// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ArrangeLanguage } from "../protocol.js";
import { templateTexts } from "../templates/texts.js";
import { CUSTOM_TEMPLATE } from "./custom-template.js";
import { fieldPrompt, inLanguage } from "./fields.js";
import { fieldGaps, THIN_BELOW, type WallTemplate } from "./template.js";

// The template in the export (domain/export.ts, PLAN.md 7.2, no. 36): the notes stand under their field like under
// every group (a field is a group); what the template adds is a line with its name and description above the
// fields, a line that names the fields still empty and thin, and, in an empty field, the line that it is empty and
// what belongs there. While notes are hidden a person's file holds their own notes, and a field that looks empty
// to them may not be: then no line about the gaps. The template's name, description and prompts are the catalogue's
// words and stand in the export's language; the fields' titles are the groups' and stand as the wall has them. A
// custom template („Eigene Felder“) has no description, and its prompts are the wall's own text, as they were typed.

const WORDS = {
  de: {
    template: "Vorlage",
    custom: "Eigene Felder",
    empty: (prompt: string) => (prompt === "" ? "Leeres Feld." : `Leeres Feld. Hierher gehört: ${prompt}`),
    gaps: (empty: string[], all: number) =>
      `${empty.length} von ${all} ${all === 1 ? "Feld" : "Feldern"} leer: ${empty.join(", ")}.`,
    noGaps: (all: number) => (all === 1 ? "Das Feld ist gefüllt." : `Alle ${all} Felder sind gefüllt.`),
    thin: (thin: string[]) => `Weniger als ${THIN_BELOW} Zettel in: ${thin.join(", ")}.`,
  },
  en: {
    template: "Template",
    custom: "Own fields",
    empty: (prompt: string) => (prompt === "" ? "Empty field." : `Empty field. What belongs here: ${prompt}`),
    gaps: (empty: string[], all: number) =>
      `${empty.length} of ${all} ${all === 1 ? "field" : "fields"} empty: ${empty.join(", ")}.`,
    noGaps: (all: number) => (all === 1 ? "The field is filled." : `All ${all} fields are filled.`),
    thin: (thin: string[]) => `Fewer than ${THIN_BELOW} notes in: ${thin.join(", ")}.`,
  },
} as const;

/** The lines the template adds above the fields: its name and description, and, where the file holds every note,
 *  which fields are empty and which thin. `escape` makes typed text safe for Markdown (a field's title is a group's,
 *  which a person may have renamed). */
export function templateLines(
  template: WallTemplate,
  groups: ReadonlyArray<{ id: string; title: string }>,
  notes: ReadonlyArray<{ groupId: string | null }>,
  language: ArrangeLanguage,
  writing: boolean,
  escape: (text: string) => string,
): string[] {
  const words = WORDS[language];
  // the template's name and description are the catalogue's words, not the wall's: in the export's language
  const head =
    template.id === CUSTOM_TEMPLATE
      ? `**${words.template}: ${words.custom}**`
      : `**${words.template}: ${escape(templateTexts(language, template.id).name)}** ${escape(templateTexts(language, template.id).short)}`;
  const lines = [head, ""];
  if (writing) return lines;
  const titles = new Map(groups.map((group) => [group.id, group.title]));
  const gaps = fieldGaps(template, groups, notes);
  if (gaps.length === 0) return lines;
  const named = (fill: "empty" | "thin") =>
    gaps.filter((gap) => gap.fill === fill).map((gap) => escape(titles.get(gap.groupId) ?? gap.key));
  const empty = named("empty");
  const thin = named("thin");
  const said = [empty.length === 0 ? words.noGaps(gaps.length) : words.gaps(empty, gaps.length)];
  if (thin.length > 0) said.push(words.thin(thin));
  lines.push(`_${said.join(" ")}_`, "");
  return lines;
}

/** The line in an empty field: that it is empty and what belongs there. null: the group is no field. */
export function emptyFieldLine(
  template: WallTemplate | null | undefined,
  groupId: string,
  language: ArrangeLanguage,
  escape: (text: string) => string,
): string | null {
  const field = template?.fields.find((one) => one.groupId === groupId);
  if (template === null || template === undefined || field === undefined) return null;
  return WORDS[language].empty(escape(fieldPrompt(inLanguage(template, language), field.key)));
}
