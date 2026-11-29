// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// Custom templates („Eigene Vorlagen“, PLAN.md 7.2, no. 40) against the real object in workerd: a wall made with
// „Eigene Felder“ (its fields as locked groups titled as typed, the words in the template row of every `sync`, the
// same for every recipient), the rows that costs, what the Worker refuses, the moderation's change to a custom
// template and the same list again, „In Felder ordnen“ with the fields' own titles and prompts (an AI of the test's),
// and the export. The rules themselves: packages/shared/test/custom-template.test.ts.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  fieldsResponseSchema,
  generateHexId,
  PROTOCOL_VERSION,
  type CreateWallResponse,
  type ServerEvent,
} from "@ideabeam/shared";
import worker from "../src/index.js";
import { newWall } from "../src/wall-stub.js";
import { assignmentOf, runsOf, scriptedAi, setArrangeCount, type AiScript } from "./arrange-helpers.js";
import { answer, ask, join, postWall, resync, stubOf, type TestSocket } from "./helpers.js";

type TemplateChanged = Extract<ServerEvent, { type: "template.changed" }>;

const FREE = { agenda: { items: [{ methodId: "free" }] } };
const FIELDS = [
  { title: "Kosten", prompt: "Was kostet es uns, einmalig und laufend?" },
  { title: "Kanäle", prompt: "" },
  { title: "Risiken", prompt: "Was kann schiefgehen?" },
];
const OWN = { id: "eigene", language: "de", fields: FIELDS };
const many = (count: number) =>
  Array.from({ length: count }, (_, at) => ({ title: `Feld ${at + 1}`, prompt: `Was gehört in Feld ${at + 1}?` }));

async function createWall(body: Record<string, unknown>): Promise<CreateWallResponse> {
  const response = await postWall({ question: "Unsere Idee", ...body });
  expect(response.status).toBe(200);
  return (await response.json()) as CreateWallResponse;
}

async function write(socket: TestSocket, text: string, x = 5000, y = 5000): Promise<string> {
  const noteId = generateHexId();
  expect(await ask(socket, { type: "note.create", noteId, text, x, y })).toBe("ack");
  return noteId;
}

