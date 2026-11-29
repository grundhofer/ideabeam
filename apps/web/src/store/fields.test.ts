// „In Felder ordnen“ and the template's fields in the moderation's browser (PLAN.md 7.2, no. 36): the arithmetic of
// lib/fields.ts (the fields as the wall shows them, where the notes of a proposal go inside their fields, the preview),
// and the run in store/arrange.ts with the wall's real store and socket against a WebSocket of the test: asked at the
// Worker's `/fields` or, with the moderation's own key, of the provider with the fields as the themes; the preview;
// „Anwenden“ as `admin.fields.apply`; a proposal that places nothing.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeAsk, type ModelRequest } from "@ideabeam/arrange";
import {
  NO_CLOCK,
  PROTOCOL_VERSION,
  shown,
  templateFields,
  type ClientCommand,
  type Note,
  type Participant,
  type ServerEvent,
} from "@ideabeam/shared";
import "../lib/key-run";
import { fieldMarks, fieldsArrangementOf, fieldsOf, fieldsPreviewOf, fieldState, fillWord } from "../lib/fields";
import { rejectKey } from "../lib/rejected";
import i18n from "../i18n";
import { fakeSockets, nextSocket, type FakeWebSocket } from "../test-socket";
import { OPEN_SYNC } from "../test-steps";
import { useArrange } from "./arrange";
import { useOwnKey } from "./key";
import { useWall } from "./wall";
import { useWalls } from "./walls";

const WALL = "ab".repeat(32);
const TOKEN = "cd".repeat(16);
const ME = "1".repeat(32);
const ANNA: Participant = { id: ME, name: "Anna", role: "admin", online: true };
const MISTRAL = "https://api.eu.mistral.ai/v1/chat/completions";

const id = (n: number) => n.toString(16).padStart(32, "0");
const note = (n: number, text: string, more: Partial<Note> = {}): Note => ({
  id: id(n),
  mine: false,
  text,
  x: 4000 + n * 300,
  y: 4000,
  groupId: null,
  createdAt: n,
  updatedAt: n,
  ...more,
});
// „Rückblick: Gut, Schlecht, Idee, Danke“, the fields' groups with the ids a to d
const RETRO = templateFields(
  { id: "retro", language: "de" },
  ["a", "b", "c", "d"].map((c) => c.repeat(32)),
  0,
  1,
);
const [GOOD, BAD] = RETRO.groups;
const NOTES = [note(1, "Gut: das Team"), note(2, "Schlecht: die Technik"), note(3, "Wetter")];

const sync = (notes: Note[] = NOTES): ServerEvent => ({
  type: "sync",
  protocolVersion: PROTOCOL_VERSION,
  serverNow: 1_795_300_000_000,
  wall: { id: WALL, question: "Wie lief es?", createdAt: 1_795_300_000_000 },
  participants: [ANNA],
  you: { participantId: ME },
  seq: notes.length + 4,
  ...OPEN_SYNC,
  hidden: 0,
  clock: NO_CLOCK,
  notes,
  groups: RETRO.groups,
  arrangeRun: null,
  votes: [],
  ballot: null,
  voted: 0,
  results: [],
  teams: null,
  manual: [],
  turns: [],
  sheet: null,
  categories: [],
  template: RETRO.template,
});

const PROPOSAL = {
  groups: [
    { title: "Gut", noteIds: [id(1)] },
    { title: "Schlecht", noteIds: [id(2)] },
  ],
  loose: [id(3)],
};
const ANSWER = {
  proposal: PROPOSAL,
  fieldIds: [GOOD?.id, BAD?.id],
  cost: { neurons: 4, calls: 1, inputTokens: 300, outputTokens: 20 },
  partial: false,
  runsLeft: 5,
  model: "stand-in",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** What the Worker answers to „In Felder ordnen“: set by each test. */
let fields: () => Promise<Response> = () => Promise.resolve(json(200, ANSWER));
let requests: Array<{ url: string; init: RequestInit }> = [];

/** What a provider's model answers: the package's stand-in, in the shape of a chat completion. */
async function completion(init: RequestInit | undefined) {
  const body = JSON.parse(String(init?.body)) as {
    messages: Array<{ content: string }>;
    response_format: { json_schema: { schema: Record<string, unknown> } };
  };
  const { schema } = body.response_format.json_schema;
  const request: ModelRequest = {
    system: body.messages[0]?.content ?? "",
    user: body.messages[1]?.content ?? "",
    schema,
    maxTokens: 0,
  };
  const { content } = await fakeAsk(request, "themes" in (schema.properties as object) ? "themes" : "assign");
  return json(200, { choices: [{ message: { content }, finish_reason: "stop" }], usage: {} });
}

beforeEach(() => {
  fakeSockets();
  requests = [];
  fields = () => Promise.resolve(json(200, ANSWER));
  vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
    requests.push({ url: String(url), init: init ?? {} });
    if (String(url) === MISTRAL) return completion(init);
    return String(url).endsWith("/fields") ? fields() : Promise.resolve(json(503, {}));
  });
});
afterEach(() => {
  useWall.getState().leave();
  useArrange.getState().reset();
  useOwnKey.setState(useOwnKey.getInitialState());
  vi.restoreAllMocks();
});

