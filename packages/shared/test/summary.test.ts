// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// „KI-Zusammenfassung“ (domain/summary.ts, PLAN.md 7.2, no. 39): what a summary is made from, its fingerprint, the
// moderation's command and its decision, the browser's wall, the frames and the export.

import { describe, expect, it } from "vitest";
import {
  applyServerEvent,
  CATALOGUE,
  clientCommandSchema,
  decideSummarySet,
  initialWallState,
  MAX_GROUPS,
  PROTOCOL_VERSION,
  sameSummary,
  serverEventSchema,
  SUMMARY_GROUP_MAX,
  SUMMARY_GROUPS_MAX,
  SUMMARY_OVERALL_MAX,
  summaryFingerprint,
  summaryLine,
  summaryResponseSchema,
  summarySource,
  summaryStale,
  wallMarkdown,
  wallSummarySchema,
  type ExportInput,
  type Group,
  type StoredNote,
  type WallSummary,
} from "../src/index.js";

const id = (letter: string) => letter.repeat(32);
const ANNA = id("a");
const AT = Date.UTC(2026, 10, 29, 10, 0, 0);

const group = (letter: string, title: string, ord: number): Group => ({
  id: id(letter),
  title,
  titleSource: "ki",
  locked: false,
  x: 0,
  y: 0,
  w: 400,
  h: 400,
  ord,
});
const note = (letter: string, text: string, groupId: string | null, made = 0): StoredNote => ({
  id: id(letter),
  authorId: ANNA,
  text,
  x: 0,
  y: 0,
  groupId,
  createdAt: AT + made,
  updatedAt: AT + made,
});

const groups = [group("8", "Werkzeuge", 2), group("7", "Zeit", 1), group("9", "Leer", 3)];
const notes = [
  note("1", "Ruhige Vormittage", id("7"), 2),
  note("2", "Weniger Meetings", id("7"), 1),
  note("3", "Ein gutes Board", id("8"), 3),
  note("4", "Kaffee", null, 4),
  note("5", "In einer Gruppe, die es nicht gibt", id("f"), 5),
];
const summary = (over: Partial<WallSummary> = {}): WallSummary => ({
  overall: "Das Team wünscht sich Zeit und gute Werkzeuge.",
  groups: [
    { groupId: id("7"), text: "Ruhige Zeit ohne Meetings." },
    { groupId: id("8"), text: "Ein gutes Board." },
  ],
  fingerprint: summaryFingerprint(summarySource(groups, notes)),
  ...over,
});

describe("what a summary is made from", () => {
  it("is every group that holds a note, in the order of the list, its notes in the order they were made", () => {
    expect(summarySource(groups, notes)).toEqual([
      {
        groupId: id("7"),
        title: "Zeit",
        notes: [
          { id: id("2"), text: "Weniger Meetings" },
          { id: id("1"), text: "Ruhige Vormittage" },
        ],
      },
      { groupId: id("8"), title: "Werkzeuge", notes: [{ id: id("3"), text: "Ein gutes Board" }] },
    ]);
  });

  it("carries nothing of who wrote a note", () => {
    expect(JSON.stringify(summarySource(groups, notes))).not.toContain(ANNA);
  });

  it("is empty on a wall without a group that holds a note", () => {
    expect(summarySource(groups, [note("4", "Kaffee", null)])).toEqual([]);
  });

  it("leaves out a group a person made by hand or renamed, with its notes: they never go to the AI (privacy 3.4)", () => {
    const byHand = groups.map((g) => (g.id === id("7") ? { ...g, locked: true, titleSource: "person" as const } : g));
    expect(summarySource(byHand, notes).map((g) => g.groupId)).toEqual([id("8")]);
    expect(JSON.stringify(summarySource(byHand, notes))).not.toContain("Weniger Meetings");
  });

  it("takes the fields of the wall's template, locked as they are", () => {
    const fields = groups.map((g) => ({ ...g, locked: true, titleSource: "person" as const }));
    expect(summarySource(fields, notes, [id("7")]).map((g) => g.groupId)).toEqual([id("7")]);
    expect(summarySource(fields, notes, [id("7"), id("8")]).map((g) => g.groupId)).toEqual([id("7"), id("8")]);
  });
});

