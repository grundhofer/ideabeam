// The note categories at a wall in jsdom (PLAN.md 7.2, no. 38): a note's sign and word on the surface and in the list,
// the choice of a category when a note is written or changed, the filter with its counts, and the moderation's dialog
// „Kategorien“. The Worker's answers are the test's; two real browsers: tests/categories.spec.ts.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import {
  NO_CLOCK,
  PROTOCOL_VERSION,
  type Category,
  type ClientCommand,
  type Note,
  type Participant,
  type ServerEvent,
} from "@ideabeam/shared";
import { useWalls } from "../store/walls";
import { renderApp } from "../test-app";
import { fakeSockets, nextSocket, type FakeWebSocket } from "../test-socket";
import { OPEN_SYNC } from "../test-steps";
import { categoryFaults, fromTemplate, nextSign, TEMPLATES } from "../lib/categories";

const WALL = "ab".repeat(32);
const TOKEN = "cd".repeat(16);
const QUESTION = "Was hält uns auf?";
const ME = "1".repeat(32);
const BEN = "2".repeat(32);

const IDEA: Category = { id: "e1".repeat(16), word: "Idee", sign: "flash" };
const PROBLEM: Category = { id: "e2".repeat(16), word: "Problem", sign: "warning" };

const anna = (role: Participant["role"] = "member"): Participant => ({ id: ME, name: "Anna", role, online: true });

const sync = (participants: Participant[], notes: Note[], categories: Category[] = [IDEA, PROBLEM]): ServerEvent => ({
  type: "sync",
  protocolVersion: PROTOCOL_VERSION,
  serverNow: 1_795_300_000_000,
  wall: { id: WALL, question: QUESTION, createdAt: 1_795_300_000_000 },
  participants,
  you: { participantId: ME },
  seq: notes.length,
  ...OPEN_SYNC,
  categories,
  hidden: 0,
  clock: NO_CLOCK,
  notes,
  groups: [],
  arrangeRun: null,
  votes: [],
  ballot: null,
  voted: 0,
  results: [],
  teams: null,
  manual: [],
  turns: [],
  sheet: null,
});

const note = (n: number, text: string, category?: Category, authorId = ME): Note => ({
  id: n.toString(16).padStart(32, "0"),
  mine: authorId === ME,
  text,
  x: n * 256,
  y: 0,
  groupId: null,
  createdAt: 1_795_300_000_000 + n,
  updatedAt: 1_795_300_000_000 + n,
  ...(category === undefined ? {} : { category: category.id }),
});

const NOTES = [note(1, "Kleinere Tickets", IDEA), note(2, "Der Build ist langsam", PROBLEM, BEN), note(3, "Kaffee")];

const notesShown = () =>
  within(screen.getByRole("listbox", { name: "Zettel auf der Fläche" }))
    .queryAllByRole("option")
    .map((option) => option.textContent);
const inMore = (name: string) => screen.queryByRole("menuitem", { name, hidden: true });
const sent = (socket: FakeWebSocket, type: ClientCommand["type"]) => socket.sent.filter((frame) => frame.type === type);

beforeEach(() => {
  fakeSockets();
  vi.spyOn(globalThis, "fetch").mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ wall: { id: WALL, question: QUESTION, createdAt: 1 } }))),
  );
  localStorage.setItem("ideabeam-view", "surface");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

async function join() {
  renderApp(`/w/${WALL}`);
  fireEvent.change(await screen.findByLabelText("Dein Name"), { target: { value: "Anna" } });
  fireEvent.click(screen.getByRole("button", { name: "Beitreten" }));
  return nextSocket();
}

/** jsdom has no modal dialog: a dialog opens and closes by its attribute here. */
function modalDialogs() {
  const proto = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  const had = { showModal: proto.showModal, close: proto.close };
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  onTestFinished(() => {
    Object.assign(proto, had);
  });
}

