// categories.ts: the note categories as the app edits them (packages/shared, domain/categories.ts; PLAN.md 7.2,
// no. 38): the templates the moderation may start from, the draft of the list in a form, and what is wrong with it
// before it is sent. A template's words are in the language of the browser that takes it: once taken they are the
// wall's words, typed text like a note's, and never translated again.
import {
  CATEGORY_WORD_MAX,
  categoryWordKey,
  generateHexId,
  MAX_CATEGORIES,
  type Category,
  type CategorySign,
} from "@ideabeam/shared";

/** A category as the form edits it: its word as typed. */
export type CategoryDraft = Category;

/** A word of a template: a key of `category.words` in the string tables. */
type TemplateWord = "idea" | "problem" | "question" | "good" | "bad" | "start" | "stop" | "continue";
/** The words of a template, each with its sign. */
type Template = { key: "ideas" | "retro" | "startStop"; parts: Array<{ word: TemplateWord; sign: CategorySign }> };

export const TEMPLATES: readonly Template[] = [
  {
    key: "ideas",
    parts: [
      { word: "idea", sign: "flash" },
      { word: "problem", sign: "warning" },
      { word: "question", sign: "help" },
    ],
  },
  {
    key: "retro",
    parts: [
      { word: "good", sign: "thumbs-up" },
      { word: "bad", sign: "warning" },
      { word: "idea", sign: "flash" },
    ],
  },
  {
    key: "startStop",
    parts: [
      { word: "start", sign: "flask" },
      { word: "stop", sign: "warning" },
      { word: "continue", sign: "thumbs-up" },
    ],
  },
];

/** A template as categories, its words in the language `word` gives them in, each with a new id. */
export function fromTemplate(template: Template, word: (key: TemplateWord) => string): CategoryDraft[] {
  return template.parts.map((part) => ({ id: generateHexId(), word: word(part.word), sign: part.sign }));
}

/** The sign a new category gets: the first of the set no category carries yet. */
export function nextSign(drafts: readonly CategoryDraft[], signs: readonly CategorySign[]): CategorySign {
  return signs.find((sign) => !drafts.some((draft) => draft.sign === sign)) ?? (signs[0] as CategorySign);
}

/** What is wrong with one category of the list: its word is missing, too long, or another one's. */
export type CategoryFault = "missing" | "tooLong" | "twice";

/** What is wrong with the list, by the id of each category that has a fault, or null: it can be sent. */
export function categoryFaults(drafts: readonly CategoryDraft[]): Record<string, CategoryFault> | null {
  const faults: Record<string, CategoryFault> = {};
  const seen = new Set<string>();
  for (const draft of drafts.slice(0, MAX_CATEGORIES)) {
    const word = draft.word.trim();
    const key = categoryWordKey(word);
    if (word === "") faults[draft.id] = "missing";
    else if (word.length > CATEGORY_WORD_MAX) faults[draft.id] = "tooLong";
    else if (seen.has(key)) faults[draft.id] = "twice";
    seen.add(key);
  }
  return Object.keys(faults).length > 0 ? faults : null;
}

/** The list as it is sent: the words without the spaces around them. */
export function tidyCategories(drafts: readonly CategoryDraft[]): Category[] {
  return drafts.slice(0, MAX_CATEGORIES).map((draft) => ({ ...draft, word: draft.word.trim() }));
}
