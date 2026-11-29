// „Eigene Felder“ on `/neu` (PLAN.md 7.2, no. 40, components/CustomFieldsEditor.tsx): the choice after the six
// templates, two empty fields to begin with, fields added, moved and removed by buttons, taken from a template in the
// browser's language, every fault at its field, and the request with the fields' titles and prompts.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useWalls } from "../store/walls";
import { renderApp } from "../test-app";

const WALL = "ab".repeat(32);
const TOKEN = "cd".repeat(16);

afterEach(() => vi.restoreAllMocks());

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Wand anlegen" }));

function made() {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((input) =>
      Promise.resolve(
        String(input) === "/api/walls"
          ? new Response(JSON.stringify({ wallId: WALL, adminToken: TOKEN }), { status: 200 })
          : new Response(JSON.stringify({ wall: { id: WALL, question: "Q", createdAt: 1 } }), { status: 200 }),
      ),
    );
}

async function chooseCustom() {
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  type("Frage", "Wie lief der Sprint?");
  fireEvent.click(screen.getByRole("radio", { name: "Eigene Felder" }));
  return screen.getByRole("group", { name: "Deine Felder" });
}

const titles = () =>
  [...document.querySelectorAll<HTMLInputElement>('input[id^="app-template-custom-title-"]')].map(
    (input) => input.value,
  );

test("„Eigene Felder“ stands after the templates, begins with two empty fields and goes with the request as typed", async () => {
  const fetched = made();
  const group = await chooseCustom();
  expect(within(group).getAllByRole("textbox", { name: /^Titel von Feld/u })).toHaveLength(2);
  type("Titel von Feld 1", " Was lief gut ");
  type("Hinweis zu Feld 1 (optional)", "Woran erinnern wir uns gern?");
  type("Titel von Feld 2", "Was hakte");
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({
    question: "Wie lief der Sprint?",
    agenda: { items: [{ methodId: "still-sammeln" }] },
    template: {
      id: "eigene",
      language: "de",
      fields: [
        { title: "Was lief gut", prompt: "Woran erinnern wir uns gern?" },
        { title: "Was hakte", prompt: "" },
      ],
    },
  });
});

test("says at the field when a title is missing or doubled or a prompt too long, and sends nothing", async () => {
  const fetched = made();
  await chooseCustom();
  type("Titel von Feld 1", "Gut");
  type("Titel von Feld 2", "gut ");
  submit();
  expect(await screen.findByText("„gut“ gibt es schon. Gib jedem Feld einen eigenen Titel.")).toBeTruthy();
  expect(document.activeElement?.id).toBe("app-template-custom-title-2");
  type("Titel von Feld 2", "");
  submit();
  expect(await screen.findByText(/Titel von Feld 2/u, { selector: ".sb-field__error" })).toBeTruthy();
  type("Titel von Feld 2", "Schlecht");
  type("Hinweis zu Feld 2 (optional)", "x".repeat(121));
  submit();
  expect(await screen.findByText(/120/u, { selector: ".sb-field__error" })).toBeTruthy();
  expect(document.activeElement?.id).toBe("app-template-custom-prompt-2");
  expect(fetched).not.toHaveBeenCalled();
});

