import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { CATALOGUE, METHOD_ORDER, methodTexts } from "@ideabeam/shared";
import i18n from "../i18n";
import { useWalls } from "../store/walls";
import { renderApp } from "../test-app";

const WALL = "ab".repeat(32);
const TOKEN = "cd".repeat(16);

afterEach(() => vi.restoreAllMocks());

const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: /Erst Frage eingeben|Wand anlegen|Wand noch mal anlegen/ }));
const type = (value: string) => fireEvent.change(screen.getByLabelText("Frage"), { target: { value } });

test("the primary action names what is missing: a press says it at the field and focuses it", async () => {
  const fetched = vi.spyOn(globalThis, "fetch");
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  // no question yet: the key waits, without light, and its press leads to the field
  const waiting = screen.getByRole("button", { name: "Erst Frage eingeben" });
  expect(waiting.hasAttribute("data-sb-waiting")).toBe(true);
  submit();
  expect(screen.getByText("Frage fehlt.")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByLabelText("Frage"));

  type("x".repeat(141));
  expect(screen.getByRole("button", { name: "Wand anlegen" }).hasAttribute("data-sb-waiting")).toBe(false);
  submit();
  // between the number and its unit stands U+00A0; the query reads it as a space
  expect(screen.getByText("Frage ist zu lang. Höchstens 140 Zeichen.")).toBeTruthy();
  expect(screen.queryByText("Frage fehlt.")).toBeNull();
  expect(fetched).not.toHaveBeenCalled();
});

test("a wall that could not be made says why, keeps the question, and the action offers to try again", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 429 }));
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  type("Was hält uns auf?");
  submit();
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Von hier wurden gerade zu viele Wände angelegt. Deine Frage ist noch da; versuch es in einer Minute noch mal.",
  );
  expect(screen.getByLabelText<HTMLInputElement>("Frage").value).toBe("Was hält uns auf?");
  expect(screen.getByRole("button", { name: "Wand noch mal anlegen" })).toBeTruthy();
  expect(useWalls.getState().walls).toEqual([]);
  expect(useWalls.getState().adminTokens).toEqual({});
});

test("a wall that was made is known with its admin token, and the app goes to its door", async () => {
  const fetched = vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
    Promise.resolve(
      String(input) === "/api/walls"
        ? new Response(JSON.stringify({ wallId: WALL, adminToken: TOKEN }), { status: 200 })
        : // the wall's view asks for the wall next
          new Response(
            JSON.stringify({ wall: { id: WALL, question: "Was hält uns auf?", createdAt: 1_795_300_000_000 } }),
            { status: 200 },
          ),
    ),
  );
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  type("  Was hält uns auf? ");
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  // „Still sammeln“ unless another method is chosen
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({
    question: "Was hält uns auf?",
    agenda: { items: [{ methodId: "still-sammeln" }] },
  });
  const [wall] = useWalls.getState().walls;
  expect(wall).toMatchObject({ id: WALL, question: "Was hält uns auf?" });
  // nobody has joined yet: the door asks for the name
  expect(wall?.as).toBeUndefined();
  expect(useWalls.getState().adminTokens).toEqual({ [WALL]: TOKEN });
  expect(await screen.findByRole("heading", { level: 1, name: "Was hält uns auf?" })).toBeTruthy();
  expect(screen.getByRole("form", { name: "Beitreten" })).toBeTruthy();
  // the token went nowhere: the request for the wall names its address alone
  expect(fetched.mock.calls.map(([url]) => String(url))).toEqual(["/api/walls", `/api/walls/${WALL}`]);
});

test("a day whose walls are taken says when it goes on, keeps the question, and the action offers to try again", async () => {
  // 01:00 on this machine's clock, whatever its time zone
  const resetsAt = new Date(2026, 10, 23, 1, 0).getTime();
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ error: "BUDGET_SPENT", resetsAt }), { status: 429 }),
  );
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  type("Was hält uns auf?");
  submit();
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Heute sind alle Wände vergeben. Ab 01:00\u00a0Uhr geht es weiter. Deine Frage ist noch da.",
  );
  expect(screen.getByLabelText<HTMLInputElement>("Frage").value).toBe("Was hält uns auf?");
  expect(screen.getByRole("button", { name: "Wand noch mal anlegen" })).toBeTruthy();
  expect(useWalls.getState().walls).toEqual([]);
});

