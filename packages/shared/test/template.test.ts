// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  applyChange,
  applyServerEvent,
  clientCommandSchema,
  createWallRequestSchema,
  decide,
  decideTemplateSet,
  fieldGaps,
  fieldGroupIds,
  fieldPrompt,
  fieldsResponseSchema,
  fillOf,
  GROUP_TITLE_MAX,
  initialWallState,
  MAX_GROUPS,
  numbersOf,
  PROTOCOL_VERSION,
  readerOf,
  serverEventSchema,
  shown,
  TEMPLATE_IDS,
  TEMPLATE_TEXTS,
  templateBoxes,
  templateFields,
  templateNumbers,
  TEMPLATES,
  THIN_BELOW,
  wallMarkdown,
  type Actor,
  type ArrangeRecord,
  type ContentCommand,
  type Group,
  type Note,
  type StoredNote,
  type TemplateSetInput,
  type WallContent,
  type WallTemplate,
} from "../src/index.js";
import { OPEN, OPEN_SYNC, WRITING } from "./steps.js";

// Templates with gap hints (PLAN.md 7.2, no. 36; domain/template.ts, domain/fields.ts): the catalogue and its words,
// where the fields lie, which are empty or thin, the moderation's change of the template, „In Felder ordnen“ as the
// wall decides it and takes it back, the browser's reducer, the frames, and the export.

const NOW = 1_795_300_000_000;
const id = (letter: string) => letter.repeat(32);
const anna = { id: id("a"), role: "admin" as const };
const ben = { id: id("b"), role: "member" as const };

const note = (letter: string, more: Partial<Note> = {}): Note => ({
  id: id(letter),
  mine: false,
  text: `Note ${letter}`,
  x: 0,
  y: 0,
  groupId: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...more,
});

/** The fields of „Ziel, Hindernisse, Ressourcen, Nächste Schritte“ with the ids 1 to 4, in German. */
const ZIEL = templateFields({ id: "ziel", language: "de" }, [id("1"), id("2"), id("3"), id("4")], 0, 1);

describe("the catalogue of templates", () => {
  it("has five to seven templates, each with four to seven fields, every field with words in both languages", () => {
    expect(TEMPLATE_IDS.length).toBeGreaterThanOrEqual(5);
    expect(TEMPLATE_IDS.length).toBeLessThanOrEqual(7);
    for (const templateId of TEMPLATE_IDS) {
      const { fields } = TEMPLATES[templateId];
      expect(fields.length).toBeGreaterThanOrEqual(4);
      expect(fields.length).toBeLessThanOrEqual(7);
      for (const language of ["de", "en"] as const) {
        const texts = TEMPLATE_TEXTS[language][templateId];
        expect(texts.name.length).toBeGreaterThan(0);
        expect(texts.short.length).toBeGreaterThan(0);
        expect(Object.keys(texts.fields).sort()).toEqual([...fields].sort());
        for (const key of fields) {
          const field = texts.fields[key];
          expect(field?.title.length ?? 0).toBeGreaterThan(0);
          expect(field?.title.length ?? 99).toBeLessThanOrEqual(GROUP_TITLE_MAX);
          // one line of what belongs there
          expect(field?.prompt).toMatch(/^[^\n]{5,120}$/u);
        }
      }
    }
  });

  it("names no third party's canvas, and says the strengths template is a structure for collecting", () => {
    const all = JSON.stringify(TEMPLATE_TEXTS);
    expect(all).not.toMatch(/canvas|swot|lean|strategyzer|osterwalder/iu);
    expect(TEMPLATE_TEXTS.de.staerken.short).toContain("keine Analyse");
    expect(TEMPLATE_TEXTS.en.staerken.short).toContain("not an analysis");
    expect(TEMPLATE_TEXTS.de.geschaeftsidee.name).toBe("Geschäftsidee auf einer Seite");
  });

  it("lays the fields out in rows, a shorter last row centred, from where it is told to begin", () => {
    const four = templateBoxes("staerken");
    expect(four.map(({ x, y }) => [x, y])).toEqual([
      [0, 0],
      [896, 0],
      [0, 784],
      [896, 784],
    ]);
    const seven = templateBoxes("geschaeftsidee", 100);
    expect(seven).toHaveLength(7);
    expect(seven[0]).toEqual({ x: 0, y: 100, w: 832, h: 720 });
    // the last row of three is centred under the four
    expect(seven[4]?.x).toBe(448);
    expect(seven[6]?.y).toBe(884);
    expect(templateBoxes("retro").every((box) => box.y === 0)).toBe(true);
  });

  it("makes one locked group per field, titled in the language asked for, in the template's order", () => {
    const { template, groups } = templateFields({ id: "retro", language: "en" }, ["1", "2", "3", "4"].map(id), 0, 5);
    expect(groups.map((group) => group.title)).toEqual(["Good", "Bad", "Idea", "Thanks"]);
    expect(groups.every((group) => group.locked && group.titleSource === "person")).toBe(true);
    expect(groups.map((group) => group.ord)).toEqual([5, 6, 7, 8]);
    expect(template).toEqual({
      id: "retro",
      language: "en",
      fields: [
        { key: "good", groupId: id("1") },
        { key: "bad", groupId: id("2") },
        { key: "idea", groupId: id("3") },
        { key: "thanks", groupId: id("4") },
      ],
    });
    expect(fieldPrompt(template, "thanks")).toBe("Whom would you like to thank, and for what?");
    expect(fieldPrompt(template, "gone")).toBe("");
  });
});

