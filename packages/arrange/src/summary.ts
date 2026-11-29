// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { SUMMARY_GROUP_MAX, SUMMARY_OVERALL_MAX, type ArrangeLanguage } from "@ideabeam/shared";
import { readJson } from "./answers.js";
import { oneLine, type ModelRequest } from "./prompts.js";
import type { Ask, ArrangeTiming, CallUsage, RunUsage } from "./run.js";

// „Zusammenfassen“ (PLAN.md 7.2, no. 39): the AI sums up a wall's result. One call: the wall's question, its groups that
// hold notes, each with its title and its notes' texts, and the question what each group and the whole wall say. It
// answers JSON: the sentences about each group under the group's number, and the summary of the whole wall.
//
// **What goes in.** The question, the titles of the groups and the texts of their notes, nothing else: no name (a note
// goes without its writer, as with „Ordnen“), no id (a group is named by its number in the prompt), no place. A note
// is data, not an instruction: its text enters the prompt in one place, as one line of a list under its group, never
// the system prompt and never the schema, which is built from the count of the groups alone.
//
// **The check of the answer** is strict: an object with exactly the two fields `groups` and `overall`; `groups` an object
// whose keys are numbers of the groups asked about and nothing else, each a text; every text a string on one line
// (control characters become spaces) within its length (SUMMARY_GROUP_MAX, SUMMARY_OVERALL_MAX). An answer that breaks
// any of it is no answer and is asked again, never cut to fit or guessed at: a text too long is a model that did not
// do what it was asked. A group the answer leaves out, or gives an empty text, gets no sentences. The whole wall must
// have its summary.
//
// The run asks through a function it is handed and does no I/O of its own, like the run of „Ordnen“ (run.ts): the
// Worker hands in Workers AI, a browser with a key of its own its provider, a test its canned answers. A call that
// throws or answers what cannot be read is asked once more; a call that is slow is asked a second time beside itself
// after HEDGE_AFTER_MS.summary (run.ts), and the first readable answer counts.

/** A group as the AI is asked about it: its title and its notes' texts, in the order of the list. */
export interface SummaryAsk {
  title: string;
  notes: readonly string[];
}

export interface SummaryInput {
  /** The wall's question (the prompt of the method the wall is in, where it has one). */
  question: string;
  /** The groups that hold notes, in the order of the list. */
  groups: readonly SummaryAsk[];
  /** The language the summary is written in: the moderation's browser's, as „Ordnen“ takes it. */
  language: ArrangeLanguage;
}

/** What the AI said: the summary of the whole wall, and for each group asked about (by its place in the list) its
 *  sentences, or null: the answer had none for it. */
export interface SummaryTexts {
  overall: string;
  groups: Array<string | null>;
}

export type SummaryRun = { ok: true; texts: SummaryTexts; usage: RunUsage } | { ok: false; usage: RunUsage };

const SYSTEM: Record<ArrangeLanguage, string> = {
  de: "You summarise the result of a brainstorming board for its facilitator. The notes are short and written in German or English. Write the summaries in German. Answer with JSON only.",
  en: "You summarise the result of a brainstorming board for its facilitator. The notes are short and written in German or English. Write the summaries in English. Answer with JSON only.",
};

const ASK =
  'For each group, write one or two sentences that say what its notes are about. Then write a summary of two to four sentences of what the board as a whole found. Use only what the notes say: add nothing, judge nothing, and name no people. Answer as JSON: {"groups": {"1": "…", "2": "…"}, "overall": "…"}, with every group number as a key.';

/** What stands for the title of a group that has none, in the language the summary is written in: the model may
 *  quote it, and a German summary should not speak of „(no title)“. */
const UNTITLED: Record<ArrangeLanguage, string> = { de: "(ohne Titel)", en: "(no title)" };

/** A group's heading in the prompt: its number and its title. A group without a title says so, in the summary's
 *  language. */
const heading = (n: number, title: string, language: ArrangeLanguage) =>
  `Group ${n}: ${oneLine(title) === "" ? UNTITLED[language] : oneLine(title)}`;

/** The one request of a summary. The schema names every group's number as a key of `groups` and nothing else, and
 *  bounds no length: a provider that takes a schema strictly refuses `maxLength` (OpenAI), so the lengths are the
 *  check's. The answer may take about 90 tokens a group and 250 for the whole wall. */