test("the method: „Still sammeln“ is chosen at first, „Freie Wand“ is the last choice, and is asked for by its id", async () => {
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ wallId: WALL, adminToken: TOKEN }))));
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  const group = screen.getByRole("group", { name: "Methode" });
  const options = within(group).getAllByRole<HTMLInputElement>("radio");
  expect(options.map((option) => option.value)).toEqual([
    "still-sammeln",
    "eins-zwei-vier",
    "brainwriting",
    "ideenrunde",
    "kriterien",
    "nutzen-aufwand",
    "schaetzen",
    "gegenposition",
    "entscheidung",
    "ziele",
    "annahmen",
    "rueckblick",
    "was-na-und",
    "scheitern",
    "free",
  ]);
  expect(options.map((option) => option.checked)).toEqual(options.map((_, at) => at === 0));
  // under headings by purpose
  expect(
    within(group)
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual(["Ideen sammeln", "Entscheiden", "Planen und Ziele", "Rückblick", "Risiken", "Ohne festen Ablauf"]);
  fireEvent.click(screen.getByRole("radio", { name: "Freie Wand" }));
  type("Was hält uns auf?");
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({
    question: "Was hält uns auf?",
    agenda: { items: [{ methodId: "free" }] },
  });
});

test("1-2-4-Alle names Liberating Structures in „Mehr dazu“, with the licence and links (stage M4)", async () => {
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  const row = screen.getByRole("radio", { name: "1-2-4-Alle" }).closest("li") as HTMLElement;
  expect(within(row).getByText(/Erst allein, dann zu zweit, dann zu viert denken/)).toBeTruthy();
  fireEvent.click(within(row).getByRole("button", { name: /Mehr dazu/ }));
  expect(within(row).getByRole("heading", { name: "Namensnennung" })).toBeTruthy();
  expect(within(row).getByText(/Keith McCandless, Henri Lipmanowicz und Nancy White/).textContent).toContain(
    "CC BY-SA 4.0",
  );
  expect(
    within(row)
      .getByRole("link", { name: /liberatingstructures\.com/ })
      .getAttribute("href"),
  ).toBe("https://www.liberatingstructures.com");
  expect(
    within(row)
      .getByRole("link", { name: /CC BY-SA 4\.0/ })
      .getAttribute("href"),
  ).toBe("https://creativecommons.org/licenses/by-sa/4.0/");
  // its steps with their form and visibility
  expect(within(row).getByText(/Zu zweit austauschen · zu zweit, Gruppe · 2/)).toBeTruthy();
});

test("a method that estimates asks for its unit, optional, and sends it with the method (stage M3)", async () => {
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ wallId: WALL, adminToken: TOKEN }))));
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  // no unit for a method that does not estimate
  expect(screen.queryByLabelText(/Einheit der Schätzung/)).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Schätzen – Diskutieren – Schätzen" }));
  const unit = screen.getByLabelText<HTMLInputElement>(/Einheit der Schätzung/);
  fireEvent.change(unit, { target: { value: "x".repeat(21) } });
  type("Wie viele Tage braucht der Umzug?");
  submit();
  expect(screen.getByText("Einheit der Schätzung ist zu lang. Höchstens 20 Zeichen.")).toBeTruthy();
  expect(document.activeElement).toBe(unit);
  expect(fetched).not.toHaveBeenCalled();
  fireEvent.change(unit, { target: { value: " Tage " } });
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({
    question: "Wie viele Tage braucht der Umzug?",
    agenda: { items: [{ methodId: "schaetzen", unit: "Tage" }] },
  });
});

test("the unit left empty: the method alone is asked for", async () => {
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ wallId: WALL, adminToken: TOKEN }))));
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  fireEvent.click(screen.getByRole("radio", { name: "Schätzen – Diskutieren – Schätzen" }));
  type("Wie wahrscheinlich ist ein Start im März?");
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({
    question: "Wie wahrscheinlich ist ein Start im März?",
    agenda: { items: [{ methodId: "schaetzen" }] },
  });
});

