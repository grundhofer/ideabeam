// „Brainwriting 6-3-5“ (PLAN.md 7.2, no. 37) end to end, each person in a browser of their own, against the Worker
// behind the build: the moderation makes the wall with three minutes a round, three people write in three rounds,
// one of them with the keyboard alone, the sheets pass on, every idea is revealed at once and stands under its sheet,
// the vote, and the export. What reaches each browser is read from its own WebSocket text, frame for frame: during the
// rounds no browser gets an idea of a sheet that is not in front of its person, the moderation's neither, and no frame
// names who wrote one. The frames on the server: apps/worker/test/sheets.test.ts; the rules:
// packages/shared/test/sheets.test.ts.
import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Download, type Page } from "@playwright/test";
import { know, makeWall, openMore, SHEET_QUESTION } from "./app";

test.use({ reducedMotion: "reduce", colorScheme: "light", viewport: { width: 1440, height: 900 } });

const WALL_SOCKET = /\/api\/walls\/[0-9a-f]{64}\/ws$/;

/** Every frame the wall's socket of a page received, as it came; the heartbeat left out. Before the page goes on. */
function received(page: Page) {
  const frames: string[] = [];
  page.on("websocket", (socket) => {
    if (!WALL_SOCKET.test(socket.url())) return;
    socket.on("framereceived", (frame) => {
      const text = String(frame.payload);
      if (text !== "pong") frames.push(text);
    });
  });
  return frames;
}

type Person = { name: string; page: Page; frames: string[] };