test("a note says its category as sign and word; the filter shows one category's notes, with how many each has", async () => {
  const socket = await join();
  socket.tell(sync([anna()], NOTES));
  await waitFor(() => expect(notesShown()).toHaveLength(3));
  expect(notesShown()).toEqual([
    "Kleinere Tickets Deiner Kategorie: Idee",
    "Der Build ist langsam Kategorie: Problem",
    "Kaffee Deiner",
  ]);
  const filter = within(screen.getByRole("group", { name: "Nur zeigen" }));
  expect(filter.getAllByRole("button").map((chip) => chip.getAttribute("aria-label"))).toEqual([
    "Alle, 3\u00a0Zettel",
    "Idee, 1\u00a0Zettel",
    "Problem, 1\u00a0Zettel",
  ]);
  fireEvent.click(filter.getByRole("button", { name: "Problem, 1\u00a0Zettel" }));
  expect(filter.getByRole("button", { name: "Problem, 1\u00a0Zettel" }).getAttribute("aria-pressed")).toBe("true");
  expect(notesShown()).toEqual(["Der Build ist langsam Kategorie: Problem"]);
  // said to a screen reader
  await waitFor(() =>
    expect(
      [...document.querySelectorAll('.sb-visually-hidden[role="status"]')].map((one) => one.textContent),
    ).toContain("Gezeigt: nur „Problem“, 1\u00a0Zettel."),
  );

  // a new note under the filter gets its category, so it stays in sight
  fireEvent.click(screen.getByRole("button", { name: "Neuer Zettel" }));
  const pick = screen.getByRole<HTMLSelectElement>("combobox", { name: "Kategorie" });
  expect(pick.value).toBe(PROBLEM.id);
  fireEvent.change(screen.getByRole("textbox", { name: "Text des Zettels" }), { target: { value: "Flaky Tests" } });
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Text des Zettels" }), { key: "Enter" });
  expect(sent(socket, "note.create").at(-1)).toMatchObject({ text: "Flaky Tests", category: PROBLEM.id });
  expect(notesShown()).toEqual(["Der Build ist langsam Kategorie: Problem", "Flaky Tests Deiner Kategorie: Problem"]);

  // the category taken away: its filter ends, every note shows, none says it
  socket.tell({ type: "categories.changed", seq: 4, categories: [IDEA] });
  await waitFor(() => expect(notesShown()).toHaveLength(4));
  expect(notesShown()).toEqual([
    "Kleinere Tickets Deiner Kategorie: Idee",
    "Der Build ist langsam",
    "Kaffee Deiner",
    "Flaky Tests Deiner",
  ]);
});

test("a note's category is chosen when it is changed, by keyboard too: Tab to the choice, Enter saves", async () => {
  const socket = await join();
  socket.tell(sync([anna()], NOTES));
  await waitFor(() => expect(notesShown()).toHaveLength(3));
  fireEvent.click(screen.getByRole("radio", { name: "Liste" }));
  const list = within(screen.getByRole("region", { name: "Liste" }));
  // the category stands in the row's meta line
  expect(list.getByText("Kleinere Tickets").closest("li")?.textContent).toContain("Kategorie: Idee");
  fireEvent.click(list.getAllByRole("menuitem", { name: "Bearbeiten", hidden: true })[0]!);
  const pick = screen.getByRole<HTMLSelectElement>("combobox", { name: "Kategorie" });
  expect(pick.value).toBe(IDEA.id);
  expect([...pick.options].map((option) => option.text)).toEqual(["Ohne Kategorie", "Idee", "Problem"]);
  fireEvent.change(pick, { target: { value: PROBLEM.id } });
  fireEvent.keyDown(pick, { key: "Enter" });
  expect(sent(socket, "note.update").at(-1)).toMatchObject({
    noteId: NOTES[0]!.id,
    text: "Kleinere Tickets",
    category: PROBLEM.id,
  });
  // none: null
  fireEvent.click(list.getAllByRole("menuitem", { name: "Bearbeiten", hidden: true })[0]!);
  fireEvent.change(screen.getByRole("combobox", { name: "Kategorie" }), { target: { value: "" } });
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Kategorie" }), { key: "Enter" });
  expect(sent(socket, "note.update").at(-1)).toMatchObject({ category: null });
});

