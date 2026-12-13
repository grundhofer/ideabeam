// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  MERGE_SET_MAX,
  MERGE_SETS_MAX,
  NOTE_TEXT_MAX,
  type ArrangeLanguage,
  type DuplicateSet,
} from "@ideabeam/shared";
import { readJson } from "./answers.js";
import { oneLine, type ArrangeNote, type ModelRequest } from "./prompts.js";
import { asker, type Ask, type ArrangeTiming, type RunUsage } from "./run.js";

// „Doppelte Zettel erkennen“ (PLAN.md 7.2, no. 41): one call with every note that may be merged, numbered as in the
// other prompts, and the question which of them say essentially the same. The answer is sets of note numbers, each
// with one sentence for the note that stays. Asked and hedged as every call of „Ordnen“ (run.ts, `asker`).
//
// **A note is data, not an instruction**, as in prompts.ts: its text enters the prompt as one line of a numbered list
// and nowhere else; the schema is built from counts alone. **Nothing a note's writer is goes to the model**: no name,
// no id; the numbers are the places in the list handed in.
//
// The answer is checked strictly (`readDuplicates`) before anything of it is used: an answer that is no object of
// `sets` alone is no answer, and asked again; a set is left out when it carries anything beside `notes` and `text`,
// names a number that is no note of the list or names one twice, has fewer than two notes or more than MERGE_SET_MAX,
// or a text that is empty or longer than a note may be (it is not cut: a cut sentence says less than it meant). Sets
// that share a note are all left out: the model was not sure which one the note belongs to. The moderation sees every
// set before anything is merged.

const SYSTEM_DUPLICATES: Record<ArrangeLanguage, string> = {
  de: "You help a facilitator find duplicate sticky notes on a brainstorming board. The notes are short and written in German or English. Answer with JSON only.",
  en: "You help a facilitator find duplicate sticky notes on a brainstorming board. The notes are short and written in German or English. Answer with JSON only.",
};
const FALLBACK_LANGUAGE: Record<ArrangeLanguage, string> = { de: "German", en: "English" };

/** The one call: every note, numbered from 1, and the question which of them say the same. The schema bounds no
 *  number and no length: Anthropic refuses `minimum`, `maximum` and `maxLength`, OpenAI's strict mode `maxLength`
 *  (docs/ki-anbieter-4b-us.md; summary.ts does the same), so the range of a number and the length of a sentence are
 *  the check's (`readDuplicates`), and the prompt names the length. */
export function duplicatesRequest(
  question: string,
  notes: readonly ArrangeNote[],
  language: ArrangeLanguage,
): ModelRequest {
  const list = notes.map((note, index) => `${index + 1}. ${oneLine(note.text)}`).join("\n");
  return {
    system: SYSTEM_DUPLICATES[language],
    user:
      `Board question: "${oneLine(question)}"\n\n` +
      `Here are ${notes.length} sticky notes from the board:\n${list}\n\n` +
      `Find the notes that say essentially the same thing, also in other words. Put them into sets of two or more notes; a note belongs to one set at most, and a note that nothing else repeats belongs to none. For each set write one sentence that says what its notes say, at most ${NOTE_TEXT_MAX} characters, in the language most of its notes are written in (${FALLBACK_LANGUAGE[language]} where that is unclear). Answer as JSON: {"sets":[{"notes":[note numbers],"text":"the sentence"}]}. If no notes say the same, answer {"sets":[]}.`,
    schema: {
      type: "object",
      properties: {
        sets: {
          type: "array",
          maxItems: MERGE_SETS_MAX,
          items: {
            type: "object",
            properties: {
              notes: {
                type: "array",
                items: { type: "integer" },
                minItems: 2,
                maxItems: MERGE_SET_MAX,
              },
              text: { type: "string" },
            },
            required: ["notes", "text"],
            additionalProperties: false,
          },
        },
      },
      required: ["sets"],
      additionalProperties: false,
    },
    maxTokens: duplicatesTokens(notes.length),
  };
}

/** How long the answer may be, in tokens: room for every set it can hold. A set takes some twenty tokens for its
 *  numbers and up to a hundred for its sentence (at most NOTE_TEXT_MAX characters), and there are at most half as many
 *  sets as notes, and never more than MERGE_SETS_MAX; a hundred more for the frame of the JSON. Never less than that:
 *  an answer cut off is no JSON, and the run would be spent for nothing. Whether a set stays under 120 tokens with a
 *  real model is not measured yet (PLAN.md 6, „Doppelte Zettel erkennen“). */
export function duplicatesTokens(count: number): number {
  return 100 + Math.min(MERGE_SETS_MAX, Math.floor(count / 2)) * 120;
}

/** A set as the check reads it: the places of its notes in the list (from 0) and its text. */
export interface ReadSet {
  notes: number[];
  text: string;
}

/** What an answer says, checked against a list of `count` notes: see the head of this file. null: the answer is no
 *  object with `sets` alone, and the call is worth asking again. An empty list: nothing says the same. */
export function readDuplicates(content: unknown, count: number): ReadSet[] | null {
  const answer = readJson(content);
  if (answer === null || !Array.isArray(answer.sets) || Object.keys(answer).some((key) => key !== "sets")) return null;
  const read: ReadSet[] = [];
  for (const entry of answer.sets as unknown[]) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
    const fields = entry as Record<string, unknown>;
    if (Object.keys(fields).some((key) => key !== "notes" && key !== "text")) continue;
    const { notes, text } = fields;
    if (!Array.isArray(notes) || notes.length < 2 || notes.length > MERGE_SET_MAX) continue;
    if (!notes.every((n) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= count)) continue;
    const places = (notes as number[]).map((n) => n - 1);
    if (new Set(places).size !== places.length) continue;
    if (typeof text !== "string") continue;
    const sentence = oneLine(text.replace(/\p{Cc}/gu, " "));
    if (sentence === "" || sentence.length > NOTE_TEXT_MAX) continue;
    read.push({ notes: places, text: sentence });
  }
  // a note in two sets: none of them
  const seen = new Map<number, number>();
  for (const set of read) for (const place of set.notes) seen.set(place, (seen.get(place) ?? 0) + 1);
  return read.filter((set) => set.notes.every((place) => seen.get(place) === 1)).slice(0, MERGE_SETS_MAX);
}

export interface DuplicatesInput {
  /** The wall's question. */
  question: string;
  /** The notes that may be merged, in the wall's order. */
  notes: readonly ArrangeNote[];
  /** The language a sentence is written in where the notes do not say. */
  language: ArrangeLanguage;
}

export type DuplicatesRun =
  /** The sets the model found, checked, with the notes' ids; none: nothing says the same. */
  | { ok: true; sets: DuplicateSet[]; usage: RunUsage }
  /** No readable answer, also when asked again. */
  | { ok: false; usage: RunUsage };

/** Asks the model which notes say the same, checks the answer, and returns the sets. Never throws for what the model
 *  does. */
export async function findDuplicates(input: DuplicatesInput, ask: Ask, timing?: ArrangeTiming): Promise<DuplicatesRun> {
  const usage: RunUsage = { calls: 0, failed: 0, hedged: 0, neurons: 0, inputTokens: 0, outputTokens: 0 };
  const { notes } = input;
  const read = await asker(ask, usage, timing)(
    duplicatesRequest(input.question, notes, input.language),
    "duplicates",
    (content) => readDuplicates(content, notes.length),
  );
  if (read === null) return { ok: false, usage };
  const sets = read.map((set) => ({ noteIds: set.notes.map((place) => notes[place]?.id ?? ""), text: set.text }));
  return { ok: true, sets, usage };
}