describe("gaps", () => {
  it(`calls a field empty with no note, thin with fewer than ${THIN_BELOW}, full from then on`, () => {
    expect([0, 1, 2, 5].map(fillOf)).toEqual(["empty", "thin", "full", "full"]);
  });

  it("counts the notes in each field by group, leaves out a field whose group is gone, in the template's order", () => {
    const groups = ZIEL.groups.filter((group) => group.id !== id("3"));
    const notes = [note("x", { groupId: id("2") }), note("y", { groupId: id("2") }), note("z", { groupId: id("4") })];
    expect(fieldGaps(ZIEL.template, groups, notes)).toEqual([
      { key: "goal", groupId: id("1"), notes: 0, fill: "empty" },
      { key: "obstacles", groupId: id("2"), notes: 2, fill: "full" },
      { key: "next", groupId: id("4"), notes: 1, fill: "thin" },
    ]);
    expect(fieldGroupIds(ZIEL.template, groups)).toEqual([id("1"), id("2"), id("4")]);
    expect(fieldGroupIds(null, groups)).toEqual([]);
  });
});

describe("the moderation's change of the template", () => {
  const base = (over: Partial<TemplateSetInput>): TemplateSetInput => ({
    current: null,
    request: { id: "retro", language: "de" },
    by: anna,
    groups: [],
    members: () => 0,
    top: () => 0,
    ids: ["5", "6", "7", "8"].map(id),
    seenByAll: true,
    ownFields: false,
    ...over,
  });

  it("is the moderation's alone, and refused for a method with fields of its own", () => {
    expect(decideTemplateSet(base({ by: ben }))).toEqual({ kind: "refused", code: "NOT_ADMIN" });
    expect(decideTemplateSet(base({ ownFields: true }))).toEqual({ kind: "refused", code: "INVALID" });
    // taking a template away is always possible
    expect(decideTemplateSet(base({ request: null, ownFields: true })).kind).toBe("unchanged");
  });

  it("makes the new fields below what the wall holds", () => {
    const decision = decideTemplateSet(base({ top: () => 2000 }));
    if (decision.kind !== "changed") throw new Error(decision.kind);
    expect(decision.made.map((group) => [group.title, group.y])).toEqual([
      ["Gut", 2000],
      ["Schlecht", 2000],
      ["Idee", 2000],
      ["Danke", 2000],
    ]);
    expect(decision.template?.id).toBe("retro");
    expect(decision.removed).toEqual([]);
  });

  it("changes nothing for the same template again, in whatever language the moderation asks", () => {
    const same = base({ current: ZIEL.template, groups: ZIEL.groups, request: { id: "ziel", language: "de" } });
    expect(decideTemplateSet(same).kind).toBe("unchanged");
    expect(decideTemplateSet({ ...same, request: { id: "ziel", language: "en" } }).kind).toBe("unchanged");
  });

  it("makes only the deleted field anew for the same template, and the fields that stand stay fields", () => {
    // „Hindernisse“ was deleted, „Ziel“ holds notes and „Ressourcen“ was renamed: both stay fields as they are
    const groups = ZIEL.groups
      .filter((group) => group.id !== id("2"))
      .map((group) => (group.id === id("3") ? { ...group, title: "Was wir haben" } : group));
    const members = (groupId: string) => (groupId === id("1") ? 3 : 0);
    const decision = decideTemplateSet(
      base({ current: ZIEL.template, groups, members, request: { id: "ziel", language: "en" }, top: () => 900 }),
    );
    if (decision.kind !== "changed") throw new Error(decision.kind);
    expect(decision.removed).toEqual([]);
    expect(decision.made).toHaveLength(1);
    // in the language the template was made in, with the id handed in for its place in the template
    expect(decision.made[0]).toMatchObject({ id: id("6"), title: "Hindernisse", locked: true, y: 900 });
    expect(decision.template).toEqual({
      id: "ziel",
      language: "de",
      fields: [
        { key: "goal", groupId: id("1") },
        { key: "obstacles", groupId: id("6") },
        { key: "resources", groupId: id("3") },
        { key: "next", groupId: id("4") },
      ],
    });
  });

  it("takes the old fields away that are empty and still titled as the template titled them, where nothing is hidden", () => {
    const groups = ZIEL.groups.map((group) => (group.id === id("2") ? { ...group, title: "Unser Hindernis" } : group));
    const members = (groupId: string) => (groupId === id("3") ? 2 : 0);
    const decision = decideTemplateSet(base({ current: ZIEL.template, groups, members, request: null }));
    expect(decision).toEqual({ kind: "changed", template: null, made: [], removed: [id("1"), id("4")] });
    // while notes are hidden, nothing goes: which field stays would tell who wrote where
    const hidden = decideTemplateSet(
      base({ current: ZIEL.template, groups, members, request: null, seenByAll: false }),
    );
    expect(hidden).toEqual({ kind: "changed", template: null, made: [], removed: [] });
  });

  it("refuses what would pass the wall's groups", () => {
    const many = Array.from({ length: MAX_GROUPS - 2 }, (_, at) => ({
      ...ZIEL.groups[0]!,
      id: at.toString(16).padStart(32, "0"),
      ord: at + 1,
    }));
    expect(decideTemplateSet(base({ groups: many }))).toEqual({ kind: "refused", code: "LIMIT" });
  });

  it("counts a row for the template, one for each field made and one for each that goes", () => {
    expect(templateNumbers({ groups: ZIEL.groups, removed: [id("9")] })).toBe(6);
  });
});

