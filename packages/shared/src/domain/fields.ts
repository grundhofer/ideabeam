// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MAX_GROUPS, type ContentCommand, type Group, type NoteMove, type ServerEvent } from "../protocol.js";
import { CATALOGUE } from "../methods/catalogue.js";
import { templateField } from "../templates/texts.js";
import type { ArrangeRecord } from "./arrange.js";
import type { StepContext } from "./flow.js";
import type { MethodId } from "./method.js";
import type { Actor, Decision, WallReader } from "./rules.js";
import { CUSTOM_TEMPLATE, customKey, sameCustomFields } from "./custom-template.js";
import {
  TEMPLATES,
  requestFieldCount,
  templateBoxes,
  templateLayout,
  type TemplateId,
  type TemplateLanguage,
  type TemplateRequest,
  type WallTemplate,
} from "./template.js";

// What the moderation's two commands of templates do to a wall (PLAN.md 7.2, no. 36; domain/template.ts):
//
//  - **`admin.template.set`**: another template, or none. The new template's fields are made as groups below what
//    the wall holds (`fieldsTop`, domain/agenda.ts), locked like every group a person made, titled in the language
//    named. The fields of the template before that hold no note and still carry its title are taken away with it,
//    but only where every note of the wall is seen by everybody: while notes are hidden, an empty field that stays
//    and a field that goes would tell who wrote into which. A field that holds notes, or was renamed, stays as a
//    group like any other. The same template again keeps its fields as they stand, in the language they were made
//    in, and makes only those whose group was deleted: a field that holds notes or was renamed stays a field. A custom
//    template („Eigene Felder“, domain/custom-template.ts) is the same again with the same list of fields; any other
//    list is another template.
//  - **`admin.fields.apply`** („In Felder ordnen“): notes that lie in no locked group go into the template's fields.
//    To the wall it is an arrangement without new groups (`arrange.applied`): one layout row however many notes, a
//    row for each field whose frame grew, and the row of what the wall remembers of the run, so that
//    `admin.arrange.undo` takes it back exactly. A frame of an earlier run of the AI (not locked, its title the AI's)
//    that the command leaves without a note goes with it, as with every arrangement.

type FieldsCommand = Extract<ContentCommand, { type: "admin.fields.apply" }>;

const UNCHANGED: Decision = { kind: "unchanged" };

/** What the wall decides about `admin.template.set`. */
export type TemplateDecision =
  | { kind: "refused"; code: "NOT_ADMIN" | "INVALID" | "LIMIT" }
  | { kind: "unchanged" }
  /** The template from now on, the fields' groups to make, and the old fields' groups that go. */
  | { kind: "changed"; template: WallTemplate | null; made: Group[]; removed: string[] };

export interface TemplateSetInput {
  /** The wall's template as it stands, or null. */
  current: WallTemplate | null;
  /** What the moderation asks for: a template, or none. */
  request: TemplateRequest | null;
  by: Pick<Actor, "role">;
  /** Every group of the wall. */
  groups: readonly Group[];
  /** How many notes lie in a group, every note of the wall counted (hidden ones too). */
  members(groupId: string): number;
  /** Where the new fields begin, below the groups that stay (`kept`) and the notes: `fieldsTop`, domain/agenda.ts. */
  top(kept: readonly Group[]): number;
  /** A fresh id for each field of the template asked for, in its order. */
  ids: readonly string[];
  /** Whether every note of the wall is seen by everybody in the step it is in (`StepContext.seen === "all"`). */
  seenByAll: boolean;
  /** Whether the wall's first method brings fields of its own („Annahmen prüfen“): then it takes no template. */
  ownFields: boolean;
}

/** What names a template's fields: a template of the catalogue in a language, or a custom template with its own
 *  words (domain/custom-template.ts), which stand in no language but the one they were typed in. */
export type TemplateWords =
  | { id: TemplateId; language: TemplateLanguage }
  | { id: typeof CUSTOM_TEMPLATE; fields: ReadonlyArray<{ key: string; title: string; prompt: string }> };

/** The words of a field: the catalogue's in the template's language, or a custom template's own. */
function wordsOf(template: TemplateWords, key: string): { title: string; prompt: string } | null {
  if (template.id === CUSTOM_TEMPLATE) return template.fields.find((field) => field.key === key) ?? null;
  return templateField(template.language, template.id, key);
}

/** The title of a template's field in a language (a custom template's in its own), or its key where the template
 *  knows it no more. */
export function fieldTitle(template: TemplateWords, key: string): string {
  return wordsOf(template, key)?.title ?? key;
}

/** The prompt of a template's field, or "" where the template knows it no more or a custom field has none. */
export function fieldPrompt(template: TemplateWords, key: string): string {
  return wordsOf(template, key)?.prompt ?? "";
}

/** A wall's template with its words in `language`: the catalogue's in the language asked for, a custom template's as
 *  they were typed (they are the wall's own text and never translated). */