test("adds up to eight fields, moves them up and down with the focus, removes down to two", async () => {
  await chooseCustom();
  type("Titel von Feld 1", "A");
  type("Titel von Feld 2", "B");
  for (let n = 3; n <= 8; n++) fireEvent.click(screen.getByRole("button", { name: "Feld hinzufügen" }));
  expect(titles()).toHaveLength(8);
  expect(screen.queryByRole("button", { name: "Feld hinzufügen" })).toBeNull();
  expect(screen.getByText(/^Höchstens 8\u00a0Felder: Entferne eines/u, { normalizer: (text) => text })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Nach unten: Feld 1" }));
  expect(titles().slice(0, 2)).toEqual(["B", "A"]);
  await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Nach unten: Feld 2"));
  fireEvent.click(screen.getByRole("button", { name: "Nach oben: Feld 2" }));
  expect(titles().slice(0, 2)).toEqual(["A", "B"]);
  // the first cannot move up: the key stays and says so
  expect(screen.getByRole("button", { name: "Nach oben: Feld 1" }).getAttribute("aria-disabled")).toBe("true");
  for (let n = 8; n > 2; n--) fireEvent.click(screen.getByRole("button", { name: `Entfernen: Feld ${n}` }));
  expect(titles()).toEqual(["A", "B"]);
  expect(screen.getByRole("button", { name: "Entfernen: Feld 1" }).getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Entfernen: Feld 1" }));
  expect(titles()).toEqual(["A", "B"]);
});

test("takes the fields of a template in the browser's language, to be edited", async () => {
  const fetched = made();
  await chooseCustom();
  fireEvent.change(screen.getByLabelText("Mit einer Vorlage beginnen"), { target: { value: "retro" } });
  fireEvent.click(screen.getByRole("button", { name: "In die Felder kopieren" }));
  expect(titles()).toEqual(["Gut", "Schlecht", "Idee", "Danke"]);
  // nothing typed was replaced: nothing to undo
  expect(screen.queryByRole("button", { name: "Rückgängig" })).toBeNull();
  type("Titel von Feld 4", "Dank");
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  const body = JSON.parse(String(fetched.mock.calls[0]?.[1]?.body)) as {
    template: { fields: Array<{ title: string; prompt: string }> };
  };
  expect(body.template.fields.map((field) => field.title)).toEqual(["Gut", "Schlecht", "Idee", "Dank"]);
  expect(body.template.fields[0]?.prompt).toBe("Was lief gut und soll bleiben?");
});

test("copying a template over typed fields says so and „Rückgängig“ brings them back, until the list changes", async () => {
  made();
  await chooseCustom();
  type("Titel von Feld 1", "Kosten");
  type("Hinweis zu Feld 1 (optional)", "Was kostet es?");
  type("Titel von Feld 2", "Nutzen");
  fireEvent.change(screen.getByLabelText("Mit einer Vorlage beginnen"), { target: { value: "retro" } });
  fireEvent.click(screen.getByRole("button", { name: "In die Felder kopieren" }));
  expect(titles()).toEqual(["Gut", "Schlecht", "Idee", "Danke"]);
  expect(screen.getByText("Deine bisherigen Felder sind ersetzt.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
  expect(titles()).toEqual(["Kosten", "Nutzen"]);
  expect((screen.getByLabelText("Hinweis zu Feld 1 (optional)") as HTMLInputElement).value).toBe("Was kostet es?");
  await waitFor(() => expect(document.activeElement?.id).toBe("app-template-custom-title-1"));
  expect(screen.queryByRole("button", { name: "Rückgängig" })).toBeNull();
  expect(screen.getByText("Deine bisherigen Felder sind zurück.")).toBeTruthy();
  // copied again and then edited: the offer ends with the edit
  fireEvent.click(screen.getByRole("button", { name: "In die Felder kopieren" }));
  expect(screen.getByRole("button", { name: "Rückgängig" })).toBeTruthy();
  type("Titel von Feld 4", "Dank");
  expect(screen.queryByRole("button", { name: "Rückgängig" })).toBeNull();
  expect(titles()).toEqual(["Gut", "Schlecht", "Idee", "Dank"]);
});

test("the preview in its row draws the fields as typed, and „Ohne Vorlage“ sends none", async () => {
  const fetched = made();
  await chooseCustom();
  type("Titel von Feld 1", "Kosten");
  const row = document.querySelector('[data-template="eigene"]') as HTMLElement;
  expect(row.querySelector(".app-template__boxes")?.textContent).toBe("KostenFeld 2");
  fireEvent.click(screen.getByRole("radio", { name: "Ohne Vorlage" }));
  expect(screen.queryByRole("group", { name: "Deine Felder" })).toBeNull();
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).not.toHaveProperty("template");
});