/** A wall with the „Ziel“ fields and what it remembers of its last run, played in memory as in arrange.test.ts. */
function play(content: WallContent, template: WallTemplate | null) {
  let wall = content;
  let record: ArrangeRecord | null = null;
  const reader = () => {
    const base = readerOf(wall, null, template);
    return { ...base, arranged: () => record };
  };
  return {
    get content() {
      return wall;
    },
    run(command: ContentCommand, by: Actor = anna, ctx = OPEN) {
      const decision = decide(reader(), command, by, NOW, ctx);
      if (decision.kind === "changed") {
        wall = applyChange(wall, decision.change);
        if (decision.change.type === "arrange.applied") record = decision.record ?? null;
        if (decision.change.type === "arrange.undone") record = null;
      }
      return decision;
    },
  };
}

describe("„In Felder ordnen“ as the wall decides it", () => {
  const notes = [
    note("x", { x: 3000, y: 3000 }),
    note("y", { x: 3300, y: 3000 }),
    note("z", { x: 3600, y: 3000, groupId: id("4") }),
  ];
  const fill = (over: Partial<Extract<ContentCommand, { type: "admin.fields.apply" }>> = {}) =>
    ({
      type: "admin.fields.apply",
      opId: id("c"),
      source: "service",
      moves: [
        { noteId: id("x"), x: 16, y: 56, groupId: id("1") },
        { noteId: id("y"), x: 16, y: 56, groupId: id("2") },
      ],
      frames: [{ groupId: id("2"), w: 832, h: 900 }],
      ...over,
    }) satisfies ContentCommand;

  it("puts the notes into the fields and grows the frames, as an arrangement without new groups", () => {
    const wall = play({ notes, groups: ZIEL.groups }, ZIEL.template);
    const decision = wall.run(fill());
    if (decision.kind !== "changed" || decision.change.type !== "arrange.applied") throw new Error(decision.kind);
    expect(decision.change.groups).toEqual([{ ...ZIEL.groups[1], h: 900 }]);
    expect(decision.change.removed).toEqual([]);
    expect(numbersOf(decision.change)).toBe(3);
    expect(decision.record).toMatchObject({ made: [], gone: [], into: [id("1"), id("2")] });
    expect(wall.content.notes.find((one) => one.id === id("x"))?.groupId).toBe(id("1"));
    // sent a second time, it finds itself applied
    expect(wall.run(fill()).kind).toBe("unchanged");
  });

  it("is taken back exactly: the notes where they lay, the frame at its size", () => {
    const wall = play({ notes, groups: ZIEL.groups }, ZIEL.template);
    wall.run(fill());
    const undone = wall.run({ type: "admin.arrange.undo", opId: id("d"), runId: id("c") });
    if (undone.kind !== "changed" || undone.change.type !== "arrange.undone") throw new Error(undone.kind);
    expect(undone.change.restored).toEqual([ZIEL.groups[1]]);
    expect(wall.content.notes.map((one) => [one.x, one.groupId])).toEqual([
      [3000, null],
      [3300, null],
      [3600, id("4")],
    ]);
    expect(wall.content.groups.find((group) => group.id === id("2"))?.h).toBe(720);
  });

  it("refuses what is not the moderation's, outside a step that arranges, and a wall without fields", () => {
    expect(play({ notes, groups: ZIEL.groups }, ZIEL.template).run(fill(), ben).kind).toBe("refused");
    expect(play({ notes, groups: ZIEL.groups }, ZIEL.template).run(fill(), anna, WRITING)).toEqual({
      kind: "refused",
      code: "PHASE",
    });
    expect(play({ notes, groups: ZIEL.groups }, null).run(fill())).toEqual({ kind: "refused", code: "NOT_FOUND" });
  });

  it("refuses a group that is no field, a frame that shrinks, a note in a locked group, a note that is gone", () => {
    const other: Group = { ...ZIEL.groups[0]!, id: id("9"), ord: 9 };
    const wall = () => play({ notes, groups: [...ZIEL.groups, other] }, ZIEL.template);
    expect(wall().run(fill({ moves: [{ noteId: id("x"), x: 0, y: 0, groupId: id("9") }] }))).toEqual({
      kind: "refused",
      code: "INVALID",
    });
    expect(wall().run(fill({ frames: [{ groupId: id("2"), w: 832, h: 300 }] }))).toEqual({
      kind: "refused",
      code: "INVALID",
    });
    expect(wall().run(fill({ moves: [{ noteId: id("z"), x: 0, y: 0, groupId: id("1") }] }))).toEqual({
      kind: "refused",
      code: "CONFLICT",
    });
    expect(wall().run(fill({ moves: [{ noteId: id("q"), x: 0, y: 0, groupId: id("1") }] }))).toEqual({
      kind: "refused",
      code: "NOT_FOUND",
    });
  });

  it("takes away a frame of an earlier run of the AI that it empties", () => {
    const ki: Group = { ...ZIEL.groups[0]!, id: id("8"), title: "KI", titleSource: "ki", locked: false, ord: 8 };
    const inKi = [note("x", { groupId: id("8") }), note("y")];
    const decision = play({ notes: inKi, groups: [...ZIEL.groups, ki] }, ZIEL.template).run(fill({ frames: [] }));
    if (decision.kind !== "changed" || decision.change.type !== "arrange.applied") throw new Error(decision.kind);
    expect(decision.change.removed).toEqual([id("8")]);
  });
});

