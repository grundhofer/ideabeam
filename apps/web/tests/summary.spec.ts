// „KI-Zusammenfassung“ (PLAN.md 7.2, no. 39) end to end, each person in a browser of their own, against the Worker
// behind the build and its stand-in AI (packages/arrange/src/fake.ts: for each group its title, how many notes and its
// first one; for the wall how many groups and their titles). The moderation asks with „Zusammenfassen“ in the wall's
// bar (the dialog says first where the texts go), edits the preview in its dialog and takes it over; everybody sees it at the top of the list with each group's
// sentences under its heading, and in the column beside the surface; a quiet line once the groups change; the export
// holds it; „Mehr“ → „Zusammenfassung entfernen“ takes it away. By keyboard alone; with the moderation's own key, whose
// provider the test answers; and from „Mehr“ in a step where „Ordnen“ is not offered, where the dialog asks first.
// The groups are the AI's, as „Ordnen“ → „Anwenden“ leaves them (`ai`): a group a person made or renamed never goes
// to the AI, with its notes (privacy 3.4, „Ohne KI“), and the dialog says how many stay out.
// The rules: packages/shared/test/summary.test.ts; the frames: apps/worker/test/summary.test.ts.
import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Download, type Page } from "@playwright/test";
import { fakeAsk, type ModelRequest } from "@ideabeam/arrange";
import { enter, enterVote, frame, GROUPS, join, lookAt, note, NOTES, openMore, takeOwnKey, toast } from "./app";

test.use({ reducedMotion: "reduce", colorScheme: "light", viewport: { width: 1440, height: 1000 } });

const MISTRAL = "https://api.eu.mistral.ai/v1/chat/completions";
const SUMMARY_ROUTE = /\/api\/walls\/[0-9a-f]{64}\/summary$/;
const OVERALL = "Die Wand hat 3 Gruppen: Abstimmung, Werkzeuge, (ohne Titel). Das sagt der Platzhalter der KI.";
const ABSTIMMUNG = "Abstimmung: 3 Zettel, zuerst „Unklar, wer entscheidet“.";

const dialog = (page: Page) => page.locator("#app-dlg-summary");
const summarise = (page: Page) =>
  page.locator(".app-wall-bar").getByRole("button", { name: "Zusammenfassen", exact: true });
/** „Zusammenfassen“ in the dialog that says first where the texts go. */
const askNow = (page: Page) => dialog(page).getByRole("button", { name: "Zusammenfassen", exact: true });
const section = (page: Page) => page.getByTestId("summary");
const said = (page: Page) => page.locator("main p.sb-visually-hidden[role=status]");
const BY_HAND = { title: "Von Hand", note: "Nur für uns, nicht für die KI" };
const LEFT_OUT =
  "1\u00a0Gruppe bleibt draußen: Sie wurde von Hand angelegt oder umbenannt, und ihre Zettel gehen nie an die KI.";

/** A group made by hand with a note in it, beside the AI's: by a guest who is no browser and leaves again. */
async function byHand(wallId: string) {
  const guest = await join(wallId, "Eva");
  const frame = { x: 1680, y: 0, w: 528, h: 280 };
  const groupId = await guest.group(BY_HAND.title, frame);
  const noteId = await guest.write(BY_HAND.note, frame.x + 16, 40);
  await guest.move([{ noteId, x: frame.x + 16, y: 40, groupId }]);
  await guest.leave();
}

/** Another person in a browser of their own, on the wall under a name, looking at the list. */
async function another(browser: Browser, address: string, name: string, view: "list" | "surface" = "list") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/");
  await lookAt(page, view);
  await page.goto(address);
  await page.fill("#app-f-as", name);
  await page.locator('#app-form button[type="submit"]').click();
  await page.locator(".app-surface__ground, .app-list").waitFor();
  return page;
}

async function saved(page: Page): Promise<string> {
  await page.evaluate(() => window.scrollTo(0, 0));
  const { row } = await openMore(page);
  const [download] = await Promise.all([page.waitForEvent("download"), row("Als Markdown sichern").click()]);
  return readFile(await (download as Download).path(), "utf8");
}

