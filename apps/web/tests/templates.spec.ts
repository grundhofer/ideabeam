// Templates with gap hints (PLAN.md 7.2, no. 36) end to end, each person in a browser of their own, against the
// Worker behind the build (its stand-in AI puts a note into the field whose title its first word is): a wall made on
// `/neu` with „Geschäftsidee auf einer Seite“, its fields with their prompts, the line of the gaps for the moderation
// and, quiet, for everybody; „In Felder ordnen“ through its preview, „Anwenden“ and „Rückgängig“, by mouse and by
// keyboard alone; the same with the moderation's own key, whose provider the test answers; „Mehr“ → „Vorlage“; and the
// export. The rules: packages/shared/test/template.test.ts; the frames: apps/worker/test/templates.test.ts.
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Browser, type Download, type Page } from "@playwright/test";
import { fakeAsk, type ModelRequest } from "@ideabeam/arrange";
import { frame, know, lookAt, note, openMore, ownAddress, takeOwnKey } from "./app";

test.use({ reducedMotion: "reduce", colorScheme: "light", viewport: { width: 1440, height: 1000 } });

const QUESTION = "Ein Lieferdienst für Ersatzteile";
const FIELDS = ["Kundschaft", "Problem", "Lösung", "Nutzen", "Kanäle", "Kosten", "Einnahmen"];
const MISTRAL = "https://api.eu.mistral.ai/v1/chat/completions";

const gaps = (page: Page) => page.getByTestId("gaps");
const sentence = (page: Page) => page.locator(".app-state__sentence");
const zone = (page: Page) => page.locator(".sb-bottom-block");
const primary = (page: Page) => zone(page).locator(".sb-primary-action");
/** What a field shows beside its frame: the word of how full it is, and its prompt while it is empty. */
const fieldOf = async (page: Page, title: string) =>
  page.locator(`[data-field-of="${await frame(page, title).getAttribute("data-group")}"]`);
const sortIntoFields = (page: Page) => page.getByRole("button", { name: "In Felder ordnen", exact: true });

/** A wall made with a template through the Worker, from the page that is open; the moderation on it. */
async function templateWall(page: Page, template = "geschaeftsidee", methodId = "free") {
  if (!page.url().startsWith("http")) await page.goto("/");
  await ownAddress(page);
  const wall = await page.evaluate(
    async ({ question, template, methodId }) => {
      const response = await fetch("/api/walls", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          question,
          agenda: { items: [{ methodId }] },
          template: { id: template, language: "de" },
        }),
      });
      return (await response.json()) as { wallId: string; adminToken: string };
    },
    { question: QUESTION, template, methodId },
  );
  await know(page, [{ id: wall.wallId, question: QUESTION, as: "Anna", adminToken: wall.adminToken }]);
  await lookAt(page, "surface");
  await page.goto(`/w/${wall.wallId}`);
  await sentence(page).waitFor();
  return wall;
}

/** Ben in a browser of his own, at the door of the wall, joined. */
async function ben(browser: Browser, address: string) {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto(address);
  await page.fill("#app-f-as", "Ben");
  await page.locator('#app-form button[type="submit"]').click();
  await sentence(page).waitFor();
  return page;
}

async function write(page: Page, text: string) {
  await zone(page).getByRole("button", { name: "Neuer Zettel", exact: true }).click();
  await page.getByRole("textbox", { name: "Text des Zettels" }).fill(text);
  await page.keyboard.press("Enter");
  await expect(note(page, text)).toHaveCount(1);
}

async function saved(page: Page): Promise<string> {
  await page.evaluate(() => window.scrollTo(0, 0));
  const { row } = await openMore(page);
  const [download] = await Promise.all([page.waitForEvent("download"), row("Als Markdown sichern").click()]);
  return readFile(await (download as Download).path(), "utf8");
}