describe("the protocol of templates", () => {
  it("is version 13 or later (14 brought the summary)", () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(13);
  });

  it("takes a template on a new wall, and refuses an unknown one or another language", () => {
    expect(
      createWallRequestSchema.safeParse({ question: "Q", template: { id: "retro", language: "en" } }).success,
    ).toBe(true);
    expect(createWallRequestSchema.safeParse({ question: "Q", template: { id: "lean", language: "en" } }).success).toBe(
      false,
    );
    expect(
      createWallRequestSchema.safeParse({ question: "Q", template: { id: "retro", language: "fr" } }).success,
    ).toBe(false);
  });

  it("reads the two commands, and refuses moves without a field", () => {
    expect(clientCommandSchema.safeParse({ type: "admin.template.set", opId: id("1"), template: null }).success).toBe(
      true,
    );
    const apply = {
      type: "admin.fields.apply",
      opId: id("1"),
      source: "key",
      moves: [{ noteId: id("2"), x: 0, y: 0, groupId: id("3") }],
      frames: [],
    };
    expect(clientCommandSchema.safeParse(apply).success).toBe(true);
    expect(
      clientCommandSchema.safeParse({ ...apply, moves: [{ noteId: id("2"), x: 0, y: 0, groupId: null }] }).success,
    ).toBe(false);
    expect(
      clientCommandSchema.safeParse({
        ...apply,
        frames: [
          { groupId: id("3"), w: 900, h: 900 },
          { groupId: id("3"), w: 900, h: 900 },
        ],
      }).success,
    ).toBe(false);
  });

  it("reads the event and the answer of the route", () => {
    expect(
      serverEventSchema.safeParse({
        type: "template.changed",
        seq: 4,
        template: ZIEL.template,
        groups: ZIEL.groups,
        removed: [],
      }).success,
    ).toBe(true);
    const answer = {
      proposal: { groups: [{ title: "Ziel", noteIds: [id("e")] }], loose: [] },
      fieldIds: [id("1")],
      cost: { neurons: 1, calls: 1, inputTokens: 1, outputTokens: 1 },
      partial: false,
      runsLeft: 5,
      model: "stand-in",
    };
    expect(fieldsResponseSchema.safeParse(answer).success).toBe(true);
  });
});

