// „Vorlage“ on `/neu` (PLAN.md 7.2, no. 36, components/TemplateChoice.tsx): „Ohne Vorlage“ first and chosen, every
// template with its short description and its fields; the chosen one goes with the request in the browser's language;
// a first method with fields of its own takes none, and a line says why.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { TEMPLATE_IDS, templateTexts } from "@ideabeam/shared";
import { useWalls } from "../store/walls";
import { renderApp } from "../test-app";

const WALL = "ab".repeat(32);
const TOKEN = "cd".repeat(16);

afterEach(() => vi.restoreAllMocks());

const type = (value: string) => fireEvent.change(screen.getByLabelText("Frage"), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Wand anlegen" }));

function made() {
  return vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
    Promise.resolve(
      String(input) === "/api/walls"
        ? new Response(JSON.stringify({ wallId: WALL, adminToken: TOKEN }), { status: 200 })
        : new Response(JSON.stringify({ wall: { id: WALL, question: "Wie lief es?", createdAt: 1 } }), {
            status: 200,
          }),
    ),
  );
}

test("„Ohne Vorlage“ is chosen; every template stands with its short description and its fields, never as a bare name", async () => {
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  const group = screen.getByRole("group", { name: "Vorlage" });
  expect(within(group).getByRole<HTMLInputElement>("radio", { name: "Ohne Vorlage" }).checked).toBe(true);
  for (const template of TEMPLATE_IDS) {
    const texts = templateTexts("de", template);
    const option = within(group).getByRole("radio", { name: texts.name });
    const described = (option.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(described).toContain(texts.short);
    for (const field of Object.values(texts.fields)) expect(described).toContain(field.title);
  }
  // our own wording: no third party's canvas by its name
  expect(group.textContent).not.toMatch(/canvas|swot/iu);
});

test("the chosen template goes with the request, in the browser's language", async () => {
  const fetched = made();
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  type("Wie lief es?");
  fireEvent.click(screen.getByRole("radio", { name: "Rückblick: Gut, Schlecht, Idee, Danke" }));
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({
    question: "Wie lief es?",
    agenda: { items: [{ methodId: "still-sammeln" }] },
    template: { id: "retro", language: "de" },
  });
});

test("a first method with fields of its own takes no template, and a line says why", async () => {
  const fetched = made();
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  type("Ein Lieferdienst");
  fireEvent.click(screen.getByRole("radio", { name: "Geschäftsidee auf einer Seite" }));
  fireEvent.click(screen.getByRole("radio", { name: "Annahmen prüfen" }));
  expect(screen.queryByRole("group", { name: "Vorlage" })).toBeNull();
  expect(screen.getByTestId("template-own").textContent).toBe(
    "„Annahmen prüfen“ bringt eigene Felder mit, darum gibt es hier keine Vorlage.",
  );
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).not.toHaveProperty("template");
});