/** Presses Tab until the focus stands on the element the locator finds; throws when it never does. */
async function tabTo(page: Page, target: ReturnType<Page["locator"]>) {
  for (let presses = 0; presses < 120; presses++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("the focus never reached the element");
}

test("ACCEPTANCE: a wall made on /neu with a template: its fields with their prompts, the gaps for the moderation and quietly for everybody, „In Felder ordnen“ applied and taken back, the export", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await page.goto("/neu");
  await ownAddress(page);
  await page.fill("#app-f-question", QUESTION);
  await page.getByRole("radio", { name: "Freie Wand" }).check();
  const choice = page.getByRole("group", { name: "Vorlage" });
  await expect(choice.getByRole("radio", { name: "Ohne Vorlage" })).toBeChecked();
  await choice.getByRole("radio", { name: "Geschäftsidee auf einer Seite" }).check();
  await page.locator('#app-form button[type="submit"]').click();
  await page.fill("#app-f-as", "Anna");
  await page.locator('#app-form button[type="submit"]').click();
  await sentence(page).waitFor();

  // seven fields, each empty with its prompt inside and the word „Leer“ after its title
  await expect(page.locator(".app-group[data-group] .app-group__title")).toHaveText(FIELDS);
  await expect((await fieldOf(page, "Kosten")).locator(".app-group__prompt")).toHaveText(
    "Was kostet es uns, einmalig und laufend?",
  );
  await expect(frame(page, "Kosten")).toHaveAttribute(
    "aria-label",
    "Feld „Kosten“, 0\u00a0Zettel. Leer. Hierher gehört: Was kostet es uns, einmalig und laufend?",
  );
  await expect(gaps(page)).toHaveText(`7 von 7 Feldern leer: ${FIELDS.join(", ")}.`);
  await expect(gaps(page)).not.toHaveClass(/app-muted/);
  // the state sentence leaves the empty fields to the line of the gaps
  await expect(sentence(page)).toHaveText("Noch keine Zettel. 1 Person ist da.");
  // „In Felder ordnen“ waits for notes outside the fields
  await expect(sortIntoFields(page)).toHaveCount(0);

  const other = await ben(browser, page.url());
  await expect(gaps(other)).toHaveText(`7 von 7 Feldern leer: ${FIELDS.join(", ")}.`);
  await expect(gaps(other)).toHaveClass(/app-muted/);
  await expect(sortIntoFields(other)).toHaveCount(0);

  await write(page, "Kosten für Lager und Fahrer");
  await write(other, "Kanäle über Werkstattverbände");
  await write(page, "Wetter ist schön");
  await expect(sortIntoFields(page)).toBeVisible();
  await sortIntoFields(page).click();
  await expect(sentence(page)).toHaveText(
    "Vorschlag der KI: 2 Zettel in 2 Feldern, 1 Zettel bleibt, wo er liegt. Nur du siehst ihn.",
  );
  await expect(primary(page)).toHaveText("Anwenden");
  // nobody else sees the proposal
  await expect((await fieldOf(other, "Kosten")).locator(".app-group__prompt")).toHaveCount(1);
  await primary(page).click();
  await expect(gaps(page)).toHaveText(
    "5 von 7 Feldern leer: Kundschaft, Problem, Lösung, Nutzen, Einnahmen. Weniger als 2 Zettel in: Kanäle, Kosten.",
  );
  await expect(gaps(other)).toHaveText(
    "5 von 7 Feldern leer: Kundschaft, Problem, Lösung, Nutzen, Einnahmen. Weniger als 2 Zettel in: Kanäle, Kosten.",
  );
  await expect((await fieldOf(other, "Kosten")).locator(".app-group__fill")).toHaveText("Wenig");
  await expect((await fieldOf(other, "Kosten")).locator(".app-group__prompt")).toHaveCount(0);
  // the list says the same: the note under its field, the word after the count, an empty field's prompt
  await other.getByRole("radio", { name: "Liste", exact: true }).check();
  const kosten = other
    .locator('section[aria-labelledby^="app-list-h-"]')
    .filter({ has: other.getByRole("heading", { name: /^Kosten / }) });
  await expect(kosten).toContainText("Kosten für Lager und Fahrer");
  await expect(kosten.getByRole("heading")).toHaveText("Kosten 1 Wenig");
  await expect(
    other
      .locator('section[aria-labelledby^="app-list-h-"]')
      .filter({ has: other.getByRole("heading", { name: /^Kundschaft / }) }),
  ).toContainText("Hierher gehört: Für wen ist es? Wer zahlt, wer nutzt es?");

  const text = await saved(other);
  expect(text).toContain("**Vorlage: Geschäftsidee auf einer Seite** Sieben Felder für eine Idee");
  expect(text).toContain("## Kosten\n\n- Kosten für Lager und Fahrer");
  expect(text).toContain("## Kundschaft\n\n_Leeres Feld. Hierher gehört: Für wen ist es? Wer zahlt, wer nutzt es?_");
  expect(text).toContain("_5 von 7 Feldern leer: Kundschaft, Problem, Lösung, Nutzen, Einnahmen.");
  expect(text).not.toMatch(/\bAnna\b|\bBen\b/);

  // taken back: the notes lie where they lay, the fields are empty again
  await zone(page).getByRole("button", { name: "Ordnen rückgängig machen", exact: true }).click();
  await expect(gaps(page)).toHaveText(`7 von 7 Feldern leer: ${FIELDS.join(", ")}.`);
  await expect(gaps(other)).toHaveText(`7 von 7 Feldern leer: ${FIELDS.join(", ")}.`);
});

