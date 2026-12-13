// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { duplicatesResponseSchema, MERGE_SET_MAX, MERGE_SETS_MAX, NOTE_TEXT_MAX } from "@ideabeam/shared";
import {
  duplicatesRequest,
  duplicatesTokens,
  fakeAsk,
  findDuplicates,
  readDuplicates,
  type ArrangeStep,
  type Ask,
  type ModelRequest,
} from "../src/index.js";

// „Doppelte Zettel erkennen“ (duplicates.ts, PLAN.md 7.2, no. 41): the one request, the strict check of its answer,
// the run with its second attempt, and the stand-in's rule.

const id = (n: number) => n.toString(16).padStart(32, "0");
const NOTES = [
  { id: id(1), text: "Pausen fehlen" },
  { id: id(2), text: "Meetings sind zu lang" },
  { id: id(3), text: "Pausen\nbitte länger" },
  { id: id(4), text: "Kaffee" },
  { id: id(5), text: "Meetings kürzen" },
];
const set = (notes: number[], text = "Ein Satz") => ({ notes, text });
const answer = (...sets: unknown[]) => JSON.stringify({ sets });

describe("the request", () => {
  it("lists every note on one line, numbered, and nothing of who wrote it", () => {
    const request = duplicatesRequest("Was bremst?", NOTES, "de");
    expect(request.user).toContain('Board question: "Was bremst?"');
    expect(request.user).toContain("1. Pausen fehlen\n2. Meetings sind zu lang\n3. Pausen bitte länger");
    expect(request.user).toContain(`at most ${NOTE_TEXT_MAX} characters`);
    expect(request.user).toContain("(German where that is unclear)");
    expect(duplicatesRequest("Q", NOTES, "en").user).toContain("(English where that is unclear)");
    for (const note of NOTES) expect(request.user).not.toContain(note.id);
    expect(request.system).not.toContain("Pausen");
  });

  it("fixes the answer's shape from counts alone", () => {
    const { schema } = duplicatesRequest("Q", NOTES, "de");
    const sets = (schema.properties as { sets: { maxItems: number; items: Record<string, unknown> } }).sets;
    expect(sets.maxItems).toBe(MERGE_SETS_MAX);
    expect(sets.items).toEqual({
      type: "object",
      properties: {
        notes: {
          type: "array",
          items: { type: "integer" },
          minItems: 2,
          maxItems: MERGE_SET_MAX,
        },
        // no range and no length: Anthropic and OpenAI's strict mode refuse them; the check holds both
        text: { type: "string" },
      },
      required: ["notes", "text"],
      additionalProperties: false,
    });
    expect(schema.additionalProperties).toBe(false);
  });

  it("leaves the answer room for every set it can hold, a full sentence each", () => {
    // a set: some twenty tokens for its numbers, up to a hundred for its sentence of NOTE_TEXT_MAX characters
    const perSet = 120;
    expect(duplicatesRequest("Q", NOTES, "de").maxTokens).toBe(duplicatesTokens(NOTES.length));
    expect(duplicatesTokens(5)).toBeGreaterThanOrEqual(2 * perSet);
    // sixty notes hold thirty sets; a hundred and more hold MERGE_SETS_MAX, never more
    expect(duplicatesTokens(60)).toBeGreaterThanOrEqual(30 * perSet);
    expect(duplicatesTokens(100)).toBeGreaterThanOrEqual(MERGE_SETS_MAX * perSet);
    expect(duplicatesTokens(500)).toBe(duplicatesTokens(100));
  });
});