/** Counts the rows the wall's object writes while `run` runs (the way the cost test counts them). */
async function rowsWritten(wallId: string, run: () => Promise<unknown>): Promise<number> {
  let written = 0;
  await runInDurableObject(stubOf(wallId), (instance) => {
    const holder = instance as unknown as { sql: SqlStorage };
    const target = holder.sql;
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
  await run();
  return written;
}

describe("a wall made with custom fields", () => {
  it("begins with one locked group per field, titled as typed, and every recipient gets the same words", async () => {
    expect(PROTOCOL_VERSION).toBe(14);
    const { wallId, adminToken } = await createWall({ ...FREE, template: OWN });
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    expect(anna.sync.protocolVersion).toBe(14);
    expect(anna.sync.groups.map((group) => [group.title, group.locked, group.titleSource])).toEqual([
      ["Kosten", true, "person"],
      ["Kanäle", true, "person"],
      ["Risiken", true, "person"],
    ]);
    expect(anna.sync.template).toEqual({
      id: "eigene",
      language: "de",
      fields: anna.sync.groups.map((group, at) => ({
        key: `f${at + 1}`,
        groupId: group.id,
        title: FIELDS[at]?.title,
        prompt: FIELDS[at]?.prompt,
      })),
    });
    // the template row holds nothing of a person: the member's sync carries it alike
    expect(ben.sync.template).toEqual(anna.sync.template);
  });

  it("lays out 2, 5 and 8 fields in the grid, and costs one row for the template and one for each field", async () => {
    for (const count of [2, 5, 8]) {
      const { wallId, adminToken } = await createWall({ ...FREE, template: { ...OWN, fields: many(count) } });
      const { sync } = await join(wallId, "Anna", { adminToken });
      expect(sync.groups).toHaveLength(count);
      const rows = new Set(sync.groups.map((group) => group.y));
      expect(rows.size).toBe(count === 2 ? 1 : 2);
      for (const a of sync.groups)
        for (const b of sync.groups)
          if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
    }
    const counted = async (template: boolean) => {
      const { wallId, stub } = newWall(env);
      let written = 0;
      await runInDurableObject(stub, async (instance) => {
        const holder = instance as unknown as { sql: SqlStorage };
        const target = holder.sql;
        holder.sql = {
          exec: (query: string, ...bindings: unknown[]) => {
            const cursor = target.exec(query, ...bindings);
            const rows = cursor.toArray();
            written += cursor.rowsWritten;
            return { toArray: () => rows, one: () => rows[0] } as unknown as ReturnType<SqlStorage["exec"]>;
          },
        } as unknown as SqlStorage;
        await instance.initialize({
          wallId,
          question: "Q",
          adminToken: "c".repeat(32),
          hidden: false,
          ...(template ? { template: { id: "eigene" as const, language: "de" as const, fields: many(8) } } : {}),
        });
      });
      return written;
    };
    expect((await counted(true)) - (await counted(false))).toBe(1 + 8);
  });

  it("refuses fewer than two or more than eight fields, a missing or doubled title, a long prompt, an extra key", async () => {
    const refused = async (template: unknown) => (await postWall({ question: "Q", ...FREE, template })).status;
    expect(await refused({ ...OWN, fields: many(1) })).toBe(400);
    expect(await refused({ ...OWN, fields: many(9) })).toBe(400);
    expect(await refused({ ...OWN, fields: [{ title: " ", prompt: "" }, FIELDS[0]] })).toBe(400);
    expect(await refused({ ...OWN, fields: [{ title: "kosten", prompt: "" }, FIELDS[0]] })).toBe(400);
    expect(await refused({ ...OWN, fields: [{ title: "A", prompt: "x".repeat(121) }, FIELDS[0]] })).toBe(400);
    expect(await refused({ ...OWN, fields: [{ title: "A", prompt: "", groupId: "a".repeat(32) }, FIELDS[0]] })).toBe(
      400,
    );
    expect(await refused({ ...OWN, colour: "red" })).toBe(400);
    expect(
      (await postWall({ question: "Q", agenda: { items: [{ methodId: "annahmen" }] }, template: OWN })).status,
    ).toBe(400);
  });

  it("takes the largest request a moderation can type: eight methods' prompts, eight fields, six categories", async () => {
    const long = (n: number) => "ü".repeat(n);
    const response = await postWall({
      question: long(140),
      agenda: { items: Array.from({ length: 8 }, () => ({ methodId: "free", prompt: long(140) })) },
      template: {
        id: "eigene",
        language: "de",
        fields: Array.from({ length: 8 }, (_, at) => ({ title: `${at}${long(59)}`, prompt: long(120) })),
      },
      categories: Array.from({ length: 6 }, (_, at) => ({
        id: generateHexId(),
        word: `${at}${long(23)}`,
        sign: "star",
      })),
    });
    expect(response.status).toBe(200);
  });
});

describe("the moderation's change to custom fields", () => {
  it("is the moderation's, makes the fields below, takes the old empty ones away and costs its rows", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: { id: "retro", language: "de" } });
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    expect(await ask(ben.socket, { type: "admin.template.set", template: OWN })).toBe("NOT_ADMIN");
    // a note outside the fields first: the day's mark of the brake is written by then
    await write(ben.socket, "Ein Gedanke");
    const rows = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.template.set", template: OWN })).toBe("ack");
    });
    const told = (await ben.socket.waitFor((event) => event.type === "template.changed")) as TemplateChanged;
    expect(told.template?.id).toBe("eigene");
    expect(told.groups.map((group) => group.title)).toEqual(["Kosten", "Kanäle", "Risiken"]);
    expect(told.removed).toHaveLength(4);
    // rows: the template's row, three fields made, four that went
    expect(rows).toBe(1 + 3 + 4);
    const again = await resync(ben.socket);
    expect(again.template).toEqual(told.template);
  });

  it("changes nothing for the same list again, and makes only a deleted field anew, with its words as typed", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: OWN });
    const anna = await join(wallId, "Anna", { adminToken });
    const seq = (await resync(anna.socket)).seq;
    // the moderation's browser speaks English now: the same list is the same template
    expect(await answer(anna.socket, { type: "admin.template.set", template: { ...OWN, language: "en" } })).toEqual(
      expect.objectContaining({ type: "ack", seq }),
    );
    const deleted = anna.sync.groups[1];
    expect(await ask(anna.socket, { type: "group.delete", groupId: deleted?.id })).toBe("ack");
    const rows = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.template.set", template: OWN })).toBe("ack");
    });
    const told = (await anna.socket.waitFor((event) => event.type === "template.changed")) as TemplateChanged;
    expect(told.groups.map((group) => group.title)).toEqual(["Kanäle"]);
    expect(told.removed).toEqual([]);
    expect(told.template?.fields.map((field) => field.groupId)).toEqual([
      anna.sync.groups[0]?.id,
      told.groups[0]?.id,
      anna.sync.groups[2]?.id,
    ]);
    expect(rows).toBe(1 + 1);
  });

  it("takes another list as another template", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: OWN });
    const anna = await join(wallId, "Anna", { adminToken });
    const next = { ...OWN, fields: [...FIELDS.slice(0, 2), { title: "Partner", prompt: "" }] };
    expect(await ask(anna.socket, { type: "admin.template.set", template: next })).toBe("ack");
    const told = (await anna.socket.waitFor((event) => event.type === "template.changed")) as TemplateChanged;
    expect(told.groups.map((group) => group.title)).toEqual(["Kosten", "Kanäle", "Partner"]);
    expect(told.removed).toHaveLength(3);
  });
});

