// „Doppelte Zettel erkennen“ (PLAN.md 7.2, no. 41) end to end, each person in a browser of their own, against the
// Worker behind the build (its stand-in AI takes notes that begin with the same word as the same, and proposes
// „Zusammen: “ before the first one's text): „Doppelte suchen“, the preview for the moderation alone, a set left out and
// a text taken from a note, „Zusammenlegen“ seen by everybody at once, „Rückgängig“; the same by keyboard alone; with
// the moderation's own key, whose provider the test answers; nothing offered while notes are hidden; and the prompt in
// no file the app loads at its start. The rules: packages/shared/test/merge.test.ts; the frames:
// apps/worker/test/duplicates.test.ts.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { fakeAsk, type ModelRequest } from "@ideabeam/arrange";
import { enter, join, know, lookAt, makeWall, note, openMore, takeOwnKey } from "./app";

test.use({ reducedMotion: "reduce", colorScheme: "light", viewport: { width: 1440, height: 1000 } });

const QUESTION = "Was bremst uns im Alltag?";
const MISTRAL = "https://api.eu.mistral.ai/v1/chat/completions";
const NOTES = ["Pausen fehlen", "Meetings sind zu lang", "Pausen bitte länger", "Kaffee ist alle", "Meetings kürzen"];

const sentence = (page: Page) => page.locator(".app-state__sentence");
const zone = (page: Page) => page.locator(".sb-bottom-block");
const primary = (page: Page) => zone(page).locator(".sb-primary-action");
/** „Doppelte suchen“ in the wall's „Mehr“: opens the menu, and the entry, or none. */
async function find(page: Page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const { row } = await openMore(page);
  return row("Doppelte suchen");
}
const panel = (page: Page) => page.locator(".app-duplicates");
const set = (page: Page, n: number) => panel(page).getByRole("group", { name: `Gruppe ${n}`, exact: true });

/** An open wall whose notes Ben wrote and Anna moderates, Anna's browser on it. */
async function wallWithNotes(page: Page) {
  const wall = await enter(page, { question: QUESTION, hidden: false, notes: NOTES });
  return wall;
}

/** Carla in a browser of her own, at the door of the wall, joined. */
async function carla(browser: Browser, address: string) {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(address);
  await page.fill("#app-f-as", "Carla");
  await page.locator('#app-form button[type="submit"]').click();
  await sentence(page).waitFor();
  return page;
}

/** Presses Tab until the focus stands on the element the locator finds; throws when it never does. */
async function tabTo(page: Page, target: ReturnType<Page["locator"]>) {
  for (let presses = 0; presses < 160; presses++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("the focus never reached the element");
}

test("ACCEPTANCE: „Doppelte suchen“, the preview for the moderation alone, a set left out and a text taken, „Zusammenlegen“ seen by everybody at once, „Rückgängig“", async ({
  page,
  browser,
}) => {
  const wall = await wallWithNotes(page);
  const other = await carla(browser, page.url());
  await expect(other.locator(".app-note[data-note]")).toHaveCount(5);
  // the others never have the entry
  await expect(await find(other)).toHaveCount(0);
  await other.keyboard.press("Escape");
  await (await find(page)).click();
  await expect(sentence(page)).toHaveText(
    "Vorschlag der KI: 2 Gruppen von Zetteln, die dasselbe sagen. Nur du siehst ihn.",
  );
  await expect(panel(page)).toBeVisible();
  await expect(panel(other)).toHaveCount(0);
  // the first set: both chosen, the AI's text, the oldest note stays
  const first = set(page, 1);
  await expect(first.getByRole("checkbox", { name: "Zusammenlegen" })).toBeChecked();
  await expect(first.getByLabel("Text des Zettels, der bleibt")).toHaveValue("Zusammen: Pausen fehlen");
  await expect(first.locator(".app-duplicates__note")).toHaveText([
    /Pausen fehlen\s*Bleibt\s*Text nehmen/,
    /Pausen bitte länger\s*Wird gelöscht\s*Text nehmen/,
  ]);
  // keep the second note's text, and leave the second set out
  await first.locator(".app-duplicates__note").nth(1).getByRole("button", { name: "Text nehmen" }).click();
  await expect(first.getByLabel("Text des Zettels, der bleibt")).toHaveValue("Pausen bitte länger");
  await expect(first.getByRole("button", { name: "Vorschlag der KI nehmen" })).toBeVisible();
  await set(page, 2).getByRole("checkbox", { name: "Zusammenlegen" }).uncheck();
  await expect(primary(page)).toHaveText("Zusammenlegen");
  await expect(zone(page).locator(".sb-action-hint")).toHaveText(/speichert die Zettel auf dem Server von IdeaBeam/);
  await primary(page).click();
  // the moderation reads what it did; everybody has the result at once
  await expect(page.getByTestId("merged")).toHaveText("2 Zettel zusammengelegt.");
  await expect(panel(page)).toHaveCount(0);
  for (const one of [page, other]) {
    await expect(one.locator(".app-note[data-note]")).toHaveCount(4);
    await expect(note(one, "Pausen bitte länger")).toHaveCount(1);
    await expect(note(one, "Pausen fehlen")).toHaveCount(0);
    await expect(note(one, "Meetings kürzen")).toHaveCount(1);
  }
  // „Rückgängig“: the notes are back, for everybody
  await page.getByRole("button", { name: "Zusammenlegen rückgängig machen" }).click();
  for (const one of [page, other]) {
    await expect(one.locator(".app-note[data-note]")).toHaveCount(5);
    await expect(note(one, "Pausen fehlen")).toHaveCount(1);
    await expect(note(one, "Pausen bitte länger")).toHaveCount(1);
  }
  await expect(page.getByRole("button", { name: "Zusammenlegen rückgängig machen" })).toHaveCount(0);
  expect(wall.wallId).toMatch(/^[0-9a-f]{64}$/);
});

test("keyboard alone: „Doppelte suchen“, a set left out, „Zusammenlegen“; „Verwerfen“ changes nothing", async ({
  page,
}) => {
  await wallWithNotes(page);
  const byKeyboard = async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await tabTo(page, page.locator("[data-sb-web-app-head] [aria-haspopup=menu]"));
    await page.keyboard.press("Enter");
    const entry = page.getByRole("menuitem", { name: "Doppelte suchen", exact: true });
    await expect(entry).toBeVisible();
    for (let presses = 0; presses < 20 && !(await entry.evaluate((el) => el === document.activeElement)); presses++) {
      await page.keyboard.press("ArrowDown");
    }
    await page.keyboard.press("Enter");
  };
  await byKeyboard();
  await expect(panel(page)).toBeVisible();
  // „Verwerfen“ first: the wall is as it was
  await tabTo(page, zone(page).getByRole("button", { name: "Verwerfen", exact: true }));
  await page.keyboard.press("Enter");
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".app-note[data-note]")).toHaveCount(5);
  await byKeyboard();
  await expect(panel(page)).toBeVisible();
  await tabTo(page, set(page, 1).getByRole("checkbox", { name: "Zusammenlegen" }));
  await page.keyboard.press("Space");
  await expect(set(page, 1).getByRole("checkbox", { name: "Zusammenlegen" })).not.toBeChecked();
  await tabTo(page, primary(page));
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("merged")).toHaveText("2 Zettel zusammengelegt.");
  await expect(note(page, "Zusammen: Meetings sind zu lang")).toHaveCount(1);
  await expect(page.locator(".app-note[data-note]")).toHaveCount(4);
});

