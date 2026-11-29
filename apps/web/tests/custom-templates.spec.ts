// Custom templates („Eigene Vorlagen“, PLAN.md 7.2, no. 40) end to end, against the Worker behind the build (its
// stand-in AI puts a note into the field whose title its first word is): a wall made on `/neu` with „Eigene Felder“ by
// the keyboard alone (a field added and moved up by its keys), its fields with the prompts as typed, the gaps,
// „In Felder ordnen“ through its preview and „Anwenden“, and the export; „Mehr“ → „Vorlage“ with a fault at its field,
// the fields of a template taken and edited; the moderation's own key, whose provider the test answers; a browser in
// English on a German wall; and eight fields on the surface. The rules: packages/shared/test/custom-template.test.ts;
// the frames: apps/worker/test/custom-templates.test.ts.
import { readFile } from "node:fs/promises";
import { expect, test, type Download, type Locator, type Page } from "@playwright/test";
import { fakeAsk, type ModelRequest } from "@ideabeam/arrange";
import { frame, know, lookAt, note, openMore, ownAddress, takeOwnKey } from "./app";

test.use({ reducedMotion: "reduce", colorScheme: "light", viewport: { width: 1440, height: 1000 } });

const QUESTION = "Wie bringen wir das Lastenrad in die Stadt?";
const MISTRAL = "https://api.eu.mistral.ai/v1/chat/completions";
const OWN = [
  { title: "Kosten", prompt: "Was kostet es uns, einmalig und laufend?" },
  { title: "Kanäle", prompt: "" },
  { title: "Risiken", prompt: "Was kann schiefgehen?" },
];

const gaps = (page: Page) => page.getByTestId("gaps");
const sentence = (page: Page) => page.locator(".app-state__sentence");
const zone = (page: Page) => page.locator(".sb-bottom-block");
const primary = (page: Page) => zone(page).locator(".sb-primary-action");
const titles = (page: Page) => page.locator(".app-group[data-group] .app-group__title");
const fieldOf = async (page: Page, title: string) =>
  page.locator(`[data-field-of="${await frame(page, title).getAttribute("data-group")}"]`);
const sortIntoFields = (page: Page) => page.getByRole("button", { name: "In Felder ordnen", exact: true });

/** A wall made with a template through the Worker, from the page that is open; the moderation on it. */
async function templateWall(page: Page, template: Record<string, unknown>) {
  if (!page.url().startsWith("http")) await page.goto("/");
  await ownAddress(page);
  const wall = await page.evaluate(
    async ({ question, template }) => {
      const response = await fetch("/api/walls", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question, agenda: { items: [{ methodId: "free" }] }, template }),
      });
      return (await response.json()) as { wallId: string; adminToken: string };
    },
    { question: QUESTION, template },
  );
  await know(page, [{ id: wall.wallId, question: QUESTION, as: "Anna", adminToken: wall.adminToken }]);
  await lookAt(page, "surface");
  await page.goto(`/w/${wall.wallId}`);
  await sentence(page).waitFor();
  return wall;
}

async function write(page: Page, text: string) {
  await zone(page).getByRole("button", { name: "Neuer Zettel", exact: true }).click();
  await page.getByRole("textbox", { name: "Text des Zettels" }).fill(text);
  await page.keyboard.press("Enter");
  await expect(note(page, text)).toHaveCount(1);
}

