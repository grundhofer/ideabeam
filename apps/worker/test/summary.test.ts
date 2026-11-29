// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// „KI-Zusammenfassung“ (PLAN.md 7.2, no. 39) against the real object in workerd:
//  - the route `/summary` with an AI that is the test's: what goes into the prompt (the question, the groups' titles,
//    the notes' texts; no name), the checked answer under the groups' ids with the fingerprint, a run of the wall's
//    counted, an answer that breaks the check refused after its second try, and the refusals before any call;
//  - the moderation's `admin.summary.set` over the socket: told to everybody, one row, in every snapshot, taken away
//    again, refused for everybody else and while notes are hidden;
//  - the export.
// The rules themselves: packages/shared/test/summary.test.ts; the request and its check: packages/arrange.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  generateHexId,
  summaryFingerprint,
  summaryResponseSchema,
  summarySource,
  type ServerEvent,
  type SummaryResponse,
  type WallSummary,
} from "@ideabeam/shared";
import worker from "../src/index.js";
import { arrangeCount, neuronsOf, runsOf, setArrangeCount } from "./arrange-helpers.js";
import {
  ask,
  createHiddenWall,
  createWall,
  join,
  resync,
  settle,
  stubOf,
  type Sync,
  type TestSocket,
} from "./helpers.js";

type Changed = Extract<ServerEvent, { type: "summary.changed" }>;

/** An AI for the route that answers every call with `answer` (a text, or an Error to throw), and keeps the calls. */
function summaryAi(answer: (n: number) => string | Error) {
  const calls: Array<{ system: string; user: string; schema: Record<string, unknown> }> = [];
  const binding = {
    async run(_model: string, input: Record<string, unknown>): Promise<unknown> {
      const messages = input.messages as Array<{ content: string }>;
      const format = input.response_format as { json_schema: { schema: Record<string, unknown> } };
      calls.push({
        system: messages[0]?.content ?? "",
        user: messages[1]?.content ?? "",
        schema: format.json_schema.schema,
      });
      const said = answer(calls.length);
      if (said instanceof Error) throw said;
      return {
        choices: [{ index: 0, message: { role: "assistant", content: said }, finish_reason: "stop" }],
        usage: { prompt_tokens: 600, completion_tokens: 120, total_tokens: 720 },
      };
    },
  };
  return { binding, calls };
}

/** `POST /api/walls/:id/summary`, through the Worker's own `fetch`, with an AI that is the test's. */
function summaryRoute(
  wallId: string,
  adminToken: string,
  ai: { binding: unknown },
  vars: Record<string, string> = {},
): Promise<Response> {
  const request = new Request(`https://example.com/api/walls/${wallId}/summary`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ language: "de" }),
  });
  return Promise.resolve(worker.fetch(request, { ...env, ...vars, AI: ai.binding } as Env));
}

async function summarised(response: Response): Promise<SummaryResponse> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return summaryResponseSchema.parse(body);
}

async function group(socket: TestSocket, title: string, x: number): Promise<string> {
  const groupId = generateHexId();
  expect(await ask(socket, { type: "group.create", groupId, title, x, y: 0, w: 600, h: 600 })).toBe("ack");
  return groupId;
}

async function write(socket: TestSocket, text: string, groupId: string | null, x: number): Promise<string> {
  const noteId = generateHexId();
  expect(await ask(socket, { type: "note.create", noteId, text, x: x + 20, y: 3000 })).toBe("ack");
  if (groupId !== null) {
    expect(await ask(socket, { type: "notes.move", moves: [{ noteId, x: x + 20, y: 60, groupId }] })).toBe("ack");
  }
  // the next note is made a millisecond later, so the notes stand in the order they were written
  const at = Date.now();
  while (Date.now() <= at) await new Promise((resolve) => setTimeout(resolve, 1));
  return noteId;
}

/** A free wall with Anna (the moderation) and Ben, two groups of the AI with notes (applied as „Ordnen“ applies a
 *  proposal: groups a person made by hand never go to the AI) and a loose note. */
