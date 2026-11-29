// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as z from "zod/mini";
import { hexIdSchema } from "../ids.js";
import {
  CUSTOM_FIELDS_MAX,
  CUSTOM_FIELDS_MIN,
  CUSTOM_TEMPLATE,
  customColumns,
  customFieldSchema,
  customFieldsSchema,
} from "./custom-template.js";

// Templates with gap hints („Vorlagen mit Lücken-Hinweis“, PLAN.md 7.2, no. 36): a wall may begin with fixed fields
// on its surface, regions with a title and a one-line prompt of what belongs there. A template is no method: it has
// no steps and changes nothing of what a step allows. A free wall and a wall of a method may use one, but not a
// method that brings fields of its own („Annahmen prüfen“, `Method.fields`): that method is its own template.
//
// The fields are groups like those of „Annahmen prüfen“ (stage M6): made with the wall (or when the moderation
// changes the template), locked, titled in the language the moderation's browser named, laid out by
// `templateBoxes`. What makes them fields is the wall's template row (`meta 'template'`, `WallTemplate`): which
// template, in which language, and which group stands for which field. From then on they are groups that may be
// renamed, moved, resized and deleted; a field whose group is gone is no field any more.
//
// What the template adds beside the groups is said here and nowhere else, as pure functions: where the fields lie,
// which of them are still empty or thin (`fieldGaps`, `THIN_BELOW`), and the field each group stands for. The words
// (names, descriptions, titles, prompts) stand in templates/texts.ts, in German and English, our own wording: no
// template names a third party's canvas or method (docs/recherche-methoden.md: Strategyzer asks to be contacted for
// software use of its canvas, the Lean Canvas's licence is unclear).

/** The templates, in the order of the choice on `/neu`. */
export const TEMPLATE_IDS = ["staerken", "problem", "ziel", "stakeholder", "geschaeftsidee", "retro"] as const;
export const templateIdSchema = z.enum(TEMPLATE_IDS);
export type TemplateId = z.infer<typeof templateIdSchema>;

/** How a template's fields lie: in rows of `columns`, read row by row, a shorter last row centred. */
export interface Template {
  /** The keys of its fields, in their order: their words are in templates/texts.ts. */
  fields: readonly string[];
  /** How many fields stand side by side. */
  columns: number;
}

export const TEMPLATES: Readonly<Record<TemplateId, Template>> = {
  // a structure for collecting, not an analysis: the description says so (templates/texts.ts)
  staerken: { fields: ["strengths", "weaknesses", "opportunities", "risks"], columns: 2 },
  // read from left to right: the problem, why it arises, what it leads to, what helps
  problem: { fields: ["problem", "causes", "effects", "solutions"], columns: 4 },
  ziel: { fields: ["goal", "obstacles", "resources", "next"], columns: 2 },
  // influence from top to bottom, interest from left to right: the four quadrants, read row by row
  stakeholder: { fields: ["satisfy", "involve", "watch", "inform"], columns: 2 },
  // our own one-page structure of a business idea, named after no canvas
  geschaeftsidee: {
    fields: ["customers", "problem", "solution", "benefit", "channels", "costs", "revenue"],
    columns: 4,
  },
  retro: { fields: ["good", "bad", "idea", "thanks"], columns: 4 },
};

/** The languages a template's words are written in: the moderation's browser names one. */
export const templateLanguageSchema = z.enum(["de", "en"]);
export type TemplateLanguage = z.infer<typeof templateLanguageSchema>;

/** What `POST /api/walls` and `admin.template.set` ask for: a template of the catalogue and the language of its
 *  fields' titles, or a custom template („Eigene Felder“, domain/custom-template.ts) with its fields' titles and
 *  prompts as the moderation typed them (`language`: its browser's, for the words around them). */
export const templateRequestSchema = z.discriminatedUnion("id", [
  z.strictObject({ id: templateIdSchema, language: templateLanguageSchema }),
  z.strictObject({ id: z.literal(CUSTOM_TEMPLATE), language: templateLanguageSchema, fields: customFieldsSchema }),
]);
export type TemplateRequest = z.infer<typeof templateRequestSchema>;

/** How many fields a template asked for has. */
export function requestFieldCount(request: TemplateRequest): number {
  return request.id === CUSTOM_TEMPLATE ? request.fields.length : TEMPLATES[request.id].fields.length;
}

/** The longest key of a field: the catalogue's keys are single words. */
const FIELD_KEY_MAX = 40;
/** The most fields a template has: room above the catalogue's seven. */
export const MAX_TEMPLATE_FIELDS = 12;

const fieldKeySchema = z.string().check(z.minLength(1), z.maxLength(FIELD_KEY_MAX));

/** A wall's template as it stores it (`meta 'template'`) and sends it in every `sync`: which template, the language
 *  of its words, and for each field the group that stands for it, in the template's order. A custom template
 *  (protocol 14) carries each field's title and prompt beside it: they are the wall's own text, not the catalogue's. */