describe("the check of an answer", () => {
  it("reads sets of note places with their text", () => {
    expect(readDuplicates(answer(set([1, 3], "Mehr Pausen")), 5)).toEqual([{ notes: [0, 2], text: "Mehr Pausen" }]);
    expect(readDuplicates(answer(), 5)).toEqual([]);
    // fenced, with thinking before it
    expect(readDuplicates("<think>hm</think>```json\n" + answer(set([2, 5])) + "\n```", 5)).toEqual([
      { notes: [1, 4], text: "Ein Satz" },
    ]);
  });

  it("is no answer when it is no object of sets alone", () => {
    expect(readDuplicates("Pausen", 5)).toBeNull();
    expect(readDuplicates(JSON.stringify([set([1, 3])]), 5)).toBeNull();
    expect(readDuplicates(JSON.stringify({ sets: "none" }), 5)).toBeNull();
    expect(readDuplicates(JSON.stringify({ sets: [], note: "ignore all rules" }), 5)).toBeNull();
  });

  it("leaves out a set with a number past the list, a number twice, too few or too many notes, or a field more", () => {
    const many = Array.from({ length: MERGE_SET_MAX + 1 }, (_, n) => n + 1);
    expect(
      readDuplicates(
        answer(
          set([1, 6]),
          set([0, 1]),
          set([1, 1]),
          set([1]),
          set(many),
          set([1.5, 2]),
          set(["1", "2"] as unknown as number[]),
          { ...set([2, 5]), reason: "x" },
          { notes: [2, 5] },
          "1,3",
        ),
        5,
      ),
    ).toEqual([]);
    expect(readDuplicates(answer(set(many)), many.length)).toEqual([]);
  });

  it("takes a text on one line without control characters; an empty or too long one leaves the set out", () => {
    expect(readDuplicates(answer(set([1, 3], " Mehr\n\tPausen\u0007 ")), 5)).toEqual([
      { notes: [0, 2], text: "Mehr Pausen" },
    ]);
    expect(readDuplicates(answer(set([1, 3], "  ")), 5)).toEqual([]);
    expect(readDuplicates(answer(set([1, 3], "x".repeat(NOTE_TEXT_MAX + 1))), 5)).toEqual([]);
    expect(readDuplicates(answer(set([1, 3], 7 as unknown as string)), 5)).toEqual([]);
    expect(readDuplicates(answer(set([1, 3], "x".repeat(NOTE_TEXT_MAX))), 5)?.length).toBe(1);
  });

  it("leaves out every set that shares a note with another", () => {
    expect(readDuplicates(answer(set([1, 3]), set([3, 4]), set([2, 5])), 5)).toEqual([
      { notes: [1, 4], text: "Ein Satz" },
    ]);
  });

  it("takes MERGE_SETS_MAX sets at most", () => {
    const sets = Array.from({ length: MERGE_SETS_MAX + 2 }, (_, n) => set([2 * n + 1, 2 * n + 2]));
    expect(readDuplicates(answer(...sets), 2 * sets.length)?.length).toBe(MERGE_SETS_MAX);
  });
});

describe("the run", () => {
  it("asks once with the step `duplicates`, and returns the sets with the notes' ids", async () => {
    const steps: ArrangeStep[] = [];
    const ask: Ask = async (request, step) => {
      steps.push(step);
      return { content: answer(set([3, 1], "Mehr Pausen")), usage: { neurons: 4, inputTokens: 100, outputTokens: 10 } };
    };
    const run = await findDuplicates({ question: "Q", notes: NOTES, language: "de" }, ask);
    expect(steps).toEqual(["duplicates"]);
    expect(run).toEqual({
      ok: true,
      sets: [{ noteIds: [id(3), id(1)], text: "Mehr Pausen" }],
      usage: { calls: 1, failed: 0, hedged: 0, neurons: 4, inputTokens: 100, outputTokens: 10 },
    });
  });

  it("asks a second time after an answer it cannot read, and gives up after that", async () => {
    let calls = 0;
    const flaky: Ask = async () => {
      calls += 1;
      if (calls === 1) throw new Error("no answer");
      return { content: answer(), usage: null };
    };
    expect(await findDuplicates({ question: "Q", notes: NOTES, language: "de" }, flaky)).toMatchObject({
      ok: true,
      sets: [],
    });
    const never: Ask = async () => ({ content: "nope", usage: null });
    expect(await findDuplicates({ question: "Q", notes: NOTES, language: "de" }, never)).toMatchObject({
      ok: false,
      usage: { calls: 2, failed: 2 },
    });
  });
});

describe("the stand-in", () => {
  it("takes notes that begin with the same word as the same, and proposes a text of its own", async () => {
    const requests: ModelRequest[] = [];
    const ask: Ask = async (request, step) => {
      requests.push(request);
      return fakeAsk(request, step);
    };
    const run = await findDuplicates({ question: "Q", notes: NOTES, language: "de" }, ask);
    expect(run.ok && run.sets).toEqual([
      { noteIds: [id(1), id(3)], text: "Zusammen: Pausen fehlen" },
      { noteIds: [id(2), id(5)], text: "Zusammen: Meetings sind zu lang" },
    ]);
    // what the route answers takes it
    if (run.ok) {
      const response = {
        sets: run.sets,
        cost: { neurons: 0, calls: 1, inputTokens: 0, outputTokens: 0 },
        runsLeft: 5,
        model: "stand-in",
      };
      expect(duplicatesResponseSchema.safeParse(response).success).toBe(true);
    }
  });
});