test("keyboard alone: „In Felder ordnen“, „Anwenden“ and the template's dialog", async ({ page }) => {
  await templateWall(page, "retro");
  await write(page, "Gut: das Team");
  const sort = sortIntoFields(page);
  await tabTo(page, sort);
  await page.keyboard.press("Enter");
  await expect(sentence(page)).toHaveText("Vorschlag der KI: 1 Zettel in 1 Feld. Nur du siehst ihn.");
  await tabTo(page, primary(page));
  await page.keyboard.press("Enter");
  await expect(gaps(page)).toHaveText("3 von 4 Feldern leer: Schlecht, Idee, Danke. Weniger als 2 Zettel in: Gut.");
  // „Mehr“ → „Vorlage“: another template, by keyboard
  await page.evaluate(() => window.scrollTo(0, 0));
  await tabTo(page, page.locator("[data-sb-web-app-head] [aria-haspopup=menu]"));
  await page.keyboard.press("Enter");
  const entry = page.getByRole("menuitem", { name: "Vorlage", exact: true });
  await expect(entry).toBeVisible();
  for (let presses = 0; presses < 20 && !(await entry.evaluate((el) => el === document.activeElement)); presses++) {
    await page.keyboard.press("ArrowDown");
  }
  await page.keyboard.press("Enter");
  const dialog = page.locator("#app-dlg-template");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("radio", { name: "Rückblick: Gut, Schlecht, Idee, Danke" })).toBeChecked();
  await dialog.getByRole("radio", { name: "Rückblick: Gut, Schlecht, Idee, Danke" }).focus();
  // the last template: down goes to „Eigene Felder“, round to „Ohne Vorlage“, and once more to the first template
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByRole("radio", { name: "Eigene Felder" })).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByRole("radio", { name: "Stärken, Schwächen, Chancen, Risiken" })).toBeChecked();
  await tabTo(page, dialog.getByRole("button", { name: "Übernehmen", exact: true }));
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  // the old empty fields went, „Gut“ with its note stays as a group; the new fields below
  await expect(page.locator(".app-group[data-group] .app-group__title")).toHaveText([
    "Gut",
    "Stärken",
    "Schwächen",
    "Chancen",
    "Risiken",
  ]);
  await expect(gaps(page)).toHaveText("4 von 4 Feldern leer: Stärken, Schwächen, Chancen, Risiken.");
});

test("„In Felder ordnen“ with the moderation's own key: the provider is asked once with the fields and their prompts, the app's server not", async ({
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
    const { content } = await fakeAsk(request, "assign");
    await route.fulfill({
      status: 200,
      headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
      body: JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }], usage: {} }),
    });
  });
  const toServer: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/walls\/[0-9a-f]{64}\/(fields|arrange)$/.test(request.url())) toServer.push(request.url());
  });
  await templateWall(page, "retro");
  await takeOwnKey(page, "Mistral", "ideabeam-test-key-7f3a9c1e5b2d8a4f6c0e");
  await write(page, "Schlecht: die Technik");
  await sortIntoFields(page).click();
  await expect(sentence(page)).toHaveText("Vorschlag der KI: 1 Zettel in 1 Feld. Nur du siehst ihn.");
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("B. Schlecht: Was lief nicht gut oder hat gestört?");
  expect(asked[0]).toContain("E. None of these:");
  await primary(page).click();
  await expect(gaps(page)).toHaveText("3 von 4 Feldern leer: Gut, Idee, Danke. Weniger als 2 Zettel in: Schlecht.");
  expect(toServer).toEqual([]);
});