/** Another person in a browser of their own, joined at the door under a name; on a phone where `phone` says so. */
async function another(browser: Browser, address: string, name: string, phone = false): Promise<Person> {
  const context = await browser.newContext({
    reducedMotion: "reduce",
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const frames = received(page);
  await page.goto(address);
  await page.fill("#app-f-as", name);
  await page.locator('#app-form button[type="submit"]').click();
  await page.locator(".app-state__sentence").waitFor();
  return { name, page, frames };
}

/** The number of the sheet in front of a person, from its heading. */
async function sheetOf(page: Page): Promise<number> {
  const heading = await page.locator("#app-h-sheet").textContent();
  return Number(/Blatt (\d)/.exec(heading ?? "")?.[1] ?? 0);
}

/** Writes the ideas into the fields and presses „Fertig für diese Runde“; waits until the wall has them. */
async function write(page: Page, ideas: string[]) {
  for (const [at, idea] of ideas.entries()) await page.getByLabel(new RegExp(`^Idee ${at + 1}`)).fill(idea);
  await page.getByRole("button", { name: "Fertig für diese Runde" }).first().click();
  await expect(page.getByTestId("sheet-sent")).toContainText("Gesendet");
}

/** Presses Tab until the focus stands on an element whose label or text `name` matches. */
async function tabTo(page: Page, name: RegExp) {
  for (let presses = 0; presses < 80; presses++) {
    const now = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      if (active === null) return "";
      const label = active.id === "" ? null : document.querySelector(`label[for="${active.id}"]`);
      return active.getAttribute("aria-label") ?? label?.textContent ?? active.textContent?.trim() ?? "";
    });
    if (name.test(now)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`the focus never reached ${String(name)}`);
}

const texts = (frames: readonly string[]) => frames.join("\n");

test("three people write in three rounds, one with the keyboard alone on a phone; nobody gets a sheet not in front of them; all revealed at once, under their sheets; voted; saved", async ({
  page,
  browser,
}) => {
  test.slow();
  const annaFrames = received(page);
  const wall = await makeWall(page, SHEET_QUESTION, { agenda: { items: [{ methodId: "brainwriting", minutes: 3 }] } });
  await know(page, [{ id: wall.wallId, question: SHEET_QUESTION, as: "Anna", adminToken: wall.adminToken }]);
  await page.goto(`/w/${wall.wallId}`);
  await page.locator(".app-state__sentence").waitFor();
  const anna: Person = { name: "Anna", page, frames: annaFrames };
  const address = page.url();
  const ben = await another(browser, address, "Ben");
  const cem = await another(browser, address, "Cem", true);
  const people = [anna, ben, cem];

  // the moderation presents the question, then starts the rounds
  await expect(page.getByTestId("hint")).toContainText("Die Moderation stellt die Frage vor");
  await page.getByRole("button", { name: "Weiter: Schreibrunden", exact: true }).click();
  for (const person of people) await expect(person.page.locator("#app-h-sheet")).toHaveText(/^Blatt \d$/);
  await expect(page.locator(".app-state__clock")).toContainText("3 Minuten");
  const first = new Map<string, number>();
  for (const person of people) first.set(person.name, await sheetOf(person.page));
  expect(new Set(first.values()).size).toBe(3);

  // round 1: Anna and Ben with the mouse, Cem on a phone with the keyboard alone
  await write(anna.page, ["Anna eins", "Anna zwei"]);
  await write(ben.page, ["Ben eins"]);
  await tabTo(cem.page, /^Idee 1/);
  await cem.page.keyboard.type("Cem eins");
  await cem.page.keyboard.press("Tab");
  await cem.page.keyboard.type("Cem zwei");
  await cem.page.keyboard.press("Control+Enter");
  await expect(cem.page.getByTestId("sheet-sent")).toHaveText("Gesendet: 2 Ideen. Ändern geht, bis die Runde endet.");
  await expect(page.locator(".app-state__sentence")).toHaveText("Runde 1 von 3: 3 von 3 haben geschrieben.");
  // nobody got another person's idea, the moderation neither, and no frame named a writer
  for (const person of people) {
    for (const other of people) {
      if (other !== person) expect(texts(person.frames)).not.toContain(`${other.name} eins`);
    }
  }

  // round 2: the sheets pass on; each person reads the row of the person before, and nothing of their own sheet
  await page.getByRole("button", { name: "Nächste Runde", exact: true }).click();
  for (const person of people) await expect(person.page.getByText("Runde 2 von 3", { exact: true })).toBeVisible();
  // said politely by the live region of the wall, which a screen reader reads out
  await expect(
    cem.page.getByText(/^Runde 2 von 3\. Ein neues Blatt liegt vor dir: Blatt \d, 1 Reihe darauf\.$/),
  ).toHaveAttribute("role", "status");
  const byNumber = new Map([...first.entries()].map(([name, n]) => [n, name]));
  for (const person of people) {
    const n = await sheetOf(person.page);
    const before = byNumber.get(n) as string;
    expect(before).not.toBe(person.name);
    await expect(person.page.locator(".app-sheet__idea").first()).toHaveText(`${before} eins`);
  }
  for (const person of people) await write(person.page, [`${person.name} drei`]);

  // round 3, the last: the moderation's next step reveals every sheet, and asks first
  await page.getByRole("button", { name: "Nächste Runde", exact: true }).click();
  for (const person of people) await expect(person.page.getByText("Runde 3 von 3", { exact: true })).toBeVisible();
  for (const person of people) await write(person.page, [`${person.name} vier`]);
  for (const person of people) {
    for (const other of people) {
      if (other === person) continue;
      // nothing of a sheet in front of anybody else: the sheet one had before is not sent again either
      const seen = texts(person.frames);
      expect(seen).not.toContain(`${other.name} vier`);
    }
  }
  await page.getByRole("button", { name: "Weiter: Alle Blätter aufdecken", exact: true }).click();
  await page.locator("#app-dlg-reveal").getByRole("button", { name: "Aufdecken", exact: true }).click();
  // every idea, at once, for everybody: 2+1+2 in round 1, three more in each of rounds 2 and 3
  // (on the phone the wall opens as its list)
  for (const person of people) {
    await expect(person.page.locator(person === cem ? ".app-list__row" : ".app-note[data-note]")).toHaveCount(11);
  }
  // in the list, under the heading of its sheet
  await ben.page.getByRole("radio", { name: "Liste", exact: true }).check();
  for (const n of [1, 2, 3]) {
    await expect(ben.page.getByRole("heading", { name: new RegExp(`^Blatt ${n} \\d+$`) })).toBeVisible();
  }
  // no frame ever named who wrote a note
  for (const person of people) expect(texts(person.frames)).not.toContain('"authorId"');

  // group, vote, result: as in „Still sammeln“
  await page.getByRole("button", { name: "Weiter: Bündeln", exact: true }).click();
  await page.getByRole("button", { name: "Weiter: Wählen", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Deine Stimme/ })).toBeVisible();
  await page.getByRole("button", { name: "Einen Punkt mehr: Anna eins" }).click();
  await page.getByRole("button", { name: "Abgeben", exact: true }).click();
  await page.getByRole("button", { name: "Auszählen", exact: true }).click();
  await expect(page.getByRole("region", { name: "Ergebnis der Wahl" })).toBeVisible();

  // the export: the sheets with their rows in order, without names, then the result of the vote. The page stands at
  // its top first: a scroll that arrives after the menu opened closes it again (as in agenda-teams.spec.ts)
  await page.evaluate(() => window.scrollTo(0, 0));
  const { row } = await openMore(page);
  const [download] = await Promise.all([page.waitForEvent("download"), row("Als Markdown sichern").click()]);
  const file = await readFile(await (download as Download).path(), "utf8");
  expect(file).toContain("## Blätter");
  const annaSheet = first.get("Anna") as number;
  expect(file).toContain(`### Blatt ${annaSheet}\n\n- Runde 1\n  - Anna eins\n  - Anna zwei\n- Runde 2\n`);
  expect(file.indexOf("## Blätter")).toBeLessThan(file.indexOf("## Ergebnis der Wahl"));
  for (const name of ["Anna", "Ben", "Cem"]) expect(file).not.toContain(`Wer: ${name}`);
});

