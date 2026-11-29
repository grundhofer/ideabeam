// „Eigene Felder“ in the browser (PLAN.md 7.2, no. 40): the drafts of the form and the request they become, the faults
// by row, starting from a wall's template, and the fields of a custom template as the wall shows them and hands them
// to a provider asked with the moderation's own key: the prompts as typed, in any language of the browser.
import { expect, test } from "vitest";
import { templateFields, type Note } from "@ideabeam/shared";
import {
  draftFaults,
  fieldsFromTemplate,
  firstFields,
  pickOf,
  requestOf,
  type CustomFieldDraft,
} from "./custom-fields";
import { fieldsOf, fieldThemesOf } from "./fields";

const id = (c: string) => c.repeat(32);
const OWN = templateFields(
  {
    id: "eigene",
    language: "de",
    fields: [
      { title: "Kosten", prompt: "Was kostet es?" },
      { title: "Kanäle", prompt: "" },
    ],
  },
  [id("a"), id("b")],
  0,
  1,
);
const draft = (title: string, prompt = ""): CustomFieldDraft => ({ id: `${title}-${prompt}`, title, prompt });

test("begins with two empty rows, takes a template's fields in the browser's language, starts from the wall's own", () => {
  expect(firstFields().map(({ title, prompt }) => [title, prompt])).toEqual([
    ["", ""],
    ["", ""],
  ]);
  expect(fieldsFromTemplate("en", "retro").map((field) => field.title)).toEqual(["Good", "Bad", "Idea", "Thanks"]);
  expect(fieldsFromTemplate("de", "retro")[0]?.prompt).toBe("Was lief gut und soll bleiben?");
  expect(pickOf(null)).toEqual({ pick: null, fields: [] });
  expect(pickOf(templateFields({ id: "retro", language: "de" }, ["1", "2", "3", "4"].map(id), 0, 1).template)).toEqual({
    pick: "retro",
    fields: [],
  });
  const own = pickOf(OWN.template);
  expect(own.pick).toBe("eigene");
  expect(own.fields.map(({ title, prompt }) => [title, prompt])).toEqual([
    ["Kosten", "Was kostet es?"],
    ["Kanäle", ""],
  ]);
});

test("names the faults by row and makes the request with the words trimmed", () => {
  expect(draftFaults([draft("A"), draft("B")])).toBeNull();
  expect(draftFaults([draft(""), draft("A"), draft(" a "), draft("B", "x".repeat(121))])).toEqual({
    "-": { title: "missing" },
    " a -": { title: "twice" },
    [`B-${"x".repeat(121)}`]: { prompt: "tooLong" },
  });
  expect(requestOf(null, [], "de")).toBeNull();
  expect(requestOf("retro", [draft("A")], "en")).toEqual({ id: "retro", language: "en" });
  expect(requestOf("eigene", [draft(" A ", " p "), draft("B")], "en")).toEqual({
    id: "eigene",
    language: "en",
    fields: [
      { title: "A", prompt: "p" },
      { title: "B", prompt: "" },
    ],
  });
});

test("shows a custom field's prompt as typed in any language, and hands the fields to a provider with it", () => {
  const notes: Note[] = [];
  const shown = fieldsOf(OWN.template, { notes, groups: OWN.groups }, "Ohne Titel", "en");
  expect(shown.map((field) => [field.title, field.prompt, field.fill])).toEqual([
    ["Kosten", "Was kostet es?", "empty"],
    ["Kanäle", "", "empty"],
  ]);
  expect(fieldThemesOf(OWN.template, OWN.groups)).toEqual([
    { groupId: id("a"), title: "Kosten", description: "Was kostet es?" },
    { groupId: id("b"), title: "Kanäle", description: "" },
  ]);
});