test("while the notes are hidden, the gaps wait for the revealing, and a method with fields of its own has no template", async ({
  page,
}) => {
  await templateWall(page, "ziel", "still-sammeln");
  await expect(gaps(page)).toHaveText("Welche Felder leer sind, zeigt die Wand nach dem Aufdecken.");
  await expect(page.locator(".app-group[data-group] .app-group__title")).toHaveText([
    "Ziel",
    "Hindernisse",
    "Ressourcen",
    "Nächste Schritte",
  ]);
  await page.goto("/neu");
  await page.getByRole("radio", { name: "Annahmen prüfen" }).check();
  await expect(page.getByRole("group", { name: "Vorlage" })).toHaveCount(0);
  await expect(page.getByTestId("template-own")).toHaveText(
    "„Annahmen prüfen“ bringt eigene Felder mit, darum gibt es hier keine Vorlage.",
  );
});

test("in English on a German template's wall: the catalogue's words in English, the fields as the wall has them, and the same template again changes nothing", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("sb-lang", "en"));
  await templateWall(page, "ziel", "still-sammeln");
  await expect(gaps(page)).toHaveText("The wall shows which fields are empty once the notes are revealed.");
  await templateWall(page, "retro");
  await expect(page.locator(".app-group[data-group] .app-group__title")).toHaveText([
    "Gut",
    "Schlecht",
    "Idee",
    "Danke",
  ]);
  await expect((await fieldOf(page, "Gut")).locator(".app-group__prompt")).toHaveText(
    "What went well and should stay?",
  );
  await expect(frame(page, "Gut")).toHaveAttribute(
    "aria-label",
    /^Field “Gut”, .+\. Empty\. What belongs here: What went well and should stay\?$/u,
  );
  await expect(gaps(page)).toHaveText("4 of 4\u00a0fields empty: Gut, Schlecht, Idee, Danke.");
  // „Apply“ with the wall's own template, from an English browser: no second set of fields, no English one
  const { row } = await openMore(page);
  await row("Template").click();
  const dialog = page.locator("#app-dlg-template");
  await expect(dialog.getByRole("radio", { name: "Retrospective: good, bad, idea, thanks" })).toBeChecked();
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".app-group[data-group] .app-group__title")).toHaveText([
    "Gut",
    "Schlecht",
    "Idee",
    "Danke",
  ]);
});

test("the words of the templates load with `/neu` and the wall, never at the app's start; „None of these“ only with a run with the moderation's own key", () => {
  // as tests/worker.spec.ts reads the built files for the words of the methods
  const assets = new URL("../dist/client/assets/", import.meta.url).pathname;
  const page = readFileSync(new URL("../dist/client/index.html", import.meta.url).pathname, "utf8");
  const start = [...page.matchAll(/(?:src|href)="\/assets\/([\w.-]+\.js)"/g)].map(([, name]) => name ?? "");
  const loaded = new Set<string>();
  for (let file = start.pop(); file !== undefined; file = start.pop()) {
    if (loaded.has(file)) continue;
    loaded.add(file);
    const code = readFileSync(path.join(assets, file), "utf8");
    for (const [, name] of code.matchAll(/\b(?:import|export)\b[^"'`()]*?["'`]\.\/([\w.-]+\.js)["'`]/g)) {
      if (name !== undefined) start.push(name);
    }
  }
  const holding = (word: string, files: Iterable<string>) =>
    [...files].filter((file) => readFileSync(path.join(assets, file), "utf8").includes(word));
  const all = readdirSync(assets).filter((file) => file.endsWith(".js"));
  expect(holding("Geschäftsidee auf einer Seite", all)).not.toEqual([]);
  expect(holding("Geschäftsidee auf einer Seite", loaded)).toEqual([]);
  expect(holding("None of these", all).every((file) => file.startsWith("key-run-"))).toBe(true);
});