async function onWall(notes = NOTES) {
  useWalls.getState().keepToken(WALL, TOKEN);
  useWall.getState().enter(WALL, "Anna");
  const socket = await nextSocket();
  socket.tell(sync(notes));
  return socket;
}
const state = () => useArrange.getState().arranging;
const sent = (socket: FakeWebSocket) => socket.sent.filter((frame) => frame.type !== "join");
type Fill = Extract<ClientCommand, { type: "admin.fields.apply" }>;

test("the fields as the wall shows them: title, prompt and how full, in the template's order", () => {
  const content = { notes: [note(1, "x", { groupId: GOOD?.id ?? null })], groups: RETRO.groups };
  const views = fieldsOf(RETRO.template, content, "Ohne Titel", "de");
  expect(views.map((view) => [view.title, view.fill])).toEqual([
    ["Gut", "thin"],
    ["Schlecht", "empty"],
    ["Idee", "empty"],
    ["Danke", "empty"],
  ]);
  expect(views[1]?.prompt).toBe("Was lief nicht gut oder hat gestört?");
  expect(fieldsOf(null, content, "Ohne Titel", "de")).toEqual([]);
  // the prompt is the catalogue's and comes in this browser's language; the title is the wall's group's
  const english = fieldsOf(RETRO.template, content, "Untitled", "en");
  expect(english[1]?.title).toBe("Schlecht");
  expect(english[1]?.prompt).toBe("What did not go well or got in the way?");
  const t = i18n.getFixedT("de");
  const marks = fieldMarks(views);
  expect(fillWord(t, marks.get(GOOD?.id ?? "")!)).toBe("Wenig");
  expect(fillWord(t, marks.get(BAD?.id ?? "")!)).toBe("Leer");
  expect(fieldState(t, marks.get(BAD?.id ?? "")!)).toBe("Leer. Hierher gehört: Was lief nicht gut oder hat gestört?");
  expect(fieldState(t, marks.get(GOOD?.id ?? "")!)).toBe("Weniger als 2 Zettel.");
});

test("a proposal's notes go inside their fields, the frames grow where they must, a note in a person's group is left out", () => {
  const many = Array.from({ length: 30 }, (_, n) => note(n + 10, `Gut ${n}`));
  const proposal = { groups: [{ title: "Gut", noteIds: many.map((one) => one.id) }], loose: [] };
  const placed = fieldsArrangementOf({ notes: many, groups: RETRO.groups }, proposal, [GOOD?.id ?? ""]);
  expect(placed?.moves).toHaveLength(30);
  for (const move of placed?.moves ?? []) {
    expect(move.groupId).toBe(GOOD?.id);
    expect(move.x).toBeGreaterThanOrEqual(GOOD?.x ?? 0);
  }
  // thirty notes do not fit into 832 × 720: the frame grows
  expect(placed?.frames).toEqual([expect.objectContaining({ groupId: GOOD?.id })]);
  expect((placed?.frames[0]?.h ?? 0) > (GOOD?.h ?? 0)).toBe(true);
  // a note that lies in a locked group by now, and a field that is gone, are left out
  const locked = { ...RETRO.groups[2]!, id: "e".repeat(32) };
  const inLocked = [note(1, "Gut", { groupId: locked.id })];
  expect(fieldsArrangementOf({ notes: inLocked, groups: [...RETRO.groups, locked] }, PROPOSAL, [GOOD!.id])).toBeNull();
  expect(fieldsArrangementOf({ notes: NOTES, groups: [] }, PROPOSAL, [GOOD!.id, BAD!.id])).toBeNull();
});

