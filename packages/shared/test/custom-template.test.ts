// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  applyServerEvent,
  clientCommandSchema,
  createWallRequestSchema,
  CUSTOM_FIELDS_MAX,
  CUSTOM_FIELDS_MIN,
  CUSTOM_PROMPT_MAX,
  CUSTOM_TITLE_MAX,
  customColumns,
  customFieldFaults,
  customKey,
  decideTemplateSet,
  fieldGaps,
  fieldPrompt,
  fieldTitle,
  GROUP_TITLE_MAX,
  initialWallState,
  inLanguage,
  sameCustomFields,
  sameTemplate,
  serverEventSchema,
  templateBoxes,
  templateFields,
  templateLayout,
  templateRequestSchema,
  wallMarkdown,
  wallTemplateSchema,
  type CustomField,
  type StoredNote,
  type TemplateRequest,
  type TemplateSetInput,
} from "../src/index.js";

// Custom templates („Eigene Vorlagen“, PLAN.md 7.2, no. 40; domain/custom-template.ts): two to eight fields the
// moderation titles itself, each with an optional prompt; stored in the template row as the wall's own text, laid
// out by the grid of templates, the same again only with the same list, and everything else a template does.

const NOW = 1_795_300_000_000;
const id = (letter: string) => letter.repeat(32);
const anna = { id: id("a"), role: "admin" as const };
const ben = { id: id("b"), role: "member" as const };

const FIELDS: CustomField[] = [
  { title: "Was lief gut", prompt: "Woran erinnern wir uns gern?" },
  { title: "Was hakte", prompt: "" },
  { title: "Was probieren wir", prompt: "Ein Versuch für die nächsten zwei Wochen" },
];
const custom = (fields: CustomField[] = FIELDS, language: "de" | "en" = "de"): TemplateRequest => ({
  id: "eigene",
  language,
  fields,
});
const many = (count: number): CustomField[] =>
  Array.from({ length: count }, (_, at) => ({ title: `Feld ${at + 1}`, prompt: at % 2 === 0 ? `Hinweis ${at}` : "" }));
const OWN = templateFields(custom(), [id("1"), id("2"), id("3")], 0, 1);