describe("the fingerprint", () => {
  const source = summarySource(groups, notes);
  const print = summaryFingerprint(source);

  it("is 14 hex digits, the same for the same wall", () => {
    expect(print).toMatch(/^[0-9a-f]{14}$/);
    expect(summaryFingerprint(summarySource(groups, [...notes].reverse()))).toBe(print);
  });

  it("changes with a note's text, a note that comes or goes, a note moved, and a group's title", () => {
    const changed = [
      notes.map((one) => (one.id === id("1") ? { ...one, text: "Lange Vormittage" } : one)),
      [...notes, note("6", "Noch einer", id("8"), 6)],
      notes.filter((one) => one.id !== id("3")),
      notes.map((one) => (one.id === id("4") ? { ...one, groupId: id("8") } : one)),
    ];
    for (const next of changed) expect(summaryFingerprint(summarySource(groups, next))).not.toBe(print);
    const renamed = groups.map((one) => (one.id === id("7") ? { ...one, title: "Ruhe" } : one));
    expect(summaryFingerprint(summarySource(renamed, notes))).not.toBe(print);
  });

  it("stays when groups only change their order, an empty group comes, or a loose note changes", () => {
    const reordered = groups.map((one) => ({ ...one, ord: 10 - one.ord }));
    expect(summaryFingerprint(summarySource(reordered, notes))).toBe(print);
    expect(summaryFingerprint(summarySource([...groups, group("6", "Neu", 4)], notes))).toBe(print);
    const loose = notes.map((one) => (one.id === id("4") ? { ...one, text: "Tee" } : one));
    expect(summaryFingerprint(summarySource(groups, loose))).toBe(print);
  });

  it("says a summary is older than the wall once the groups changed", () => {
    expect(summaryStale(summary(), source)).toBe(false);
    expect(summaryStale(summary(), summarySource(groups, notes.slice(1)))).toBe(true);
  });
});

describe("the summary's schema", () => {
  it("takes texts within their limits and a fingerprint", () => {
    expect(wallSummarySchema.safeParse(summary()).success).toBe(true);
    expect(wallSummarySchema.safeParse(summary({ groups: [] })).success).toBe(true);
  });

  it("refuses a text too long, an empty one, a line break, a group twice and a fingerprint of another shape", () => {
    const bad: WallSummary[] = [
      summary({ overall: "x".repeat(SUMMARY_OVERALL_MAX + 1) }),
      summary({ overall: "  " }),
      summary({ overall: "Zwei\nZeilen" }),
      summary({ groups: [{ groupId: id("7"), text: "y".repeat(SUMMARY_GROUP_MAX + 1) }] }),
      summary({ groups: [{ groupId: id("7"), text: "" }] }),
      summary({
        groups: [
          { groupId: id("7"), text: "a" },
          { groupId: id("7"), text: "b" },
        ],
      }),
      summary({ fingerprint: "xyz" }),
    ];
    for (const one of bad) expect(wallSummarySchema.safeParse(one).success).toBe(false);
  });

  it("speaks of at most as many groups as a wall may have", () => {
    expect(SUMMARY_GROUPS_MAX).toBe(MAX_GROUPS);
  });

  it("makes a typed text one line", () => {
    expect(summaryLine("  Erste Zeile\n\nzweite\tZeile ")).toBe("Erste Zeile zweite Zeile");
  });
});

describe("the moderation's summary", () => {
  const wall = { seenByAll: true, groups, fields: [] as string[] };
  const admin = { role: "admin" as const };

  it("is the moderation's alone", () => {
    expect(decideSummarySet(null, summary(), { role: "member" }, wall)).toEqual({ kind: "refused", code: "NOT_ADMIN" });
    expect(decideSummarySet(summary(), null, { role: "member" }, wall)).toEqual({ kind: "refused", code: "NOT_ADMIN" });
  });

  it("is taken only while every note is seen by everybody; taking it away is always allowed", () => {
    expect(decideSummarySet(null, summary(), admin, { ...wall, seenByAll: false })).toEqual({
      kind: "refused",
      code: "PHASE",
    });
    expect(decideSummarySet(summary(), null, admin, { ...wall, seenByAll: false })).toEqual({
      kind: "changed",
      summary: null,
    });
  });

  it("leaves out the sentences about a group that is gone, and finds the same summary unchanged", () => {
    const decision = decideSummarySet(null, summary(), admin, { ...wall, groups: [group("7", "Zeit", 1)] });
    expect(decision).toEqual({
      kind: "changed",
      summary: summary({ groups: [{ groupId: id("7"), text: "Ruhige Zeit ohne Meetings." }] }),
    });
    expect(decideSummarySet(summary(), summary(), admin, wall)).toEqual({ kind: "unchanged" });
    expect(decideSummarySet(null, null, admin, wall)).toEqual({ kind: "unchanged" });
    expect(sameSummary(summary(), summary({ overall: "Anders." }))).toBe(false);
  });

  it("leaves out the sentences about a group a person renamed while the preview stood, not a template's field", () => {
    const renamed = [
      group("7", "Zeit", 1),
      { ...group("8", "Unsere Werkzeuge", 2), titleSource: "person" as const, locked: true },
    ];
    expect(decideSummarySet(null, summary(), admin, { ...wall, groups: renamed })).toEqual({
      kind: "changed",
      summary: summary({ groups: [{ groupId: id("7"), text: "Ruhige Zeit ohne Meetings." }] }),
    });
    // a field of the wall's template is locked as well, but made by the template: its sentences stay
    expect(decideSummarySet(null, summary(), admin, { ...wall, groups: renamed, fields: [id("8")] })).toEqual({
      kind: "changed",
      summary: summary(),
    });
  });
});