export const wallTemplateSchema = z.discriminatedUnion("id", [
  z.object({
    id: templateIdSchema,
    language: templateLanguageSchema,
    fields: z
      .array(z.object({ key: fieldKeySchema, groupId: hexIdSchema }))
      .check(z.minLength(1), z.maxLength(MAX_TEMPLATE_FIELDS)),
  }),
  z.object({
    id: z.literal(CUSTOM_TEMPLATE),
    language: templateLanguageSchema,
    fields: z
      .array(
        z.object({
          key: fieldKeySchema,
          groupId: hexIdSchema,
          title: customFieldSchema.shape.title,
          prompt: customFieldSchema.shape.prompt,
        }),
      )
      .check(z.minLength(CUSTOM_FIELDS_MIN), z.maxLength(CUSTOM_FIELDS_MAX)),
  }),
]);
export type WallTemplate = z.infer<typeof wallTemplateSchema>;
/** The id of a wall's template: one of the catalogue's, or a custom template's. */
export type WallTemplateId = WallTemplate["id"];

// ───────────────────────── where the fields lie ─────────────────────────

/** The size of a template's field, and the room between two, in world units (1/16 rem): the fields of „Annahmen
 *  prüfen“ (domain/agenda.ts, FIELD_WIDTH and FIELD_HEIGHT), room for three notes side by side and four rows. */
export const TEMPLATE_FIELD_WIDTH = 832;
export const TEMPLATE_FIELD_HEIGHT = 720;
const TEMPLATE_FIELD_GAP = 64;

/** How a template's fields lie: how many, and how many side by side. */
export interface TemplateLayout {
  count: number;
  columns: number;
}

/** How the fields of a template lie: the catalogue's columns, or a custom template's by its count
 *  (`customColumns`). */
export function templateLayout(
  template: { id: TemplateId } | { id: typeof CUSTOM_TEMPLATE; fields: { length: number } },
): TemplateLayout {
  if (template.id === CUSTOM_TEMPLATE) {
    return { count: template.fields.length, columns: customColumns(template.fields.length) };
  }
  return { count: TEMPLATES[template.id].fields.length, columns: TEMPLATES[template.id].columns };
}

/** The frames of a template's fields, in their order: rows of `columns`, a shorter last row centred. `top`: where
 *  the first row begins; below what the wall holds already when the template comes later (`fieldsTop`, domain/
 *  agenda.ts). */
export function templateBoxes(
  template: TemplateId | TemplateLayout,
  top = 0,
): Array<{ x: number; y: number; w: number; h: number }> {
  const { count, columns } =
    typeof template === "string"
      ? { count: TEMPLATES[template].fields.length, columns: TEMPLATES[template].columns }
      : template;
  const step = TEMPLATE_FIELD_WIDTH + TEMPLATE_FIELD_GAP;
  return Array.from({ length: count }, (_, at) => {
    const row = Math.floor(at / columns);
    const inRow = Math.min(columns, count - row * columns);
    const offset = ((columns - inRow) * step) / 2;
    return {
      x: Math.round(offset + (at % columns) * step),
      y: top + row * (TEMPLATE_FIELD_HEIGHT + TEMPLATE_FIELD_GAP),
      w: TEMPLATE_FIELD_WIDTH,
      h: TEMPLATE_FIELD_HEIGHT,
    };
  });
}

// ───────────────────────── gaps ─────────────────────────

/** A field with fewer notes than this is thin (the owner's example, PLAN.md 7.2, no. 36: „weniger als … etwa 2“);
 *  one with none is empty. */
export const THIN_BELOW = 2;

/** How full a field is: none, fewer than THIN_BELOW, or enough. */
export type FieldFill = "empty" | "thin" | "full";

/** A field of a wall as it stands: its key, its group, how many notes lie in it and how full that is. */
export interface FieldGap {
  key: string;
  groupId: string;
  notes: number;
  fill: FieldFill;
}

/** How full a field is with so many notes in it. */
export function fillOf(notes: number): FieldFill {
  return notes === 0 ? "empty" : notes < THIN_BELOW ? "thin" : "full";
}

/** The fields of a wall with how many notes lie in each, in the template's order. A field whose group is gone is
 *  left out: it is no field any more. `groups` are the groups the wall holds, `notes` the notes a browser holds (a
 *  note counts in a field while its group is the field's): while the notes are hidden, a person's own. */
export function fieldGaps(
  template: WallTemplate,
  groups: ReadonlyArray<{ id: string }>,
  notes: ReadonlyArray<{ groupId: string | null }>,
): FieldGap[] {
  const there = new Set(groups.map((group) => group.id));
  const counts = new Map<string, number>();
  for (const note of notes) {
    if (note.groupId !== null) counts.set(note.groupId, (counts.get(note.groupId) ?? 0) + 1);
  }
  return template.fields
    .filter((field) => there.has(field.groupId))
    .map((field) => {
      const count = counts.get(field.groupId) ?? 0;
      return { key: field.key, groupId: field.groupId, notes: count, fill: fillOf(count) };
    });
}

/** The ids of the groups that stand for a field of the template, while they are on the wall. */
export function fieldGroupIds(template: WallTemplate | null, groups: ReadonlyArray<{ id: string }>): string[] {
  if (template === null) return [];
  const there = new Set(groups.map((group) => group.id));
  return template.fields.filter((field) => there.has(field.groupId)).map((field) => field.groupId);
}
