// „Doppelte Zettel erkennen“ in the moderation's browser (PLAN.md 7.2, no. 41): the arithmetic of lib/duplicates.ts
// (which notes may go to the AI, whether the moderation may ask, the command laid against the wall as it stands), and
// the run in store/duplicates.ts with the wall's real store and socket against a WebSocket of the test: asked at the
// Worker's `/duplicates` or, with the moderation's own key, of the provider; the preview with its choices and texts;
// „Zusammenlegen“ as `admin.notes.merge`; a refusal that is sent once more; nothing found; the sentences of failures.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeAsk, type ModelRequest } from "@ideabeam/arrange";
import {
  NO_CLOCK,
  PROTOCOL_VERSION,
  type ClientCommand,
  type Note,
  type Participant,
  type ServerEvent,
  type WallState,
  initialWallState,
  applyServerEvent,
} from "@ideabeam/shared";
import "../lib/key-run";
import { duplicateNotes, mayFindDuplicates, mergeCommandOf, standing } from "../lib/duplicates";
import { rejectKey } from "../lib/rejected";
import { fakeSockets, nextSocket, type FakeWebSocket } from "../test-socket";
import { OPEN_SYNC, WRITING_SYNC } from "../test-steps";
import { useDuplicates } from "./duplicates";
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
  x: 100 * n,
  y: 0,
  groupId: null,
  createdAt: n,
  updatedAt: n,
  ...more,
});
const NOTES = [
  note(1, "Pausen fehlen"),
  note(2, "Meetings zu lang"),
  note(3, "Pausen bitte"),
  note(4, "Kaffee"),
  note(5, "Meetings kürzen"),
];

const sync = (notes: Note[] = NOTES, more: Partial<Extract<ServerEvent, { type: "sync" }>> = {}): ServerEvent => ({
  type: "sync",
  protocolVersion: PROTOCOL_VERSION,
  serverNow: 1_795_300_000_000,
  wall: { id: WALL, question: "Was bremst?", createdAt: 1_795_300_000_000 },
  participants: [ANNA],
  you: { participantId: ME },
  seq: 10,
  ...OPEN_SYNC,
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
  categories: [],
  ...more,
});
const stateOf = (event: ServerEvent): WallState => applyServerEvent(initialWallState, event);

