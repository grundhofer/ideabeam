// „Zusammenfassen“ in the moderation's browser (PLAN.md 7.2, no. 39): the wall's real store and socket against a
// WebSocket of the test, the summary's store, and a `fetch` of the test that stands in for the Worker's route and for
// the moderation's provider. What is held here: the Worker is asked with the admin token and the language, nothing
// else; with a key the provider is asked from this browser with the groups as it shows them, and the Worker is not;
// the texts stand as a preview and go to the wall as one command when taken over, each on one line, the sentences of a
// group that is gone left out; a refusal said before anything is sent; the key is in no frame.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeAsk, type ModelRequest } from "@ideabeam/arrange";
import {
  NO_CLOCK,
  PROTOCOL_VERSION,
  summaryFingerprint,
  summarySource,
  type ClientCommand,
  type Group,
  type Note,
  type Participant,
  type ServerEvent,
  type WallSummary,
} from "@ideabeam/shared";
// (loaded here already: the store's own import of it then resolves at once)
import "../lib/key-run";
import { summaryKey } from "../lib/rejected";
import { fakeSockets, nextSocket, type FakeWebSocket } from "../test-socket";
import { OPEN_SYNC } from "../test-steps";
import { useOwnKey, type OwnKey } from "./key";
import { useSummary } from "./summary";
import { useWall } from "./wall";
import { useWalls } from "./walls";

const WALL = "ab".repeat(32);
const TOKEN = "cd".repeat(16);
const ME = "1".repeat(32);
const ANNA: Participant = { id: ME, name: "Anna", role: "admin", online: true };
const KEY = "key-of-the-test-0123456789";
const OWN: OwnKey = { provider: "mistral", key: KEY };
const MISTRAL = "https://api.eu.mistral.ai/v1/chat/completions";
const ROUTE = `/api/walls/${WALL}/summary`;

const id = (n: number) => n.toString(16).padStart(32, "0");
const group = (n: number, title: string, ord: number): Group => ({
  id: id(100 + n),
  title,
  titleSource: "ki",
  locked: false,
  x: n * 1000,
  y: 0,
  w: 600,
  h: 600,
  ord,
});
const note = (n: number, text: string, groupId: string | null): Note => ({
  id: id(n),
  mine: false,
  text,
  x: 0,
  y: 0,
  groupId,
  createdAt: n,
  updatedAt: n,
});
const GROUPS = [group(1, "Zeit", 1), group(2, "Werkzeuge", 2)];
const NOTES = [
  note(1, "Weniger Meetings", id(101)),
  note(2, "Ruhige Vormittage", id(101)),
  note(3, "Ein gutes Board", id(102)),
  note(4, "Kaffee", null),
];
const PRINT = summaryFingerprint(summarySource(GROUPS, NOTES));

const sync = (
  notes = NOTES,
  groups = GROUPS,
  over: Partial<Extract<ServerEvent, { type: "sync" }>> = {},
): ServerEvent => ({
  type: "sync",
  protocolVersion: PROTOCOL_VERSION,
  serverNow: 1_795_300_000_000,
  wall: { id: WALL, question: "Was hilft uns?", createdAt: 1_795_300_000_000 },
  participants: [ANNA],
  you: { participantId: ME },
  seq: 10,
  ...OPEN_SYNC,
  hidden: 0,
  clock: NO_CLOCK,
  notes,
  groups,
  arrangeRun: null,
  votes: [],
  ballot: null,
  voted: 0,
  results: [],
  teams: null,
  manual: [],
  turns: [],
  sheet: null,
  ...over,
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const ANSWER: WallSummary = {
  overall: "Das Team wünscht sich Zeit und gute Werkzeuge.",
  groups: [
    { groupId: id(101), text: "Ruhige Zeit ohne Meetings." },
    { groupId: id(102), text: "Ein gutes Board." },
  ],
  fingerprint: PRINT,
};

/** What the provider's model answers: the package's stand-in, in the shape of a chat completion. */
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
  const { content } = await fakeAsk(request, "summary");
  return json(200, { choices: [{ message: { content }, finish_reason: "stop" }], usage: {} });
}

let route: (init: RequestInit | undefined) => Promise<Response> = () =>
  Promise.resolve(
    json(200, {
      summary: ANSWER,
      cost: { neurons: 1, calls: 1, inputTokens: 1, outputTokens: 1 },
      runsLeft: 4,
      model: "stand-in",
    }),
  );
let requests: Array<{ url: string; init: RequestInit }> = [];

beforeEach(() => {
  fakeSockets();
  requests = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
    requests.push({ url: String(url), init: init ?? {} });
    if (String(url) === MISTRAL) return completion(init);
    if (String(url) === ROUTE) return route(init);
    return Promise.resolve(json(500, { error: "NOT_EXPECTED" }));
  });
});
afterEach(() => {
  useWall.getState().leave();
  useSummary.getState().reset();
  useOwnKey.setState(useOwnKey.getInitialState());
  vi.restoreAllMocks();
});

