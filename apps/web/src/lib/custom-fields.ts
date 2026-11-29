// custom-fields.ts: „Eigene Felder“ as the app edits them (PLAN.md 7.2, no. 40; packages/shared, domain/
// custom-template.ts): the draft of the list in a form, starting it from a template of the catalogue in the browser's
// language, what is wrong with it before it is sent, and the request it becomes. The rules (how many fields, how
// long, which titles clash) are the shared package's; nothing here repeats them. Once taken from a template, its
// words are the wall's own text, typed like a note's, and never translated again.
import {
  CUSTOM_FIELDS_MIN,
  CUSTOM_TEMPLATE,
  TEMPLATES,
  customFieldFaults,
  generateHexId,
  templateTexts,
  type CustomFieldFault,
  type TemplateId,
  type TemplateLanguage,
  type TemplateRequest,
  type WallTemplate,
} from "@ideabeam/shared";

/** A field as the form edits it: `id` tells the rows apart while they move, and is never sent. */
export type CustomFieldDraft = { id: string; title: string; prompt: string };

/** What the choice of a template stands at: none, a template of the catalogue, or „Eigene Felder“. */
export type TemplatePick = TemplateId | typeof CUSTOM_TEMPLATE | null;

/** An empty field. */
export function emptyField(): CustomFieldDraft {
  return { id: generateHexId(), title: "", prompt: "" };
}

/** The rows „Eigene Felder“ begins with: the fewest a custom template has, empty. */
export function firstFields(): CustomFieldDraft[] {
  return Array.from({ length: CUSTOM_FIELDS_MIN }, emptyField);
}

/** The fields of a template of the catalogue as drafts, in the browser's language. */
export function fieldsFromTemplate(lang: TemplateLanguage, templateId: TemplateId): CustomFieldDraft[] {
  const texts = templateTexts(lang, templateId);
  return TEMPLATES[templateId].fields.map((key) => ({
    id: generateHexId(),
    title: texts.fields[key]?.title ?? key,
    prompt: texts.fields[key]?.prompt ?? "",
  }));
}

/** Where the choice starts from a wall's template: its id, and for a custom template its fields as drafts. */
export function pickOf(template: WallTemplate | null): { pick: TemplatePick; fields: CustomFieldDraft[] } {
  if (template === null) return { pick: null, fields: [] };
  if (template.id === CUSTOM_TEMPLATE) {
    return {
      pick: CUSTOM_TEMPLATE,
      fields: template.fields.map((field) => ({ id: generateHexId(), title: field.title, prompt: field.prompt })),
    };
  }
  return { pick: template.id, fields: [] };
}

/** What is wrong with the drafts, by the id of each row that has a fault, or null: they can be sent. */
export function draftFaults(drafts: readonly CustomFieldDraft[]): Record<string, CustomFieldFault> | null {
  const found = customFieldFaults(drafts);
  if (found === null) return null;
  const faults: Record<string, CustomFieldFault> = {};
  drafts.forEach((draft, at) => {
    const fault = found[at];
    if (fault !== undefined && (fault.title !== undefined || fault.prompt !== undefined)) faults[draft.id] = fault;
  });
  return faults;
}

/** The request of the choice: none, a template of the catalogue, or the custom fields with their words trimmed. */
export function requestOf(
  pick: TemplatePick,
  drafts: readonly CustomFieldDraft[],
  lang: TemplateLanguage,
): TemplateRequest | null {
  if (pick === null) return null;
  if (pick !== CUSTOM_TEMPLATE) return { id: pick, language: lang };
  return {
    id: CUSTOM_TEMPLATE,
    language: lang,
    fields: drafts.map((draft) => ({ title: draft.title.trim(), prompt: draft.prompt.trim() })),
  };
}

/** Strips what a one-line field may not hold: control characters and line or paragraph separators. */
export function oneLine(text: string): string {
  return text.replace(/[\p{Cc}\u2028\u2029]/gu, "");
}