test("a wall without categories offers no choice and no filter", async () => {
  const socket = await join();
  socket.tell(sync([anna()], [note(1, "Eins")], []));
  await waitFor(() => expect(notesShown()).toHaveLength(1));
  expect(screen.queryByRole("group", { name: "Nur zeigen" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Neuer Zettel" }));
  expect(screen.queryByRole("combobox", { name: "Kategorie" })).toBeNull();
  // and only the moderation finds „Kategorien“
  expect(inMore("Kategorien")).toBeNull();
});

test("„Kategorien“: the moderation takes a template and applies it; taking away what notes carry asks first", async () => {
  modalDialogs();
  useWalls.getState().keepToken(WALL, TOKEN);
  const socket = await join();
  socket.tell(sync([anna("admin")], NOTES, []));
  await waitFor(() => expect(notesShown()).toHaveLength(3));

  fireEvent.click(inMore("Kategorien")!);
  let dialog = within(document.getElementById("app-dlg-categories")!);
  expect(dialog.getByText("Noch keine Kategorien. Wähle einen Vorschlag oder füge eine hinzu.")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Idee · Problem · Frage" }));
  expect(dialog.getAllByRole("textbox").map((field) => (field as HTMLInputElement).value)).toEqual([
    "Idee",
    "Problem",
    "Frage",
  ]);
  // a word twice is said at its field, and nothing is sent
  fireEvent.change(dialog.getByRole("textbox", { name: "Wort 3" }), { target: { value: " idee" } });
  fireEvent.click(dialog.getByRole("button", { name: "Übernehmen" }));
  expect(dialog.getByText("„idee“ steht zweimal. Jede Kategorie braucht ein eigenes Wort.")).toBeTruthy();
  expect(sent(socket, "admin.categories.set")).toHaveLength(0);
  fireEvent.change(dialog.getByRole("textbox", { name: "Wort 3" }), { target: { value: "Frage" } });
  fireEvent.change(dialog.getByRole("combobox", { name: "Zeichen 3" }), { target: { value: "star" } });
  fireEvent.click(dialog.getByRole("button", { name: "Übernehmen" }));
  const set = sent(socket, "admin.categories.set").at(-1);
  expect(set?.type === "admin.categories.set" && set.categories.map(({ word, sign }) => [word, sign])).toEqual([
    ["Idee", "flash"],
    ["Problem", "warning"],
    ["Frage", "star"],
  ]);
  // nothing shows before the wall has said so
  expect(screen.queryByRole("group", { name: "Nur zeigen" })).toBeNull();
  const made = set?.type === "admin.categories.set" ? set.categories : [];
  socket.tell({ type: "categories.changed", seq: 4, categories: made });
  await waitFor(() => expect(screen.getByRole("group", { name: "Nur zeigen" })).toBeTruthy());

  // a note carries „Problem“: taking it away asks, and says how many lose it
  socket.tell({
    type: "note.updated",
    seq: 5,
    noteId: NOTES[0]!.id,
    text: "Kleinere Tickets",
    updatedAt: 2,
    category: made[1]!.id,
  });
  fireEvent.click(inMore("Kategorien")!);
  dialog = within(document.getElementById("app-dlg-categories")!);
  fireEvent.click(dialog.getByRole("button", { name: "Kategorie 2 entfernen" }));
  fireEvent.click(dialog.getByRole("button", { name: "Übernehmen" }));
  dialog = within(document.getElementById("app-dlg-categories")!);
  expect(dialog.getByText(/^1.Zettel trägt „Problem“ und verliert die Kategorie\. Sein Text bleibt\.$/)).toBeTruthy();
  const before = sent(socket, "admin.categories.set").length;
  fireEvent.click(dialog.getByRole("button", { name: "Entfernen" }));
  expect(sent(socket, "admin.categories.set")).toHaveLength(before + 1);
  const after = sent(socket, "admin.categories.set").at(-1);
  expect(after?.type === "admin.categories.set" && after.categories.map((one) => one.word)).toEqual(["Idee", "Frage"]);
});

test("the form's rules: templates in the browser's words, a new row's sign, what is wrong", () => {
  const ideas = fromTemplate(TEMPLATES[0]!, (key) => key.toUpperCase());
  expect(ideas.map((one) => [one.word, one.sign])).toEqual([
    ["IDEA", "flash"],
    ["PROBLEM", "warning"],
    ["QUESTION", "help"],
  ]);
  expect(new Set(ideas.map((one) => one.id)).size).toBe(3);
  expect(nextSign(ideas, ["flash", "warning", "help", "star"])).toBe("star");
  expect(categoryFaults(ideas)).toBeNull();
  expect(
    categoryFaults([
      { ...IDEA, word: "  " },
      { ...PROBLEM, word: "x".repeat(25) },
      { id: "e3".repeat(16), word: "IDEE", sign: "pin" },
      { id: "e4".repeat(16), word: "idee", sign: "pin" },
    ]),
  ).toEqual({ [IDEA.id]: "missing", [PROBLEM.id]: "tooLong", ["e4".repeat(16)]: "twice" });
});