describe("the rules of a custom template", () => {
  it("takes two to eight fields, a title of a group's length and a prompt of one line", () => {
    expect(CUSTOM_TITLE_MAX).toBe(GROUP_TITLE_MAX);
    const ok = (fields: unknown) => templateRequestSchema.safeParse({ id: "eigene", language: "de", fields }).success;
    expect(ok(many(CUSTOM_FIELDS_MIN))).toBe(true);
    expect(ok(many(CUSTOM_FIELDS_MAX))).toBe(true);
    expect(ok(many(CUSTOM_FIELDS_MIN - 1))).toBe(false);
    expect(ok(many(CUSTOM_FIELDS_MAX + 1))).toBe(false);
    expect(ok([{ title: "x".repeat(CUSTOM_TITLE_MAX), prompt: "y".repeat(CUSTOM_PROMPT_MAX) }, FIELDS[0]])).toBe(true);
    expect(ok([{ title: "x".repeat(CUSTOM_TITLE_MAX + 1), prompt: "" }, FIELDS[0]])).toBe(false);
    expect(ok([{ title: "x", prompt: "y".repeat(CUSTOM_PROMPT_MAX + 1) }, FIELDS[0]])).toBe(false);
    // a title is required, one line, and each title once (case and spaces do not count)
    expect(ok([{ title: "  ", prompt: "" }, FIELDS[0]])).toBe(false);
    expect(ok([{ title: "a\nb", prompt: "" }, FIELDS[0]])).toBe(false);
    expect(ok([{ title: "a", prompt: "b\u2028c" }, FIELDS[0]])).toBe(false);
    expect(ok([{ title: "Was hakte ", prompt: "" }, FIELDS[1]])).toBe(false);
    expect(ok([{ title: "WAS HAKTE", prompt: "" }, FIELDS[1]])).toBe(false);
    // no extra fields, no missing prompt
    expect(ok([{ title: "a", prompt: "", more: 1 }, FIELDS[0]])).toBe(false);
    expect(ok([{ title: "a" }, FIELDS[0]])).toBe(false);
    expect(templateRequestSchema.safeParse({ ...custom(), extra: true }).success).toBe(false);
    // a template of the catalogue takes no fields
    expect(templateRequestSchema.safeParse({ id: "retro", language: "de", fields: FIELDS }).success).toBe(false);
  });

  it("names every fault of the list as typed at its field, or none", () => {
    expect(customFieldFaults(FIELDS)).toBeNull();
    expect(
      customFieldFaults([
        { title: "", prompt: "" },
        { title: "Gut", prompt: "" },
        { title: " gut ", prompt: "x".repeat(CUSTOM_PROMPT_MAX + 1) },
        { title: "x".repeat(CUSTOM_TITLE_MAX + 1), prompt: "" },
      ]),
    ).toEqual([{ title: "missing" }, {}, { title: "twice", prompt: "tooLong" }, { title: "tooLong" }]);
  });

  it("keys its fields by place and lays 2 to 8 of them in the grid of templates", () => {
    expect([0, 7].map(customKey)).toEqual(["f1", "f8"]);
    expect([2, 3, 4, 5, 6, 7, 8].map(customColumns)).toEqual([2, 3, 2, 3, 3, 4, 4]);
    const two = templateBoxes(templateLayout({ id: "eigene", fields: many(2) }));
    expect(two.map(({ x, y }) => [x, y])).toEqual([
      [0, 0],
      [896, 0],
    ]);
    // five: three in the first row, two centred under them
    const five = templateBoxes(templateLayout({ id: "eigene", fields: many(5) }), 100);
    expect(five.map(({ x, y }) => [x, y])).toEqual([
      [0, 100],
      [896, 100],
      [1792, 100],
      [448, 884],
      [1344, 884],
    ]);
    const eight = templateBoxes(templateLayout({ id: "eigene", fields: many(8) }));
    expect(eight).toHaveLength(8);
    expect(eight[7]).toEqual({ x: 2688, y: 784, w: 832, h: 720 });
    // no two fields overlap
    for (const boxes of [two, five, eight]) {
      for (const a of boxes)
        for (const b of boxes)
          if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
    }
  });

  it("makes one locked group per field, titled as typed, and keeps titles and prompts in the template row", () => {
    expect(OWN.groups.map((group) => [group.title, group.locked, group.titleSource, group.ord])).toEqual([
      ["Was lief gut", true, "person", 1],
      ["Was hakte", true, "person", 2],
      ["Was probieren wir", true, "person", 3],
    ]);
    expect(OWN.template).toEqual({
      id: "eigene",
      language: "de",
      fields: [
        { key: "f1", groupId: id("1"), title: "Was lief gut", prompt: "Woran erinnern wir uns gern?" },
        { key: "f2", groupId: id("2"), title: "Was hakte", prompt: "" },
        { key: "f3", groupId: id("3"), title: "Was probieren wir", prompt: "Ein Versuch für die nächsten zwei Wochen" },
      ],
    });
    expect(wallTemplateSchema.safeParse(OWN.template).success).toBe(true);
    // the words are the wall's own: in any language they read as typed
    expect(fieldPrompt(inLanguage(OWN.template, "en"), "f1")).toBe("Woran erinnern wir uns gern?");
    expect(fieldTitle(OWN.template, "f3")).toBe("Was probieren wir");
    expect(fieldPrompt(OWN.template, "f2")).toBe("");
    expect(fieldPrompt(OWN.template, "f9")).toBe("");
    // the catalogue's words still follow the language asked for
    const retro = templateFields({ id: "retro", language: "de" }, ["4", "5", "6", "7"].map(id), 0, 1).template;
    expect(fieldPrompt(inLanguage(retro, "en"), "good")).toBe("What went well and should stay?");
  });

  it("trims the words it stores, and a stored custom template without its words is no template", () => {
    const made = templateFields(
      custom([{ title: " Gut ", prompt: " Hinweis " }, FIELDS[1] as CustomField]),
      [id("1"), id("2")],
      0,
      1,
    );
    expect(made.template.fields[0]).toMatchObject({ title: "Gut", prompt: "Hinweis" });
    expect(made.groups[0]?.title).toBe("Gut");
    const bare = {
      id: "eigene",
      language: "de",
      fields: [
        { key: "f1", groupId: id("1") },
        { key: "f2", groupId: id("2") },
      ],
    };
    expect(wallTemplateSchema.safeParse(bare).success).toBe(false);
  });

  it("is the same again only with the same list: titles and prompts in the same order", () => {
    expect(
      sameCustomFields(
        FIELDS,
        FIELDS.map((field) => ({ ...field })),
      ),
    ).toBe(true);
    expect(sameCustomFields(FIELDS, FIELDS.slice(0, 2))).toBe(false);
    expect(sameCustomFields(FIELDS, [FIELDS[1], FIELDS[0], FIELDS[2]] as CustomField[])).toBe(false);
    expect(
      sameCustomFields(
        FIELDS,
        FIELDS.map((field, at) => (at === 1 ? { ...field, prompt: "neu" } : field)),
      ),
    ).toBe(false);
    expect(sameTemplate(custom(), OWN.template)).toBe(true);
    expect(sameTemplate(custom(FIELDS, "en"), OWN.template)).toBe(true);
    expect(sameTemplate({ id: "retro", language: "de" }, OWN.template)).toBe(false);
    const retro = templateFields({ id: "retro", language: "de" }, ["4", "5", "6", "7"].map(id), 0, 1).template;
    expect(sameTemplate(custom(), retro)).toBe(false);
  });
});