test("ACCEPTANCE: the moderation summarises, edits and takes over; everybody sees it in the list and beside the surface; a quiet line once the groups change; the export; taken away", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const toServer: string[] = [];
  page.on("request", (request) => {
    if (SUMMARY_ROUTE.test(request.url())) toServer.push(request.postData() ?? "");
  });
  const wall = await enter(page, { hidden: false, notes: NOTES, groups: GROUPS, ai: true });
  await byHand(wall.wallId);
  await expect(note(page, BY_HAND.note)).toHaveCount(1);
  const ben = await another(browser, page.url(), "Dora");
  // only the moderation is offered it
  await expect(ben.getByRole("button", { name: "Zusammenfassen" })).toHaveCount(0);

  // where it goes, before anything is sent
  await summarise(page).click();
  await expect(dialog(page)).toBeVisible();
  // the group made by hand stays out, said first
  const hints = dialog(page).locator(".sb-action-hint");
  await expect(hints).toHaveCount(2);
  await expect(hints.first()).toHaveText(LEFT_OUT);
  const hint = hints.last();
  await expect(hint).toContainText(
    "„Zusammenfassen“ schickt die Frage, die Überschriften der Gruppen und die Texte ihrer Zettel, ohne Namen, an Cloudflares KI-Dienst Workers AI",
  );
  await expect(hint.getByRole("link", { name: "Datenschutz" })).toHaveAttribute("href", "/datenschutz#zusammenfassen");
  expect(toServer).toEqual([]);
  await askNow(page).click();
  await expect(dialog(page).getByRole("heading")).toHaveText("Zusammenfassung prüfen");
  // the Worker was asked with the language alone
  expect(toServer).toEqual([JSON.stringify({ language: "de" })]);
  const overall = dialog(page).getByLabel("Die ganze Wand");
  await expect(overall).toHaveValue(OVERALL);
  await expect(overall).toBeFocused();
  await expect(dialog(page).getByLabel("Gruppe „Abstimmung“ (optional)")).toHaveValue(ABSTIMMUNG);
  await expect(dialog(page).getByLabel("Gruppe „Ohne Titel“ (optional)")).toHaveValue(
    "(ohne Titel): 1 Zettel, zuerst „Mehr Pausen“.",
  );
  // the group made by hand is not in what is summarised: no field of its own (the whole wall's text above, where the
  // stand-in names every group it was given, names three)
  await expect(dialog(page).getByLabel(`Gruppe „${BY_HAND.title}“ (optional)`)).toHaveCount(0);
  await expect(dialog(page).locator("textarea")).toHaveCount(4);
  // nobody else sees the preview
  await expect(section(ben)).toHaveCount(0);
  // an empty summary of the whole wall is not taken over
  await overall.fill("  ");
  await dialog(page).getByRole("button", { name: "Übernehmen" }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator(".sb-field__error")).toHaveText(
    "Die Zusammenfassung der ganzen Wand ist leer. Schreib einen Satz, oder verwirf den Vorschlag.",
  );
  await overall.fill("Das Team will klare Zuständigkeiten\nund bessere Werkzeuge.");
  await dialog(page).getByLabel("Gruppe „Werkzeuge“ (optional)").fill("");
  await dialog(page).getByRole("button", { name: "Übernehmen" }).click();
  await expect(dialog(page)).toBeHidden();

  // everybody: at the top of the list, marked as the AI's taken over by the moderation, each group's sentences under it
  await expect(section(ben).locator(".app-summary__overall")).toHaveText(
    "Das Team will klare Zuständigkeiten und bessere Werkzeuge.",
  );
  await expect(section(ben).locator(".app-summary__made")).toHaveText(
    "Von der KI geschrieben, von der Moderation übernommen.",
  );
  await expect(ben.getByTestId("group-summary")).toHaveText([
    `Zusammenfassung der KI: ${ABSTIMMUNG}`,
    "Zusammenfassung der KI: (ohne Titel): 1 Zettel, zuerst „Mehr Pausen“.",
  ]);
  await expect(said(ben)).toHaveText("Die Moderation hat eine Zusammenfassung der KI übernommen.");
  // on the surface: in the column beside it, with the groups' titles
  await expect(section(page).locator(".app-summary__row")).toHaveCount(2);
  await expect(section(page).locator(".app-summary__row").first()).toContainText("Abstimmung");
  await expect(page.getByTestId("summary-stale")).toHaveCount(0);

  // a note moved into a group: the summary is older than the wall, said quietly to everybody
  const carl = await join(wall.wallId, "Carl");
  const noteId = await note(page, "Weniger Termine").getAttribute("data-note");
  const groupId = await frame(page, "Werkzeuge").getAttribute("data-group");
  await carl.move([{ noteId: noteId ?? "", x: 16, y: 1000, groupId }]);
  await carl.leave();
  await expect(ben.getByTestId("summary-stale")).toHaveText(
    "Diese Zusammenfassung ist älter als der Stand der Wand: Gruppen oder ihre Zettel haben sich seitdem geändert.",
  );
  await expect(page.getByTestId("summary-stale")).toBeVisible();

  const file = await saved(ben);
  expect(file).toContain(
    "## Zusammenfassung\n\n_Von der KI geschrieben und von der Moderation übernommen._\n\n_Die Zusammenfassung ist älter als der Stand der Wand: Gruppen oder ihre Zettel haben sich seitdem geändert._\n\nDas Team will klare Zuständigkeiten und bessere Werkzeuge.\n",
  );
  expect(file).toContain(`## Abstimmung\n\n_Zusammenfassung der KI: ${ABSTIMMUNG}_`);

  // taken away at once: gone for everybody
  await page.keyboard.press("Escape");
  const { row } = await openMore(page);
  await row("Zusammenfassung entfernen").click();
  await expect(section(ben)).toHaveCount(0);
  await expect(section(page)).toHaveCount(0);
  await expect(said(ben)).toHaveText("Die Zusammenfassung wurde entfernt.");
  // „Rückgängig“ is the moderation's, and brings it back for everybody
  await expect(toast(ben)).toBeHidden();
  await toast(page).getByRole("button", { name: "Rückgängig" }).click();
  await expect(section(ben)).toHaveCount(1);
  await expect(section(page)).toHaveCount(1);
});

