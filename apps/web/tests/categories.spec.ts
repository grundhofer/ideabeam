// The note categories with real browsers, against the Worker behind the build (PLAN.md 7.2, no. 38): a wall made with
// a template on `/neu`, a note written with a category by keyboard alone, the filter on the surface and in the list
// with its counts, the moderation's dialog „Kategorien“ (renaming, and taking one away that notes carry, which asks
// first), the export, and the hidden writing: the category of somebody else's hidden note reaches no browser and no
// file, read from the frames themselves.
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { enter, join, know, note, openMore, ownAddress, QUESTION, row } from "./app";
import { enterCategories, PROBLEM, QUESTION_CATEGORY } from "./categories-app";

test.use({ reducedMotion: "reduce", colorScheme: "light", viewport: { width: 1440, height: 1000 } });

const WALL_SOCKET = /\/api\/walls\/[0-9a-f]{64}\/ws$/;
const filter = (page: Page) => page.getByRole("group", { name: "Nur zeigen" });
const said = (page: Page) => page.locator("main p.sb-visually-hidden[role=status]");

/** Every frame the wall's socket of a page received; to be called before the page goes to the wall. */
function received(page: Page): string[] {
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

test("a wall made with a template; a note written with a category by keyboard alone shows its sign and word", async ({
  page,
}) => {
  await page.goto("/neu");
  await ownAddress(page);
  await page.fill("#app-f-question", QUESTION);
  await page.getByRole("radio", { name: "Freie Wand" }).check();
  await page.getByRole("button", { name: "Idee · Problem · Frage" }).click();
  await expect(page.getByLabel("Wort 2")).toHaveValue("Problem");
  // a fourth, with a sign of its own
  await page.getByRole("button", { name: "Kategorie hinzufügen" }).click();
  await expect(page.getByLabel("Wort 4")).toBeFocused();
  await page.keyboard.type("Risiko");
  await page.getByLabel("Zeichen 4").selectOption("target");
  await page.locator('#app-form button[type="submit"]').click();
  await page.fill("#app-f-as", "Anna");
  await page.locator('#app-form button[type="submit"]').click();
  await page.locator(".app-surface__ground").waitFor();
  await expect(filter(page).getByRole("button")).toHaveText(["Alle 0", "Idee 0", "Problem 0", "Frage 0", "Risiko 0"]);

  // by keyboard: the primary action, the text, Tab to the choice, its first letter (a closed select takes the arrow
  // keys too where the system does not open it with them, which macOS does), Enter
  await page.getByRole("button", { name: "Neuer Zettel", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Text des Zettels" })).toBeFocused();
  await page.keyboard.type("Ein Bot für die Ticketvergabe");
  await page.keyboard.press("Tab");
  const pick = page.getByRole("combobox", { name: "Kategorie" });
  await expect(pick).toBeFocused();
  await page.keyboard.press("i");
  await expect(pick.locator("option:checked")).toHaveText("Idee");
  await page.keyboard.press("Enter");
  const written = note(page, "Ein Bot für die Ticketvergabe");
  await expect(written.locator(".app-category")).toHaveText("Kategorie: Idee");
  await expect(written.locator(".app-category use")).toHaveAttribute("href", "#flash");
  // a screen reader reads the word; the surface has the focus again
  await expect(page.getByRole("listbox", { name: "Zettel auf der Fläche" })).toBeFocused();
  await expect(written).toHaveAttribute("aria-selected", "true");
  await expect(filter(page).getByRole("button", { name: "Idee, 1\u00a0Zettel" })).toBeVisible();

  // changed by keyboard: Enter edits the current note, Tab to the choice, „r“ takes „Risiko“, Enter saves
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Text des Zettels" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("r");
  await page.keyboard.press("Enter");
  await expect(written.locator(".app-category")).toHaveText("Kategorie: Risiko");
  await page.reload();
  await expect(note(page, "Ein Bot für die Ticketvergabe").locator(".app-category")).toHaveText("Kategorie: Risiko");
});

test("the filter shows one category's notes on the surface and in the list, each chip with its count", async ({
  page,
}) => {
  await enterCategories(page);
  await expect(filter(page).getByRole("button")).toHaveText(["Alle 5", "Idee 2", "Problem 1", "Frage 1"]);
  await expect(filter(page).getByRole("button", { name: "Alle, 5\u00a0Zettel" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await filter(page).getByRole("button", { name: "Idee, 2\u00a0Zettel" }).click();
  await expect(page.locator(".app-note")).toHaveText([/^Kleinere Tickets schneiden/, /^Fokuszeit am Vormittag/]);
  await expect(said(page)).toHaveText("Gezeigt: nur „Idee“, 2\u00a0Zettel.");
  // the keys go between the notes shown
  await page.getByRole("listbox", { name: "Zettel auf der Fläche" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('.app-note[aria-selected="true"]')).toHaveCount(1);
  await expect(page.locator('.app-note[aria-selected="true"]')).not.toContainText("Build");

  // the list shows the same, and the filter stays as chosen
  await page.getByRole("radio", { name: "Liste", exact: true }).click();
  await expect(page.locator(".app-list__row .app-list__text")).toHaveText([
    "Kleinere Tickets schneiden",
    "Fokuszeit am Vormittag",
  ]);
  await expect(row(page, "Kleinere Tickets schneiden").locator(".app-category")).toHaveText("Kategorie: Idee");
  await filter(page).getByRole("button", { name: "Problem, 1\u00a0Zettel" }).click();
  await expect(page.locator(".app-list__row .app-list__text")).toHaveText(["Der Build dauert zu lange"]);
  // a new note under the filter gets its category, and stays in the list
  await page.getByRole("button", { name: "Neuer Zettel", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Kategorie" })).toHaveValue(PROBLEM.id);
  await page.getByRole("textbox", { name: "Text des Zettels" }).fill("Flaky Tests");
  await page.keyboard.press("Enter");
  await expect(page.locator(".app-list__row .app-list__text")).toHaveText(["Der Build dauert zu lange", "Flaky Tests"]);
  await expect(filter(page).getByRole("button", { name: "Problem, 2\u00a0Zettel" })).toBeVisible();
  await filter(page).getByRole("button", { name: "Alle, 6\u00a0Zettel" }).click();
  await expect(page.locator(".app-list__row")).toHaveCount(6);
});

test("„Kategorien“: renaming keeps the notes' category; taking one away that notes carry asks first, for everybody", async ({
  page,
  browser,
}) => {
  const wall = await enterCategories(page);
  // Ben looks on, in a browser of his own
  const other = await browser.newContext();
  const ben = await other.newPage();
  await ben.goto("/");
  await know(ben, [{ id: wall.wallId, question: QUESTION, as: "Cem" }]);
  await ben.goto(`/w/${wall.wallId}`);
  await ben.locator(".app-surface__ground, .app-list").waitFor();
  await expect(ben.locator(".app-category")).toHaveCount(4);

  const { row: item } = await openMore(page);
  await item("Kategorien").click();
  const dialog = page.locator("#app-dlg-categories");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveCount(3);
  await dialog.getByLabel("Wort 1").fill("Vorschlag");
  await dialog.getByRole("button", { name: "Kategorie 2 entfernen" }).click();
  await expect(dialog.getByLabel("Wort 2")).toBeFocused();
  await dialog.getByRole("button", { name: "Übernehmen" }).click();
  // „Problem“ is carried by a note: the dialog asks, and says how many lose it
  await expect(dialog.getByRole("heading")).toHaveText("Kategorien entfernen?");
  await expect(dialog).toContainText("1\u00a0Zettel trägt „Problem“ und verliert die Kategorie. Sein Text bleibt.");
  await dialog.getByRole("button", { name: "Entfernen" }).click();
  await expect(dialog).toBeHidden();
  await expect(said(page)).toHaveText("Die Kategorien sind geändert.");

  for (const one of [page, ben]) {
    await expect(note(one, "Kleinere Tickets schneiden").locator(".app-category")).toHaveText("Kategorie: Vorschlag");
    await expect(note(one, "Der Build dauert zu lange").locator(".app-category")).toHaveCount(0);
    await expect(filter(one).getByRole("button")).toHaveText(["Alle 5", "Vorschlag 2", "Frage 1"]);
  }
  // nobody else finds the dialog
  await ben.locator("[data-sb-web-app-head] [aria-haspopup=menu]").click();
  await expect(ben.locator("#app-more").getByRole("menuitem", { name: "Kategorien", exact: true })).toHaveCount(0);
  await other.close();
});

test("the file names each note's category, and the wall's categories under the method", async ({ page }) => {
  await enterCategories(page);
  const { row: item } = await openMore(page);
  const [download] = await Promise.all([page.waitForEvent("download"), item("Als Markdown sichern").click()]);
  const text = await readFile(await download.path(), "utf8");
  expect(text).toContain("_Kategorien: Idee, Problem, Frage._");
  expect(text).toContain("- **Idee:** Kleinere Tickets schneiden\n");
  expect(text).toContain("- **Problem:** Der Build dauert zu lange\n");
  expect(text).toContain("- **Frage:** Wer entscheidet über Prioritäten?\n");
  expect(text).toContain("- Mehr Pausen\n");
});

test("while the notes are hidden, the category of somebody else's note reaches no browser and no file", async ({
  page,
  browser,
}) => {
  const frames = received(page);
  const wall = await enterCategories(page, { hidden: true, notes: [] });
  await page.getByRole("button", { name: "Neuer Zettel", exact: true }).click();
  await page.getByRole("textbox", { name: "Text des Zettels" }).fill("Annas Idee");
  await page.getByRole("combobox", { name: "Kategorie" }).selectOption({ label: "Idee" });
  await page.keyboard.press("Enter");
  await expect(note(page, "Annas Idee").locator(".app-category")).toHaveText("Kategorie: Idee");
  // the note shows before the wall's echo of it: count from that echo on, it carries her own category
  await expect.poll(() => frames.some((frame) => frame.includes('"type":"ack"'))).toBe(true);
  const before = frames.length;

  // Ben writes in a browser of his own, with a category, and changes it
  const other = await browser.newContext();
  const ben = await other.newPage();
  await ben.goto("/");
  await know(ben, [{ id: wall.wallId, question: QUESTION, as: "Cem" }]);
  await ben.goto(`/w/${wall.wallId}`);
  await ben.locator(".app-surface__ground").waitFor();
  await ben.getByRole("button", { name: "Neuer Zettel", exact: true }).click();
  await ben.getByRole("textbox", { name: "Text des Zettels" }).fill("Bens Sorge");
  await ben.getByRole("combobox", { name: "Kategorie" }).selectOption({ label: "Problem" });
  await ben.keyboard.press("Enter");
  await expect(note(ben, "Bens Sorge").locator(".app-category")).toHaveText("Kategorie: Problem");
  await note(ben, "Bens Sorge").click();
  await ben.getByRole("button", { name: "Bearbeiten" }).click();
  await ben.getByRole("combobox", { name: "Kategorie" }).selectOption({ label: "Frage" });
  await ben.getByRole("button", { name: "Sichern" }).click();
  await expect(note(ben, "Bens Sorge").locator(".app-category")).toHaveText("Kategorie: Frage");

  // Anna learns that one more note is there, and nothing else
  await expect(page.locator(".app-hidden")).toContainText("1");
  const after = frames.slice(before).join("\n");
  expect(after).not.toContain("Bens Sorge");
  expect(after).not.toContain(PROBLEM.id);
  expect(after).not.toContain(QUESTION_CATEGORY.id);
  expect(after).not.toContain('"category"');
  // the counts are of her own notes
  await expect(filter(page).getByRole("button")).toHaveText(["Alle 1", "Idee 1", "Problem 0", "Frage 0"]);
  // her file holds her note with its category, nothing of Ben's
  const { row: item } = await openMore(page);
  const [download] = await Promise.all([page.waitForEvent("download"), item("Als Markdown sichern").click()]);
  const text = await readFile(await download.path(), "utf8");
  expect(text).toContain("- **Idee:** Annas Idee");
  expect(text).not.toContain("**Frage:**");
  expect(text).not.toContain("Bens Sorge");

  // revealing brings Ben's note with its category
  await page.getByRole("button", { name: /^Weiter: Aufdecken/ }).click();
  await page.locator("#app-dlg-reveal").getByRole("button", { name: "Aufdecken" }).click();
  await expect(note(page, "Bens Sorge").locator(".app-category")).toHaveText("Kategorie: Frage");
  await other.close();
});

test("a wall without categories gets them under „Mehr“; a note with a category the wall does not know has none", async ({
  page,
}) => {
  const wall = await enter(page, { hidden: false, notes: ["Eins", "Zwei"] });
  await expect(filter(page)).toHaveCount(0);
  const { row: item } = await openMore(page);
  await item("Kategorien").click();
  const dialog = page.locator("#app-dlg-categories");
  await dialog.getByRole("button", { name: "Gut · Schlecht · Idee" }).click();
  await dialog.getByRole("button", { name: "Übernehmen" }).click();
  await expect(filter(page).getByRole("button")).toHaveText(["Alle 2", "Gut 0", "Schlecht 0", "Idee 0"]);
  // a guest's note with a category the wall does not know is written without one
  const guest = await join(wall.wallId, "Cem");
  await guest.write("Drei", 600, 0, "f".repeat(32));
  await expect(note(page, "Drei")).toBeVisible();
  await expect(note(page, "Drei").locator(".app-category")).toHaveCount(0);
  await guest.leave();
});