async function wallWithGroups() {
  const { wallId, adminToken } = await createWall("Was hilft uns?");
  const anna = await join(wallId, "Anna", { adminToken });
  const ben = await join(wallId, "Ben");
  const meetings = await write(ben.socket, "Weniger Meetings", null, 0);
  const mornings = await write(anna.socket, "Ruhige Vormittage", null, 300);
  const board = await write(ben.socket, "Ein gutes Board", null, 1000);
  await write(ben.socket, "Kaffee", null, 4000);
  const time = generateHexId();
  const tools = generateHexId();
  const apply = {
    type: "admin.arrange.apply",
    opId: generateHexId(),
    source: "browser",
    groups: [
      { groupId: time, title: "Zeit", x: 0, y: 0, w: 600, h: 600, noteIds: [meetings, mornings] },
      { groupId: tools, title: "Werkzeuge", x: 1000, y: 0, w: 600, h: 600, noteIds: [board] },
    ],
    moves: [
      { noteId: meetings, x: 16, y: 60, groupId: time },
      { noteId: mornings, x: 16, y: 260, groupId: time },
      { noteId: board, x: 1016, y: 60, groupId: tools },
    ],
  };
  expect(await ask(anna.socket, apply as never)).toBe("ack");
  return { wallId, adminToken, anna, ben, time, tools };
}

/** Counts the rows the wall's object writes while `run` runs: every statement through its SqlStorage. */
async function rowsWritten(wallId: string, run: () => Promise<void>): Promise<number> {
  let written = 0;
  let original: SqlStorage | null = null;
  await runInDurableObject(stubOf(wallId), (instance) => {
    const holder = instance as unknown as { sql: SqlStorage };
    const target = holder.sql;
    original = target;
    holder.sql = {
      exec: (query: string, ...bindings: unknown[]) => {
        const cursor = target.exec(query, ...bindings);
        const rows = cursor.toArray();
        written += cursor.rowsWritten;
        return {
          toArray: () => rows,
          one: () => rows[0],
          [Symbol.iterator]: () => rows[Symbol.iterator](),
        } as unknown as ReturnType<SqlStorage["exec"]>;
      },
    } as unknown as SqlStorage;
  });
  try {
    await run();
  } finally {
    // the object's own storage again, so that the next count wraps it and not this count's wrapper
    await runInDurableObject(stubOf(wallId), (instance) => {
      Reflect.set(instance, "sql", original);
    });
  }
  return written;
}

const GOOD = JSON.stringify({
  groups: { "1": "Ruhige Zeit ohne Meetings.", "2": "Ein gutes Board." },
  overall: "Das Team wünscht sich Zeit und gute Werkzeuge.",
});

