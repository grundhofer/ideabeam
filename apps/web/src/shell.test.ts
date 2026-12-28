import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { name } from "../sebaro.product.json";
import de from "./i18n/de.json";

// the tests run from the app's folder (jsdom gives a module no file address of its own)
const page = readFileSync("index.html", "utf8");

test("the shell carries the German title of the start, a description for the search result, and both for link previews", () => {
  const title = de.app.title.replace("{{view}}", de.landing.tab).replace("{{app}}", name);
  const description = /<meta\s+name="description"\s+content="([^"]+)"/.exec(page)?.[1] ?? "";
  expect(page).toContain(`<title>${title}</title>`);
  expect(page).toContain(`<meta property="og:title" content="${title}" />`);
  expect(page).toMatch(/<meta\s+property="og:description"/);
  expect(page.split(`content="${description}"`)).toHaveLength(3);
  // no longer than a search result shows
  expect(title.length).toBeLessThanOrEqual(60);
  expect(description.length).toBeGreaterThan(60);
  expect(description.length).toBeLessThanOrEqual(155);
  // the same file answers every shared address: it may not name one
  expect(page).not.toMatch(/property="og:url"|rel="canonical"/);
});