export function inLanguage(template: WallTemplate, language: TemplateLanguage): TemplateWords {
  return template.id === CUSTOM_TEMPLATE ? template : { id: template.id, language };
}

/** Whether a template asked for is the wall's own again: the same template of the catalogue, or a custom template
 *  with the same fields, titles and prompts in the same order (domain/custom-template.ts). */
export function sameTemplate(request: TemplateRequest, current: WallTemplate): boolean {
  if (request.id === CUSTOM_TEMPLATE || current.id === CUSTOM_TEMPLATE) {
    return (
      request.id === CUSTOM_TEMPLATE &&
      current.id === CUSTOM_TEMPLATE &&
      sameCustomFields(request.fields, current.fields)
    );
  }
  return request.id === current.id;
}

/** The groups a template's fields begin as, and the template that names them: one group per field, in the
 *  template's order, below `top`, with the ids handed in and `ord` from `firstOrd` on. */
export function templateFields(
  request: TemplateRequest,
  ids: readonly string[],
  top: number,
  firstOrd: number,
): { template: WallTemplate; groups: Group[] } {
  const boxes = templateBoxes(templateLayout(request), top);
  const template: WallTemplate =
    request.id === CUSTOM_TEMPLATE
      ? {
          id: CUSTOM_TEMPLATE,
          language: request.language,
          fields: request.fields.map((field, at) => ({
            key: customKey(at),
            groupId: ids[at] ?? "",
            title: field.title.trim(),
            prompt: field.prompt.trim(),
          })),
        }
      : {
          id: request.id,
          language: request.language,
          fields: TEMPLATES[request.id].fields.map((key, at) => ({ key, groupId: ids[at] ?? "" })),
        };
  const words = inLanguage(template, request.language);
  const groups = template.fields.map((field, at): Group => ({
    id: field.groupId,
    title: fieldTitle(words, field.key),
    titleSource: "person",
    locked: true,
    ...(boxes[at] ?? { x: 0, y: top, w: 832, h: 720 }),
    ord: firstOrd + at,
  }));
  return { template, groups };
}

/** What `admin.template.set` makes of the wall: see the head of this file. */
export function decideTemplateSet(input: TemplateSetInput): TemplateDecision {
  const { current, request, by, groups } = input;
  if (by.role !== "admin") return { kind: "refused", code: "NOT_ADMIN" };
  if (request !== null && input.ownFields) return { kind: "refused", code: "INVALID" };
  const byId = new Map(groups.map((group) => [group.id, group]));
  const standing = current?.fields.filter((field) => byId.has(field.groupId)) ?? [];
  // none, and none there
  if (request === null && current === null) return { kind: "unchanged" };
  if (request !== null && input.ids.length < requestFieldCount(request)) return { kind: "refused", code: "INVALID" };
  // the same template again: its fields stay as they stand, in the language they were made in (whatever language
  // the moderation's browser speaks now); only the fields whose group is gone are made anew, below the wall. A
  // custom template is the same again with the same list of fields (`sameTemplate`)
  if (request !== null && current !== null && sameTemplate(request, current)) return sameTemplateAgain(input, current);
  // the old fields that go: empty, still titled as the template titled them, and only where nothing is hidden
  const removed =
    current === null || !input.seenByAll
      ? []
      : standing
          .filter((field) => {
            const group = byId.get(field.groupId);
            return (
              group !== undefined &&
              input.members(field.groupId) === 0 &&
              group.title === fieldTitle(current, field.key)
            );
          })
          .map((field) => field.groupId);
  const firstOrd = Math.max(0, ...groups.map((group) => group.ord)) + 1;
  const going = new Set(removed);
  const top = request === null ? 0 : input.top(groups.filter((group) => !going.has(group.id)));
  const made = request === null ? null : templateFields(request, input.ids, top, firstOrd);
  if (groups.length - removed.length + (made?.groups.length ?? 0) > MAX_GROUPS)
    return { kind: "refused", code: "LIMIT" };
  return { kind: "changed", template: made?.template ?? null, made: made?.groups ?? [], removed };
}

/** `admin.template.set` with the wall's own template: nothing where all its fields stand; otherwise a group for each
 *  field whose group is gone, in the template's order and language, while the fields that stand keep their groups. */