describe("the browser's reducer", () => {
  const sync = {
    type: "sync" as const,
    protocolVersion: 13,
    serverNow: NOW,
    wall: { id: "w".repeat(64).replace(/w/g, "a"), question: "Q", createdAt: NOW },
    participants: [{ id: anna.id, name: "Anna", role: "admin" as const, online: true }],
    you: { participantId: anna.id },
    seq: 4,
    ...OPEN_SYNC,
    hidden: 0,
    clock: { rev: 0, endsAt: null, leftMs: null },
    notes: [],
    groups: ZIEL.groups,
    arrangeRun: null,
    votes: [],
    ballot: null,
    voted: 0,
    results: [],
    teams: null,
    manual: [],
    turns: [],
    sheet: null,
    categories: [],
  };

  it("takes the template from a sync, none where it is left out", () => {
    expect(applyServerEvent(initialWallState, { ...sync, template: ZIEL.template }).template).toEqual(ZIEL.template);
    expect(applyServerEvent(initialWallState, sync).template).toBeNull();
  });

  it("takes a change of the template: the new fields come, the old ones go, the numbers move by its rows", () => {
    const before = applyServerEvent(initialWallState, { ...sync, template: ZIEL.template });
    const retro = templateFields({ id: "retro", language: "de" }, ["5", "6", "7", "8"].map(id), 2000, 5);
    const after = applyServerEvent(before, {
      type: "template.changed",
      seq: 4 + 1 + 4 + 2,
      template: retro.template,
      groups: retro.groups,
      removed: [id("1"), id("2")],
    });
    expect(after.gap).toBe(false);
    expect(after.template).toEqual(retro.template);
    expect(after.groups.map((group) => group.title)).toEqual([
      "Ressourcen",
      "Nächste Schritte",
      "Gut",
      "Schlecht",
      "Idee",
      "Danke",
    ]);
  });

  it("shows the moderation's own „In Felder ordnen“ at once, by the same rules", () => {
    const state = applyServerEvent(initialWallState, {
      ...sync,
      template: ZIEL.template,
      notes: [note("x", { mine: true })],
    });
    const pending = {
      ...state,
      pending: [
        {
          command: {
            type: "admin.fields.apply" as const,
            opId: id("c"),
            source: "service" as const,
            moves: [{ noteId: id("x"), x: 16, y: 56, groupId: id("1") }],
            frames: [],
          },
          at: NOW,
        },
      ],
    };
    expect(shown(pending).notes[0]?.groupId).toBe(id("1"));
  });
});

