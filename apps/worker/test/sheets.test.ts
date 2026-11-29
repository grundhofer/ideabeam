// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

// „Brainwriting 6-3-5“ (PLAN.md 7.2, no. 37) against the real object in workerd, read from the frames themselves,
// text for text:
//  - entering the rounds splits the people present into groups and gives each a sheet of their own, in their own
//    frame; the round's clock runs and sets the one alarm;
//  - „Fertig für diese Runde“ stores the ideas on the sheet in front of the writer: the writer's frames carry them,
//    everybody else's (the moderation's included) the numbers alone; no frame ever names who wrote an idea;
//  - the sheets pass on by the moderation's „Nächste Runde“ and by the alarm: each person then reads the earlier rows
//    of the sheet in front of them, and nothing of the sheet they had; the last round waits for „Weiter“;
//  - somebody who comes late gets a blank sheet; somebody who leaves keeps their seat, and their sheet passes on;
//  - the next step shows every idea to everybody at once, tagged with its sheet and laid out a column a sheet; the
//    export lists the sheets; the hibernation in the middle of a round loses nothing;
//  - a wall of an older build that is given the method by the moderation gets the columns of the sheets.
// The rules themselves: packages/shared/test/sheets.test.ts.

import { evictAllDurableObjects, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { generateHexId, type Clock, type CreateWallResponse, type ServerEvent, type SheetView } from "@ideabeam/shared";
import { ask, join, postWall, resync, settle, stubOf, type Sync, type TestSocket } from "./helpers.js";

type SheetChanged = Extract<ServerEvent, { type: "sheet.changed" }>;
type SheetCount = Extract<ServerEvent, { type: "sheet.count" }>;
type StepChanged = Extract<ServerEvent, { type: "step.changed" }>;
type Revealed = Extract<ServerEvent, { type: "notes.revealed" }>;

const MIN = 60_000;

async function createWall(minutes?: number): Promise<CreateWallResponse> {
  const response = await postWall({
    question: "How do we get more people to the meetup?",
    agenda: { items: [{ methodId: "brainwriting", ...(minutes === undefined ? {} : { minutes }) }] },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as CreateWallResponse;
}

interface Person {
  name: string;
  socket: TestSocket;
  sync: Sync;
  you: string;
  sessionKey: string;
}

/** A brainwriting wall with Anna moderating and the others on it, in its writing rounds. */
async function inRounds(names = ["Anna", "Ben", "Cem", "Dora"], minutes?: number) {
  const { wallId, adminToken } = await createWall(minutes);
  const people: Person[] = [];
  for (const [n, name] of names.entries()) {
    people.push({ name, ...(await join(wallId, name, n === 0 ? { adminToken } : {})) });
  }
  const anna = people[0] as Person;
  expect(await ask(anna.socket, { type: "admin.step.go", from: 0, to: 1 })).toBe("ack");
  const views = new Map<string, SheetView>();
  for (const person of people) {
    const changed = (await person.socket.waitFor((e) => e.type === "step.changed" && e.step === 1)) as StepChanged;
    views.set(person.name, changed.sheet as SheetView);
  }
  return { wallId, adminToken, people, anna, views };
}

/** Writes a person's ideas of the round on the sheet in front of them; the ids. */
async function writeIdeas(person: Person, round: number, texts: string[]): Promise<string[]> {
  const ideas = texts.map((text) => ({ noteId: generateHexId(), text }));
  expect(await ask(person.socket, { type: "sheet.write", step: 1, round, ideas })).toBe("ack");
  return ideas.map((idea) => idea.noteId);
}

const textsIn = (frames: readonly string[]) => frames.join("\n");

/** What the wall has stored about its time: the flow's clock and round, and the one alarm. */
function stored(wallId: string) {
  return runInDurableObject(stubOf(wallId), async (_instance, state) => {
    const meta = (key: string) =>
      String(state.storage.sql.exec("SELECT value FROM meta WHERE key = ?", key).one().value);
    const flow = JSON.parse(meta("flow")) as { step: number; clock: Clock; sheets?: Array<{ round: number }> };
    return {
      step: flow.step,
      clock: flow.clock,
      round: flow.sheets?.[0]?.round ?? null,
      retentionAt: Number(meta("retentionAt")),
      alarm: await state.storage.getAlarm(),
      schema: meta("schemaVersion"),
    };
  });
}

/** Moves the stored clock back: as if this many milliseconds had passed. */
function timePasses(wallId: string, ms: number) {
  return runInDurableObject(stubOf(wallId), (_instance, state) => {
    const sql = state.storage.sql;
    const flow = JSON.parse(String(sql.exec("SELECT value FROM meta WHERE key = 'flow'").one().value)) as {
      clock: Clock;
    };
    if (flow.clock.endsAt !== null) flow.clock.endsAt -= ms;
    sql.exec("UPDATE meta SET value = ? WHERE key = 'flow'", JSON.stringify(flow));
  });
}

describe("the writing rounds", () => {
  it("entering them gives everybody a sheet of their own, blank, in their own frame; the round's clock sets the alarm", async () => {
    const { wallId, people, views } = await inRounds();
    const numbers = people.map((person) => views.get(person.name)?.sheet?.n);
    expect(new Set(numbers).size).toBe(4);
    for (const person of people) {
      expect(views.get(person.name)).toMatchObject({
        step: 1,
        round: 0,
        rounds: 4,
        written: 0,
        writers: 4,
        groups: 1,
        rest: false,
        sheet: { rows: [], mine: [] },
      });
    }
    const time = await stored(wallId);
    expect(time.clock.endsAt).not.toBeNull();
    expect(time.alarm).toBe(time.clock.endsAt);
    // a snapshot says the same
    const again = await resync(people[1]?.socket as TestSocket);
    expect(again.sheet).toEqual(views.get("Ben"));
    expect(again.notes).toEqual([]);
  });

  it("the moderation chooses the time of a round when it makes the wall", async () => {
    const { wallId } = await inRounds(["Anna", "Ben", "Cem"], 2);
    const time = await stored(wallId);
    expect((time.clock.endsAt ?? 0) - Date.now()).toBeLessThanOrEqual(2 * MIN);
    expect((time.clock.endsAt ?? 0) - Date.now()).toBeGreaterThan(MIN);
  });

  it("„Fertig für diese Runde“: the writer's frames carry the ideas, everybody else's the numbers alone, nobody a writer", async () => {
    const { people, anna } = await inRounds();
    const [, ben, cem] = people as [Person, Person, Person];
    const before = people.map((person) => person.socket.raw.length);
    await writeIdeas(ben, 0, ["Free pizza", "Talks by members", "A shared calendar"]);
    const own = (await ben.socket.waitFor((e) => e.type === "sheet.changed")) as SheetChanged;
    expect(own.sheet.sheet?.mine.map((idea) => idea.text)).toEqual([
      "Free pizza",
      "Talks by members",
      "A shared calendar",
    ]);
    expect(own.sheet.written).toBe(1);
    for (const person of [anna, cem]) {
      const count = (await person.socket.waitFor((e) => e.type === "sheet.count")) as SheetCount;
      expect(count).toMatchObject({ written: 1, writers: 4, round: 0, hidden: 3 });
    }
    await settle();
    for (const [n, person] of people.entries()) {
      const frames = textsIn(person.socket.raw.slice(before[n]));
      if (person !== ben) expect(frames).not.toContain("pizza");
      expect(frames).not.toContain(ben.you);
    }
    // sent again, nothing changes and nobody hears of it
    const frames = anna.socket.raw.length;
    const again = ben.socket.events.find((e) => e.type === "sheet.changed") as SheetChanged;
    expect(
      await ask(ben.socket, {
        type: "sheet.write",
        step: 1,
        round: 0,
        ideas: again.sheet.sheet?.mine.map((idea) => ({ noteId: idea.id, text: idea.text })),
      }),
    ).toBe("ack");
    await settle();
    expect(anna.socket.raw.length).toBe(frames);
    // four ideas, a round left behind and a person without a sheet are refused
    const four = ["a", "b", "c", "d"].map((text) => ({ noteId: generateHexId(), text }));
    expect(await ask(cem.socket, { type: "sheet.write", step: 1, round: 0, ideas: four })).toBe("INVALID");
    expect(await ask(cem.socket, { type: "sheet.write", step: 1, round: 1, ideas: [] })).toBe("STALE");
    expect(await ask(cem.socket, { type: "note.create", noteId: generateHexId(), text: "x", x: 0, y: 0 })).toBe(
      "PHASE",
    );
  });

  it("„Nächste Runde“: the sheets pass on, each person reads the earlier rows of the sheet in front of them and nothing of the one they had", async () => {
    const { people, anna, views } = await inRounds();
    for (const person of people) await writeIdeas(person, 0, [`first by ${person.name}`, `second by ${person.name}`]);
    expect(await ask(people[1]?.socket as TestSocket, { type: "admin.round.next", step: 1, round: 0 })).toBe(
      "NOT_ADMIN",
    );
    const before = people.map((person) => person.socket.raw.length);
    expect(await ask(anna.socket, { type: "admin.round.next", step: 1, round: 0 })).toBe("ack");
    // sent twice, once
    expect(await ask(anna.socket, { type: "admin.round.next", step: 1, round: 0 })).toBe("ack");
    const byNumber = new Map(people.map((person) => [views.get(person.name)?.sheet?.n, person.name]));
    for (const [n, person] of people.entries()) {
      const frame = (await person.socket.waitFor(
        (e) => e.type === "sheet.changed" && e.sheet.round === 1,
      )) as SheetChanged;
      expect(frame.sheet.round).toBe(1);
      expect(frame.clock?.endsAt).not.toBeNull();
      const sheet = frame.sheet.sheet;
      const previous = byNumber.get(sheet?.n);
      expect(previous).not.toBe(person.name);
      expect(sheet?.rows).toEqual([{ row: 1, ideas: [`first by ${previous}`, `second by ${previous}`] }]);
      const frames = textsIn(person.socket.raw.slice(before[n]));
      // their own ideas of round 1 and those of the two others are in none of their frames
      for (const other of people) {
        if (other.name !== previous) expect(frames).not.toContain(`first by ${other.name}`);
        expect(frames).not.toContain(other.you);
      }
    }
    const rounds = anna.socket.events.filter((e) => e.type === "sheet.changed" && e.sheet.round === 1);
    expect(rounds).toHaveLength(1);
  }, 20_000);

  it("the alarm moves the rounds on when their time is up; the last round waits for „Weiter“", async () => {
    const { wallId, people } = await inRounds(["Anna", "Ben", "Cem"]);
    const before = await stored(wallId);
    // too early: nothing
    expect(await runDurableObjectAlarm(stubOf(wallId))).toBe(true);
    await settle();
    expect((await stored(wallId)).round).toBe(0);
    for (const round of [1, 2]) {
      await timePasses(wallId, 6 * MIN);
      expect(await runDurableObjectAlarm(stubOf(wallId))).toBe(true);
      for (const person of people) {
        await person.socket.waitFor((e) => e.type === "sheet.changed" && e.sheet.round === round);
      }
      const now = await stored(wallId);
      expect(now.round).toBe(round);
      expect(now.alarm).toBe(round < 2 ? now.clock.endsAt : now.retentionAt);
    }
    // the last of three rounds: the time runs out and nothing moves (the alarm that rings is the wall's last day,
    // early, and arms itself again)
    await timePasses(wallId, 6 * MIN);
    expect(await runDurableObjectAlarm(stubOf(wallId))).toBe(true);
    await settle();
    expect((await stored(wallId)).round).toBe(2);
    expect((await stored(wallId)).step).toBe(1);
    expect(before.retentionAt).toBe((await stored(wallId)).retentionAt);
  }, 20_000);

  it("the moderation switches the moving on off: the time runs out and the round waits", async () => {
    const { wallId, anna } = await inRounds(["Anna", "Ben", "Cem"]);
    expect(await ask(anna.socket, { type: "admin.step.auto", step: 1, on: false })).toBe("ack");
    const time = await stored(wallId);
    expect(time.alarm).toBe(time.retentionAt);
    // pausing and five minutes more work as on every clock
    expect(await ask(anna.socket, { type: "admin.clock.pause", rev: time.clock.rev })).toBe("ack");
    expect(await ask(anna.socket, { type: "admin.clock.extend", rev: time.clock.rev + 1 })).toBe("ack");
  });

  it("somebody who comes late sits down with a blank sheet; the others hear the numbers", async () => {
    const { wallId, people } = await inRounds(["Anna", "Ben", "Cem"]);
    await writeIdeas(people[1] as Person, 0, ["An idea"]);
    const dora = await join(wallId, "Dora");
    expect(dora.sync.sheet).toMatchObject({ round: 0, rounds: 4, rest: false, sheet: { n: 4, rows: [], mine: [] } });
    for (const person of people) {
      const count = (await person.socket.waitFor((e) => e.type === "sheet.count" && e.writers === 4)) as SheetCount;
      expect(count).toMatchObject({ rounds: 4, written: 1 });
    }
    expect(await ask(dora.socket, { type: "sheet.write", step: 1, round: 0, ideas: [] })).toBe("ack");
    expect(
      await ask(dora.socket, {
        type: "sheet.write",
        step: 1,
        round: 0,
        ideas: [{ noteId: generateHexId(), text: "Late, but here" }],
      }),
    ).toBe("ack");
  });

  it("a latecomer who adds a round arms the alarm again: the round that was the last moves on by itself", async () => {
    // alone in the rounds: one round, the last, which waits for „Weiter“; the alarm is the wall's last day
    const { wallId, people } = await inRounds(["Anna"]);
    const alone = await stored(wallId);
    expect(alone.alarm).toBe(alone.retentionAt);
    const ben = await join(wallId, "Ben");
    expect(ben.sync.sheet).toMatchObject({ round: 0, rounds: 2 });
    const seated = await stored(wallId);
    expect(seated.alarm).toBe(seated.clock.endsAt);
    await timePasses(wallId, 6 * MIN);
    expect(await runDurableObjectAlarm(stubOf(wallId))).toBe(true);
    for (const socket of [people[0]?.socket as TestSocket, ben.socket]) {
      await socket.waitFor((e) => e.type === "sheet.changed" && e.sheet.round === 1);
    }
    expect((await stored(wallId)).round).toBe(1);
  });

  it("somebody who leaves keeps their seat: their sheet passes on blank, and they find their seat again", async () => {
    const { people, anna, wallId } = await inRounds(["Anna", "Ben", "Cem"]);
    const ben = people[1] as Person;
    const sessionKey = ben.sessionKey;
    ben.socket.ws.close();
    await settle();
    await writeIdeas(anna, 0, ["Anna's"]);
    expect(await ask(anna.socket, { type: "admin.round.next", step: 1, round: 0 })).toBe("ack");
    const back = await join(wallId, "Ben", { sessionKey });
    expect(back.sync.sheet).toMatchObject({ round: 1, writers: 3, rest: false });
    expect(back.sync.sheet?.sheet).not.toBeNull();
  });

  it("survives the object's hibernation in the middle of a round", async () => {
    const { wallId, people } = await inRounds(["Anna", "Ben", "Cem"]);
    await writeIdeas(people[1] as Person, 0, ["Kept"]);
    const view = ((await people[1]?.socket.waitFor((e) => e.type === "sheet.changed")) as SheetChanged).sheet;
    await evictAllDurableObjects();
    const again = await join(wallId, "Ben", { sessionKey: people[1]?.sessionKey as string });
    expect(again.sync.sheet).toEqual(view);
  });
});

describe("after the rounds", () => {
  it("the next step shows every idea to everybody at once, with its sheet, a column a sheet; the export lists the sheets", async () => {
    const { people, anna, wallId } = await inRounds(["Anna", "Ben", "Cem"]);
    for (const person of people) await writeIdeas(person, 0, [`r1 ${person.name}`]);
    expect(await ask(anna.socket, { type: "admin.round.next", step: 1, round: 0 })).toBe("ack");
    for (const person of people) await writeIdeas(person, 1, [`r2 ${person.name}`, `r2b ${person.name}`]);
    // during the rounds the export holds no idea, the writer's neither
    const response = await SELF.fetch(`https://example.com/api/walls/${wallId}/export?lang=en`, {
      headers: { authorization: `Session ${anna.sessionKey}` },
    });
    const during = await response.text();
    expect(during).not.toContain("r1 Anna");
    expect(during).toContain("9 notes are still hidden");

    expect(await ask(anna.socket, { type: "admin.step.go", from: 1, to: 2 })).toBe("ack");
    for (const person of people) {
      const revealed = (await person.socket.waitFor((e) => e.type === "notes.revealed")) as Revealed;
      expect(revealed.notes).toHaveLength(9);
      expect(revealed.notes.filter((note) => note.mine)).toHaveLength(3);
      expect(revealed.notes.every((note) => note.sheet !== undefined && note.step === 1)).toBe(true);
      // a column a sheet
      const columns = new Map<number, Set<number>>();
      for (const note of revealed.notes) {
        columns.set(note.sheet?.n ?? 0, (columns.get(note.sheet?.n ?? 0) ?? new Set()).add(note.x));
      }
      expect([...columns.values()].every((xs) => xs.size === 1)).toBe(true);
      expect(new Set([...columns.values()].map((xs) => [...xs][0])).size).toBe(3);
      const changed = (await person.socket.waitFor((e) => e.type === "step.changed" && e.step === 2)) as StepChanged;
      expect(changed.sheet).toBeUndefined();
    }
    const sync = await resync(anna.socket);
    expect(sync.sheet).toBeNull();
    expect(sync.notes).toHaveLength(9);
    const file = await (
      await SELF.fetch(`https://example.com/api/walls/${wallId}/export?lang=en`, {
        headers: { authorization: `Session ${anna.sessionKey}` },
      })
    ).text();
    expect(file).toContain("## Sheets");
    expect(file).toContain("### Sheet 1");
    expect(file).toContain("- Round 2");
    for (const person of people) expect(file).not.toContain(person.you);
  }, 20_000);
});

describe("back in the rounds after the ideas were shown", () => {
  it("nothing more is written or passed on, and nobody new sits down: the rounds are over", async () => {
    const { people, anna, wallId } = await inRounds(["Anna", "Ben", "Cem"]);
    await writeIdeas(people[1] as Person, 0, ["Shown"]);
    expect(await ask(anna.socket, { type: "admin.step.go", from: 1, to: 2 })).toBe("ack");
    expect(await ask(anna.socket, { type: "admin.step.go", from: 2, to: 1 })).toBe("ack");
    const ben = people[1] as Person;
    expect(
      await ask(ben.socket, {
        type: "sheet.write",
        step: 1,
        round: 0,
        ideas: [{ noteId: generateHexId(), text: "Too late" }],
      }),
    ).toBe("PHASE");
    expect(await ask(anna.socket, { type: "admin.round.next", step: 1, round: 0 })).toBe("PHASE");
    const before = await stored(wallId);
    expect(before.alarm).toBe(before.retentionAt);
    const dora = await join(wallId, "Dora");
    expect(dora.sync.sheet).toMatchObject({ writers: 3 });
    expect(dora.sync.sheet?.sheet).toBeNull();
  }, 20_000);
});

describe("a wall of an older build", () => {
  it("given the method by the moderation, gets the columns of the sheets and runs it", async () => {
    const response = await postWall({ question: "Old wall", agenda: { items: [{ methodId: "free" }] } });
    const { wallId, adminToken } = (await response.json()) as CreateWallResponse;
    // as a build of stage M5 made it: schema 5, without the two columns
    await runInDurableObject(stubOf(wallId), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("ALTER TABLE notes DROP COLUMN sheet");
      sql.exec("ALTER TABLE notes DROP COLUMN sheet_row");
      sql.exec("UPDATE meta SET value = '5' WHERE key = 'schemaVersion'");
    });
    const anna = await join(wallId, "Anna", { adminToken });
    const ben = await join(wallId, "Ben");
    const cem = await join(wallId, "Cem");
    expect(await ask(anna.socket, { type: "note.create", noteId: generateHexId(), text: "old", x: 0, y: 0 })).toBe(
      "ack",
    );
    expect(
      await ask(anna.socket, {
        type: "admin.agenda.set",
        items: [{ methodId: "free" }, { methodId: "brainwriting", minutes: 3 }],
      }),
    ).toBe("ack");
    expect((await stored(wallId)).schema).toBe("6");
    expect(await ask(anna.socket, { type: "admin.step.go", from: 0, to: 2 })).toBe("ack");
    const view = ((await ben.socket.waitFor((e) => e.type === "step.changed" && e.step === 2)) as StepChanged).sheet;
    expect(view).toMatchObject({ step: 2, round: 0, rounds: 3 });
    expect(
      await ask(ben.socket, {
        type: "sheet.write",
        step: 2,
        round: 0,
        ideas: [{ noteId: generateHexId(), text: "on an old wall" }],
      }),
    ).toBe("ack");
    void cem;
    expect((await resync(anna.socket)).notes.map((note) => note.text)).toEqual(["old"]);
  });
});