describe("the route of „Zusammenfassen“", () => {
  beforeEach(() => setArrangeCount(null));

  it("sends the question, the groups' titles and their notes, no name; answers under the groups' ids; counts a run", async () => {
    const { wallId, adminToken, anna, time, tools } = await wallWithGroups();
    const ai = summaryAi(() => GOOD);
    const answer = await summarised(await summaryRoute(wallId, adminToken, ai));
    expect(ai.calls).toHaveLength(1);
    const [call] = ai.calls;
    expect(call?.user).toContain('Board question: "Was hilft uns?"');
    expect(call?.user).toContain("Group 1: Zeit\n- Weniger Meetings\n- Ruhige Vormittage");
    expect(call?.user).toContain("Group 2: Werkzeuge\n- Ein gutes Board");
    expect(call?.system).toContain("in German");
    for (const text of [call?.user ?? "", call?.system ?? ""]) {
      expect(text).not.toContain("Anna");
      expect(text).not.toContain("Ben");
      expect(text).not.toContain("Kaffee");
      expect(text).not.toContain(time);
    }
    const wall = await resync(anna.socket);
    expect(answer.summary).toEqual({
      overall: "Das Team wünscht sich Zeit und gute Werkzeuge.",
      groups: [
        { groupId: time, text: "Ruhige Zeit ohne Meetings." },
        { groupId: tools, text: "Ein gutes Board." },
      ],
      fingerprint: summaryFingerprint(summarySource(wall.groups, wall.notes)),
    });
    expect(answer.runsLeft).toBe(5);
    expect(await runsOf(wallId)).toBe(1);
    // the route stores nothing: no wall knows of a summary yet
    expect(wall.summary).toBeNull();
  });

  it("never sends a group a person made by hand, nor its notes (privacy 3.4 „Ohne KI“)", async () => {
    const { wallId, adminToken, anna, ben } = await wallWithGroups();
    const own = await group(anna.socket, "Von Hand", 2000);
    await write(ben.socket, "Ganz privat", own, 2000);
    const ai = summaryAi(() => GOOD);
    await summarised(await summaryRoute(wallId, adminToken, ai));
    for (const text of [ai.calls[0]?.user ?? "", ai.calls[0]?.system ?? ""]) {
      expect(text).not.toContain("Von Hand");
      expect(text).not.toContain("Ganz privat");
    }
    expect(ai.calls[0]?.user).toContain("Group 2: Werkzeuge");
    expect(ai.calls[0]?.user).not.toContain("Group 3");
  });

  it("asks a second time after an answer that breaks the check, and gives no summary after two", async () => {
    const { wallId, adminToken } = await wallWithGroups();
    const extra = summaryAi(() => JSON.stringify({ ...JSON.parse(GOOD), names: ["Anna"] }));
    const failed = await summaryRoute(wallId, adminToken, extra);
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ error: "AI_FAILED" });
    expect(extra.calls).toHaveLength(2);
    const unknownGroup = summaryAi((n) =>
      n === 1 ? JSON.stringify({ groups: { "3": "Erfunden." }, overall: "Ganz." }) : GOOD,
    );
    expect((await summarised(await summaryRoute(wallId, adminToken, unknownGroup))).summary.groups).toHaveLength(2);
    expect(unknownGroup.calls).toHaveLength(2);
  });

  it("refuses before any call: the notes hidden, no group with notes, a token that is not the wall's", async () => {
    const ai = summaryAi(() => GOOD);
    const hidden = await createHiddenWall();
    const phase = await summaryRoute(hidden.wallId, hidden.adminToken, ai);
    expect(phase.status).toBe(409);
    expect(await phase.json()).toEqual({ error: "PHASE" });
    const empty = await createWall();
    const lonely = await join(empty.wallId, "Anna", { adminToken: empty.adminToken });
    await write(lonely.socket, "Allein", null, 0);
    const none = await summaryRoute(empty.wallId, empty.adminToken, ai);
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({ error: "NO_GROUPS" });
    expect((await summaryRoute(empty.wallId, "d".repeat(32), ai)).status).toBe(401);
    expect(ai.calls).toHaveLength(0);
    expect(await runsOf(empty.wallId)).toBe(0);
  });

  it("reserves what the longest answer of every call could cost, not the estimate of „Ordnen“", async () => {
    const { wallId, adminToken } = await wallWithGroups();
    const ai = summaryAi(() => GOOD);
    // „Ordnen“ would reserve 23 neurons for these 3 notes; two groups may answer 540 tokens and the model's reserve
    // of 1,500, four calls at most: some 230 neurons
    const refused = await summaryRoute(wallId, adminToken, ai, { DAILY_NEURONS: "200" });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ error: "AI_BUDGET_SPENT" });
    expect(ai.calls).toHaveLength(0);
    // the booking puts what the run used in place of the reservation
    const answer = await summarised(await summaryRoute(wallId, adminToken, ai, { DAILY_NEURONS: "300" }));
    expect(neuronsOf(await arrangeCount())).toBe(answer.cost.neurons);
  });

  it("asks the stand-in in a local run, never the binding", async () => {
    const { wallId, adminToken } = await wallWithGroups();
    const ai = summaryAi(() => new Error("the binding must not be asked"));
    const answer = await summarised(await summaryRoute(wallId, adminToken, ai, { ARRANGE_FAKE: "1" }));
    expect(answer.model).toBe("stand-in");
    expect(answer.summary.overall).toContain("Die Wand hat 2 Gruppen: Zeit, Werkzeuge.");
    expect(ai.calls).toHaveLength(0);
  });
});