describe("the moderation's change to a custom template", () => {
  const base = (over: Partial<TemplateSetInput>): TemplateSetInput => ({
    current: null,
    request: custom(),
    by: anna,
    groups: [],
    members: () => 0,
    top: () => 0,
    ids: ["5", "6", "7", "8", "9", "c", "d", "e"].map(id),
    seenByAll: true,
    ownFields: false,
    ...over,
  });

  it("is the moderation's, refused for a method with fields of its own, and needs an id for every field", () => {
    expect(decideTemplateSet(base({ by: ben }))).toEqual({ kind: "refused", code: "NOT_ADMIN" });
    expect(decideTemplateSet(base({ ownFields: true }))).toEqual({ kind: "refused", code: "INVALID" });
    expect(decideTemplateSet(base({ ids: [id("5"), id("6")] }))).toEqual({ kind: "refused", code: "INVALID" });
  });

  it("makes its fields below what the wall holds, after a template of the catalogue, whose empty fields go", () => {
    const retro = templateFields({ id: "retro", language: "de" }, ["1", "2", "3", "4"].map(id), 0, 1);
    const decision = decideTemplateSet(
      base({ current: retro.template, groups: retro.groups, members: (g) => (g === id("1") ? 1 : 0), top: () => 1600 }),
    );
    if (decision.kind !== "changed") throw new Error(decision.kind);
    expect(decision.made.map((group) => [group.title, group.y])).toEqual([
      ["Was lief gut", 1600],
      ["Was hakte", 1600],
      ["Was probieren wir", 1600],
    ]);
    expect(decision.removed).toEqual([id("2"), id("3"), id("4")]);
    expect(decision.template?.id).toBe("eigene");
  });

  it("changes nothing for the same list again, and makes only the deleted field anew, with its own words", () => {
    expect(decideTemplateSet(base({ current: OWN.template, groups: OWN.groups })).kind).toBe("unchanged");
    expect(
      decideTemplateSet(base({ current: OWN.template, groups: OWN.groups, request: custom(FIELDS, "en") })).kind,
    ).toBe("unchanged");
    // „Was hakte“ was deleted, „Was lief gut“ renamed: the renamed stays a field, the deleted comes back as typed
    const groups = OWN.groups
      .filter((group) => group.id !== id("2"))
      .map((group) => (group.id === id("1") ? { ...group, title: "Schön war" } : group));
    const decision = decideTemplateSet(base({ current: OWN.template, groups, top: () => 900 }));
    if (decision.kind !== "changed") throw new Error(decision.kind);
    expect(decision.removed).toEqual([]);
    expect(decision.made).toHaveLength(1);
    expect(decision.made[0]).toMatchObject({ id: id("6"), title: "Was hakte", locked: true, y: 900 });
    expect(decision.template).toEqual({
      ...OWN.template,
      fields: OWN.template.fields.map((field) => (field.key === "f2" ? { ...field, groupId: id("6") } : field)),
    });
  });

  it("takes another list as another template: the empty fields still titled as typed go, the others stay groups", () => {
    const groups = OWN.groups.map((group) => (group.id === id("3") ? { ...group, title: "Versuche" } : group));
    const members = (groupId: string) => (groupId === id("2") ? 2 : 0);
    const next = custom([...FIELDS.slice(0, 2), { title: "Was lassen wir", prompt: "" }]);
    const decision = decideTemplateSet(base({ current: OWN.template, groups, members, request: next }));
    if (decision.kind !== "changed") throw new Error(decision.kind);
    expect(decision.removed).toEqual([id("1")]);
    expect(decision.made.map((group) => group.title)).toEqual(["Was lief gut", "Was hakte", "Was lassen wir"]);
    // „Ohne Vorlage“ takes them away the same way; while notes are hidden nothing goes
    expect(decideTemplateSet(base({ current: OWN.template, groups, members, request: null }))).toEqual({
      kind: "changed",
      template: null,
      made: [],
      removed: [id("1")],
    });
    expect(
      decideTemplateSet(base({ current: OWN.template, groups, members, request: null, seenByAll: false })),
    ).toEqual({ kind: "changed", template: null, made: [], removed: [] });
  });
});