/** Presses Tab until the focus stands on the element the locator finds; throws when it never does. */
async function tabTo(page: Page, target: Locator) {
  for (let presses = 0; presses < 160; presses++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("the focus never reached the element");
}

const focused = (target: Locator) => expect.poll(() => target.evaluate((el) => el === document.activeElement));

test("ACCEPTANCE: a wall made on /neu with own fields by the keyboard alone: the fields as typed and ordered, their prompts, the gaps, „In Felder ordnen“ and the export", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/neu");
  await ownAddress(page);
  await tabTo(page, page.locator("#app-f-question"));
  await page.keyboard.type(QUESTION);
  // the methods: up from the first goes round to „Freie Wand“, the last
  await tabTo(page, page.getByRole("radio", { name: /^Still sammeln/u }));
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("radio", { name: "Freie Wand" })).toBeChecked();
  // the templates: up from „Ohne Vorlage“ goes round to „Eigene Felder“, the last
  await tabTo(page, page.getByRole("radio", { name: "Ohne Vorlage" }));
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("radio", { name: "Eigene Felder" })).toBeChecked();
  const form = page.getByRole("group", { name: "Deine Felder" });
  await expect(form.getByRole("textbox", { name: /^Titel von Feld/u })).toHaveCount(2);

  await tabTo(page, form.getByRole("textbox", { name: "Titel von Feld 1" }));
  await page.keyboard.type("Kosten");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Was kostet es uns, einmalig und laufend?");
  await tabTo(page, form.getByRole("textbox", { name: "Titel von Feld 2" }));
  await page.keyboard.type("Kanäle");
  // „Feld hinzufügen“ puts the focus into the new field's title
  await tabTo(page, form.getByRole("button", { name: "Feld hinzufügen" }));
  await page.keyboard.press("Enter");
  await focused(form.getByRole("textbox", { name: "Titel von Feld 3" }));
  await page.keyboard.type("Risiken");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Was kann schiefgehen?");
  // moved up by its key, the focus goes with it
  await tabTo(page, form.getByRole("button", { name: "Nach oben: Feld 3" }));
  await page.keyboard.press("Enter");
  await focused(form.getByRole("button", { name: "Nach oben: Feld 2" }));
  await expect(form.getByRole("textbox", { name: "Titel von Feld 2" })).toHaveValue("Risiken");
  // Enter in a field sends nothing; the primary action does
  await tabTo(page, page.locator('#app-form button[type="submit"]'));
  await page.keyboard.press("Enter");
  await tabTo(page, page.locator("#app-f-as"));
  await page.keyboard.type("Anna");
  await page.keyboard.press("Enter");
  await sentence(page).waitFor();

  await expect(titles(page)).toHaveText(["Kosten", "Risiken", "Kanäle"]);
  await expect((await fieldOf(page, "Kosten")).locator(".app-group__prompt")).toHaveText(
    "Was kostet es uns, einmalig und laufend?",
  );
  // a field without a prompt shows none, and its name says it is empty
  await expect((await fieldOf(page, "Kanäle")).locator(".app-group__prompt")).toHaveCount(0);
  await expect(frame(page, "Kanäle")).toHaveAttribute("aria-label", "Feld „Kanäle“, 0\u00a0Zettel. Leer.");
  await expect(gaps(page)).toHaveText("3 von 3 Feldern leer: Kosten, Risiken, Kanäle.");

  await write(page, "Kosten für das Rad");
  await write(page, "Risiken bei Glatteis");
  await write(page, "Wetter ist schön");
  await sortIntoFields(page).click();
  await expect(sentence(page)).toHaveText(
    "Vorschlag der KI: 2 Zettel in 2 Feldern, 1 Zettel bleibt, wo er liegt. Nur du siehst ihn.",
  );
  await primary(page).click();
  await expect(gaps(page)).toHaveText("1 von 3 Feldern leer: Kanäle. Weniger als 2 Zettel in: Kosten, Risiken.");

  await page.evaluate(() => window.scrollTo(0, 0));
  const { row } = await openMore(page);
  const [download] = await Promise.all([page.waitForEvent("download"), row("Als Markdown sichern").click()]);
  const text = await readFile(await (download as Download).path(), "utf8");
  expect(text).toContain("**Vorlage: Eigene Felder**");
  expect(text).toContain("## Kosten\n\n- Kosten für das Rad");
  expect(text).toContain("## Kanäle\n\n_Leeres Feld._");
});

