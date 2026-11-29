// fields.ts: the template's fields in the browser (PLAN.md 7.2, no. 36), as arithmetic: which fields are empty or thin
// as the wall shows them, and what a proposal of „In Felder ordnen“ makes of the wall, shown before anything is sent.
// Pure functions. The rules (what is a field, when it is thin, what `admin.fields.apply` may do) are in
// @ideabeam/shared and not repeated here; where a note goes inside its field is the surface's own „Verschieben nach …“
// (lib/surface/groups.ts, `movedToAnywhere`), so a note put there by the AI lies where a person would have put it.
import type { TFunction } from "i18next";
import {
  THIN_BELOW,
  applyChange,
  decideFieldsApply,
  fieldGaps,
  fieldPrompt,
  inLanguage,
  readerOf,
  stepContext,
  agendaOf,
  type ContentCommand,
  type FieldFill,
  type Group,
  type NoteMove,
  type Proposal,
  type WallContent,
  type TemplateLanguage,
  type WallTemplate,
} from "@ideabeam/shared";
import { boxOf } from "./surface/notes";
import { movedToAnywhere } from "./surface/groups";
import { around } from "./surface/view";
import type { Preview } from "./arrange";

/** What a view of the wall shows of a field beside its group (components/Surface.tsx, WallList.tsx): its prompt and
 *  how full it is. */
export type FieldMark = { prompt: string; fill: FieldFill; notes: number };

/** The fields by their group, as the views of the wall take them. */
export function fieldMarks(fields: readonly FieldView[]): ReadonlyMap<string, FieldMark> {
  return new Map(
    fields.map((field) => [field.groupId, { prompt: field.prompt, fill: field.fill, notes: field.notes }]),
  );
}

/** The word after a field's title: „Leer“, „Wenig“, or none when it is full. */
export function fillWord(t: TFunction, field: FieldMark): string | undefined {
  return field.fill === "empty" ? t("field.empty") : field.fill === "thin" ? t("field.thin") : undefined;
}

/** What a screen reader hears of how full a field is: empty with its prompt, thin, or nothing. */
export function fieldState(t: TFunction, field: FieldMark): string {
  // a field of a custom template may have no prompt (PLAN.md 7.2, no. 40): then only that it is empty
  if (field.fill === "empty")
    return field.prompt === "" ? t("customTemplate.emptyState") : t("field.emptyState", { prompt: field.prompt });
  return field.fill === "thin" ? t("field.thinState", { min: THIN_BELOW }) : "";
}

/** A field as the wall shows it: its group, the title it has now, its prompt, how many notes lie in it, how full. */
export type FieldView = {
  groupId: string;
  title: string;
  prompt: string;
  notes: number;
  fill: FieldFill;
};

/** The fields of the wall as this browser shows them, in the template's order; a field whose group is gone is none.
 *  `untitled`: the word for a group without a title. The prompt is the catalogue's and stands in `lang`, the
 *  language of this browser's words around it (a custom template's is the wall's own text, as it was typed); the
 *  title is the group's, as the wall has it. */
export function fieldsOf(
  template: WallTemplate | null,
  content: WallContent,
  untitled: string,
  lang: TemplateLanguage,
): FieldView[] {
  if (template === null) return [];
  const byId = new Map(content.groups.map((group) => [group.id, group]));
  return fieldGaps(template, content.groups, content.notes).map((gap) => {
    const title = byId.get(gap.groupId)?.title ?? "";
    return {
      groupId: gap.groupId,
      title: title.trim() === "" ? untitled : title,
      prompt: fieldPrompt(inLanguage(template, lang), gap.key),
      notes: gap.notes,
      fill: gap.fill,
    };
  });
}

/** The fields as „In Felder ordnen“ hands them to a provider asked with the moderation's own key: the title each
 *  field's group has now and the template's prompt; with the group, so the answer can be laid out. The Worker reads
 *  the same from the wall for a run of its own (wall-room.ts, `fieldsInput`). */
export function fieldThemesOf(
  template: WallTemplate | null,
  groups: readonly Group[],
): Array<{ groupId: string; title: string; description: string }> {
  if (template === null) return [];
  const byId = new Map(groups.map((group) => [group.id, group]));
  return template.fields.flatMap((field) => {
    const group = byId.get(field.groupId);
    return group === undefined
      ? []
      : [{ groupId: field.groupId, title: group.title, description: fieldPrompt(template, field.key) }];
  });
}