test("an idea typed and left with the keyboard is on the sheet without „Fertig“: a reload finds it", async ({
  page,
}) => {
  const wall = await makeWall(page, SHEET_QUESTION, { agenda: { items: [{ methodId: "brainwriting", minutes: 3 }] } });
  await know(page, [{ id: wall.wallId, question: SHEET_QUESTION, as: "Anna", adminToken: wall.adminToken }]);
  await page.goto(`/w/${wall.wallId}`);
  await page.locator(".app-state__sentence").waitFor();
  await page.getByRole("button", { name: "Weiter: Schreibrunden", exact: true }).click();
  await expect(page.locator("#app-h-sheet")).toHaveText(/^Blatt \d$/);
  await expect(page.getByTestId("sheet-sent")).toHaveText(
    "Noch nicht gesendet. Kurz bevor die Zeit um ist, sendet die App, was in den Feldern steht.",
  );
  await tabTo(page, /^Idee 1/);
  await page.keyboard.type("Nur getippt");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("sheet-sent")).toHaveText("Gesendet: 1 Idee. Ändern geht, bis die Runde endet.");
  await page.reload();
  await expect(page.getByLabel(/^Idee 1/)).toHaveValue("Nur getippt");
});

test("seven people make two groups, a four and a three; a latecomer joins the three in round 2; a sheet that comes back rests its earlier writer; every idea revealed under its sheet", async ({
  page,
  browser,
}) => {
  // eight browsers through four rounds: three times the time of a test
  test.setTimeout(240_000);
  const annaFrames = received(page);
  // ten minutes a round, so no round moves on by itself while the test runs
  const wall = await makeWall(page, SHEET_QUESTION, { agenda: { items: [{ methodId: "brainwriting", minutes: 10 }] } });
  await know(page, [{ id: wall.wallId, question: SHEET_QUESTION, as: "Anna", adminToken: wall.adminToken }]);
  await page.goto(`/w/${wall.wallId}`);
  await page.locator(".app-state__sentence").waitFor();
  const anna: Person = { name: "Anna", page, frames: annaFrames };
  const address = page.url();
  const people: Person[] = [anna];
  for (const name of ["Ben", "Cem", "Dora", "Emil", "Finn", "Gina"]) people.push(await another(browser, address, name));
  const names = [...people.map((person) => person.name), "Hugo"];

  // what stands on every sheet, row by row (the round, from 1), and who wrote on it: the test's own model of the rules
  const rows = new Map<number, Array<{ row: number; ideas: string[] }>>();
  const writers = new Map<number, Set<string>>();
  // every idea written, and the texts each person was shown or wrote: nothing else may reach their browser
  const all: string[] = [];
  const seen = new Map<string, Set<string>>(names.map((name) => [name, new Set<string>()]));
  // the sheet in front of every person, round by round (null: resting)
  const held: Array<Map<string, number | null>> = [];

  /** Reads the sheet in front of every writer in `round` (from 1) and holds it against the model. */
  async function readSheets(round: number, who: Person[], rounds = 4) {
    const now = new Map<string, number | null>();
    for (const person of who) {
      await expect(person.page.locator(".app-sheet__round")).toHaveText(`Runde ${round} von ${rounds}`);
      const n = await sheetOf(person.page);
      expect(n, `${person.name} has a sheet in round ${round}`).toBeGreaterThan(0);
      now.set(person.name, n);
      const before = rows.get(n) ?? [];
      // the earlier rows of the sheet, in order, and nothing else; the rows of whoever had it, never one's own
      expect(writers.get(n)?.has(person.name) ?? false).toBe(false);
      await expect(person.page.locator(".app-sheet__rowhead")).toHaveText(before.map(({ row }) => `Runde ${row}`));
      const ideas = before.flatMap((one) => one.ideas);
      if (ideas.length === 0)
        await expect(person.page.getByText("Das Blatt ist noch leer", { exact: false })).toBeVisible();
      await expect(person.page.locator(".app-sheet__idea")).toHaveText(ideas);
      for (const idea of ideas) seen.get(person.name)?.add(idea);
      // without names: no name of anybody stands on the sheet
      const sheetText = (await person.page.locator("section.app-sheet").textContent()) ?? "";
      for (const name of names) expect(sheetText).not.toContain(name);
    }
    held.push(now);
    return now;
  }

  /** Every writer writes one idea on the sheet in front of them in `round`; the model learns it. */
  async function writeAll(round: number, now: Map<string, number | null>, who: Person[]) {
    for (const person of who) {
      const n = now.get(person.name);
      if (n === null || n === undefined) continue;
      const idea = `Einfall ${round}.${names.indexOf(person.name) + 1}`;
      await write(person.page, [idea]);
      rows.set(n, [...(rows.get(n) ?? []), { row: round, ideas: [idea] }]);
      writers.set(n, new Set([...(writers.get(n) ?? []), person.name]));
      all.push(idea);
      seen.get(person.name)?.add(idea);
    }
  }

  /** No browser got an idea it was not shown or did not write itself. */
  function noLeak(who: Person[]) {
    for (const person of who) {
      const got = texts(person.frames);
      const mine = seen.get(person.name) as Set<string>;
      for (const idea of all) if (!mine.has(idea)) expect(got, `${person.name} got „${idea}“`).not.toContain(idea);
    }
  }

  // 1. seven present when the rounds begin: two groups, a four (sheets 1 to 4) and a three (sheets 5 to 7)
  await page.getByRole("button", { name: "Weiter: Schreibrunden", exact: true }).click();
  await expect(page.locator(".app-state__sentence")).toHaveText("Runde 1 von 4: 0 von 7 haben geschrieben.");
  const one = await readSheets(1, people);
  const firstSheets = [...one.values()] as number[];
  expect(new Set(firstSheets).size).toBe(7);
  expect(firstSheets.filter((n) => n <= 4)).toHaveLength(4);
  expect(firstSheets.filter((n) => n >= 5 && n <= 7)).toHaveLength(3);
  const small = people.filter((person) => (one.get(person.name) as number) >= 5);
  const groupOf = (n: number) => (n <= 4 ? 0 : 1);
  await writeAll(1, one, people);
  await expect(page.locator(".app-state__sentence")).toHaveText("Runde 1 von 4: 7 von 7 haben geschrieben.");
  noLeak(people);

  // 2. the sheets pass on within their group: each person reads the row of the person before them in it
  await page.getByRole("button", { name: "Nächste Runde", exact: true }).click();
  const two = await readSheets(2, people);
  for (const person of people) {
    const n = two.get(person.name) as number;
    expect(groupOf(n), `${person.name} stays in their group`).toBe(groupOf(one.get(person.name) as number));
    expect(n).not.toBe(one.get(person.name));
  }

  // 3. a latecomer in round 2: seated at the end of the smaller group, a blank sheet of their own (8), writes at once;
  // the three becomes a four, as large as the largest, so the wall keeps its four rounds
  const hugo = await another(browser, address, "Hugo");
  await expect(hugo.page.locator("#app-h-sheet")).toHaveText("Blatt 8");
  await expect(hugo.page.locator(".app-sheet__round")).toHaveText("Runde 2 von 4");
  await expect(hugo.page.getByText("Das Blatt ist noch leer: Du schreibst die erste Reihe.")).toBeVisible();
  await expect(page.locator(".app-state__sentence")).toHaveText("Runde 2 von 4: 0 von 8 haben geschrieben.");
  two.set("Hugo", 8);
  const everybody = [...people, hugo];
  await writeAll(2, two, everybody);
  await expect(page.locator(".app-state__sentence")).toHaveText("Runde 2 von 4: 8 von 8 haben geschrieben.");
  noLeak(everybody);

  // round 3: Hugo's sheet goes on to the first seat of the smaller group, and he gets the sheet of its last seat
  await page.getByRole("button", { name: "Nächste Runde", exact: true }).click();
  const three = await readSheets(3, everybody);
  const firstSeat = everybody.find((person) => three.get(person.name) === 8) as Person;
  expect(small.map((person) => person.name)).toContain(firstSeat.name);
  expect(groupOf(three.get("Hugo") as number)).toBe(1);
  await writeAll(3, three, everybody);
  await expect(page.locator(".app-state__sentence")).toHaveText("Runde 3 von 4: 8 von 8 haben geschrieben.");
  noLeak(everybody);

  // 4. round 4, the last: in the smaller group the sheet of its last seat comes back to the person who started it
  // (the sheet the first seat had in round 2), so that person rests; everybody else writes on a sheet new to them
  const lastSheet = two.get(firstSeat.name) as number;
  const rester = people.find((person) => one.get(person.name) === lastSheet) as Person;
  expect(small).toContain(rester);
  await page.getByRole("button", { name: "Nächste Runde", exact: true }).click();
  await expect(rester.page.locator("#app-h-sheet")).toHaveText("Diese Runde ruhst du");
  await expect(rester.page.locator(".app-sheet__round")).toHaveText("Runde 4 von 4");
  await expect(
    rester.page.getByText(
      "Das Blatt vor dir hast du schon beschrieben. Es ist die letzte Runde: Danach deckt die Moderation alle Blätter auf.",
    ),
  ).toBeVisible();
  await expect(rester.page.getByLabel(/^Idee 1/)).toHaveCount(0);
  await expect(rester.page.getByRole("button", { name: "Fertig für diese Runde" })).toHaveCount(0);
  // the guide sentence says so too; the moderation's says what „Weiter“ does
  await expect(rester.page.locator(".app-state__note").first()).toHaveText(
    rester === anna
      ? "Du moderierst: Das ist die letzte Runde. Wenn alle geschrieben haben, deckt „Weiter“ alle Blätter für alle auf."
      : "Diese Runde ruhst du: Das Blatt vor dir hast du schon beschrieben. Es ist die letzte Runde; danach deckt die Moderation alle Blätter für alle auf.",
  );
  const active = everybody.filter((person) => person !== rester);
  const four = await readSheets(4, active);
  // the seven sheets written on are all but the one in front of the resting person
  expect(new Set(four.values()).size).toBe(7);
  expect([...four.values()]).not.toContain(lastSheet);
  four.set(rester.name, null);
  await expect(page.locator(".app-state__sentence")).toHaveText("Runde 4 von 4: 0 von 7 haben geschrieben.");
  await writeAll(4, four, active);
  await expect(page.locator(".app-state__sentence")).toHaveText("Runde 4 von 4: 7 von 7 haben geschrieben.");
  noLeak(everybody);
  // the last round has no „Nächste Runde“: it waits for „Weiter“
  await expect(page.getByRole("button", { name: "Nächste Runde", exact: true })).toHaveCount(0);

  // 5. the moderation reveals: every idea for everybody, in the list under the heading of its sheet
  await page.getByRole("button", { name: "Weiter: Alle Blätter aufdecken", exact: true }).click();
  await page.locator("#app-dlg-reveal").getByRole("button", { name: "Aufdecken", exact: true }).click();
  expect(all).toHaveLength(7 + 8 + 8 + 7);
  for (const person of everybody) {
    await expect(person.page.locator(".app-note[data-note]")).toHaveCount(all.length);
    await person.page.getByRole("radio", { name: "Liste", exact: true }).check();
    for (const [n, sheetRows] of rows) {
      const ideas = sheetRows.flatMap((one) => one.ideas);
      const section = person.page.locator(`section[aria-labelledby="app-list-sheet-${n}"]`);
      await expect(section.getByRole("heading", { name: `Blatt ${n} ${ideas.length}`, exact: true })).toBeVisible();
      await expect(section.locator(".app-list__row[data-note]")).toHaveCount(ideas.length);
      for (const idea of ideas) await expect(section.getByText(idea, { exact: true })).toBeVisible();
    }
  }
  // no frame ever named who wrote a note
  for (const person of everybody) expect(texts(person.frames)).not.toContain('"authorId"');
});