// The rule of PLAN-METHODEN.md 2: wherever a method is chosen, its short description stands with its name, always
// visible, and a screen reader reads it with the name. The other half: packages/shared, test/methods.test.ts.
test.each(["de", "en"] as const)(
  "every method of the catalogue shows its short description on `/neu` (%s)",
  async (lang) => {
    await i18n.changeLanguage(lang);
    try {
      renderApp("/neu");
      await screen.findByRole("heading", { level: 1, name: lang === "de" ? "Neue Wand" : "New wall" });
      for (const method of METHOD_ORDER) {
        const { name, short } = methodTexts(lang, method);
        const option = screen.getByRole("radio", { name });
        // always visible: no part of „Mehr dazu“, nothing hidden
        const description = screen.getByText(short);
        expect(description.closest("[hidden]")).toBeNull();
        expect(option.getAttribute("aria-describedby")?.split(" ")).toContain(description.id);
        // the facts: the time and the group size, no evidence level (PLAN-METHODEN.md 7, question 5)
        const facts = document.getElementById(`app-method-${method}-facts`)?.textContent ?? "";
        expect(facts).toContain(`${CATALOGUE[method].groupSize[0]}–${CATALOGUE[method].groupSize[1]}`);
      }
    } finally {
      await i18n.changeLanguage("de");
    }
  },
);

test("„Mehr dazu“ is a key of its own: it opens the steps and the result, and chooses nothing", async () => {
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  const free = screen.getByRole<HTMLInputElement>("radio", { name: "Freie Wand" });
  const more = document.querySelector<HTMLButtonElement>('[data-method="still-sammeln"] .app-method__more')!;
  expect(more.getAttribute("aria-expanded")).toBe("false");
  const about = document.getElementById(more.getAttribute("aria-controls")!)!;
  expect(about.hidden).toBe(true);
  fireEvent.click(more);
  expect(more.getAttribute("aria-expanded")).toBe("true");
  expect(about.hidden).toBe(false);
  expect([...about.querySelectorAll("ol > li")].map((step) => step.textContent)).toEqual([
    "Ideen schreiben · allein, verdeckt · 7\u00a0Min.",
    "Aufdecken · alle, alle · 1\u00a0Min.",
    "Bündeln · alle, alle · 6\u00a0Min.",
    "Wählen · allein, nur Summe · 3\u00a0Min.",
    "Ergebnis besprechen · alle, alle · 5\u00a0Min.",
  ]);
  expect(about.textContent).toContain(methodTexts("de", "still-sammeln").result);
  // the method that was chosen stays chosen
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "Still sammeln, bündeln, verdeckt wählen" }).checked).toBe(
    true,
  );
  expect(free.checked).toBe(false);
});

test("a method that begins with fixed fields sends the language of their titles (stage M6)", async () => {
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ wallId: WALL, adminToken: TOKEN }))));
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  fireEvent.click(screen.getByRole("radio", { name: "Annahmen prüfen" }));
  type("Ein Lieferdienst für Ersatzteile");
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({
    question: "Ein Lieferdienst für Ersatzteile",
    agenda: { items: [{ methodId: "annahmen", language: "de" }] },
  });
});