/** The two halves of `admin.fields.apply` for a proposal, from the wall as it stands: where every note goes inside
 *  its field, and the fields' frames that grow to take them. `fieldIds` names the field's group for each group of the
 *  proposal. A note that is gone, or lies in a locked group by now (a field among them: a person put it there), is
 *  left out, and so is a field whose group is gone. null: nothing of the proposal is left to place. */
export function fieldsArrangementOf(
  content: WallContent,
  proposal: Proposal,
  fieldIds: readonly string[],
): { moves: NoteMove[]; frames: Array<{ groupId: string; w: number; h: number }> } | null {
  let notes = content.notes;
  let groups = content.groups;
  const locked = new Set(content.groups.filter((group) => group.locked).map((group) => group.id));
  const moves: NoteMove[] = [];
  const frames = new Map<string, { groupId: string; w: number; h: number }>();
  proposal.groups.forEach((placed, index) => {
    const target = groups.find((group) => group.id === fieldIds[index]);
    if (target === undefined) return;
    const named = new Set(placed.noteIds);
    const chosen = notes.filter((note) => named.has(note.id) && (note.groupId === null || !locked.has(note.groupId)));
    if (chosen.length === 0) return;
    const { moves: into, frame } = movedToAnywhere(chosen, target, notes, groups);
    if (into.length === 0) return;
    moves.push(...into);
    // the next field is laid out with this one's notes where they went, and its frame as it grew
    const at = new Map(into.map((move) => [move.noteId, move]));
    notes = notes.map((note) => {
      const move = at.get(note.id);
      return move === undefined ? note : { ...note, x: move.x, y: move.y, groupId: move.groupId };
    });
    if (frame !== null) {
      frames.set(target.id, { groupId: target.id, w: frame.w, h: frame.h });
      groups = groups.map((group) => (group.id === target.id ? { ...group, w: frame.w, h: frame.h } : group));
    }
  });
  return moves.length === 0 ? null : { moves, frames: [...frames.values()] };
}

/** A step in which the moderation arranges: the one step of „Freie Wand“. A preview is asked for only in such a step. */
const ARRANGING = stepContext(agendaOf("free"), { step: 0, reach: 0 });
// The name the preview's command goes by. It is never sent: `admin.fields.apply` gets an id of its own.
const PREVIEW = "0".repeat(32);

/** The wall with a proposal of „In Felder ordnen“ applied, worked out by the rules the wall itself applies it by
 *  (domain/fields.ts): every note at its place in its field, the frames as they grow. Nothing is sent. `groups`: how
 *  many fields get notes; `loose`: how many of the proposal's notes stay where they lie. */
export function fieldsPreviewOf(
  content: WallContent,
  template: WallTemplate | null,
  proposal: Proposal,
  fieldIds: readonly string[],
): Preview {
  const arrangement = fieldsArrangementOf(content, proposal, fieldIds);
  const there = new Set(content.notes.map((note) => note.id));
  const loose = proposal.loose.filter((noteId) => there.has(noteId)).length;
  if (arrangement === null) return { content, groups: 0, loose, bounds: null, placed: 0 };
  const command: Extract<ContentCommand, { type: "admin.fields.apply" }> = {
    type: "admin.fields.apply",
    opId: PREVIEW,
    source: "service",
    ...arrangement,
  };
  const decision = decideFieldsApply(readerOf(content, null, template), command, { role: "admin" }, ARRANGING);
  const after = decision.kind === "changed" ? applyChange(content, decision.change) : content;
  const filled = new Set(arrangement.moves.map((move) => move.groupId));
  const texts = new Map(content.notes.map((note) => [note.id, note.text]));
  return {
    content: after,
    groups: filled.size,
    loose,
    placed: arrangement.moves.length,
    bounds: around([
      ...after.groups.filter((group) => filled.has(group.id)).map(({ x, y, w, h }) => ({ x, y, w, h })),
      ...arrangement.moves.map((move) => boxOf({ x: move.x, y: move.y, text: texts.get(move.noteId) ?? "" })),
    ]),
  };
}