test("„Mehr“ → „Vorlage“: own fields taken from a template and edited, a fault at its field keeps the dialog open, the same list again changes nothing", async ({
  page,
}) => {
  await templateWall(page, { id: "retro", language: "de" });
  const { row } = await openMore(page);
  await row("Vorlage").click();
  const dialog = page.locator("#app-dlg-template");
  await dialog.getByRole("radio", { name: "Eigene Felder" }).check();
  const form = dialog.getByRole("group", { name: "Deine Felder" });
  // a copy over typed fields can be taken back, by keyboard too
  await form.getByRole("textbox", { name: "Titel von Feld 1" }).fill("Getippt");
  await dialog.getByLabel("Mit einer Vorlage beginnen").selectOption({ label: "Problem, Ursachen, Folgen, Lösungen" });
  await dialog.getByRole("button", { name: "In die Felder kopieren" }).click();
  await expect(form.getByText("Deine bisherigen Felder sind ersetzt.")).toBeVisible();
  await form.getByRole("button", { name: "Rückgängig" }).focus();
  await page.keyboard.press("Enter");
  await expect(form.getByRole("textbox", { name: /^Titel von Feld/u })).toHaveCount(2);
  await expect(form.getByRole("textbox", { name: "Titel von Feld 1" })).toHaveValue("Getippt");
  await expect(form.getByRole("textbox", { name: "Titel von Feld 1" })).toBeFocused();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "In die Felder kopieren" }).click();
  await expect(form.getByRole("textbox", { name: /^Titel von Feld/u })).toHaveCount(4);
  await form.getByRole("textbox", { name: "Titel von Feld 4" }).fill("ursachen");
  await dialog.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(form.locator(".sb-field__error")).toHaveText(
    "„ursachen“ gibt es schon. Gib jedem Feld einen eigenen Titel.",
  );
  await expect(form.getByRole("textbox", { name: "Titel von Feld 4" })).toBeFocused();
  await form.getByRole("textbox", { name: "Titel von Feld 4" }).fill("Was hilft");
  await form.getByRole("button", { name: "Entfernen: Feld 3" }).click();
  await dialog.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await expect(dialog).toBeHidden();
  // the old empty fields went, the new ones came
  await expect(titles(page)).toHaveText(["Problem", "Ursachen", "Was hilft"]);
  await expect((await fieldOf(page, "Ursachen")).locator(".app-group__prompt")).toHaveText(
    "Warum entsteht es, was steckt dahinter?",
  );
  // the dialog opens with the wall's own fields; „Übernehmen“ unchanged makes nothing anew
  await openMore(page).then(({ row: again }) => again("Vorlage").click());
  await expect(dialog.getByRole("radio", { name: "Eigene Felder" })).toBeChecked();
  await expect(form.getByRole("textbox", { name: "Titel von Feld 3" })).toHaveValue("Was hilft");
  await dialog.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(titles(page)).toHaveText(["Problem", "Ursachen", "Was hilft"]);
});

test("„In Felder ordnen“ with the moderation's own key: the provider gets the fields' own titles and prompts, a field without a prompt by its title", async ({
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
  await templateWall(page, { id: "eigene", language: "de", fields: OWN });
  await takeOwnKey(page, "Mistral", "ideabeam-test-key-7f3a9c1e5b2d8a4f6c0e");
  await write(page, "Kanäle über den Radverband");
  await sortIntoFields(page).click();
  await expect(sentence(page)).toHaveText("Vorschlag der KI: 1 Zettel in 1 Feld. Nur du siehst ihn.");
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("A. Kosten: Was kostet es uns, einmalig und laufend?\nB. Kanäle\nC. Risiken: Was kann");
  expect(asked[0]).toContain("D. None of these:");
  expect(asked[0]).not.toContain("Anna");
  await primary(page).click();
  await expect(gaps(page)).toHaveText("2 von 3 Feldern leer: Kosten, Risiken. Weniger als 2 Zettel in: Kanäle.");
  expect(toServer).toEqual([]);
});

test("in English on a German wall with own fields: the prompts as typed, the dialog in English with the wall's fields", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("sb-lang", "en"));
  await templateWall(page, { id: "eigene", language: "de", fields: OWN });
  await expect(titles(page)).toHaveText(["Kosten", "Kanäle", "Risiken"]);
  await expect((await fieldOf(page, "Risiken")).locator(".app-group__prompt")).toHaveText("Was kann schiefgehen?");
  await expect(gaps(page)).toHaveText("3 of 3\u00a0fields empty: Kosten, Kanäle, Risiken.");
  const { row } = await openMore(page);
  await row("Template").click();
  const dialog = page.locator("#app-dlg-template");
  await expect(dialog.getByRole("radio", { name: "Own fields" })).toBeChecked();
  await expect(dialog.getByRole("textbox", { name: "Title of field 1" })).toHaveValue("Kosten");
  await expect(dialog.getByRole("textbox", { name: "Hint for field 3 (optional)" })).toHaveValue(
    "Was kann schiefgehen?",
  );
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(titles(page)).toHaveText(["Kosten", "Kanäle", "Risiken"]);
});

test("two, five and eight own fields lie in the grid of the surface, none over another", async ({ page }) => {
  for (const count of [2, 5, 8]) {
    const fields = Array.from({ length: count }, (_, at) => ({ title: `Feld ${at + 1}`, prompt: "" }));
    await templateWall(page, { id: "eigene", language: "de", fields });
    await expect(titles(page)).toHaveCount(count);
    const boxes = await page
      .locator(".app-group[data-group]")
      .evaluateAll((frames) => frames.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    for (const a of boxes)
      for (const b of boxes)
        if (a !== b)
          expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(true);
  }
});
