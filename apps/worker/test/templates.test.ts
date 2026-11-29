// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// Templates with gap hints (PLAN.md 7.2, no. 36) against the real object in workerd: a wall made with a template
// (its fields as locked groups, the template in every `sync`), the rows that costs, the moderation's change of the
// template (`admin.template.set`: told to everybody, the old empty fields taken away only where nothing is hidden),
// „In Felder ordnen“ (the route `/fields` with an AI that is the test's: no call for themes, the fields and their
// prompts in the prompt, the wall's runs counted; `admin.fields.apply` and its undo over the socket), and the export.
// The rules themselves: packages/shared/test/template.test.ts.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  fieldsResponseSchema,
  generateHexId,
  PROTOCOL_VERSION,
  type CreateWallResponse,
  type FieldsResponse,
  type ServerEvent,
} from "@ideabeam/shared";
import worker from "../src/index.js";
import { newWall } from "../src/wall-stub.js";
import { assignmentOf, runsOf, scriptedAi, setArrangeCount, type AiScript } from "./arrange-helpers.js";
import { answer, ask, join, postWall, resync, settle, stubOf, type Sync, type TestSocket } from "./helpers.js";

type TemplateChanged = Extract<ServerEvent, { type: "template.changed" }>;
type Applied = Extract<ServerEvent, { type: "arrange.applied" }>;

async function createWall(body: Record<string, unknown>): Promise<CreateWallResponse> {
  const response = await postWall({ question: "Unsere Idee", ...body });
  expect(response.status).toBe(200);
  return (await response.json()) as CreateWallResponse;
}

const FREE = { agenda: { items: [{ methodId: "free" }] } };

async function exportOf(wallId: string, sessionKey: string, lang = "de"): Promise<string> {
  const response = await SELF.fetch(`https://example.com/api/walls/${wallId}/export?lang=${lang}`, {
    headers: { authorization: `Session ${sessionKey}` },
  });
  expect(response.status).toBe(200);
  return response.text();
}

/** `POST /api/walls/:id/fields`, through the Worker's own `fetch`, with an AI that is the test's. */
function fieldsRoute(wallId: string, adminToken: string, ai: { binding: unknown }, body: unknown = { language: "de" }) {
  const request = new Request(`https://example.com/api/walls/${wallId}/fields`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(body),
  });
  return Promise.resolve(worker.fetch(request, { ...env, AI: ai.binding } as Env));
}

async function fieldsOf(response: Response): Promise<FieldsResponse> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return fieldsResponseSchema.parse(body);
}

async function write(socket: TestSocket, text: string, x = 3000, y = 3000): Promise<string> {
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

describe("a wall made with a template", () => {
  it("begins with one locked group per field, titled in the language asked for, and says its template in every sync", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: { id: "geschaeftsidee", language: "en" } });
    const { sync } = await join(wallId, "Anna", { adminToken });
    expect(sync.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(sync.groups.map((group) => group.title)).toEqual([
      "Customers",
      "Problem",
      "Solution",
      "Benefit",
      "Channels",
      "Costs",
      "Revenue",
    ]);
    expect(sync.groups.every((group) => group.locked && group.titleSource === "person")).toBe(true);
    expect(sync.template?.id).toBe("geschaeftsidee");
    expect(sync.template?.fields.map((field) => field.groupId)).toEqual(sync.groups.map((group) => group.id));
  });

  it("is a wall of a method too, but not of one with fields of its own, nor with a template the catalogue lacks", async () => {
    const { wallId } = await createWall({ template: { id: "retro", language: "de" } });
    const { sync } = await join(wallId, "Ben");
    expect(sync.agenda.items[0]?.methodId).toBe("still-sammeln");
    expect(sync.groups.map((group) => group.title)).toEqual(["Gut", "Schlecht", "Idee", "Danke"]);
    const own = await postWall({
      question: "Q",
      agenda: { items: [{ methodId: "annahmen" }] },
      template: { id: "retro", language: "de" },
    });
    expect(own.status).toBe(400);
    expect((await postWall({ question: "Q", template: { id: "lean-canvas", language: "de" } })).status).toBe(400);
  });

  it("costs one row for the template and one for each field when it is made, nothing more later", async () => {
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
          ...(template ? { template: { id: "ziel" as const, language: "de" as const } } : {}),
        });
      });
      return written;
    };
    expect((await counted(true)) - (await counted(false))).toBe(1 + 4);
  });
});