test("keyboard alone: „Zusammenfassen“, the fields of the preview, „Übernehmen“", async ({ page }) => {
  await enter(page, { hidden: false, notes: NOTES, groups: GROUPS, view: "list", ai: true });
  const start = summarise(page);
  for (let presses = 0; presses < 120; presses++) {
    if (await start.evaluate((el) => el === document.activeElement).catch(() => false)) break;
    await page.keyboard.press("Tab");
  }
  await expect(start).toBeFocused();
  await page.keyboard.press("Enter");
  // the question first: its first action has the focus, the next one asks
  await expect(dialog(page).getByRole("button", { name: "Abbrechen" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(askNow(page)).toBeFocused();
  await page.keyboard.press("Enter");
  const overall = dialog(page).getByLabel("Die ganze Wand");
  await expect(overall).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Mit der Tastatur geschrieben.");
  const take = dialog(page).getByRole("button", { name: "Übernehmen" });
  for (let presses = 0; presses < 20; presses++) {
    if (await take.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(take).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeHidden();
  await expect(section(page).locator(".app-summary__overall")).toHaveText("Mit der Tastatur geschrieben.");
  await expect(page.getByTestId("group-summary").first()).toHaveText(`Zusammenfassung der KI: ${ABSTIMMUNG}`);
});

test("with the moderation's own key the provider is asked once with the groups and their notes, the app's server not", async ({
  page,
}) => {
  const asked: Array<Record<string, unknown>> = [];
  await page.route(MISTRAL, async (route) => {
    const body = route.request().postDataJSON() as {
      messages: Array<{ content: string }>;
      response_format: { json_schema: { schema: Record<string, unknown> } };
    };
    asked.push(body);
    const request: ModelRequest = {
      system: body.messages[0]?.content ?? "",
      user: body.messages[1]?.content ?? "",
      schema: body.response_format.json_schema.schema,
      maxTokens: 0,
    };
    const { content } = await fakeAsk(request, "summary");
    await route.fulfill({
      status: 200,
      headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
      json: { choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage: {} },
    });
  });
  const toServer: string[] = [];
  page.on("request", (request) => {
    if (SUMMARY_ROUTE.test(request.url())) toServer.push(request.url());
  });
  const wall = await enter(page, { hidden: false, notes: NOTES, groups: GROUPS, ai: true });
  await byHand(wall.wallId);
  await expect(note(page, BY_HAND.note)).toHaveCount(1);
  await takeOwnKey(page, "Mistral", "ideabeam-test-key-summary-0001");
  await summarise(page).click();
  await expect(dialog(page).locator(".sb-action-hint").first()).toHaveText(LEFT_OUT);
  await expect(dialog(page).locator(".sb-action-hint").last()).toContainText(
    "mit deinem Schlüssel direkt aus diesem Browser an Mistral",
  );
  await askNow(page).click();
  await expect(dialog(page).getByLabel("Die ganze Wand")).toHaveValue(OVERALL);
  expect(asked).toHaveLength(1);
  const user = (asked[0]?.messages as Array<{ content: string }>)[1]?.content ?? "";
  expect(user).toContain("Group 1: Abstimmung\n- Unklar, wer entscheidet");
  expect(user).not.toContain("Anna");
  expect(user).not.toContain("Ben");
  // the group made by hand and its note are in no part of the request
  const request = JSON.stringify(asked[0]);
  expect(request).not.toContain(BY_HAND.title);
  expect(request).not.toContain(BY_HAND.note);
  expect(toServer).toEqual([]);
  await dialog(page).getByRole("button", { name: "Übernehmen" }).click();
  await expect(section(page).locator(".app-summary__overall")).toHaveText(OVERALL);
});

test("from „Mehr“ where „Ordnen“ is not offered: the dialog says where the texts go and asks first; the summary stands beside the result", async ({
  page,
}) => {
  await enterVote(page, { counted: true, admin: true, ai: true });
  const { row } = await openMore(page);
  await row("Zusammenfassen").click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator(".sb-action-hint")).toContainText("an Cloudflares KI-Dienst Workers AI");
  await askNow(page).click();
  await expect(dialog(page).getByLabel("Die ganze Wand")).toHaveValue(
    "Die Wand hat 1 Gruppen: Abstimmung. Das sagt der Platzhalter der KI.",
  );
  await dialog(page).getByRole("button", { name: "Verwerfen" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(section(page)).toHaveCount(0);
  await expect(said(page)).toHaveText("Vorschlag verworfen. Die Wand ist, wie sie war.");
});

test("a failed run moves the focus to „Schließen“, which reads why; Escape after a change asks before the texts are lost", async ({
  page,
}) => {
  let fail = true;
  await page.route(SUMMARY_ROUTE, async (route) => {
    if (fail) await route.fulfill({ status: 502, json: { error: "AI_FAILED" } });
    else await route.fallback();
  });
  await enter(page, { hidden: false, notes: NOTES, groups: GROUPS, view: "list", ai: true });
  await summarise(page).click();
  await askNow(page).click();
  const close = dialog(page).getByRole("button", { name: "Schließen" });
  await expect(close).toBeFocused();
  const why = (await dialog(page).locator("#app-dlg-summary-text").textContent()) ?? "";
  expect(why).not.toBe("");
  await expect(close).toHaveAccessibleDescription(why);
  await close.click();
  await expect(dialog(page)).toBeHidden();

  fail = false;
  await summarise(page).click();
  await askNow(page).click();
  const overall = dialog(page).getByLabel("Die ganze Wand");
  await expect(overall).toHaveValue(OVERALL);
  await overall.fill("Von Hand verbessert.");
  await page.keyboard.press("Escape");
  await expect(dialog(page).getByRole("heading", { name: "Änderungen verwerfen?" })).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Weiter bearbeiten" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(overall).toHaveValue("Von Hand verbessert.");
  await expect(overall).toBeFocused();
  await page.keyboard.press("Escape");
  await dialog(page).getByRole("button", { name: "Verwerfen" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(section(page)).toHaveCount(0);
  await expect(said(page)).toHaveText("Vorschlag verworfen. Die Wand ist, wie sie war.");
});