test("with the moderation's own key: the provider is asked once with the notes' texts, the app's server not", async ({
  page,
}) => {
  const asked: string[] = [];
  await page.route(MISTRAL, async (route) => {
    const body = route.request().postDataJSON() as {
      messages: Array<{ content: string }>;
      response_format: { json_schema: { schema: Record<string, unknown> } };
    };
    const request: ModelRequest = {
      system: body.messages[0]?.content ?? "",
      user: body.messages[1]?.content ?? "",
      schema: body.response_format.json_schema.schema,
      maxTokens: 0,
    };
    asked.push(request.user);
    const { content } = await fakeAsk(request, "duplicates");
    await route.fulfill({
      status: 200,
      headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
      body: JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }], usage: {} }),
    });
  });
  const toServer: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/walls\/[0-9a-f]{64}\/(duplicates|arrange)$/.test(request.url())) toServer.push(request.url());
  });
  await wallWithNotes(page);
  await takeOwnKey(page, "Mistral", "ideabeam-test-key-7f3a9c1e5b2d8a4f6c0e");
  await (await find(page)).click();
  await expect(sentence(page)).toHaveText(
    "Vorschlag der KI: 2 Gruppen von Zetteln, die dasselbe sagen. Nur du siehst ihn.",
  );
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("1. Pausen fehlen\n2. Meetings sind zu lang\n3. Pausen bitte länger");
  expect(asked[0]).not.toContain("Anna");
  expect(asked[0]).not.toContain("Ben");
  await primary(page).click();
  await expect(page.getByTestId("merged")).toHaveText("4 Zettel zusammengelegt.");
  await expect(page.locator(".app-note[data-note]")).toHaveCount(3);
  expect(toServer).toEqual([]);
});

test("while notes are hidden there is nothing to look for; after revealing there is", async ({ page }) => {
  const wall = await makeWall(page, QUESTION);
  const guest = await join(wall.wallId, "Ben");
  for (const text of NOTES) await guest.write(text);
  await know(page, [{ id: wall.wallId, question: QUESTION, as: "Anna", adminToken: wall.adminToken }]);
  await lookAt(page, "surface");
  await page.goto(`/w/${wall.wallId}`);
  await sentence(page).waitFor();
  await expect(await find(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  const moderation = await join(wall.wallId, "Mod", wall.adminToken);
  await moderation.go(0, 1);
  await expect(page.locator(".app-note[data-note]")).toHaveCount(5);
  await expect(await find(page)).toBeVisible();
  await guest.leave();
  await moderation.leave();
});

test("the duplicates prompt is in no file the app loads at its start or on a wall, only in the run with a key", () => {
  const assets = new URL("../dist/client/assets/", import.meta.url).pathname;
  const all = readdirSync(assets).filter((file) => file.endsWith(".js"));
  const holding = all.filter((file) =>
    readFileSync(path.join(assets, file), "utf8").includes("Find the notes that say essentially the same"),
  );
  expect(holding).not.toEqual([]);
  expect(holding.every((file) => file.startsWith("key-run-"))).toBe(true);
});
