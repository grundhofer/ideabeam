// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { proposalSchema } from "@ideabeam/shared";
import {
  arrange,
  fakeAsk,
  fieldsProposal,
  fieldThemes,
  membersOf,
  NO_FIELD,
  type ArrangeStep,
  type Ask,
  type ModelRequest,
} from "../src/index.js";

// „In Felder ordnen“ (fields.ts, PLAN.md 7.2, no. 36): the run with the template's fields as its themes. No call
// names themes; every note is asked about with the assignment request of „Ordnen“, „None of these“ after the fields;
// what fits none, or got no answer, stays loose.

const id = (n: number) => n.toString(16).padStart(32, "0");
const FIELDS = [
  { title: "Kosten", description: "Was kostet es uns, einmalig und laufend?" },
  { title: "Kanäle", description: "Wie erfährt die Kundschaft davon?" },
  { title: "Einnahmen", description: "Wofür zahlt wer?" },
];
const NOTES = [
  { id: id(1), text: "Kosten für Server" },
  { id: id(2), text: "Kanäle: ein Newsletter" },
  { id: id(3), text: "Wetter ist schön" },
  { id: id(4), text: "Kosten der Werbung" },
];

describe("a run into fields", () => {
  it("asks no themes, only assignments with the fields and their prompts, and none of these last", async () => {
    const steps: ArrangeStep[] = [];
    const requests: ModelRequest[] = [];
    const ask: Ask = async (request, step) => {
      steps.push(step);
      requests.push(request);
      return fakeAsk(request, step);
    };
    const run = await arrange({ question: "Unsere Idee", notes: NOTES, language: "de", fields: FIELDS }, ask);
    expect(steps).toEqual(["assign"]);
    expect(requests[0]?.user).toContain("A. Kosten: Was kostet es uns, einmalig und laufend?");
    expect(requests[0]?.user).toContain(`D. ${NO_FIELD.title}: ${NO_FIELD.description}`);
    expect(Object.values(requests[0]?.schema.properties as Record<string, { enum: string[] }>)[0]?.enum).toEqual([
      "A",
      "B",
      "C",
      "D",
    ]);
    if (!run.ok) throw new Error(run.step);
    expect(run.proposal).toEqual({
      groups: [
        { title: "Kosten", noteIds: [id(1), id(4)] },
        { title: "Kanäle", noteIds: [id(2)] },
      ],
      loose: [id(3)],
    });
    expect(run.fields).toEqual([0, 1]);
    expect(proposalSchema.safeParse(run.proposal).success).toBe(true);
  });

  it("leaves a batch without an answer loose, and gives no proposal when no batch answered", async () => {
    const silent: Ask = () => Promise.reject(new Error("no"));
    const none = await arrange({ question: "Q", notes: NOTES, language: "de", fields: FIELDS }, silent);
    expect(none).toMatchObject({ ok: false, step: "assign" });
  });

  it("is a proposal also when every note fits none of the fields", async () => {
    const run = await arrange(
      { question: "Q", notes: [{ id: id(9), text: "Wetter" }], language: "en", fields: FIELDS },
      fakeAsk,
    );
    expect(run).toMatchObject({ ok: true, proposal: { groups: [], loose: [id(9)] }, fields: [] });
  });
});

describe("a run into the fields of a custom template", () => {
  // „Eigene Felder“ (PLAN.md 7.2, no. 40): eight fields at most, titled by the moderation, a prompt optional
  const OWN = [
    { title: "Kosten", description: "" },
    { title: "Kanäle", description: "Wo hören Leute davon?" },
    { title: "Risiken", description: "" },
    { title: "Partner", description: "" },
    { title: "Zeit", description: "" },
    { title: "Geld", description: "" },
    { title: "Team", description: "" },
    { title: "Rest", description: "" },
  ];

  it("lists a field without a prompt by its title alone, the eighth field as H and none of these as I", async () => {
    const requests: ModelRequest[] = [];
    const ask: Ask = async (request, step) => {
      requests.push(request);
      return fakeAsk(request, step);
    };
    const run = await arrange({ question: "Unsere Idee", notes: NOTES, language: "de", fields: OWN }, ask);
    const user = requests[0]?.user ?? "";
    expect(user).toContain("A. Kosten\nB. Kanäle: Wo hören Leute davon?\nC. Risiken\n");
    expect(user).toContain("H. Rest\nI. None of these: ");
    expect(user).not.toMatch(/^[A-Z]\. [^\n]*: $/mu);
    expect(Object.values(requests[0]?.schema.properties as Record<string, { enum: string[] }>)[0]?.enum).toHaveLength(
      9,
    );
    if (!run.ok) throw new Error(run.step);
    // the stand-in reads a field by its title also without a prompt
    expect(run.proposal.groups).toEqual([
      { title: "Kosten", noteIds: [id(1), id(4)] },
      { title: "Kanäle", noteIds: [id(2)] },
    ]);
    expect(run.proposal.loose).toEqual([id(3)]);
  });
});

describe("the parts", () => {
  it("adds none of these after the fields", () => {
    expect(fieldThemes(FIELDS).map((theme) => theme.title)).toEqual(["Kosten", "Kanäle", "Einnahmen", NO_FIELD.title]);
  });

  it("gives a note named twice, or with a theme past the list, to no theme", () => {
    const members = membersOf(NOTES, 4, [
      [id(1), 0],
      [id(2), 1],
      [id(2), 2],
      [id(3), 7],
      [id(4), 0],
    ]);
    expect(members).toEqual([[id(1), id(4)], [], [], []]);
  });

  it("names for each group of the proposal the field it is, and every other note as loose", () => {
    expect(fieldsProposal(NOTES, FIELDS, [[], [id(2)], [id(1)], [id(3)]])).toEqual({
      proposal: {
        groups: [
          { title: "Kanäle", noteIds: [id(2)] },
          { title: "Einnahmen", noteIds: [id(1)] },
        ],
        loose: [id(3), id(4)],
      },
      fields: [1, 2],
    });
  });
});