// Stage M7: an agenda of several methods. „Weitere Methode anhängen“ adds an item and puts the focus into the
// choice, which then chooses that item's method; above the choice the agenda as a numbered list, each item with its
// name and short description, its prompt, and keys to move and remove it. No dragging: buttons alone.
test("an agenda of three methods: appended, chosen, given a prompt, moved and removed with keys, sent in its order (stage M7)", async () => {
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ wallId: WALL, adminToken: TOKEN }))));
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  // one method: no list, the choice is „Methode“
  expect(screen.queryByRole("heading", { name: /^Ablauf/ })).toBeNull();
  const add = screen.getByRole("button", { name: "Weitere Methode anhängen" });
  fireEvent.click(add);
  // the focus is in the choice of the second item, on the method it starts with
  const second = screen.getByRole("group", { name: "Methode 2 von 2" });
  expect(document.activeElement).toBe(
    within(second).getByRole("radio", { name: "Still sammeln, bündeln, verdeckt wählen" }),
  );
  fireEvent.click(within(second).getByRole("radio", { name: "Nutzen und Aufwand" }));
  fireEvent.click(add);
  fireEvent.click(
    within(screen.getByRole("group", { name: "Methode 3 von 3" })).getByRole("radio", {
      name: "Scheitern vorwegdenken",
    }),
  );
  // the list: every item with its name and, always, its short description
  const list = screen.getByRole("heading", { name: /^Ablauf/ }).closest("section") as HTMLElement;
  const rows = within(list).getAllByRole("listitem");
  expect(rows.map((row) => row.querySelector(".app-agenda__name")?.textContent)).toEqual([
    "1. Still sammeln, bündeln, verdeckt wählen",
    "2. Nutzen und Aufwand",
    "3. Scheitern vorwegdenken",
  ]);
  for (const [at, method] of (["still-sammeln", "nutzen-aufwand", "scheitern"] as const).entries()) {
    expect(rows[at]?.textContent).toContain(methodTexts("de", method).short);
  }
  // a prompt of its own for the second
  fireEvent.change(screen.getByLabelText(/Frage für Methode 2/), { target: { value: "  Was zuerst? " } });
  // the third moves up: the focus goes with it, to the same key in its new place
  const up = screen.getByRole("button", { name: "Nach oben: 3. Scheitern vorwegdenken" });
  fireEvent.click(up);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Nach oben: 2. Scheitern vorwegdenken" }));
  // the first cannot move up: the key stays, and does nothing
  const firstUp = screen.getByRole("button", { name: "Nach oben: 1. Still sammeln, bündeln, verdeckt wählen" });
  expect(firstUp.getAttribute("aria-disabled")).toBe("true");
  // a fourth, removed again
  fireEvent.click(add);
  fireEvent.click(screen.getByRole("button", { name: "Entfernen: 4. Still sammeln, bündeln, verdeckt wählen" }));
  expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  type("Was hält uns auf?");
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({
    question: "Was hält uns auf?",
    agenda: {
      items: [
        { methodId: "still-sammeln" },
        { methodId: "scheitern" },
        { methodId: "nutzen-aufwand", prompt: "Was zuerst?" },
      ],
    },
  });
});

test("an agenda holds eight methods at most: then „Weitere Methode anhängen“ says so and adds none (stage M7)", async () => {
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  const add = screen.getByRole("button", { name: "Weitere Methode anhängen" });
  for (let n = 0; n < 9; n += 1) fireEvent.click(add);
  const list = screen.getByRole("heading", { name: /^Ablauf/ }).closest("section") as HTMLElement;
  expect(within(list).getAllByRole("listitem")).toHaveLength(8);
  expect(add.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByText("Höchstens 8 Methoden: Entferne eine, um eine andere anzuhängen.")).toBeTruthy();
});

test("„Brainwriting 6-3-5“ asks for the time of a writing round, 2 to 10 minutes, and sends it with the method", async () => {
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ wallId: WALL, adminToken: TOKEN }))));
  renderApp("/neu");
  await screen.findByRole("heading", { level: 1, name: "Neue Wand" });
  expect(screen.queryByLabelText("Zeit je Schreibrunde")).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Brainwriting 6-3-5" }));
  const minutes = screen.getByLabelText<HTMLSelectElement>("Zeit je Schreibrunde");
  expect(minutes.value).toBe("5");
  expect([...minutes.options].map((option) => option.value)).toEqual(["2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  fireEvent.change(minutes, { target: { value: "3" } });
  type("Wie bekommen wir mehr Leute zum Treffen?");
  submit();
  await waitFor(() => expect(useWalls.getState().walls).toHaveLength(1));
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({
    question: "Wie bekommen wir mehr Leute zum Treffen?",
    agenda: { items: [{ methodId: "brainwriting", minutes: 3 }] },
  });
});