function sameTemplateAgain(input: TemplateSetInput, current: WallTemplate): TemplateDecision {
  const { groups } = input;
  const present = new Set(groups.map((group) => group.id));
  const keys = current.id === CUSTOM_TEMPLATE ? current.fields.map((field) => field.key) : TEMPLATES[current.id].fields;
  const kept = new Map(
    current.fields.filter((field) => present.has(field.groupId)).map((field) => [field.key, field.groupId]),
  );
  const missing = keys.filter((key) => !kept.has(key));
  if (missing.length === 0) return { kind: "unchanged" };
  if (groups.length + missing.length > MAX_GROUPS) return { kind: "refused", code: "LIMIT" };
  const boxes = templateBoxes(templateLayout(current), input.top(groups));
  const firstOrd = Math.max(0, ...groups.map((group) => group.ord)) + 1;
  const made = missing.map((key, at): Group => ({
    id: input.ids[keys.indexOf(key)] ?? "",
    title: fieldTitle(current, key),
    titleSource: "person",
    locked: true,
    // packed in the template's grid from its first place on, as a template of so many fields would stand
    ...(boxes[at] ?? { x: 0, y: 0, w: 832, h: 720 }),
    ord: firstOrd + at,
  }));
  const madeIds = new Map(missing.map((key, at) => [key, made[at]?.id ?? ""]));
  const groupOf = (key: string) => kept.get(key) ?? madeIds.get(key) ?? "";
  return {
    kind: "changed",
    template:
      current.id === CUSTOM_TEMPLATE
        ? { ...current, fields: current.fields.map((field) => ({ ...field, groupId: groupOf(field.key) })) }
        : { id: current.id, language: current.language, fields: keys.map((key) => ({ key, groupId: groupOf(key) })) },
    made,
    removed: [],
  };
}

/** How many numbers a change of the template takes (protocol.ts, `seq`): the rows it writes, the template's row, one
 *  for every field it makes and one for every old field that goes. */
export function templateNumbers(event: Pick<Extract<ServerEvent, { type: "template.changed" }>, "groups" | "removed">) {
  return 1 + event.groups.length + event.removed.length;
}

/** What the moderation's `admin.fields.apply` makes of the wall: every note it names goes into the field it names,
 *  and the fields' frames that grew get their new size. All of it or nothing: a note that is gone, or a field whose
 *  group is gone (`NOT_FOUND`); a note in a locked group, a field among them (`CONFLICT`: only the notes in no
 *  person's group are put into fields); a group that is no field, or a frame that shrinks (`INVALID`). Sent again, it
 *  finds itself applied and changes nothing. */
export function decideFieldsApply(
  wall: WallReader,
  command: FieldsCommand,
  by: Pick<Actor, "role">,
  ctx: StepContext,
): Decision {
  if (by.role !== "admin") return { kind: "refused", code: "NOT_ADMIN" };
  if (!ctx.can.arrange) return { kind: "refused", code: "PHASE" };
  if (wall.arranged()?.runId === command.opId) return UNCHANGED;
  const fields = new Set(wall.fields?.() ?? []);
  if (fields.size === 0) return { kind: "refused", code: "NOT_FOUND" };

  const groups = wall.groups();
  const existing = new Map(groups.map((group) => [group.id, group]));
  const framed: Group[] = [];
  const grown: Group[] = [];
  for (const frame of command.frames) {
    if (!fields.has(frame.groupId)) return { kind: "refused", code: "INVALID" };
    const group = existing.get(frame.groupId);
    if (group === undefined) return { kind: "refused", code: "NOT_FOUND" };
    if (frame.w < group.w || frame.h < group.h) return { kind: "refused", code: "INVALID" };
    if (frame.w === group.w && frame.h === group.h) continue;
    framed.push(group);
    grown.push({ ...group, w: frame.w, h: frame.h });
  }

  const before: ArrangeRecord["before"] = {};
  const moves: NoteMove[] = [];
  const into = new Set<string>();
  for (const move of command.moves) {
    const groupId = move.groupId;
    if (groupId === null || !fields.has(groupId)) return { kind: "refused", code: "INVALID" };
    if (!existing.has(groupId)) return { kind: "refused", code: "NOT_FOUND" };
    const from = wall.placement(move.noteId);
    if (from === null) return { kind: "refused", code: "NOT_FOUND" };
    if (from.groupId !== null && existing.get(from.groupId)?.locked === true)
      return { kind: "refused", code: "CONFLICT" };
    before[move.noteId] = [from.x, from.y, from.groupId];
    moves.push({ noteId: move.noteId, x: move.x, y: move.y, groupId });
    into.add(groupId);
  }

  // a frame of an earlier run of the AI that the command leaves without a note goes, as with every arrangement
  const named = new Set(command.moves.map((move) => move.noteId));
  const gone = groups.filter(
    (group) =>
      !group.locked &&
      group.titleSource === "ki" &&
      wall.members(group.id).length > 0 &&
      wall.members(group.id).every((noteId) => named.has(noteId)),
  );
  return {
    kind: "changed",
    change: {
      type: "arrange.applied",
      runId: command.opId,
      source: command.source,
      groups: grown,
      moves,
      removed: gone.map((group) => group.id),
    },
    record: { runId: command.opId, before, made: [], gone, into: [...into], framed },
  };
}

/** Whether a wall whose first method is this one may take a template: not a method that brings fields of its own
 *  („Annahmen prüfen“, `Method.fields`), which is its own template. */
export function takesTemplate(methodId: MethodId): boolean {
  return CATALOGUE[methodId].fields === undefined;
}