describe("the moderation's change of the template", () => {
  it("is told to everybody with the fields it made and the old empty ones it took away; a renamed field and one with notes stay", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: { id: "ziel", language: "de" } });
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    const [goal, obstacles, resources] = anna.sync.groups;
    const kept = await write(ben.socket, "Zu wenig Zeit");
    expect(
      await ask(ben.socket, {
        type: "notes.move",
        moves: [{ noteId: kept, x: (obstacles?.x ?? 0) + 16, y: (obstacles?.y ?? 0) + 56, groupId: obstacles?.id }],
      }),
    ).toBe("ack");
    expect(await ask(anna.socket, { type: "group.update", groupId: resources?.id, title: "Was wir haben" })).toBe(
      "ack",
    );
    expect(await ask(ben.socket, { type: "admin.template.set", template: { id: "retro", language: "de" } })).toBe(
      "NOT_ADMIN",
    );

    const rows = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.template.set", template: { id: "retro", language: "de" } })).toBe(
        "ack",
      );
    });
    const told = (await ben.socket.waitFor((event) => event.type === "template.changed")) as TemplateChanged;
    expect(told.template?.id).toBe("retro");
    expect(told.groups.map((group) => group.title)).toEqual(["Gut", "Schlecht", "Idee", "Danke"]);
    // „Ziel“ and „Nächste Schritte“ were empty and untouched; „Hindernisse“ holds a note, „Ressourcen“ was renamed
    expect(told.removed.sort()).toEqual([goal?.id, anna.sync.groups[3]?.id].sort());
    // the new fields lie below everything that stays
    const bottom = Math.max(...[obstacles, resources].map((group) => (group?.y ?? 0) + (group?.h ?? 0)));
    expect(told.groups.every((group) => group.y > bottom)).toBe(true);
    // rows: the template's row, four fields, two that went
    expect(rows).toBe(1 + 4 + 2);
    const again = await resync(anna.socket);
    expect(again.seq).toBe(told.seq);
    expect(again.template).toEqual(told.template);
    expect(again.groups.map((group) => group.title)).toEqual([
      "Hindernisse",
      "Was wir haben",
      "Gut",
      "Schlecht",
      "Idee",
      "Danke",
    ]);
    // the same template again changes nothing
    expect(
      await answer(anna.socket, { type: "admin.template.set", template: { id: "retro", language: "de" } }),
    ).toEqual(expect.objectContaining({ type: "ack", seq: told.seq }));
    // none: the template goes, and its empty fields with it
    expect(await ask(anna.socket, { type: "admin.template.set", template: null })).toBe("ack");
    const none = await resync(anna.socket);
    expect(none.template).toBeNull();
    expect(none.groups.map((group) => group.title)).toEqual(["Hindernisse", "Was wir haben"]);
  });

  it("makes only the deleted field anew for the same template, in its own language; the fields that stand stay", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: { id: "ziel", language: "de" } });
    const anna = await join(wallId, "Anna", { adminToken });
    const [goal, obstacles] = anna.sync.groups;
    const kept = await write(anna.socket, "Mehr Kundschaft");
    expect(
      await ask(anna.socket, {
        type: "notes.move",
        moves: [{ noteId: kept, x: (goal?.x ?? 0) + 16, y: (goal?.y ?? 0) + 56, groupId: goal?.id }],
      }),
    ).toBe("ack");
    expect(await ask(anna.socket, { type: "group.delete", groupId: obstacles?.id })).toBe("ack");
    // the moderation's browser speaks English now: the template stays German
    const rows = await rowsWritten(wallId, async () => {
      expect(await ask(anna.socket, { type: "admin.template.set", template: { id: "ziel", language: "en" } })).toBe(
        "ack",
      );
    });
    const told = (await anna.socket.waitFor((event) => event.type === "template.changed")) as TemplateChanged;
    expect(told.removed).toEqual([]);
    expect(told.groups.map((group) => group.title)).toEqual(["Hindernisse"]);
    expect(told.template?.language).toBe("de");
    expect(told.template?.fields.map((field) => field.groupId)).toEqual([
      goal?.id,
      told.groups[0]?.id,
      anna.sync.groups[2]?.id,
      anna.sync.groups[3]?.id,
    ]);
    // rows: the template's row and the one field made
    expect(rows).toBe(1 + 1);
    const again = await resync(anna.socket);
    expect(again.groups).toHaveLength(4);
    expect(again.template).toEqual(told.template);
  });

  it("takes no old field away while the notes are hidden: which stays would tell who wrote where", async () => {
    const { wallId, adminToken } = await createWall({ template: { id: "retro", language: "de" } });
    const anna = await join(wallId, "Anna", { adminToken });
    expect(await ask(anna.socket, { type: "admin.template.set", template: { id: "ziel", language: "de" } })).toBe(
      "ack",
    );
    const told = (await anna.socket.waitFor((event) => event.type === "template.changed")) as TemplateChanged;
    expect(told.removed).toEqual([]);
    expect((await resync(anna.socket)).groups).toHaveLength(8);
  });

  it("refuses a template for a method with fields of its own", async () => {
    const { wallId, adminToken } = await createWall({ agenda: { items: [{ methodId: "annahmen" }] } });
    const anna = await join(wallId, "Anna", { adminToken });
    expect(await ask(anna.socket, { type: "admin.template.set", template: { id: "retro", language: "de" } })).toBe(
      "INVALID",
    );
  });
});