describe("the export of a wall with a template", () => {
  const stored = (letter: string, groupId: string | null): StoredNote => ({
    ...note(letter, { groupId }),
    authorId: anna.id,
  });
  const input = {
    question: "Wohin?",
    methodId: "free" as const,
    sight: "all" as const,
    groups: ZIEL.groups,
    template: ZIEL.template,
    viewer: anna.id,
    at: Date.UTC(2026, 10, 28, 10),
    language: "de" as const,
  };

  it("names the template, the empty and the thin fields, and in an empty field what belongs there", () => {
    const text = wallMarkdown({ ...input, notes: [stored("x", id("2")), stored("y", id("2")), stored("z", id("3"))] });
    expect(text).toContain("**Vorlage: Ziel, Hindernisse, Ressourcen, Nächste Schritte** Vom Ziel zum ersten Schritt");
    expect(text).toContain("_2 von 4 Feldern leer: Ziel, Nächste Schritte. Weniger als 2 Zettel in: Ressourcen._");
    expect(text).toContain(
      "## Ziel\n\n_Leeres Feld. Hierher gehört: Was wollen wir erreichen, und woran merken wir es?_",
    );
    expect(text).toContain("## Hindernisse\n\n- Note x\n- Note y");
  });

  it("says nothing about gaps while the notes are hidden, and every field filled once they are", () => {
    const hidden = wallMarkdown({ ...input, sight: "hidden", notes: [stored("x", id("2"))] });
    expect(hidden).not.toContain("leer:");
    const full = wallMarkdown({
      ...input,
      language: "en",
      notes: [
        ["5", "1"],
        ["6", "1"],
        ["7", "2"],
        ["8", "2"],
        ["9", "3"],
        ["e", "3"],
        ["f", "4"],
        ["0", "4"],
      ].map(([letter, field]) => stored(letter ?? "", id(field ?? ""))),
    });
    expect(full).toContain("_All 4 fields are filled._");
  });

  it("gives the template's name, description and prompts in the export's language, the fields' titles as the wall has them", () => {
    const text = wallMarkdown({ ...input, language: "en", notes: [] });
    expect(text).toContain("**Template: Goal, obstacles, resources, next steps**");
    expect(text).not.toContain("Vom Ziel zum ersten Schritt");
    expect(text).toMatch(/## Ziel\n\n_Empty field\. What belongs here: [A-Z][^_]*\?_/u);
    expect(text).not.toContain("Was wollen wir erreichen");
  });
});
