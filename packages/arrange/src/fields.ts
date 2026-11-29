// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Proposal } from "@ideabeam/shared";
import type { ArrangeNote, Theme } from "./prompts.js";

// „In Felder ordnen“ (PLAN.md 7.2, no. 36): the notes that lie in no field are put into the fields of the wall's
// template. It is the run of „Ordnen“ without its first call: the fields are the themes, each with its title and its
// prompt as the line of what belongs in it, and the notes are asked about in batches with the same assignment request
// (prompts.ts, `assignRequest`) and checked by the same reading of the answer. One theme is added after the fields:
// „None of these“. A note the model gives it, or that no answer named, stays where it lies (`loose`).
//
// The field's title and prompt go to the model with the notes: the privacy notice says so.

/** The theme after the fields: a note that fits none of them. Its words are English like the rest of the prompt. */
export const NO_FIELD: Theme = {
  title: "None of these",
  description: "The note fits none of the fields above.",
};

/** The themes of a run into fields: the fields as they are, and „None of these“ after them. */
export function fieldThemes(fields: readonly Theme[]): Theme[] {
  return [...fields, NO_FIELD];
}

/** For each theme the notes the pairs give it, in the order of the notes. A note named twice, or given a theme that
 *  is not in the list, goes to none. */
export function membersOf(
  notes: readonly ArrangeNote[],
  themes: number,
  pairs: Iterable<readonly [noteId: string, theme: number]>,
): string[][] {
  const themeOf = new Map<string, number | null>();
  for (const [noteId, theme] of pairs) {
    const valid = Number.isInteger(theme) && theme >= 0 && theme < themes;
    themeOf.set(noteId, themeOf.has(noteId) || !valid ? null : theme);
  }
  const members: string[][] = Array.from({ length: themes }, () => []);
  for (const note of notes) {
    const theme = themeOf.get(note.id) ?? null;
    if (theme !== null) members[theme]?.push(note.id);
  }
  return members;
}

/** The proposal of a run into fields: every field that got notes as a group with the field's title, in the fields'
 *  order, and beside it the field it is (`fields`, its place in the list handed in); every other note in `loose`.
 *  `members` is what the run gave each theme, „None of these“ last. */
export function fieldsProposal(
  notes: readonly ArrangeNote[],
  fields: readonly Theme[],
  members: readonly (readonly string[])[],
): { proposal: Proposal; fields: number[] } {
  const placed = new Set<string>();
  const groups: Proposal["groups"] = [];
  const at: number[] = [];
  fields.forEach((field, index) => {
    const noteIds = [...(members[index] ?? [])];
    if (noteIds.length === 0) return;
    for (const noteId of noteIds) placed.add(noteId);
    groups.push({ title: field.title, noteIds });
    at.push(index);
  });
  return {
    proposal: { groups, loose: notes.filter((note) => !placed.has(note.id)).map((note) => note.id) },
    fields: at,
  };
}
