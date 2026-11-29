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
