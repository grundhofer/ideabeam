// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as z from "zod/mini";

// Custom templates („Eigene Vorlagen“, PLAN.md 7.2, no. 40): beside the six templates of the catalogue
// (domain/template.ts) the moderation may define the fields itself, „Eigene Felder“: two to eight fields, each a title
// and, if it likes, one line of what belongs there. Everything else is what a template does: the fields are locked
// groups, the wall's template row says which group stands for which field, the gaps, the field prompt inside an empty
// field, „In Felder ordnen“ and the export work alike.
//
// The difference is where the words live. A template of the catalogue names its fields by keys, and the words are
// the catalogue's, in German and English (templates/texts.ts): the export and a browser of another language read
// them in their own. A custom template's titles and prompts are the wall's own text, typed by the moderation like a
// note: they stand in the template row itself (`customFieldSchema`), in the language they were typed in, and are
// never translated. Their keys are their places (`customKey`): „f1“ for the first.
//
// When is a custom template „the same again“? When its fields are the same list: the same titles and the same
// prompts, in the same order (`sameCustomFields`). Then, as with a template of the catalogue, only the fields whose
// group was deleted are made anew. Any other list is another template: its fields are made, and the old ones go as
// the fields of any template before go (domain/fields.ts).

/** The id a custom template goes by, where the catalogue's ids stand (`WallTemplate.id`). */
export const CUSTOM_TEMPLATE = "eigene" as const;

/** The fewest and the most fields of a custom template. */
export const CUSTOM_FIELDS_MIN = 2;
export const CUSTOM_FIELDS_MAX = 8;
/** How long a field's title is at most: a group's title (protocol.ts, GROUP_TITLE_MAX), since it is one. */
export const CUSTOM_TITLE_MAX = 60;
/** How long a field's prompt is at most: one line. */
export const CUSTOM_PROMPT_MAX = 120;

/** One line: no control character, no line or paragraph separator. */
const ONE_LINE = /^[^\p{Cc}\u2028\u2029]*$/u;

/** A field of a custom template as the moderation sends it: its title (required) and its prompt ("" for none). */
export const customFieldSchema = z.strictObject({
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(CUSTOM_TITLE_MAX), z.regex(ONE_LINE)),
  prompt: z.string().check(z.trim(), z.maxLength(CUSTOM_PROMPT_MAX), z.regex(ONE_LINE)),
});
export type CustomField = z.infer<typeof customFieldSchema>;

/** How two titles are told apart: case and the spaces around them do not count. Two fields may not share a title, or
 *  nobody could tell them apart on the wall, in the gaps' sentence or in the AI's themes. */
export function customTitleKey(title: string): string {
  return title.trim().toLocaleLowerCase("de");
}

/** The fields of a custom template: CUSTOM_FIELDS_MIN to CUSTOM_FIELDS_MAX, each title once. */
export const customFieldsSchema = z.array(customFieldSchema).check(
  z.minLength(CUSTOM_FIELDS_MIN),
  z.maxLength(CUSTOM_FIELDS_MAX),
  z.refine((fields) => new Set(fields.map((field) => customTitleKey(field.title))).size === fields.length),
);

/** The key of a custom template's field: its place, from 1. */
export function customKey(at: number): string {
  return `f${at + 1}`;
}

/** How many of a custom template's fields stand side by side: up to three in one row, four as two by two, five and six
 *  in rows of three, seven and eight in rows of four (a shorter last row is centred, domain/template.ts). */
export function customColumns(count: number): number {
  if (count <= 3) return Math.max(1, count);
  if (count === 4) return 2;
  return count <= 6 ? 3 : 4;
}

/** Whether two lists of a custom template's fields say the same: the same titles and prompts, in the same order. */
export function sameCustomFields(
  a: ReadonlyArray<{ title: string; prompt: string }>,
  b: ReadonlyArray<{ title: string; prompt: string }>,
): boolean {
  return (
    a.length === b.length &&
    a.every((field, at) => {
      const other = b[at];
      return (
        other !== undefined && other.title.trim() === field.title.trim() && other.prompt.trim() === field.prompt.trim()
      );
    })
  );
}

/** What is wrong with one field of a list as the moderation types it: its title is missing, too long or another
 *  field's; its prompt is too long. */
export type CustomFieldFault = { title?: "missing" | "tooLong" | "twice"; prompt?: "tooLong" };

/** What is wrong with the list as typed, field by field in its order (an empty object where a field is right), or
 *  null: it can be sent. Fewer than CUSTOM_FIELDS_MIN fields is no fault of a field: the form never offers fewer. */
export function customFieldFaults(fields: ReadonlyArray<{ title: string; prompt: string }>): CustomFieldFault[] | null {
  const seen = new Set<string>();
  let any = false;
  const faults = fields.map((field) => {
    const fault: CustomFieldFault = {};
    const title = field.title.trim();
    const key = customTitleKey(title);
    if (title === "") fault.title = "missing";
    else if (title.length > CUSTOM_TITLE_MAX) fault.title = "tooLong";
    else if (seen.has(key)) fault.title = "twice";
    if (title !== "") seen.add(key);
    if (field.prompt.trim().length > CUSTOM_PROMPT_MAX) fault.prompt = "tooLong";
    if (fault.title !== undefined || fault.prompt !== undefined) any = true;
    return fault;
  });
  return any ? faults : null;
}
