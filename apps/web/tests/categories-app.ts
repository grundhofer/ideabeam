// What the end-to-end tests of the note categories share (PLAN.md 7.2, no. 38): a wall that has categories, with notes
// that carry them, written by somebody who has left.
import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { join, know, lookAt, makeWall, QUESTION } from "./app";

const id = () => randomBytes(16).toString("hex");

/** The categories of „Idee · Problem · Frage“, as the template makes them. */
export const IDEA = { id: id(), word: "Idee", sign: "flash" };
export const PROBLEM = { id: id(), word: "Problem", sign: "warning" };
export const QUESTION_CATEGORY = { id: id(), word: "Frage", sign: "help" };
export const CATEGORIES = [IDEA, PROBLEM, QUESTION_CATEGORY];

/** Notes of a wall with categories: two ideas, a problem, a question, and one without a category. */
export const SORTED: Array<{ text: string; category?: string }> = [
  { text: "Kleinere Tickets schneiden", category: IDEA.id },
  { text: "Der Build dauert zu lange", category: PROBLEM.id },
  { text: "Wer entscheidet über Prioritäten?", category: QUESTION_CATEGORY.id },
  { text: "Fokuszeit am Vormittag", category: IDEA.id },
  { text: "Mehr Pausen" },
];

/** Makes a wall with the three categories and goes onto it as its moderation; Ben wrote `notes` and has left. As its
 *  surface or its list; open unless `hidden`. */
export async function enterCategories(
  page: Page,
  options: { view?: "surface" | "list"; notes?: typeof SORTED; hidden?: boolean } = {},
) {
  const { view = "surface", notes = SORTED, hidden = false } = options;
  const wall = await makeWall(page, QUESTION, { hidden, categories: CATEGORIES });
  const ben = await join(wall.wallId, "Ben");
  for (const [n, one] of notes.entries())
    await ben.write(one.text, -376 + (n % 3) * 256, -180 + Math.floor(n / 3) * 200, one.category);
  await ben.leave();
  await know(page, [{ id: wall.wallId, question: QUESTION, as: "Anna", adminToken: wall.adminToken }]);
  await lookAt(page, view);
  await page.goto(`/w/${wall.wallId}`);
  await page.locator(".app-surface__ground, .app-list").waitFor();
  await expect(page.locator(".app-note, .app-list__row")).toHaveCount(hidden ? 0 : notes.length);
  return wall;
}