async function onWall(event: ServerEvent = sync()) {
  useWalls.getState().keepToken(WALL, TOKEN);
  useWall.getState().enter(WALL, "Anna");
  const socket = await nextSocket();
  socket.tell(event);
  return socket;
}
const state = () => useSummary.getState().summarising;
const sent = (socket: FakeWebSocket) => socket.sent.filter((frame) => frame.type !== "join");
type SummarySet = Extract<ClientCommand, { type: "admin.summary.set" }>;

test("the Worker is asked with the admin token and the language alone; the texts stand as a preview of every group", async () => {
  const socket = await onWall();
  useSummary.getState().ask(WALL, TOKEN, "de");
  expect(state()).toMatchObject({ is: "running", groups: 2, notes: 3, provider: null });
  await vi.waitFor(() => expect(state().is).toBe("preview"));
  expect(requests.map(({ url }) => url)).toEqual([ROUTE]);
  const [request] = requests;
  expect(new Headers(request?.init.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
  expect(request?.init.body).toBe(JSON.stringify({ language: "de" }));
  expect(state()).toEqual({
    is: "preview",
    draft: {
      overall: ANSWER.overall,
      groups: [
        { groupId: id(101), text: "Ruhige Zeit ohne Meetings." },
        { groupId: id(102), text: "Ein gutes Board." },
      ],
    },
    fingerprint: PRINT,
  });
  // nothing went to the wall yet
  expect(sent(socket)).toEqual([]);
});

test("„Übernehmen“ sends the texts as edited, each on one line; empty ones and those of a group gone are left out", async () => {
  const socket = await onWall();
  useSummary.getState().ask(WALL, TOKEN, "de");
  await vi.waitFor(() => expect(state().is).toBe("preview"));
  useSummary.getState().edit({
    overall: "  Zeit\nund Werkzeug. ",
    groups: [
      { groupId: id(101), text: "" },
      { groupId: id(102), text: "Ein Board,\n\ngut." },
      { groupId: id(199), text: "Gibt es nicht." },
    ],
  });
  expect(useSummary.getState().take()).toBe(true);
  const [command] = sent(socket) as SummarySet[];
  expect(command).toMatchObject({
    type: "admin.summary.set",
    summary: {
      overall: "Zeit und Werkzeug.",
      groups: [{ groupId: id(102), text: "Ein Board, gut." }],
      fingerprint: PRINT,
    },
  });
  expect(state()).toEqual({ is: "idle" });
  // the wall's word: everybody has it
  socket.tell({ type: "summary.changed", seq: 11, summary: command!.summary });
  expect(useWall.getState().state.summary?.overall).toBe("Zeit und Werkzeug.");
});

test("„Übernehmen“ leaves out the sentences of a group a person renamed while the preview stood", async () => {
  const socket = await onWall();
  useSummary.getState().ask(WALL, TOKEN, "de");
  await vi.waitFor(() => expect(state().is).toBe("preview"));
  // somebody renames „Werkzeuge“: the group is locked now, a person's, and never the AI's to speak of
  const renamed = { ...GROUPS[1]!, title: "Unsere Werkzeuge", titleSource: "person" as const, locked: true };
  socket.tell(sync(NOTES, [GROUPS[0]!, renamed], { seq: 11 }));
  expect(useSummary.getState().take()).toBe(true);
  const [command] = sent(socket) as SummarySet[];
  expect(command?.summary?.groups).toEqual([{ groupId: id(101), text: "Ruhige Zeit ohne Meetings." }]);
});

test("an empty summary of the whole wall is not taken over", async () => {
  const socket = await onWall();
  useSummary.getState().ask(WALL, TOKEN, "de");
  await vi.waitFor(() => expect(state().is).toBe("preview"));
  const now = state();
  if (now.is !== "preview") throw new Error(now.is);
  useSummary.getState().edit({ ...now.draft, overall: " \n " });
  expect(useSummary.getState().take()).toBe(false);
  expect(sent(socket)).toEqual([]);
  expect(state().is).toBe("preview");
});

test("with a key the provider is asked from this browser with the groups and their notes, no name; the Worker is not", async () => {
  // a group made by hand, with a note: it stays out (privacy 3.4, „Ohne KI“)
  const mine: Group = { ...group(3, "Von Hand", 3), titleSource: "person", locked: true };
  const socket = await onWall(sync([...NOTES, note(5, "Geheimer Zettel", mine.id)], [...GROUPS, mine]));
  useSummary.getState().askWithKey(WALL, OWN, "en");
  expect(state()).toMatchObject({ is: "running", provider: "mistral" });
  await vi.waitFor(() => expect(state().is).toBe("preview"));
  expect(requests.map(({ url }) => url)).toEqual([MISTRAL]);
  const body = String(requests[0]?.init.body);
  expect(body).toContain("Group 1: Zeit\\n- Weniger Meetings\\n- Ruhige Vormittage");
  expect(body).toContain("in English");
  expect(body).not.toContain("Anna");
  expect(body).not.toContain("Kaffee");
  expect(body).not.toContain("Von Hand");
  expect(body).not.toContain("Geheimer Zettel");
  expect(body).not.toContain(TOKEN);
  expect(body).not.toContain(id(101));
  expect(state()).toMatchObject({
    is: "preview",
    fingerprint: PRINT,
    draft: { groups: [{ groupId: id(101), text: 'Zeit: 2 notes, first "Weniger Meetings".' }, { groupId: id(102) }] },
  });
  useSummary.getState().take();
  expect(JSON.stringify(socket.sent)).not.toContain(KEY);
});

test("refused before anything is sent: notes hidden from somebody, or no group with notes", async () => {
  await onWall(sync([note(4, "Kaffee", null)], GROUPS));
  useSummary.getState().ask(WALL, TOKEN, "de");
  expect(state()).toEqual({ is: "failed", failure: { code: "NO_GROUPS" } });
  expect(requests).toEqual([]);
  useSummary.getState().close();
  useWall.getState().leave();
  await onWall(sync(NOTES, GROUPS, { hidden: 2 }));
  useSummary.getState().askWithKey(WALL, OWN, "de");
  expect(state()).toEqual({ is: "failed", failure: { code: "PHASE" } });
  expect(requests).toEqual([]);
});

test("a refusal of the Worker is a sentence of its own; a run that is cancelled leaves nothing", async () => {
  await onWall();
  route = () => Promise.resolve(json(429, { error: "WALL_RUNS_SPENT", resetsAt: 1_795_310_000_000 }));
  useSummary.getState().ask(WALL, TOKEN, "de");
  await vi.waitFor(() => expect(state().is).toBe("failed"));
  const now = state();
  if (now.is !== "failed") throw new Error(now.is);
  expect(now.failure).toMatchObject({ code: "WALL_RUNS_SPENT", resetsAt: 1_795_310_000_000 });
  expect(summaryKey(now.failure)).toBe("summaryRuns");
  useSummary.getState().close();
  route = (init) =>
    new Promise((_resolve, reject) =>
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
    );
  useSummary.getState().ask(WALL, TOKEN, "de");
  expect(state().is).toBe("running");
  useSummary.getState().cancel();
  expect(state()).toEqual({ is: "idle" });
});

test("from „Mehr“ the dialog asks first; leaving the wall ends everything", async () => {
  await onWall();
  useSummary.getState().offer();
  expect(state()).toEqual({ is: "asking" });
  useWall.getState().leave();
  expect(state()).toEqual({ is: "idle" });
});

test("the sentences of a failure: the app's own where those of „Ordnen“ would say to arrange by hand", () => {
  expect(summaryKey({ code: "NO_GROUPS" })).toBe("summaryNoGroups");
  expect(summaryKey({ code: "AI_BUDGET_SPENT" })).toBe("summaryBudgetNoTime");
  expect(summaryKey({ code: "AI_BUDGET_SPENT", resetsAt: 1 })).toBe("summaryBudget");
  expect(summaryKey({ code: "NETWORK" })).toBe("arrangeNetwork");
  expect(summaryKey({ code: "INVALID_REQUEST" })).toBe("summaryUnknown");
  expect(summaryKey({ code: "UNUSABLE", provider: "openai" })).toBe("summaryKeyUnusable");
  expect(summaryKey({ code: "KEY_REFUSED", provider: "openai" })).toBe("keyRefused");
  expect(summaryKey({ code: "KEY_REFUSED", provider: "anthropic" })).toBe("keyRefusedBrowser");
  expect(summaryKey({ code: "RATE_LIMITED", provider: "custom" })).toBe("keyRateLimited");
});