describe("the moderation's summary on the wall", () => {
  const summaryOf = (wall: Sync, over: Partial<WallSummary> = {}): WallSummary => ({
    overall: "Das Team wünscht sich Zeit und gute Werkzeuge.",
    groups: wall.groups.map((one) => ({ groupId: one.id, text: `Über ${one.title}.` })),
    fingerprint: summaryFingerprint(summarySource(wall.groups, wall.notes)),
    ...over,
  });

  it("is told to everybody in one row, stands in every snapshot, and is taken away the same way", async () => {
    const { wallId, anna, ben } = await wallWithGroups();
    const wall = await resync(anna.socket);
    const summary = summaryOf(wall);
    expect(await ask(ben.socket, { type: "admin.summary.set", summary })).toBe("NOT_ADMIN");
    const rows = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.summary.set", summary })).toBe("ack");
    });
    expect(rows).toBe(1);
    const told = (await ben.socket.waitFor((event) => event.type === "summary.changed")) as Changed;
    expect(told).toEqual({ type: "summary.changed", seq: wall.seq + 1, summary });
    const after = await resync(ben.socket);
    expect(after.summary).toEqual(summary);
    expect(after.seq).toBe(wall.seq + 1);
    // the same again changes nothing and writes nothing
    const again = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.summary.set", summary })).toBe("ack");
    });
    expect(again).toBe(0);
    // taken away: one row, the number moves on
    const gone = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.summary.set", summary: null })).toBe("ack");
    });
    expect(gone).toBe(1);
    const removed = (await ben.socket.waitFor(
      (event) => event.type === "summary.changed" && event.seq === wall.seq + 2,
    )) as Changed;
    expect(removed).toEqual({ type: "summary.changed", seq: wall.seq + 2, summary: null });
    const last = await resync(anna.socket);
    expect(last.summary).toBeNull();
    expect(last.seq).toBe(wall.seq + 2);
  });

  it("leaves out the sentences about a group that is gone, and the export holds it", async () => {
    const { wallId, anna, ben, tools } = await wallWithGroups();
    const wall = await resync(anna.socket);
    const ghost = generateHexId();
    const summary = summaryOf(wall, { groups: [...summaryOf(wall).groups, { groupId: ghost, text: "Weg." }] });
    expect(await ask(anna.socket, { type: "admin.summary.set", summary })).toBe("ack");
    const stored = (await resync(ben.socket)).summary;
    expect(stored?.groups.map((one) => one.groupId)).not.toContain(ghost);
    const response = await SELF.fetch(`https://example.com/api/walls/${wallId}/export?lang=de`, {
      headers: { authorization: `Session ${ben.sessionKey}` },
    });
    const text = await response.text();
    expect(text).toContain("## Zusammenfassung\n\n_Von der KI geschrieben und von der Moderation übernommen._");
    expect(text).toContain("_Zusammenfassung der KI: Über Werkzeuge._");
    expect(text).not.toContain("älter");
    // a note into the group: the summary is older than the wall, the export says so
    await write(ben.socket, "Noch ein Board", tools, 1000);
    const later = await SELF.fetch(`https://example.com/api/walls/${wallId}/export?lang=de`, {
      headers: { authorization: `Session ${ben.sessionKey}` },
    });
    expect(await later.text()).toContain("Die Zusammenfassung ist älter als der Stand der Wand");
  });

  it("is refused while notes are hidden; taking it away is not", async () => {
    const { wallId, adminToken } = await createHiddenWall();
    const anna = await join(wallId, "Anna", { adminToken });
    const summary: WallSummary = { overall: "Ganz.", groups: [], fingerprint: "0".repeat(14) };
    expect(await ask(anna.socket, { type: "admin.summary.set", summary })).toBe("PHASE");
    expect(await ask(anna.socket, { type: "admin.summary.set", summary: null })).toBe("ack");
    await settle();
    expect(anna.socket.events.some((event) => event.type === "summary.changed")).toBe(false);
  });
});
