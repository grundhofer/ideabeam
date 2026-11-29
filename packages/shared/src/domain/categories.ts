// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as z from "zod/mini";
import { hexIdSchema } from "../ids.js";
import type { Note, RejectCode } from "../protocol.js";

// The categories of a wall's notes (PLAN.md 2.3 „Zettel-Farben“ and 7.2, no. 38: „höchstens eine Kategorie als
// Zeichen und Wort, passend zu sebaro“). The moderation gives a wall up to MAX_CATEGORIES categories, each a short word
// and a sign from a fixed set; no colour carries a meaning (sebaro, core rules 4 and 20). Every note carries one of them
// or none: its writer chooses it when writing or changing the note (domain/rules.ts), and it is part of the note's own
// row and its own frames, so it is hidden exactly where the note is (domain/visibility.ts).
//
// The categories of a wall are one row (`meta 'categories'`), written whenever the moderation changes them
// (`admin.categories.set`, absolute: the whole list). A category the moderation takes away is simply no longer known:
// a note that still names it in its row has none from then on (`knownCategory`), so taking one away writes one row,
// not a row for every note that carried it. A category's id is minted by the browser that made it, 128 random bits,
// and never used again: a category that is made anew is another one.

/** How many categories a wall may have. */
export const MAX_CATEGORIES = 6;
/** How long a category's word is at most, in characters as a script counts them. */
export const CATEGORY_WORD_MAX = 24;

/** The signs a category may carry: icons of sebaro's set that the wall uses for nothing else (docs/sebaro-luecken.md).
 *  A sign is never the only carrier of meaning: it stands beside the category's word. */
export const CATEGORY_SIGNS = [
  "flash",
  "help",
  "warning",
  "thumbs-up",
  "star",
  "heart",
  "target",
  "flask",
  "quote",
  "pin",
] as const;
export const categorySignSchema = z.enum(CATEGORY_SIGNS);
export type CategorySign = z.infer<typeof categorySignSchema>;

/** A category's word: one line, no control characters, at least one character, at most CATEGORY_WORD_MAX. */
export const categoryWordSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(CATEGORY_WORD_MAX), z.regex(/^[^\p{Cc}\u2028\u2029]*$/u));

export const categorySchema = z.object({ id: hexIdSchema, word: categoryWordSchema, sign: categorySignSchema });
export type Category = z.infer<typeof categorySchema>;

/** How two words are told apart: case and the spaces around them do not count. Two categories may not share a word,
 *  or nobody could tell which one a note carries. */
export function categoryWordKey(word: string): string {
  return word.trim().toLocaleLowerCase("de");
}

/** The categories of a wall, in the order the moderation gave them: at most MAX_CATEGORIES, each id and each word
 *  once. */
export const categoriesSchema = z.array(categorySchema).check(
  z.maxLength(MAX_CATEGORIES),
  z.refine((list) => new Set(list.map((category) => category.id)).size === list.length),
  z.refine((list) => new Set(list.map((category) => categoryWordKey(category.word))).size === list.length),
);

/** Whether two lists of categories say the same, in the same order. */
export function sameCategories(a: readonly Category[], b: readonly Category[]): boolean {
  return (
    a.length === b.length &&
    a.every((category, at) => {
      const other = b[at];
      return (
        other !== undefined && other.id === category.id && other.word === category.word && other.sign === category.sign
      );
    })
  );
}

/** The category a note may carry: `id` where the wall knows it, else none. A note that names a category taken away
 *  meanwhile, or a command made for one, ends without a category. */
export function knownCategory(categories: readonly Category[], id: string | null | undefined): string | undefined {
  if (id === null || id === undefined) return undefined;
  return categories.some((category) => category.id === id) ? id : undefined;
}

/** A note as it stands with the wall's categories: without the category it names where the wall no longer knows it. */
export function withKnownCategory<T extends { category?: string | undefined }>(
  note: T,
  categories: readonly Category[],
): T {
  if (note.category === undefined || knownCategory(categories, note.category) !== undefined) return note;
  const rest = { ...note };
  delete rest.category;
  return rest;
}

/** What the moderation's `admin.categories.set` makes of the wall's categories. */
export type CategoriesDecision =
  { kind: "refused"; code: RejectCode } | { kind: "unchanged" } | { kind: "changed"; categories: Category[] };

/** The moderation's alone, in any step: the categories a wall has are its tool for sorting, not a step's. The list is
 *  checked by its schema already (at most MAX_CATEGORIES, ids and words once each). */
export function decideCategoriesSet(
  current: readonly Category[],
  next: readonly Category[],
  by: { role: "admin" | "member" },
): CategoriesDecision {
  if (by.role !== "admin") return { kind: "refused", code: "NOT_ADMIN" };
  if (sameCategories(current, next)) return { kind: "unchanged" };
  return { kind: "changed", categories: next.map((category) => ({ ...category, word: category.word.trim() })) };
}

/** How many of the notes carry each category, by id, and how many carry none (`null`). Only the notes given: a
 *  browser counts the notes it holds, so a note hidden from it is in no count. */
export function categoryCounts(
  notes: readonly Pick<Note, "category">[],
  categories: readonly Category[],
): Map<string | null, number> {
  const counts = new Map<string | null, number>([
    [null, 0],
    ...categories.map((category) => [category.id, 0] as const),
  ]);
  for (const note of notes) {
    const id = knownCategory(categories, note.category) ?? null;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/** Whether a note shows under a filter: every note without one (`null`), else the notes of that category. */
export function inCategory(note: Pick<Note, "category">, filter: string | null): boolean {
  return filter === null || note.category === filter;
}