describe("„In Felder ordnen“ with custom fields", () => {
  beforeEach(() => setArrangeCount(null));

  /** A model that puts a note into the field whose title its first word is, else into „None of these“. */
  const byFirstWord: AiScript = (call) => {
    const { keys, letters } = assignmentOf(call);
    const titles = [...call.user.matchAll(/^([A-Z])\. (.*?)(?:: |$)/gmu)].map((found) => [found[1], found[2]] as const);
    const notes = (call.user.split("Sticky notes:\n")[1] ?? "").split("\n\n")[0]?.split("\n") ?? [];
    return JSON.stringify(
      Object.fromEntries(
        keys.map((key, n) => {
          const first = (notes[n] ?? "").replace(/^\d+\. /u, "").split(" ")[0];
          return [key, titles.find(([, title]) => title === first)?.[0] ?? letters.at(-1)];
        }),
      ),
    );
  };

  it("gives the AI the fields' titles and prompts as themes, a field without a prompt by its title, and counts a run", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: OWN });
    const anna = await join(wallId, "Anna", { adminToken });
    await write(anna.socket, "Kosten für Server");
    await write(anna.socket, "Kanäle über Newsletter");
    await write(anna.socket, "Wetter ist schön");
    const ai = scriptedAi(byFirstWord);
    const request = new Request(`https://example.com/api/walls/${wallId}/fields`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ language: "de" }),
    });
    const response = await worker.fetch(request, { ...env, AI: ai.binding } as Env);
    const body: unknown = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(200);
    const proposal = fieldsResponseSchema.parse(body);
    expect(ai.steps()).toEqual(["assign"]);
    const user = ai.calls[0]?.user ?? "";
    expect(user).toContain("A. Kosten: Was kostet es uns, einmalig und laufend?\nB. Kanäle\nC. Risiken: Was kann");
    expect(user).toContain("D. None of these: ");
    // no name of a person goes to the AI
    expect(user).not.toContain("Anna");
    expect(proposal.proposal.groups.map((group) => group.title)).toEqual(["Kosten", "Kanäle"]);
    expect(proposal.fieldIds).toEqual([anna.sync.groups[0]?.id, anna.sync.groups[1]?.id]);
    expect(await runsOf(wallId)).toBe(1);
  });
});

describe("the export of a wall with custom fields", () => {
  it("names „Eigene Felder“, and in an empty field its prompt as typed, in either language", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: OWN });
    const anna = await join(wallId, "Anna", { adminToken });
    const exportOf = async (lang: string) => {
      const response = await SELF.fetch(`https://example.com/api/walls/${wallId}/export?lang=${lang}`, {
        headers: { authorization: `Session ${anna.sessionKey}` },
      });
      expect(response.status).toBe(200);
      return response.text();
    };
    const de = await exportOf("de");
    expect(de).toContain("**Vorlage: Eigene Felder**");
    expect(de).toContain("## Kanäle\n\n_Leeres Feld._");
    expect(de).toContain("## Risiken\n\n_Leeres Feld. Hierher gehört: Was kann schiefgehen?_");
    const en = await exportOf("en");
    expect(en).toContain("**Template: Own fields**");
    expect(en).toContain("_Empty field. What belongs here: Was kann schiefgehen?_");
  });
});