describe("the protocol of custom templates", () => {
  it("takes a custom template on a new wall and in the moderation's command", () => {
    expect(createWallRequestSchema.safeParse({ question: "Q", template: custom() }).success).toBe(true);
    expect(createWallRequestSchema.safeParse({ question: "Q", template: custom(many(9)) }).success).toBe(false);
    expect(
      clientCommandSchema.safeParse({ type: "admin.template.set", opId: id("1"), template: custom(many(8)) }).success,
    ).toBe(true);
    expect(
      clientCommandSchema.safeParse({ type: "admin.template.set", opId: id("1"), template: custom(many(1)) }).success,
    ).toBe(false);
  });

  it("carries the fields' words in the event, and the browser's reducer takes them", () => {
    const event = { type: "template.changed", seq: 4, template: OWN.template, groups: OWN.groups, removed: [] };
    const parsed = serverEventSchema.safeParse(event);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const after = applyServerEvent(initialWallState, parsed.data);
    expect(after.template).toEqual(OWN.template);
  });
});

describe("gaps and the export of a custom template", () => {
  const stored = (letter: string, groupId: string | null): StoredNote => ({
    id: id(letter),
    text: `Note ${letter}`,
    x: 0,
    y: 0,
    groupId,
    createdAt: NOW,
    updatedAt: NOW,
    authorId: anna.id,
  });

  it("counts the gaps as for any template", () => {
    expect(fieldGaps(OWN.template, OWN.groups, [stored("x", id("1"))]).map((gap) => gap.fill)).toEqual([
      "thin",
      "empty",
      "empty",
    ]);
  });

  it("names „Eigene Felder“ without a description, and the prompts as typed, in either language", () => {
    const input = {
      question: "Wie lief der Sprint?",
      methodId: "free" as const,
      sight: "all" as const,
      groups: OWN.groups,
      template: OWN.template,
      viewer: anna.id,
      at: Date.UTC(2026, 10, 29, 10),
      notes: [stored("x", id("1")), stored("y", id("1"))],
    };
    const de = wallMarkdown({ ...input, language: "de" });
    expect(de).toContain("**Vorlage: Eigene Felder**\n");
    expect(de).toContain("_2 von 3 Feldern leer: Was hakte, Was probieren wir._");
    expect(de).toContain("## Was hakte\n\n_Leeres Feld._");
    expect(de).toContain(
      "## Was probieren wir\n\n_Leeres Feld. Hierher gehört: Ein Versuch für die nächsten zwei Wochen_",
    );
    const en = wallMarkdown({ ...input, language: "en" });
    expect(en).toContain("**Template: Own fields**\n");
    expect(en).toContain("_Empty field. What belongs here: Ein Versuch für die nächsten zwei Wochen_");
  });
});