describe("the frames of a summary", () => {
  it("are protocol 14", () => {
    expect(PROTOCOL_VERSION).toBe(14);
  });

  it("carry the moderation's command, with a summary or none", () => {
    for (const value of [summary(), null]) {
      expect(clientCommandSchema.safeParse({ type: "admin.summary.set", opId: id("c"), summary: value }).success).toBe(
        true,
      );
    }
    expect(
      clientCommandSchema.safeParse({ type: "admin.summary.set", opId: id("c"), summary: { overall: "x" } }).success,
    ).toBe(false);
  });

  it("tell everybody, and the browser's wall keeps it with the change's number", () => {
    const event = { type: "summary.changed", seq: 1, summary: summary() } as const;
    expect(serverEventSchema.safeParse(event).success).toBe(true);
    const state = applyServerEvent({ ...initialWallState, seq: 0 }, event);
    expect(state.summary).toEqual(summary());
    expect(state.seq).toBe(1);
    expect(applyServerEvent(state, { type: "summary.changed", seq: 2, summary: null }).summary).toBeNull();
  });

  it("answer the route with a summary as the wall keeps it", () => {
    const answer = {
      summary: summary(),
      cost: { neurons: 12.5, calls: 1, inputTokens: 400, outputTokens: 120 },
      runsLeft: 5,
      model: "stand-in",
    };
    expect(summaryResponseSchema.safeParse(answer).success).toBe(true);
  });
});

describe("the summary in the export", () => {
  const input = (over: Partial<ExportInput>): ExportInput => ({
    question: "Was hilft uns?",
    methodId: "free",
    sight: "all",
    notes,
    groups,
    viewer: ANNA,
    at: AT,
    language: "de",
    ...over,
  });

  it("is a section marked as the AI's taken over by the moderation, and a line under each group it speaks of", () => {
    const text = wallMarkdown(input({ summary: summary() }));
    expect(text).toContain(
      "## Zusammenfassung\n\n_Von der KI geschrieben und von der Moderation übernommen._\n\nDas Team wünscht sich Zeit und gute Werkzeuge.\n",
    );
    expect(text).toContain("## Zeit\n\n_Zusammenfassung der KI: Ruhige Zeit ohne Meetings._\n\n- Weniger Meetings");
    expect(text).toContain("## Werkzeuge\n\n_Zusammenfassung der KI: Ein gutes Board._\n\n- Ein gutes Board");
    expect(text).toContain("## Leer\n\n_");
    expect(text.indexOf("## Zusammenfassung")).toBeLessThan(text.indexOf("## Zeit"));
    expect(text).not.toContain("älter");
  });

  it("says so in English, and when the groups changed since", () => {
    const text = wallMarkdown(input({ summary: summary(), language: "en", notes: notes.slice(1) }));
    expect(text).toContain("## Summary\n\n_Written by the AI and taken over by the moderation._");
    expect(text).toContain("_The summary is older than the wall: groups or their notes have changed since._");
    expect(text).toContain("_AI summary: Ein gutes Board._");
  });

  it("escapes the texts like every text a person typed, and is not there without a summary", () => {
    const text = wallMarkdown(input({ summary: summary({ overall: "# Nicht *fett*" }) }));
    expect(text).toContain("\\# Nicht \\*fett\\*");
    expect(wallMarkdown(input({}))).not.toContain("Zusammenfassung");
  });

  it("stands in a wall of several methods too", () => {
    const text = wallMarkdown(
      input({
        summary: summary(),
        items: [{ methodId: "free" }, { methodId: "free" }],
        steps: [0, 1].flatMap((item) => CATALOGUE.free.steps.map((step) => ({ ...step, item }))),
      }),
    );
    expect(text).toContain("## Zusammenfassung");
    expect(text).toContain("_Zusammenfassung der KI: Ruhige Zeit ohne Meetings._");
  });
});