describe("„In Felder ordnen“", () => {
  beforeEach(() => setArrangeCount(null));

  /** A model that puts a note into the field whose title its first word is, else into „None of these“. */
  const byFirstWord: AiScript = (call) => {
    const { keys, letters } = assignmentOf(call);
    const titles = [...call.user.matchAll(/^([A-Z])\. (.*?): /gmu)].map((found) => [found[1], found[2]] as const);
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

  it("asks no themes: one call with the fields, their prompts and „None of these“; the proposal names the fields; it counts as a run", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: { id: "geschaeftsidee", language: "de" } });
    const anna = await join(wallId, "Anna", { adminToken });
    await write(anna.socket, "Kosten für Server");
    await write(anna.socket, "Kanäle über Newsletter");
    await write(anna.socket, "Wetter ist schön");
    const ai = scriptedAi(byFirstWord);
    const proposal = await fieldsOf(await fieldsRoute(wallId, adminToken, ai));
    expect(ai.steps()).toEqual(["assign"]);
    expect(ai.calls[0]?.user).toContain("F. Kosten: Was kostet es uns, einmalig und laufend?");
    expect(ai.calls[0]?.user).toContain("H. None of these: ");
    expect(proposal.proposal.groups.map((group) => group.title)).toEqual(["Kanäle", "Kosten"]);
    const byTitle = new Map(anna.sync.groups.map((group) => [group.title, group.id]));
    expect(proposal.fieldIds).toEqual([byTitle.get("Kanäle"), byTitle.get("Kosten")]);
    expect(proposal.proposal.loose).toHaveLength(1);
    expect(await runsOf(wallId)).toBe(1);
  });

  it("refuses a wall without a template, the notes still hidden, and a token that is not the wall's", async () => {
    const plain = await createWall(FREE);
    const ai = scriptedAi(byFirstWord);
    const none = await fieldsRoute(plain.wallId, plain.adminToken, ai);
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({ error: "NO_FIELDS" });
    const hidden = await createWall({ template: { id: "retro", language: "de" } });
    expect((await fieldsRoute(hidden.wallId, hidden.adminToken, ai)).status).toBe(409);
    expect((await fieldsRoute(hidden.wallId, "d".repeat(32), ai)).status).toBe(401);
    expect(ai.calls).toHaveLength(0);
  });

  it("is applied over the socket as an arrangement without new groups, seen by everybody, and taken back exactly", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: { id: "retro", language: "de" } });
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    const good = anna.sync.groups[0];
    const one = await write(ben.socket, "Gut: das Team");
    const opId = generateHexId();
    const command = {
      type: "admin.fields.apply",
      opId,
      source: "service",
      moves: [{ noteId: one, x: (good?.x ?? 0) + 16, y: (good?.y ?? 0) + 56, groupId: good?.id }],
      frames: [{ groupId: good?.id, w: good?.w ?? 832, h: (good?.h ?? 720) + 100 }],
    };
    expect(await ask(ben.socket, { ...command, opId: generateHexId() })).toBe("NOT_ADMIN");
    const rows = await rowsWritten(wallId, async () => {
      anna.socket.send(command);
      await anna.socket.waitFor((event) => event.type === "ack" && event.opId === opId);
    });
    // the grown frame, the layout row, and what the wall remembers of the run
    expect(rows).toBe(3);
    const applied = (await ben.socket.waitFor((event) => event.type === "arrange.applied")) as Applied;
    expect(applied.groups).toEqual([{ ...good, h: (good?.h ?? 0) + 100 }]);
    expect(applied.moves).toEqual(command.moves);
    expect((await resync(ben.socket)).arrangeRun).toBe(opId);
    expect(await ask(anna.socket, { type: "admin.arrange.undo", runId: opId })).toBe("ack");
    const back = await resync(ben.socket);
    expect(back.notes.find((note) => note.id === one)).toMatchObject({ x: 3000, y: 3000, groupId: null });
    expect(back.groups[0]).toEqual(good);
    expect(back.arrangeRun).toBeNull();
  });

  it("refuses a group that is no field and a note in a person's group", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: { id: "retro", language: "de" } });
    const anna = await join(wallId, "Anna", { adminToken });
    const mine = generateHexId();
    expect(
      await ask(anna.socket, { type: "group.create", groupId: mine, title: "Meine", x: 0, y: 3000, w: 400, h: 400 }),
    ).toBe("ack");
    const note = await write(anna.socket, "Zettel");
    const base = { type: "admin.fields.apply", source: "service", frames: [] };
    expect(await ask(anna.socket, { ...base, moves: [{ noteId: note, x: 0, y: 0, groupId: mine }] })).toBe("INVALID");
    expect(
      await ask(anna.socket, {
        type: "notes.move",
        moves: [{ noteId: note, x: 16, y: 3056, groupId: mine }],
      }),
    ).toBe("ack");
    const field = anna.sync.groups[0]?.id;
    expect(await ask(anna.socket, { ...base, moves: [{ noteId: note, x: 0, y: 0, groupId: field }] })).toBe("CONFLICT");
    await settle();
  });
});

describe("the export of a wall with a template", () => {
  it("names the template and the empty fields, and in an empty field what belongs there", async () => {
    const { wallId, adminToken } = await createWall({ ...FREE, template: { id: "retro", language: "de" } });
    const anna = await join(wallId, "Anna", { adminToken });
    const good = anna.sync.groups[0] as Sync["groups"][number];
    const one = await write(anna.socket, "Das Team");
    expect(
      await ask(anna.socket, {
        type: "notes.move",
        moves: [{ noteId: one, x: good.x + 16, y: good.y + 56, groupId: good.id }],
      }),
    ).toBe("ack");
    const text = await exportOf(wallId, anna.sessionKey);
    expect(text).toContain("**Vorlage: Rückblick: Gut, Schlecht, Idee, Danke**");
    expect(text).toContain("_3 von 4 Feldern leer: Schlecht, Idee, Danke. Weniger als 2 Zettel in: Gut._");
    expect(text).toContain("## Gut\n\n- Das Team");
    expect(text).toContain("## Danke\n\n_Leeres Feld. Hierher gehört: Wem möchtest du wofür danken?_");
  });
});