test("the preview lays the proposal over the wall by the wall's own rules, and counts what it places", () => {
  const preview = fieldsPreviewOf({ notes: NOTES, groups: RETRO.groups }, RETRO.template, PROPOSAL, [
    GOOD!.id,
    BAD!.id,
  ]);
  expect(preview.groups).toBe(2);
  expect(preview.placed).toBe(2);
  expect(preview.loose).toBe(1);
  expect(preview.content.notes.map((one) => one.groupId)).toEqual([GOOD?.id, BAD?.id, null]);
  expect(preview.bounds).not.toBeNull();
});

test("„In Felder ordnen“ asks the Worker's /fields; the preview; „Anwenden“ sends admin.fields.apply into the fields", async () => {
  const socket = await onWall();
  useArrange.getState().ask(WALL, TOKEN, "de", "fields");
  expect(state()).toMatchObject({ is: "running", target: "fields", notes: 3 });
  await vi.waitFor(() => expect(state().is).toBe("preview"));
  expect(requests.map((request) => request.url)).toEqual([`/api/walls/${WALL}/fields`]);
  expect(new Headers(requests[0]?.init.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
  expect(state()).toMatchObject({ is: "preview", target: "fields", groupIds: [GOOD?.id, BAD?.id] });
  expect(sent(socket)).toEqual([]);
  useArrange.getState().apply();
  const [command] = sent(socket) as Fill[];
  expect(command?.type).toBe("admin.fields.apply");
  expect(command?.source).toBe("service");
  expect(command?.moves.map((move) => [move.noteId, move.groupId])).toEqual([
    [id(1), GOOD?.id],
    [id(2), BAD?.id],
  ]);
  // shown at once by the same rules, and the run is the wall's once its event comes
  expect(shown(useWall.getState().state).notes.map((one) => one.groupId)).toEqual([GOOD?.id, BAD?.id, null]);
  socket.tell({
    type: "arrange.applied",
    seq: 10,
    runId: command?.opId ?? "",
    source: "service",
    groups: [],
    moves: command?.moves ?? [],
    removed: [],
  });
  await vi.waitFor(() => expect(state()).toEqual({ is: "idle" }));
  expect(useWall.getState().arranged).toMatchObject({ runId: command?.opId, placed: 2 });
});

test("a proposal that puts no note into a field says so, and nothing stands", async () => {
  await onWall();
  fields = () => Promise.resolve(json(200, { ...ANSWER, proposal: { groups: [], loose: [id(1)] }, fieldIds: [] }));
  useArrange.getState().ask(WALL, TOKEN, "de", "fields");
  await vi.waitFor(() => expect(useWall.getState().rejected).not.toBeNull());
  expect(state()).toEqual({ is: "idle" });
  const rejected = useWall.getState().rejected;
  expect(rejected === null ? null : rejectKey(rejected)).toBe("fieldsNonePlaced");
});

test("a wall without fields: the Worker's NO_FIELDS has its own sentence", async () => {
  await onWall();
  fields = () => Promise.resolve(json(409, { error: "NO_FIELDS" }));
  useArrange.getState().ask(WALL, TOKEN, "de", "fields");
  await vi.waitFor(() => expect(useWall.getState().rejected).not.toBeNull());
  const rejected = useWall.getState().rejected;
  expect(rejected === null ? null : rejectKey(rejected)).toBe("fieldsNone");
});

test("with the moderation's own key the provider is asked with the fields as themes, one call, and the app's server not at all", async () => {
  const socket = await onWall();
  useArrange.getState().askWithKey(WALL, { provider: "mistral", key: "key-of-the-test" }, "de", "fields");
  await vi.waitFor(() => expect(state().is).toBe("preview"));
  expect(requests.every((request) => request.url === MISTRAL)).toBe(true);
  expect(requests).toHaveLength(1);
  const prompt = JSON.parse(String(requests[0]?.init.body)) as { messages: Array<{ content: string }> };
  expect(prompt.messages[1]?.content).toContain("A. Gut: Was lief gut und soll bleiben?");
  expect(prompt.messages[1]?.content).toContain("E. None of these:");
  // the stand-in puts a note into the field its first word names; „Wetter“ into none
  expect(state()).toMatchObject({ is: "preview", source: "key", target: "fields", groupIds: [GOOD?.id, BAD?.id] });
  useArrange.getState().apply();
  const [command] = sent(socket) as Fill[];
  expect(command).toMatchObject({ type: "admin.fields.apply", source: "key" });
  expect(command?.moves).toHaveLength(2);
});