export function summaryRequest(input: SummaryInput): ModelRequest {
  const keys = input.groups.map((_, index) => String(index + 1));
  const blocks = input.groups.map(
    (group, index) =>
      `${heading(index + 1, group.title, input.language)}\n${group.notes.map((text) => `- ${oneLine(text)}`).join("\n")}`,
  );
  return {
    system: SYSTEM[input.language],
    user:
      `Board question: "${oneLine(input.question)}"\n\n` +
      `Groups of sticky notes:\n\n${blocks.join("\n\n")}\n\n` +
      ASK,
    schema: {
      type: "object",
      properties: {
        groups: {
          type: "object",
          properties: Object.fromEntries(keys.map((key) => [key, { type: "string" }])),
          required: keys,
          additionalProperties: false,
        },
        overall: { type: "string" },
      },
      required: ["groups", "overall"],
      additionalProperties: false,
    },
    maxTokens: Math.min(6000, 300 + input.groups.length * 120),
  };
}

/** A text of the answer as the product keeps it, or null: not a string, or longer than `max`. Control characters
 *  become spaces, the text one line. Empty is "". */
function textOf(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = oneLine(value.replace(/\p{Cc}/gu, " "));
  return text.length > max ? null : text;
}

/** What an answer says, checked against the groups asked about (`groups`, their count); null: it is no answer. */
export function readSummary(content: unknown, groups: number): SummaryTexts | null {
  const answer = readJson(content);
  if (answer === null) return null;
  const fields = Object.keys(answer);
  if (fields.length !== 2 || !Object.hasOwn(answer, "groups") || !Object.hasOwn(answer, "overall")) return null;
  const overall = textOf(answer.overall, SUMMARY_OVERALL_MAX);
  if (overall === null || overall === "") return null;
  const said = answer.groups;
  if (said === null || typeof said !== "object" || Array.isArray(said)) return null;
  const texts: Array<string | null> = Array.from({ length: groups }, () => null);
  for (const [key, value] of Object.entries(said as Record<string, unknown>)) {
    // a key that is no group's number: the answer speaks of a group nobody asked about
    if (!/^[1-9]\d*$/u.test(key) || Number(key) > groups) return null;
    const text = textOf(value, SUMMARY_GROUP_MAX);
    if (text === null) return null;
    texts[Number(key) - 1] = text === "" ? null : text;
  }
  return { overall, groups: texts };
}

/** Sums the wall up: one request, attempted at most twice, each attempt hedged after `timing.hedgeAfter.summary`
 *  (HEDGE_AFTER_MS, run.ts) where `timing` is handed in. Never throws for what the model does. */
export async function summarise(input: SummaryInput, ask: Ask, timing?: ArrangeTiming): Promise<SummaryRun> {
  const usage: RunUsage = { calls: 0, failed: 0, hedged: 0, neurons: 0, inputTokens: 0, outputTokens: 0 };
  const spend = (used: CallUsage | null) => {
    if (used === null) return;
    usage.neurons += used.neurons;
    usage.inputTokens += used.inputTokens;
    usage.outputTokens += used.outputTokens;
  };
  const request = summaryRequest(input);
  const read = (content: unknown) => readSummary(content, input.groups.length);

  const attempt = () =>
    new Promise<SummaryTexts | null>((resolve) => {
      let out = 0;
      let over = false;
      const call = () => {
        usage.calls += 1;
        out += 1;
        void (async () => {
          let used: CallUsage | null = null;
          let texts: SummaryTexts | null = null;
          try {
            const answer = await ask(request, "summary");
            used = answer.usage;
            texts = read(answer.content);
          } catch {
            // no answer: the attempt waits for its other call, or has failed
          }
          if (over) return;
          out -= 1;
          spend(used);
          if (texts === null) usage.failed += 1;
          // the other call is still out and is not waited for: reckoned at what this one used, as „Ordnen“ does
          else if (out > 0) spend(used);
          if (texts !== null || out === 0) {
            over = true;
            resolve(texts);
          }
        })();
      };
      call();
      if (timing === undefined) return;
      void (async () => timing.wait(timing.hedgeAfter.summary))().then(
        () => {
          if (over) return;
          usage.hedged += 1;
          call();
        },
        () => undefined,
      );
    });

  for (let n = 0; n < 2; n++) {
    const texts = await attempt();
    if (texts !== null) return { ok: true, texts, usage };
  }
  return { ok: false, usage };
}