const ANSWER = {
  sets: [
    { noteIds: [id(1), id(3)], text: "Mehr Pausen einplanen" },
    { noteIds: [id(2), id(5)], text: "Kürzere Meetings" },
  ],
  cost: { neurons: 4, calls: 1, inputTokens: 300, outputTokens: 20 },
  runsLeft: 5,
  model: "stand-in",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let duplicates: () => Promise<Response> = () => Promise.resolve(json(200, ANSWER));
let requests: Array<{ url: string; init: RequestInit }> = [];

/** What a provider's model answers: the package's stand-in, in the shape of a chat completion. */
async function completion(init: RequestInit | undefined) {
  const body = JSON.parse(String(init?.body)) as {
    messages: Array<{ content: string }>;
    response_format: { json_schema: { schema: Record<string, unknown> } };
  };
  const request: ModelRequest = {
    system: body.messages[0]?.content ?? "",
    user: body.messages[1]?.content ?? "",
    schema: body.response_format.json_schema.schema,
    maxTokens: 0,
  };
  const { content } = await fakeAsk(request, "duplicates");
  return json(200, { choices: [{ message: { content }, finish_reason: "stop" }], usage: {} });
}

beforeEach(() => {
  fakeSockets();
  requests = [];
  duplicates = () => Promise.resolve(json(200, ANSWER));
  vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
    requests.push({ url: String(url), init: init ?? {} });
    if (String(url) === MISTRAL) return completion(init);
    return String(url).endsWith("/duplicates") ? duplicates() : Promise.resolve(json(503, {}));
  });
});
afterEach(() => {
  useWall.getState().leave();
  useDuplicates.getState().reset();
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
const finding = () => useDuplicates.getState().finding;
const sent = (socket: FakeWebSocket) => socket.sent.filter((frame) => frame.type !== "join");
type Merge = Extract<ClientCommand, { type: "admin.notes.merge" }>;

test("which notes may go to the AI, and when the moderation may ask", () => {
  const withBound = [
    ...NOTES,
    note(6, "Aktion", { action: { who: "", due: "" } }),
    note(7, "Idee", { sheet: { n: 1, row: 1 } }),
    // a group a person made or renamed: its notes never go to the AI, as with „Ordnen“
    note(8, "Von Hand", { groupId: id(90) }),
    // a group of the AI's that nobody renamed: its notes go
    note(9, "Pausen geordnet", { groupId: id(91) }),
  ];
  const group = (n: number, locked: boolean) => ({
    id: id(n),
    title: "G",
    titleSource: locked ? ("person" as const) : ("ki" as const),
    locked,
    x: 0,
    y: 0,
    w: 300,
    h: 300,
    ord: n,
  });
  const open = stateOf(
    sync(withBound, {
      groups: [group(90, true), group(91, false)],
      votes: [{ step: 0, options: [{ id: id(4), kind: "note" }], omitted: 0, limit: 3, counted: false }],
    }),
  );
  expect(duplicateNotes(open).map((one) => one.text)).toEqual([
    "Pausen fehlen",
    "Meetings zu lang",
    "Pausen bitte",
    "Meetings kürzen",
    "Pausen geordnet",
  ]);
  expect(mayFindDuplicates(open, "admin")).toBe(true);
  expect(mayFindDuplicates(open, "member")).toBe(false);
  expect(mayFindDuplicates(stateOf(sync(NOTES.slice(0, 3))), "admin")).toBe(false);
  expect(mayFindDuplicates(stateOf(sync(NOTES, { ...WRITING_SYNC, hidden: 2 })), "admin")).toBe(false);
});

test("the command takes the chosen sets with their texts, and leaves out notes that went meanwhile", () => {
  const state = stateOf(sync(NOTES.filter((one) => one.id !== id(5))));
  const choices = [
    { noteIds: [id(1), id(3)], text: "  Mehr Pausen ", proposed: "x", on: true },
    { noteIds: [id(2), id(5)], text: "Kürzer", proposed: "y", on: true },
    { noteIds: [id(4), id(1)], text: "nicht gewählt", proposed: "z", on: false },
  ];
  expect(mergeCommandOf(choices, state, id(99), "service")).toEqual({
    type: "admin.notes.merge",
    opId: id(99),
    source: "service",
    sets: [{ noteIds: [id(1), id(3)], text: "Mehr Pausen" }],
  });
  // a chosen text that is empty, nothing chosen, or no chosen set with two notes left: nothing is sent, and why
  expect(mergeCommandOf([{ ...choices[0]!, text: " " }], state, id(99), "service")).toBe("textsWrong");
  expect(mergeCommandOf([{ ...choices[0]!, on: false }], state, id(99), "service")).toBe("chosenNone");
  expect(mergeCommandOf([choices[1]!], state, id(99), "service")).toBe("chosenGone");
  expect(standing([{ noteIds: [id(2), id(5)] }], { notes: state.notes, groups: [] }, [])).toEqual([]);
});

test("„Doppelte suchen“ asks the Worker; the sets stand, all chosen, with the AI's text; „Zusammenlegen“ sends one command", async () => {
  const socket = await onWall();
  useDuplicates.getState().ask(WALL, TOKEN, "de");
  expect(finding()).toMatchObject({ is: "running", notes: 5, provider: null });
  await vi.waitFor(() => expect(finding().is).toBe("preview"));
  expect(requests.map((request) => request.url)).toEqual([`/api/walls/${WALL}/duplicates`]);
  expect(new Headers(requests[0]?.init.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
  expect(JSON.parse(String(requests[0]?.init.body))).toEqual({ language: "de" });
  expect(finding()).toMatchObject({
    is: "preview",
    source: "service",
    choices: [
      { noteIds: [id(1), id(3)], text: "Mehr Pausen einplanen", proposed: "Mehr Pausen einplanen", on: true },
      { noteIds: [id(2), id(5)], text: "Kürzere Meetings", on: true },
    ],
  });
  // the moderation keeps one note's text for the first set, and leaves the second out
  useDuplicates.getState().setText(0, "Pausen fehlen");
  useDuplicates.getState().toggle(1, false);
  expect(sent(socket)).toEqual([]);
  expect(useDuplicates.getState().apply()).toBeNull();
  const [command] = sent(socket) as Merge[];
  expect(command).toMatchObject({
    type: "admin.notes.merge",
    source: "service",
    sets: [{ noteIds: [id(1), id(3)], text: "Pausen fehlen" }],
  });
  expect(finding().is).toBe("applying");
  // nothing shows before the wall has said so; then everybody has it, and the state counts the notes
  expect(useWall.getState().state.notes).toHaveLength(5);
  socket.tell({
    type: "notes.merged",
    seq: 14,
    runId: command?.opId ?? "",
    source: "service",
    kept: [{ noteId: id(1), text: "Pausen fehlen", updatedAt: 9 }],
    deleted: [id(3)],
  });
  await vi.waitFor(() => expect(finding()).toEqual({ is: "idle" }));
  expect(useDuplicates.getState().merged).toEqual({ runId: command?.opId, notes: 2 });
  expect(useWall.getState().state.mergeRun).toBe(command?.opId);
  // „Rückgängig“ names the merge
  useWall.getState().undoMerge(command?.opId ?? "");
  expect(sent(socket).at(-1)).toMatchObject({ type: "admin.merge.undo", runId: command?.opId });
});

test("a merge the wall refuses because a note went is laid against the wall again and sent once more", async () => {
  const socket = await onWall();
  useDuplicates.getState().ask(WALL, TOKEN, "de");
  await vi.waitFor(() => expect(finding().is).toBe("preview"));
  useDuplicates.getState().apply();
  const [first] = sent(socket) as Merge[];
  // the note went meanwhile, and the wall refuses
  socket.tell({ type: "note.deleted", seq: 11, noteId: id(5) });
  socket.tell({ type: "reject", opId: first?.opId ?? "", code: "NOT_FOUND" });
  await vi.waitFor(() => expect(sent(socket)).toHaveLength(2));
  const second = sent(socket)[1] as Merge;
  expect(second.opId).not.toBe(first?.opId);
  expect(second.sets).toEqual([{ noteIds: [id(1), id(3)], text: "Mehr Pausen einplanen" }]);
  // refused again: the sets stand, and the wall says why
  socket.tell({ type: "reject", opId: second.opId, code: "CONFLICT" });
  await vi.waitFor(() => expect(finding().is).toBe("preview"));
  const rejected = useWall.getState().rejected;
  expect(rejected === null ? null : rejectKey(rejected)).toBe("mergeChanged");
});

test("nothing found: nothing stands, and the wall says so", async () => {
  await onWall();
  duplicates = () => Promise.resolve(json(200, { ...ANSWER, sets: [] }));
  useDuplicates.getState().ask(WALL, TOKEN, "de");
  await vi.waitFor(() => expect(useDuplicates.getState().found).toBe("none"));
  expect(finding()).toEqual({ is: "idle" });
  expect(useWall.getState().rejected).toBeNull();
});

test("the Worker's refusals have their sentences: too few notes, the wall's runs, the AI that failed", async () => {
  await onWall();
  const sentence = async (status: number, body: unknown) => {
    duplicates = () => Promise.resolve(json(status, body));
    useWall.getState().dismissRejected();
    useDuplicates.getState().ask(WALL, TOKEN, "de");
    await vi.waitFor(() => expect(useWall.getState().rejected).not.toBeNull());
    const rejected = useWall.getState().rejected;
    return rejected === null ? null : rejectKey(rejected);
  };
  expect(await sentence(409, { error: "NOTHING_TO_ARRANGE", notes: 3, min: 4 })).toBe("duplicatesNothing");
  expect(await sentence(429, { error: "WALL_RUNS_SPENT", resetsAt: Date.now() + 1000 })).toBe("duplicatesRuns");
  expect(await sentence(502, { error: "AI_FAILED" })).toBe("duplicatesFailed");
  expect(await sentence(409, { error: "PHASE" })).toBe("duplicatesPhase");
  expect(await sentence(429, { error: "AI_BUDGET_SPENT" })).toBe("arrangeBudgetNoTime");
});

test("with the moderation's own key the provider is asked, once, and the app's server not at all", async () => {
  const socket = await onWall();
  useDuplicates.getState().askWithKey(WALL, { provider: "mistral", key: "key-of-the-test" }, "de");
  await vi.waitFor(() => expect(finding().is).toBe("preview"));
  expect(requests.map((request) => request.url)).toEqual([MISTRAL]);
  const body = JSON.parse(String(requests[0]?.init.body)) as { messages: Array<{ content: string }> };
  expect(body.messages[1]?.content).toContain("1. Pausen fehlen\n2. Meetings zu lang");
  expect(body.messages[1]?.content).not.toContain("Anna");
  // the stand-in takes notes that begin with the same word as the same
  expect(finding()).toMatchObject({
    is: "preview",
    source: "key",
    choices: [
      { noteIds: [id(1), id(3)], text: "Zusammen: Pausen fehlen" },
      { noteIds: [id(2), id(5)], text: "Zusammen: Meetings zu lang" },
    ],
  });
  useDuplicates.getState().apply();
  expect(sent(socket)[0]).toMatchObject({ type: "admin.notes.merge", source: "key" });
});

test("a provider that refuses the key: its sentence names it, and nothing of what it wrote", async () => {
  await onWall();
  vi.mocked(globalThis.fetch).mockImplementation(() => Promise.resolve(json(401, { error: "bad key-of-the-test" })));
  useDuplicates.getState().askWithKey(WALL, { provider: "mistral", key: "key-of-the-test" }, "de");
  await vi.waitFor(() => expect(useWall.getState().rejected).not.toBeNull());
  const rejected = useWall.getState().rejected;
  expect(rejected).toMatchObject({ command: "duplicates.key", provider: "mistral", code: "KEY_REFUSED" });
  expect(rejected === null ? null : rejectKey(rejected)).toBe("keyRefused");
});
