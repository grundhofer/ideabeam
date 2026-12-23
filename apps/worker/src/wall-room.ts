// SPDX-FileCopyrightText: 2026 Sebastian Grundhöfer
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DurableObject } from "cloudflare:workers";
import {
  agendaFor,
  CATALOGUE,
  changedTeams,
  criteriaOf,
  criteriaSteps,
  countedRounds,
  decide,
  decideAgendaSet,
  decideCategoriesSet,
  decideSummarySet,
  summaryFingerprint,
  summarySource,
  wallSummarySchema,
  decideAuto,
  decideAutoSwitch,
  decideBallot,
  decideClock,
  decideCount,
  decideRoundNext,
  decideSheetAuto,
  decideSheetWrite,
  decideStep,
  decideTeamsSet,
  decideTemplateSet,
  boundNotes,
  decideMerge,
  decideUnmerge,
  mergeable,
  mergeNumbers,
  unmergedFor,
  type MergeCommand,
  type MergeRecord,
  type UnmergeCommand,
  decideTurn,
  decideUndo,
  enterTeams,
  fieldGroupIds,
  fieldPrompt,
  takesTemplate,
  requestFieldCount,
  templateFields,
  templateNumbers,
  wallTemplateSchema,
  estimateNoteHeight,
  fieldBoxes,
  fieldName,
  fieldsTop,
  formSheets,
  itemSpan,
  layoutSheets,
  MAX_NOTES,
  seatLatecomer,
  sheetRoundOf,
  sheetsShown,
  sheetSpot,
  sheetViewFor,
  withSheetRound,
  displayNameKey,
  eventFor,
  exportFileName,
  heldAt,
  heldUntil,
  heldWithout,
  hiddenChange,
  holdOneMore,
  initialFlow,
  joinNotice,
  knownCategory,
  layoutIntoAreas,
  levelFor,
  MAX_FRAME_BYTES,
  MAX_ONLINE,
  MAX_PARTICIPANTS,
  maySeeStored,
  methodOfStep,
  nextAlarm,
  noteFor,
  notesFor,
  numbersOf,
  openRound,
  optionsSteps,
  placeLatecomer,
  planJoin,
  promptOf,
  PROTOCOL_VERSION,
  readClientFrame,
  readStoredFlow,
  revealedFor,
  revealOrder,
  roundOf,
  shareTeam,
  sightOf,
  stepContext,
  tally,
  teamViewFor,
  turnRoundOf,
  turnViewOf,
  UNDO_WINDOW_MS,
  WALL_DAILY_ROWS,
  wallBrake,
  wallMarkdown,
  withTurnRound,
  type AgendaCommand,
  type AgendaRequest,
  type ArrangeLanguage,
  type ArrangeRecord,
  type AutoCommand,
  type Ballot,
  type BallotCommand,
  type CategoriesCommand,
  type Category,
  type ClientCommand,
  type ClockCommand,
  type ContentCommand,
  type ContentEvent,
  type CountCommand,
  type DayMark,
  type ErrorCode,
  type Flow,
  type Group,
  type Held,
  type Participant,
  type ParticipantRole,
  type Placement,
  type NoteAction,
  type RejectCode,
  type ResolvedAgenda,
  type RoundCommand,
  type RoundDecision,
  type SheetCommand,
  type SheetPlace,
  type SheetRound,
  type Seen,
  type ServerEvent,
  type Sight,
  type StepCommand,
  type StepContext,
  type StepDecision,
  type StoredNote,
  type SummaryCommand,
  type SummaryGroup,
  type Teams,
  type TeamsCommand,
  type TemplateCommand,
  type TemplateRequest,
  type TitleSource,
  type TurnCommand,
  type TurnRound,
  type UndoCommand,
  type VoteOption,
  type VoteResult,
  type VoteRound,
  type WallInfo,
  type WallReader,
  type WallTemplate,
  type WallSummary,
} from "@ideabeam/shared";
import { generateSecret, safeEqual } from "./ids.js";

// A wall deletes itself this long after the last time somebody joined it (PLAN.md 3.3).
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
// The deadline moves at most once a day: every move is two rows written (the deadline and the alarm), and the
// free plan's limit that binds is rows written.
const RETENTION_STEP_MS = 24 * 60 * 60 * 1000;

interface SocketAttachment {
  participantId: string | null;
  /** Token bucket, carried in the attachment so it survives hibernation — the
   *  DO keeps no in-memory session state by design. `at` is the epoch-ms the
   *  bucket was last refilled. */
  budget?: { tokens: number; at: number };
  /** The number of the wall's last stored change, on every socket of a person who has joined (currentSeq()). */
  seq?: number;
  /** While the notes are hidden: how many notes the wall holds that are not this socket's person's, the number the
   *  next `wall.occupancy` moves on from (publish()). Like `seq` a copy of what the storage says, put right by
   *  every snapshot. */
  hidden?: number;
}

// Inbound WebSocket messages are billed at a 20:1 discount, but the free-tier allowance is account-wide and shared
// with RetroBeam and FokusBeam, so a runaway client spends everyone's budget. A person on a wall sends a frame
// when a note is written and when a drag ends, never while it lasts (PLAN.md 3.4); this bucket allows a burst of
// forty and two a second after it, which no person approaches and a loop hits at once.
const BUCKET_CAPACITY = 40;
const BUCKET_REFILL_PER_SEC = 2;
// `resync` is the one command whose answer is large relative to its frame — the whole wall — so it costs more.
const RESYNC_COST = 10;

// Raised with every change of what a wall stores; migrate() brings a wall of an older build up to it.
const SCHEMA_VERSION = 7;
// Schema 6 („Brainwriting 6-3-5“, PLAN.md 7.2, no. 37): a note's row holds the sheet an idea was written on and its
// row (`sheet`, `sheet_row`, NULL for every other note). Only a wall made by this build has the two columns, as with
// schema 5; a wall of an older build gets them, and the two of schema 5 where it lacks them, in the transaction of the
// moderation's change of the agenda that adds the method (handleAgenda(), sheetColumns()). Nothing else alters a
// table on a visit.
const NOTES_SHEETS = 6;
// Schema 7 (the note categories, PLAN.md 7.2, no. 38): a note's row holds the category its writer gave it
// (`category`, the id of one of the wall's, or null), and the wall's categories stand in one row of meta,
// 'categories' (`{ seq, categories }`). A wall made by an older build gets the column when the moderation first gives
// it categories, in the transaction that writes that row (handleCategories()): no wall is altered on a visit, and a
// wall without categories has no note that carries one (noteCategories()).
const NOTES_CATEGORIES = 7;
// Schema 5 (stage M5 of the methods): a note's row holds the step it was written in and the action agreed on for it
// (`step`, `action`). Only a wall made by this build has the two columns: no wall is altered on a visit, which would
// write rows where a look should write none, and a wall of an older build runs one of the methods before M5, whose
// notes all count from step 0 and none of which is an action. Such a wall stays at schema 4 (`NOTES_PLAIN`) and its
// rows are read and written without the two columns (noteSteps()).
const NOTES_PLAIN = 4;
// The first schema whose notes keep their step and their action (noteSteps()).
const NOTES_STEPS = 5;
// The oldest schema this build reads as it stands, without a row written: a wall of schema 3 has no agenda row and
// its flow row in the old shape, and both are read as they are (readFlow()). Its next step move or control of the
// clock writes them in the shape of schema 4 (writeFlow()).
const READS_AS_IS = 3;

// Every table is WITHOUT ROWID. A table with a rowid keeps its text key in a second tree: measured in workerd
// (2026-11-22, and by FokusBeam before), an insert is then two rows written, without it one. Rows written are the
// limit that binds (PLAN.md 3.6). For the same reason no table has an index beside its key, but one: a session key
// has to be a single person's.
//
// What a wall holds (PLAN.md 3.3). A note's row has the place the note was made at (x0, y0). Every place a note
// was moved to since, and the group it belongs to, stands in ONE row: layout 'pos', a JSON object
// { noteId: [x, y, groupId | null] }. So a movement is one row written, however many notes it moves.
//
// Every row carries `seq`: the number of the change that wrote it last (currentSeq()).
//
// An arrangement (PLAN.md 3.4) writes that row and a second one beside it: layout 'pos.prev', what the wall
// remembers of its last run so that the run can be taken back (`ArrangeRecord`, packages/shared, domain/arrange.ts):
// where every note the run moved lay before, the groups it made, the groups it took away. One row however many
// notes, written by the run and deleted when the run is taken back; the next run writes over it. A wall of an
// older build simply has no such row.
//
// Where the wall stands in its agenda, the step and the furthest one reached, and the clock of the step stand in ONE
// row of meta, 'flow' (`Flow`, packages/shared/src/domain/flow.ts), with the number of the change that wrote it
// last: a step move is one row written (revealing among them), and so is every control of the clock. The wall's
// agenda, the steps of its method copied at its creation (domain/agenda.ts), is the row 'agenda', written once. What
// the wall remembers about its day for the brake (packages/shared/src/domain/budget.ts) is the row 'day', written
// once a day.
//
// One statement per entry, each run by itself: a cursor counts the rows of its own statement, and the cost test
// counts every row a wall writes, its tables included.
const WALL_TABLES = [
  `CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS participants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    demoted INTEGER NOT NULL DEFAULT 0,
    session_key TEXT NOT NULL UNIQUE,
    joined_at INTEGER NOT NULL
  ) WITHOUT ROWID`,
];
// schema 5: the step a note was written in, and the action agreed on for it (JSON, or null); schema 6: the sheet and
// the row of an idea of „Brainwriting 6-3-5“ (or null)
const NOTES_TABLE = `CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL,
    text TEXT NOT NULL,
    x0 INTEGER NOT NULL,
    y0 INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    step INTEGER NOT NULL DEFAULT 0,
    action TEXT,
    sheet INTEGER,
    sheet_row INTEGER,
    category TEXT
  ) WITHOUT ROWID`;
const CONTENT_TABLES = [
  NOTES_TABLE,
  `CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    title_source TEXT NOT NULL,
    locked INTEGER NOT NULL,
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    w INTEGER NOT NULL,
    h INTEGER NOT NULL,
    ord INTEGER NOT NULL,
    seq INTEGER NOT NULL
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS layout (
    k TEXT PRIMARY KEY,
    v TEXT NOT NULL,
    seq INTEGER NOT NULL
  ) WITHOUT ROWID`,
];

// What was deleted within the last five minutes stands in ONE row of meta, 'undo' (`{ seq, held }`, `Held` in
// packages/shared, domain/undo.ts), so that whoever deleted it can bring it back. Written with the delete, one row
// whatever it holds, with the number of the delete, which the row that goes cannot carry; read by `delete.undo`
// alone, and emptied by the object's one alarm. No other row, frame or export knows what it holds.

// The ballots of hidden votes (stage M2 of the methods, packages/shared/src/domain/vote.ts): one row a person and
// step, absolute, a second „Abgeben“ writes over the first. Who voted stands here and never leaves the object: what
// a browser gets of the table is its own ballot and how many rows a step has; the moderation's counting reads the
// ballots and stores one result (meta 'result:<step>'). The table is made with the first ballot a wall stores, in
// the same transaction, not with the wall: a wall that never votes does not pay for it, and a wall without it has
// no ballot (hasBallots()).
const BALLOT_TABLE = `CREATE TABLE IF NOT EXISTS ballots (
    step INTEGER NOT NULL,
    voter TEXT NOT NULL,
    ballot TEXT NOT NULL,
    seq INTEGER NOT NULL,
    PRIMARY KEY (step, voter)
  ) WITHOUT ROWID`;

const NOTE_COLUMNS_PLAIN = "id, author_id, text, x0, y0, created_at, updated_at, seq";
const NOTE_COLUMNS = `${NOTE_COLUMNS_PLAIN}, step, action`;
const NOTE_COLUMNS_SHEETS = `${NOTE_COLUMNS}, sheet, sheet_row`;
const GROUP_COLUMNS = "id, title, title_source, locked, x, y, w, h, ord, seq";

export interface WallCreation {
  wallId: string;
  question: string;
  adminToken: string;
  /** Whether the wall starts with hidden writing: without an agenda, „Still sammeln“, else „Freie Wand“. */
  hidden: boolean;
  /** The method the wall runs (domain/agenda.ts). */
  agenda?: AgendaRequest;
  /** The template whose fields the wall begins with (PLAN.md 7.2, no. 36, domain/template.ts). */
  template?: TemplateRequest;
  /** The wall's note categories from its start (domain/categories.ts). */
  categories?: Category[];
}

/** Where the wall stands, as it reads it: its flow, its agenda, and whether the agenda is the one its old phase
 *  stands for (a wall of schema 3 that has not changed its flow since: readStoredFlow()). */
interface FlowState {
  flow: Flow;
  agenda: ResolvedAgenda;
  legacy: boolean;
}

interface ParticipantRow {
  id: string;
  name: string;
  role: string;
  demoted: number;
}

interface NoteRow {
  id: string;
  author_id: string;
  text: string;
  x0: number;
  y0: number;
  created_at: number;
  updated_at: number;
  seq: number;
  /** schema 5 */
  step?: number;
  action?: string | null;
  /** schema 6 */
  sheet?: number | null;
  sheet_row?: number | null;
  /** schema 7, or a wall that got categories since */
  category?: string | null;
}

interface GroupRow {
  id: string;
  title: string;
  title_source: string;
  locked: number;
  x: number;
  y: number;
  w: number;
  h: number;
  ord: number;
  seq: number;
}

/** The value of layout 'pos': where every note lies that was moved since it was made, and its group or null. */
type Positions = Record<string, [x: number, y: number, groupId: string | null]>;

/** The wall as the rules ask about it for one person, and the positions the answers were read from: a command reads
 *  the one layout row at most once, and whoever stores its change writes that row from what was read. */
interface StoredWall extends WallReader {
  positions(): Positions;
}

/** What the Worker gets when it asks for the notes to arrange (`arrangeInput`). */
export type ArrangeNotes =
  /** Never made, or deleted. */
  | { kind: "missing" }
  /** Not the wall's admin token, or the step the wall is in does not arrange (the notes are still hidden). */
  | { kind: "refused"; code: "NOT_ADMIN" | "PHASE" }
  /** The wall's question and the notes that lie in no locked group: id and text, in the order they were made. */
  | { kind: "notes"; question: string; notes: Array<{ id: string; text: string }> };

/** What the Worker gets when it asks for the notes to put into the template's fields (`fieldsInput`): as for
 *  „Ordnen“, and the fields with the title their group has now and the prompt of the template; or `NO_FIELDS`. */
export type FieldsNotes =
  | { kind: "missing" }
  | { kind: "refused"; code: "NOT_ADMIN" | "PHASE" | "NO_FIELDS" }
  | {
      kind: "notes";
      question: string;
      notes: Array<{ id: string; text: string }>;
      fields: Array<{ groupId: string; title: string; prompt: string }>;
    };

/** What the Worker gets when it asks for the notes that may be merged (`duplicatesInput`, „Doppelte Zettel erkennen“):
 *  as for „Ordnen“, every note that lies in no locked group, and of them only those a merge may touch (domain/merge.ts,
 *  `mergeable`). */
export type DuplicatesNotes =
  | { kind: "missing" }
  | { kind: "refused"; code: "NOT_ADMIN" | "PHASE" }
  | { kind: "notes"; question: string; notes: Array<{ id: string; text: string }> };
/** What the Worker gets when it asks for what to summarise (`summaryInput`): the question, every group that holds a
 *  note with its title and its notes' texts, and the fingerprint of those groups; or why not. */
export type SummaryNotes =
  | { kind: "missing" }
  | { kind: "refused"; code: "NOT_ADMIN" | "PHASE" | "NO_GROUPS" }
  | { kind: "groups"; question: string; groups: SummaryGroup[]; fingerprint: string };

/** What `exportFor` answers: no such wall, nobody on it under this session key, or the file. */
export type WallExport =
  /** Never made, or deleted. */
  | { kind: "missing" }
  /** The session key is nobody's on this wall: never joined, or had the wall forget them. */
  | { kind: "refused" }
  /** The wall as this person may see it, as Markdown, and the name to save it under. */
  | { kind: "markdown"; text: string; fileName: string };

type Sync = Extract<ServerEvent, { type: "sync" }>;

// One wall = one WallRoom, SQLite-backed, in the EU jurisdiction (wall-stub.ts).
//
// The rule every line of this class keeps: nothing lives in memory between two events. What a handler needs stands
// in SQLite or in a socket's attachment, so the object can hibernate after each event and bills for milliseconds,
// not for the hours a workshop lasts. No setTimeout, no setInterval, no ws.accept() (eslint.config.js refuses them),
// and no call out of the object: the AI is asked by the Worker, never from here (PLAN.md 4.3). Time is a stored
// deadline plus the one alarm.
//
// The second rule: a wall that does not exist stores nothing. The schema is written when the wall is made, not
// when the object wakes, and deleting a wall empties its storage entirely — so an old link to a deleted wall wakes
// an object that finds nothing, answers so, and is gone again, instead of leaving an empty database behind.
export class WallRoom extends DurableObject<Env> {
  private readonly sql: SqlStorage;
  /** How many rows the wall writes on one UTC day before it refuses further changes: the shared rules' number. A
   *  field only so that a test can lower it; it is never written while the object runs. */
  private readonly dailyRows: number = WALL_DAILY_ROWS;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
  }

  // ───────────────────────── called by the Worker ─────────────────────────

  /** Makes the wall. Called once, by the route that minted this object's id. */
  async initialize(creation: WallCreation): Promise<void> {
    if (this.exists()) return;
    const now = Date.now();
    const retentionAt = now + RETENTION_MS;
    for (const table of [...WALL_TABLES, ...CONTENT_TABLES]) this.sql.exec(table);
    const agenda = agendaFor(creation);
    this.sql.exec(
      `INSERT INTO meta (key, value) VALUES
         ('id', ?), ('question', ?), ('adminToken', ?), ('createdAt', ?), ('schemaVersion', ?), ('retentionAt', ?),
         ('flow', ?), ('agenda', ?)`,
      creation.wallId,
      creation.question,
      creation.adminToken,
      String(now),
      String(SCHEMA_VERSION),
      String(retentionAt),
      JSON.stringify(initialFlow(agenda)),
      JSON.stringify(agenda),
    );
    // the note categories it starts with: one row, and none where it starts without
    if (creation.categories !== undefined && creation.categories.length > 0) {
      this.writeCategories(creation.categories, 0);
    }
    // the fixed fields a method begins with (stage M6, „Annahmen prüfen“): groups like any other, titled in the
    // language of whoever made the wall, laid out by the shared rules; one row each, written once
    const item = creation.agenda?.items[0];
    const fields = item === undefined ? undefined : CATALOGUE[item.methodId].fields;
    if (item !== undefined && fields !== undefined) {
      const boxes = fieldBoxes(fields.length);
      fields.forEach((key, at) => {
        const box = boxes[at] ?? { x: 0, y: 0, w: 832, h: 720 };
        this.writeGroup(
          {
            id: generateSecret(),
            title: fieldName(item.language ?? "de", item.methodId, key),
            titleSource: "person",
            locked: true,
            ...box,
            ord: at + 1,
          },
          0,
        );
      });
    }
    // the template's fields (PLAN.md 7.2, no. 36): groups like the method's, one row each, and the template's row
    // that says which group is which field; not for a method that brings fields of its own
    if (creation.template !== undefined && takesTemplate(agenda.items[0]?.methodId ?? "free")) {
      const ids = Array.from({ length: requestFieldCount(creation.template) }, () => generateSecret());
      const { template, groups } = templateFields(creation.template, ids, 0, 1);
      for (const group of groups) this.writeGroup(group, 0);
      this.setMeta("template", JSON.stringify({ seq: 0, template }));
    }
    await this.ctx.storage.setAlarm(retentionAt);
  }

  /** The wall's question for whoever holds its address, or null: never made, or deleted. */
  async info(): Promise<WallInfo | null> {
    if (!this.exists()) return null;
    this.migrate();
    return this.wallInfo();
  }

  /** The notes the AI may arrange, for the Worker's route (src/arrange.ts): the Worker asks the AI, this object
   *  never does, and this call does not wait for anything. Only for whoever holds the wall's admin token, only once
   *  the notes are revealed, and only the notes that lie in no locked group: a locked group is a person's, and
   *  arranging leaves it and its notes alone (PLAN.md 4.3). What leaves is a note's id and its text: not who wrote
   *  it, not where it lies. Reads, and writes nothing (a wall of an older build is brought up first, as at every
   *  visit). */
  async arrangeInput(adminToken: string): Promise<ArrangeNotes> {
    if (!this.exists()) return { kind: "missing" };
    this.migrate();
    const stored = this.getMeta("adminToken");
    if (stored === null || !safeEqual(adminToken, stored)) return { kind: "refused", code: "NOT_ADMIN" };
    if (!this.stepNow().can.arrange) return { kind: "refused", code: "PHASE" };
    const locked = new Set(
      this.sql
        .exec("SELECT id FROM groups WHERE locked = 1")
        .toArray()
        .map((row) => String(row.id)),
    );
    const { positions } = this.readPositions();
    const notes = this.sql
      .exec("SELECT id, text FROM notes ORDER BY created_at, id")
      .toArray()
      .map((row) => ({ id: String(row.id), text: String(row.text) }))
      .filter((note) => {
        const groupId = positions[note.id]?.[2] ?? null;
        return groupId === null || !locked.has(groupId);
      });
    // the question of the method the wall is in: its prompt where it has one (stage M7)
    const { flow, agenda } = this.readFlow();
    return { kind: "notes", question: promptOf(agenda, flow.step, this.getMeta("question") ?? ""), notes };
  }

  /** The notes the AI may put into the template's fields, and the fields, for the Worker's route (src/fields.ts):
   *  the notes as for „Ordnen“ (a field is a locked group, so a note in a field is not among them), each field with
   *  its group's title as it stands and the template's prompt. Reads, and writes nothing. */
  async fieldsInput(adminToken: string): Promise<FieldsNotes> {
    const input = await this.arrangeInput(adminToken);
    if (input.kind !== "notes") return input;
    const template = this.readTemplate().template;
    const groups = new Map(this.readGroups().groups.map((group) => [group.id, group]));
    const fields = (template?.fields ?? []).flatMap((field) => {
      const group = groups.get(field.groupId);
      if (group === undefined || template === null) return [];
      return [{ groupId: field.groupId, title: group.title, prompt: fieldPrompt(template, field.key) }];
    });
    if (fields.length === 0) return { kind: "refused", code: "NO_FIELDS" };
    return { ...input, fields };
  }

  /** The notes the AI may look at for duplicates, for the Worker's route (src/duplicates.ts): only for the wall's
   *  admin token, only where every note is seen by everybody in a step that arranges, and only the notes a merge may
   *  touch (none that a vote names, that carries a record, stands on a sheet or lies in a locked group: a locked group
   *  is a person's, as with „Ordnen“, domain/merge.ts). What leaves is a
   *  note's id and its text: not who wrote it. Reads, and writes nothing. */
  async duplicatesInput(adminToken: string): Promise<DuplicatesNotes> {
    if (!this.exists()) return { kind: "missing" };
    this.migrate();
    const stored = this.getMeta("adminToken");
    if (stored === null || !safeEqual(adminToken, stored)) return { kind: "refused", code: "NOT_ADMIN" };
    const ctx = this.stepNow();
    if (!ctx.can.arrange || ctx.seen !== "all") return { kind: "refused", code: "PHASE" };
    const { flow, agenda } = this.readFlow();
    const content = this.readContent();
    const notes = mergeable(content.notes, flow.votes ?? [], content.groups).map((note) => ({
      id: note.id,
      text: note.text,
    }));
    return { kind: "notes", question: promptOf(agenda, flow.step, this.getMeta("question") ?? ""), notes };
  }

  /** What the AI may summarise, for the Worker's route (src/summary.ts, PLAN.md 7.2, no. 39): only for whoever holds
   *  the wall's admin token, only while every note is seen by everybody, and only the groups that hold notes, each
   *  with its title and its notes' ids and texts (`summarySource`): not who wrote a note, not where it lies. With them
   *  the fingerprint the summary will keep. Reads, and writes nothing. */
  async summaryInput(adminToken: string): Promise<SummaryNotes> {
    if (!this.exists()) return { kind: "missing" };
    this.migrate();
    const stored = this.getMeta("adminToken");
    if (stored === null || !safeEqual(adminToken, stored)) return { kind: "refused", code: "NOT_ADMIN" };
    if (this.stepNow().seen !== "all") return { kind: "refused", code: "PHASE" };
    const content = this.readContent();
    const groups = summarySource(
      content.groups,
      content.notes,
      fieldGroupIds(this.readTemplate().template, content.groups),
    );
    if (groups.length === 0) return { kind: "refused", code: "NO_GROUPS" };
    const { flow, agenda } = this.readFlow();
    return {
      kind: "groups",
      question: promptOf(agenda, flow.step, this.getMeta("question") ?? ""),
      groups,
      fingerprint: summaryFingerprint(groups),
    };
  }

  /** The wall as Markdown for the person behind a session key (PLAN.md 3.2, `GET /api/walls/:id/export`): through
   *  the same filter as their snapshot (`wallMarkdown` asks `notesFor`), so while the notes are hidden it holds their
   *  own and nobody else's. Only for somebody on the wall: the session key the browser joined with names them, and
   *  the wall's address alone gets nothing. Reads, and writes nothing: no row, no deadline, no count (a wall of an
   *  older build is brought up first, as at every visit). */
  async exportFor(sessionKey: string, language: ArrangeLanguage): Promise<WallExport> {
    if (!this.exists()) return { kind: "missing" };
    this.migrate();
    const row = this.sql.exec("SELECT id FROM participants WHERE session_key = ?", sessionKey).toArray()[0];
    if (row === undefined) return { kind: "refused" };
    const at = Date.now();
    const question = this.getMeta("question") ?? "";
    const content = this.readContent();
    const { flow, agenda } = this.readFlow();
    const text = wallMarkdown({
      question,
      methodId: methodOfStep(agenda, flow.step),
      sight: sightOf(agenda, flow),
      steps: agenda.steps,
      // a section for each method of an agenda of several (stage M7)
      items: agenda.items,
      // each note's category before its text
      categories: this.readCategories().categories,
      notes: content.notes,
      groups: content.groups,
      // the counted votes' rankings, never a ballot
      results: this.readResults(flow.votes),
      // who sees what in a step of teams, and how many teams there were: never who was in them
      teams: this.readTeams(),
      // the template: its name, the fields still empty, an empty field's prompt
      template: this.readTemplate().template,
      // the summary the moderation took over: a section, and the sentences under each group
      summary: this.readSummary().summary,
      viewer: String(row.id),
      at,
      language,
    });
    return { kind: "markdown", text, fileName: exportFileName(question, at) };
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return Response.json({ error: "EXPECTED_WEBSOCKET" }, { status: 426 });
    }
    if (!this.exists()) {
      return Response.json({ error: "WALL_NOT_FOUND" }, { status: 404 });
    }
    this.migrate();
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    // Heartbeats are answered by the runtime without waking a hibernated object.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ participantId: null } satisfies SocketAttachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ───────────────────────── the sockets ─────────────────────────

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string" || tooLarge(message)) {
      this.sendError(ws, "BAD_MESSAGE");
      return;
    }
    // The heartbeat, should the automatic answer ever not be in place: it never costs budget.
    if (message === "ping") {
      this.trySend(ws, "pong");
      return;
    }
    // Charged before the frame is read, so a flood of nonsense drains the bucket too.
    if (!this.spendBudget(ws, 1)) {
      this.sendError(ws, "RATE_LIMIT");
      return;
    }
    const frame = readClientFrame(message);
    if (frame.kind === "unreadable") {
      this.sendError(ws, "BAD_MESSAGE");
      return;
    }
    // The wall was deleted while this socket was open (or the frame raced the deletion).
    if (!this.exists()) {
      this.send(ws, { type: "wall.deleted" });
      this.close(ws, "wall deleted");
      return;
    }
    // It names an operation, but is no command the wall takes (a text too long, a place off the surface). A person
    // on the wall is told so under the operation's id: their browser takes back what it showed for it.
    if (frame.kind === "invalid") {
      if (this.participantForSocket(ws) === null) this.sendError(ws, "NOT_JOINED");
      else this.reject(ws, frame.opId, "INVALID");
      return;
    }
    const command = frame.command;

    if (command.type === "join") {
      await this.handleJoin(ws, command);
      return;
    }
    if (command.type === "leave") {
      this.close(ws, "left");
      return;
    }

    // Everything else requires a joined participant.
    const participant = this.participantForSocket(ws);
    if (participant === null) {
      this.sendError(ws, "NOT_JOINED");
      return;
    }
    switch (command.type) {
      case "resync":
        if (!this.spendBudget(ws, RESYNC_COST - 1)) {
          this.sendError(ws, "RATE_LIMIT");
          return;
        }
        this.sendSync(ws, participant.id);
        return;
      case "admin.wall.delete":
        if (participant.role !== "admin") {
          this.reject(ws, command.opId, "NOT_ADMIN");
          return;
        }
        this.ack(ws, command.opId, this.currentSeq());
        await this.destroy();
        return;
      case "me.erase":
        this.handleErase(ws, participant, command.opId);
        return;
      case "note.create":
      case "note.update":
      case "note.delete":
      case "note.action":
      case "notes.move":
      case "group.create":
      case "group.update":
      case "group.delete":
      case "admin.arrange.apply":
      case "admin.fields.apply":
      case "admin.arrange.undo":
        this.handleContent(ws, participant, command);
        // the wall keeps what was deleted for „Rückgängig“, until the alarm erases it
        if (command.type === "note.delete" || command.type === "group.delete") await this.wakeForHeld();
        return;
      case "delete.undo":
        this.handleUndo(ws, participant, command);
        return;
      case "admin.template.set":
        this.handleTemplate(ws, participant, command);
        return;
      case "admin.notes.merge":
        this.handleMerge(ws, participant, command);
        return;
      case "admin.merge.undo":
        this.handleUnmerge(ws, participant, command);
        return;
      case "admin.step.go":
        await this.handleStep(ws, participant, command);
        return;
      case "admin.step.auto":
        await this.handleAuto(ws, participant, command);
        return;
      case "admin.agenda.set":
        await this.handleAgenda(ws, participant, command);
        return;
      case "admin.categories.set":
        this.handleCategories(ws, participant, command);
        return;
      case "admin.summary.set":
        this.handleSummary(ws, participant, command);
        return;
      case "admin.teams.set":
        this.handleTeams(ws, participant, command);
        return;
      case "ballot.cast":
        this.handleBallot(ws, participant, command);
        return;
      case "admin.step.count":
        this.handleCount(ws, participant, command);
        return;
      case "admin.turn.next":
        this.handleTurn(ws, participant, command);
        return;
      case "sheet.write":
        this.handleSheetWrite(ws, participant, command);
        return;
      case "admin.round.next":
        await this.handleRoundNext(ws, participant, command);
        return;
      case "admin.clock.start":
      case "admin.clock.pause":
      case "admin.clock.resume":
      case "admin.clock.extend":
      case "admin.clock.clear":
        await this.handleClock(ws, participant, command);
        return;
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }

  /** Token bucket per socket, stored in the attachment so it survives
   *  hibernation. Returns false when the frame must be dropped. */
  private spendBudget(ws: WebSocket, cost: number): boolean {
    const attachment = readAttachment(ws);
    if (attachment === null) return true; // not ours to police
    const now = Date.now();
    const previous = attachment.budget ?? { tokens: BUCKET_CAPACITY, at: now };
    const refilled = Math.min(BUCKET_CAPACITY, previous.tokens + ((now - previous.at) / 1000) * BUCKET_REFILL_PER_SEC);
    const allowed = refilled >= cost;
    ws.serializeAttachment({
      ...attachment,
      budget: { tokens: allowed ? refilled - cost : refilled, at: now },
    } satisfies SocketAttachment);
    return allowed;
  }

  private async handleJoin(ws: WebSocket, command: Extract<ClientCommand, { type: "join" }>): Promise<void> {
    const now = Date.now();
    const row =
      (this.sql
        .exec("SELECT id, name, role, demoted FROM participants WHERE session_key = ?", command.sessionKey)
        .toArray()[0] as unknown as ParticipantRow | undefined) ?? null;

    // A socket is one person. A second join under another session key would leave the first person standing on
    // the wall with nobody behind them.
    const already = readAttachment(ws)?.participantId ?? null;
    if (already !== null && already !== row?.id) {
      this.sendError(ws, "BAD_MESSAGE");
      return;
    }

    const storedToken = this.getMeta("adminToken");
    const tokenMatches =
      command.adminToken !== undefined && storedToken !== null && safeEqual(command.adminToken, storedToken);
    // An admin who was demoted stays demoted: the token must not quietly promote its holder again.
    const isAdmin = tokenMatches && row?.demoted !== 1;

    const existing = row ? rowToParticipant(row, true) : null;
    const plan = planJoin({ requestedName: command.name, isAdmin, existing, newId: generateSecret() });
    const participant = plan.participant;

    // One name per wall: a name has to say who. Only a new person or a new name is checked, so somebody returning
    // under their own name is never locked out.
    if (
      (row === null || displayNameKey(row.name) !== displayNameKey(participant.name)) &&
      this.nameTaken(participant)
    ) {
      this.sendError(ws, "NAME_TAKEN");
      return;
    }

    // Read before this socket counts as the person's: whether they were here already decides what the others hear.
    const online = this.onlineIds();
    const wasOnline = online.has(participant.id);
    if (!wasOnline && online.size >= MAX_ONLINE) {
      this.sendError(ws, "WALL_FULL");
      return;
    }

    if (plan.isNew) {
      const known = Number(this.sql.exec("SELECT COUNT(*) AS n FROM participants").one().n);
      if (known >= MAX_PARTICIPANTS) {
        this.sendError(ws, "WALL_FULL");
        return;
      }
      this.sql.exec(
        "INSERT INTO participants (id, name, role, demoted, session_key, joined_at) VALUES (?, ?, ?, 0, ?, ?)",
        participant.id,
        participant.name,
        participant.role,
        command.sessionKey,
        now,
      );
    } else if (row !== null && (row.name !== participant.name || row.role !== participant.role)) {
      // A reconnect that changes nothing writes nothing.
      this.sql.exec(
        "UPDATE participants SET name = ?, role = ? WHERE id = ?",
        participant.name,
        participant.role,
        participant.id,
      );
    }

    ws.serializeAttachment({ ...readAttachment(ws), participantId: participant.id } satisfies SocketAttachment);
    // In a step of teams, somebody who is in none joins the smallest (stage M4): before the snapshot, which then
    // holds their team; the others hear of it after it.
    const late = this.placeLatecomer(participant.id, now);
    // in a step of writing rounds, somebody who has no seat sits down with a blank sheet („Brainwriting 6-3-5“):
    // before the snapshot, which then holds their sheet; the others hear the new numbers after it
    const seated = await this.seatLatecomer(participant.id);
    this.sendSync(ws, participant.id);
    const notice = joinNotice({ before: existing, after: participant, wasOnline });
    if (notice !== null) this.broadcast(notice, ws);
    if (late !== null) this.tellTeams(late.before, late.after, ws);
    if (seated !== null) this.tellSheetCounts(seated, ws);
    await this.keepWall(now);
  }

  private nameTaken(participant: Participant): boolean {
    const key = displayNameKey(participant.name);
    return this.sql
      .exec("SELECT id, name FROM participants")
      .toArray()
      .some((other) => String(other.id) !== participant.id && displayNameKey(String(other.name)) === key);
  }

  private handleDisconnect(closing: WebSocket): void {
    const participantId = readAttachment(closing)?.participantId ?? null;
    if (participantId === null || !this.exists()) return;
    const stillHere = this.ctx
      .getWebSockets()
      .some((ws) => ws !== closing && readAttachment(ws)?.participantId === participantId);
    if (stillHere) return; // another tab of the same person is still open
    this.broadcast({ type: "presence.leave", participantId }, closing);
  }

  /** „Meine Angaben löschen“: the wall forgets the person, their name, role and session key: one row. Their notes
   *  stay, without a name (the owner's decision K, PLAN.md 7.3): a note keeps the id of its author, which no longer
   *  names anybody, so the note is nobody's (`mine` for no one), nobody changes its text again and the moderation
   *  can still delete it. While the notes are hidden such a note stays hidden from everyone. Every socket of the
   *  person is told and closed, so no other tab of the same browser joins again by itself; the others see the
   *  person go. An admin may do it too: the token stays the wall's, and whoever holds it moderates again, as a new
   *  person. From FokusBeam's `handleErase`. What the wall keeps for „Rückgängig“ goes at once, where the person
   *  deleted or wrote it: one row more, where there is any. */
  private handleErase(ws: WebSocket, participant: Participant, opId: string): void {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM participants WHERE id = ?", participant.id);
      const { held, seq } = this.readHeld();
      const left = heldWithout(held, participant.id);
      if (left.length < held.length) this.writeHeld(left, seq);
    });
    // no stored change of the wall's content: the frames about people carry no number
    this.ack(ws, opId, this.currentSeq());
    const frame = JSON.stringify({ type: "erased" } satisfies ServerEvent);
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = readAttachment(socket);
      if (attachment?.participantId !== participant.id) continue;
      this.trySend(socket, frame);
      // nobody stands behind this socket any more: its close is no leaving
      socket.serializeAttachment({ ...attachment, participantId: null } satisfies SocketAttachment);
      this.close(socket, "erased");
    }
    this.broadcast({ type: "participant.removed", participantId: participant.id });
  }

  // ───────────────────────── notes, groups, places ─────────────────────────

  /** A command that changes what the wall holds. The rules decide (packages/shared/src/domain/rules.ts) from what
   *  this object reads for them and the step the wall is in; what they decide is stored under the next number and
   *  told to everyone who may read it (publish()). The sender hears the event like everyone else and its `ack` after
   *  it, so its browser never shows the wall without what it just did. Every command is safe to arrive twice: the
   *  second time the rules find its work done, and it is answered without a row written and without a frame to
   *  anyone else.
   *
   *  A change that would be stored is asked past the wall's brake first (packages/shared/src/domain/budget.ts): a
   *  wall that has written its day's rows refuses it, and says when the day turns. Asking reads one row; the
   *  first change of a UTC day writes that row, in the transaction of the change. */
  private handleContent(ws: WebSocket, participant: Participant, command: ContentCommand): void {
    const now = Date.now();
    const ctx = this.stepNow();
    const wall = this.reader(participant.id, ctx.seen);
    const decision = decide(wall, command, participant, now, ctx);
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    const seq = this.currentSeq();
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, seq);
      return;
    }
    const brake = wallBrake(this.readDayMark(), seq, now, this.dailyRows);
    if (!brake.allowed) {
      this.send(ws, { type: "reject", opId: command.opId, code: "DAY_SPENT", resetsAt: brake.resetsAt });
      return;
    }
    // the next number; an arrangement takes as many as the rows it writes, and carries the last of them
    const event = { ...decision.change, seq: seq + numbersOf(decision.change) } as ContentEvent;
    // in a step of teams, or where what is seen differs from note to note (stage M5): who may read the notes the
    // change is about, read before a delete takes them away
    const sees = perNote(ctx.seen) ? this.seesFor(event, participant.id, ctx.seen) : undefined;
    this.store(event, wall, participant.id, brake.fresh ? brake.mark : null, decision.record);
    this.publish(event, participant.id, ctx, sees);
    this.ack(ws, command.opId, event.seq);
  }

  /** The wall as the rules ask about it for one person: whether a note is theirs is answered here, from who wrote
   *  it. Each question is one look into the storage, and nothing is read that the command does not ask for: a
   *  note's text is changed without the positions being read, a note is moved without its text. */
  private reader(participantId: string, seen: Seen = "all"): StoredWall {
    let read: Positions | null = null;
    const positions = (): Positions => (read ??= this.readPositions().positions);
    let arranged: ArrangeRecord | null | undefined;
    // in a step of teams: whether a note's writer shares a team with the sender (stage M4); the row is read once,
    // and only where a note of somebody else is asked about
    let teams: Teams | null | undefined;
    const shared = (author: string, createdAt: number): boolean =>
      author !== participantId && shareTeam((teams ??= this.readTeams()), author, participantId, createdAt);
    // where what is seen differs from note to note (stage M5): whether the sender reads the note, from its step
    const mixed = typeof seen !== "string";
    const steps = this.noteSteps() ? ", step, action" : "";
    // a note's category, where the wall's notes keep one: only one the wall knows (domain/categories.ts)
    let categories: readonly Category[] | undefined;
    const known = (): readonly Category[] => (categories ??= this.readCategories().categories);
    const category = this.noteCategories() ? ", category" : "";
    const seenBy = (id: string, author: string, createdAt: number, step: number): boolean =>
      maySeeStored({ id, authorId: author, createdAt, step }, seen, participantId, (teams ??= this.readTeams()));
    return {
      positions,
      note: (id) => {
        const row = this.sql
          .exec(`SELECT author_id, text, created_at${steps}${category} FROM notes WHERE id = ?`, id)
          .toArray()[0];
        if (row === undefined) return null;
        const author = String(row.author_id);
        const createdAt = Number(row.created_at);
        const more = stepAndAction(row);
        const carried = typeof row.category === "string" ? knownCategory(known(), row.category) : undefined;
        // asked by the rules in a step of teams alone: a getter, so no other step reads the teams' row
        return {
          mine: author === participantId,
          text: String(row.text),
          ...more,
          ...(carried === undefined ? {} : { category: carried }),
          get shared() {
            return shared(author, createdAt);
          },
          ...(mixed
            ? {
                get seen() {
                  return seenBy(id, author, createdAt, more.step ?? 0);
                },
              }
            : {}),
        };
      },
      placement: (id) => {
        const row = this.sql
          .exec(`SELECT author_id, x0, y0, created_at${steps} FROM notes WHERE id = ?`, id)
          .toArray()[0];
        if (row === undefined) return null;
        const author = String(row.author_id);
        const createdAt = Number(row.created_at);
        const step = stepAndAction(row).step ?? 0;
        return {
          ...placementOf(Number(row.x0), Number(row.y0), positions()[id]),
          mine: author === participantId,
          get shared() {
            return shared(author, createdAt);
          },
          ...(mixed
            ? {
                get seen() {
                  return seenBy(id, author, createdAt, step);
                },
              }
            : {}),
        };
      },
      group: (id) => {
        const row = this.sql.exec(`SELECT ${GROUP_COLUMNS} FROM groups WHERE id = ?`, id).toArray()[0];
        return row === undefined ? null : rowToGroup(row as unknown as GroupRow);
      },
      noteCount: () => Number(this.sql.exec("SELECT COUNT(*) AS n FROM notes").one().n),
      groupOrds: () =>
        this.sql
          .exec("SELECT ord FROM groups")
          .toArray()
          .map((row) => Number(row.ord)),
      groups: () => this.readGroups().groups,
      // a note has a group only in the layout row: a note that was never moved lies in none
      members: (groupId) =>
        Object.entries(positions())
          .filter(([, position]) => position[2] === groupId)
          .map(([noteId]) => noteId),
      arranged: () => (arranged === undefined ? (arranged = this.readArranged()) : arranged),
      // the groups that stand for a field of the template (domain/template.ts): read only where a command asks
      fields: () => fieldGroupIds(this.readTemplate().template, this.readGroups().groups),
      categories: known,
    };
  }

  /** Writes a change, with its number in the row it writes. One row for a note made or changed, for a group made
   *  or changed, and for a movement of any number of notes. Two for a delete: the row that goes, and the row of
   *  what is kept for „Rückgängig“, which keeps the number (a deleted row cannot say when it was deleted); and the
   *  layout row where it names what goes: a note that was moved, a group with notes in it. `by` is who made the change: a new note is theirs. `day` is the
   *  mark of a UTC day that begins with this change (the wall's brake), or null: one row more, once a day.
   *
   *  An arrangement writes one row for every group it makes and for every group it takes away, and two more
   *  however many notes it moves: the layout row, and beside it what the wall remembers of the run (`record`).
   *  Taking it back writes one row for every group that goes or comes back, the layout row, and the row of what
   *  was remembered, which goes. */
  private store(event: ContentEvent, wall: StoredWall, by: string, day: DayMark | null, record?: ArrangeRecord): void {
    // all of it or none: a delete never takes the row and leaves the place
    this.ctx.storage.transactionSync(() => {
      if (day !== null) this.setMeta("day", JSON.stringify(day));
      switch (event.type) {
        case "note.created":
          this.insertNote({ ...event.note, authorId: by }, event.seq);
          return;
        case "note.action":
          this.sql.exec(
            "UPDATE notes SET action = ?, seq = ? WHERE id = ?",
            event.action === null ? null : JSON.stringify(event.action),
            event.seq,
            event.noteId,
          );
          return;
        case "note.updated":
          // its text and its category in its one row; a wall whose notes keep no category has none to change
          if (this.noteCategories()) {
            this.sql.exec(
              "UPDATE notes SET text = ?, updated_at = ?, seq = ?, category = ? WHERE id = ?",
              event.text,
              event.updatedAt,
              event.seq,
              event.category ?? null,
              event.noteId,
            );
          } else {
            this.sql.exec(
              "UPDATE notes SET text = ?, updated_at = ?, seq = ? WHERE id = ?",
              event.text,
              event.updatedAt,
              event.seq,
              event.noteId,
            );
          }
          return;
        case "note.deleted": {
          const positions = wall.positions();
          const note = this.storedNote(event.noteId, positions);
          if (note !== null) this.hold({ kind: "note", note }, by, event.seq);
          this.sql.exec("DELETE FROM notes WHERE id = ?", event.noteId);
          if (positions[event.noteId] === undefined) return;
          delete positions[event.noteId];
          this.writePositions(positions, event.seq);
          return;
        }
        case "notes.moved": {
          const positions = wall.positions();
          for (const move of event.moves) positions[move.noteId] = [move.x, move.y, move.groupId];
          this.writePositions(positions, event.seq);
          return;
        }
        case "group.created":
        case "group.updated":
          this.writeGroup(event.group, event.seq);
          return;
        case "group.deleted": {
          // its notes stay where they lie, without a group
          const positions = wall.positions();
          const group = wall.group(event.groupId);
          if (group !== null) this.hold({ kind: "group", group }, by, event.seq);
          this.sql.exec("DELETE FROM groups WHERE id = ?", event.groupId);
          const members = Object.values(positions).filter((position) => position[2] === event.groupId);
          if (members.length === 0) return;
          for (const position of members) position[2] = null;
          this.writePositions(positions, event.seq);
          return;
        }
        case "arrange.applied":
        case "arrange.undone": {
          const positions = wall.positions();
          // a note that still lies in a group that goes stays where it lies, without a group
          const going = new Set(event.removed);
          for (const position of Object.values(positions)) {
            if (position[2] !== null && going.has(position[2])) position[2] = null;
          }
          for (const move of event.moves) positions[move.noteId] = [move.x, move.y, move.groupId];
          for (const groupId of event.removed) this.sql.exec("DELETE FROM groups WHERE id = ?", groupId);
          for (const group of event.type === "arrange.applied" ? event.groups : event.restored) {
            this.writeGroup(group, event.seq);
          }
          this.writePositions(positions, event.seq);
          if (event.type === "arrange.undone") this.sql.exec("DELETE FROM layout WHERE k = 'pos.prev'");
          else if (record !== undefined) this.writeLayout("pos.prev", JSON.stringify(record), event.seq);
          return;
        }
      }
    });
  }

  /** A note's row: a new note's, or one that comes back with the step it was written in, its action and its sheet. */
  private insertNote(note: StoredNote, seq: number): void {
    const columns = [NOTE_COLUMNS_PLAIN];
    const values: Array<string | number | null> = [
      note.id,
      note.authorId,
      note.text,
      note.x,
      note.y,
      note.createdAt,
      note.updatedAt,
      seq,
    ];
    // a wall of schema 5 keeps the step it was written in (0 where the note says none)
    if (this.noteSteps()) {
      columns.push("step, action");
      values.push(note.step ?? 0, note.action === undefined ? null : JSON.stringify(note.action));
    }
    // only an idea that comes back stands on a sheet here: a new one is written by handleSheet()
    if (note.sheet !== undefined && this.sheetColumns()) {
      columns.push("sheet, sheet_row");
      values.push(note.sheet.n, note.sheet.row);
    }
    // its category, in the same row (the rules gave one only where the wall knows it, so its notes keep one)
    if (note.category !== undefined) {
      columns.push("category");
      values.push(note.category);
    }
    this.sql.exec(`INSERT INTO notes (${columns.join(", ")}) VALUES (${values.map(() => "?").join(", ")})`, ...values);
  }

  /** „Rückgängig“ of a deleted note or group (`delete.undo`): the rules decide (packages/shared/src/domain/undo.ts),
   *  this stores it and tells everyone as a note or a group that is made, whole, under the rules of what each may
   *  read (publish()): a note that was hidden is a count for everybody but its writer. Rows: the note's or the
   *  group's, the row of what is kept, which loses it, and the layout row where the note lay in a group that is still
   *  there. Held by the brake like every change of the content. */
  private handleUndo(ws: WebSocket, participant: Participant, command: UndoCommand): void {
    const now = Date.now();
    const ctx = this.stepNow();
    const wall = this.reader(participant.id, ctx.seen);
    const { held } = this.readHeld();
    const decision = decideUndo(
      {
        there: (id) => wall.note(id) !== null || wall.group(id) !== null,
        notes: () => wall.noteCount(),
        groups: () => wall.groupOrds().length,
      },
      held,
      command.id,
      participant.id,
      now,
      ctx,
    );
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    const before = this.currentSeq();
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, before);
      return;
    }
    const brake = wallBrake(this.readDayMark(), before, now, this.dailyRows);
    if (!brake.allowed) {
      this.send(ws, { type: "reject", opId: command.opId, code: "DAY_SPENT", resetsAt: brake.resetsAt });
      return;
    }
    const back = decision.held;
    const seq = before + 1;
    // a note's writer need not be who deleted it: the moderation deletes anybody's
    const author = back.kind === "note" ? back.note.authorId : participant.id;
    let event: ContentEvent;
    if (back.kind === "group") event = { type: "group.created", seq, group: back.group };
    else {
      const { category, ...note } = noteFor(back.note, back.note.authorId);
      const known = category === undefined ? undefined : knownCategory(wall.categories(), category);
      const groupId = note.groupId !== null && wall.group(note.groupId) !== null ? note.groupId : null;
      event = {
        type: "note.created",
        seq,
        note: { ...note, groupId, ...(known === undefined ? {} : { category: known }) },
      };
    }
    this.ctx.storage.transactionSync(() => {
      if (brake.fresh) this.setMeta("day", JSON.stringify(brake.mark));
      this.writeHeld(
        heldAt(held, now).filter((one) => one !== back),
        seq,
      );
      if (event.type === "group.created") this.writeGroup(event.group, seq);
      if (event.type !== "note.created") return;
      const { note } = event;
      this.insertNote({ ...note, authorId: author }, seq);
      if (note.groupId === null) return;
      const { positions } = this.readPositions();
      positions[note.id] = [note.x, note.y, note.groupId];
      this.writePositions(positions, seq);
    });
    const sees = perNote(ctx.seen) ? this.seesFor(event, author, ctx.seen) : undefined;
    this.publish(event, author, ctx, sees);
    this.ack(ws, command.opId, seq);
  }

  /** What the wall keeps of the last minutes' deletions, whether their time is over or not, and the number of the
   *  change that wrote it. One row read. */
  private readHeld(): { held: Held[]; seq: number } {
    const raw = this.getMeta("undo");
    return raw === null ? { held: [], seq: 0 } : (JSON.parse(raw) as { held: Held[]; seq: number });
  }

  /** Written also when nothing is kept any more: it carries the number of the last delete. */
  private writeHeld(held: readonly Held[], seq: number): void {
    this.setMeta("undo", JSON.stringify({ seq, held }));
  }

  private hold(
    what: { kind: "note"; note: StoredNote } | { kind: "group"; group: Group },
    by: string,
    seq: number,
  ): void {
    const now = Date.now();
    this.writeHeld(holdOneMore(this.readHeld().held, { ...what, by, until: now + UNDO_WINDOW_MS }, now), seq);
  }

  /** The one alarm rings when the first of what is kept is to be erased, where it does not ring before: one row for
   *  the first delete in five minutes, none for the next. */
  private async wakeForHeld(): Promise<void> {
    const until = heldUntil(this.readHeld().held);
    if (until === null) return;
    const at = await this.ctx.storage.getAlarm();
    if (at === null || at > until) await this.ctx.storage.setAlarm(until);
  }

  /** A group's row, made or written over, with the number of the change that wrote it. */
  private writeGroup(group: Group, seq: number): void {
    this.sql.exec(
      `INSERT INTO groups (${GROUP_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, title_source = excluded.title_source,
         locked = excluded.locked, x = excluded.x, y = excluded.y, w = excluded.w, h = excluded.h,
         seq = excluded.seq`,
      group.id,
      group.title,
      group.titleSource,
      group.locked ? 1 : 0,
      group.x,
      group.y,
      group.w,
      group.h,
      group.ord,
      seq,
    );
  }

  private readPositions(): { positions: Positions; seq: number } {
    const row = this.sql.exec("SELECT v, seq FROM layout WHERE k = 'pos'").toArray()[0];
    return row === undefined
      ? { positions: {}, seq: 0 }
      : { positions: JSON.parse(String(row.v)) as Positions, seq: Number(row.seq) };
  }

  private writePositions(positions: Positions, seq: number): void {
    this.writeLayout("pos", JSON.stringify(positions), seq);
  }

  private writeLayout(key: "pos" | "pos.prev", value: string, seq: number): void {
    this.sql.exec(
      `INSERT INTO layout (k, v, seq) VALUES (?, ?, ?)
       ON CONFLICT(k) DO UPDATE SET v = excluded.v, seq = excluded.seq`,
      key,
      value,
      seq,
    );
  }

  /** What the wall remembers of the run that arranged it last, or null: no run, or it was taken back. */
  private readArranged(): ArrangeRecord | null {
    const row = this.sql.exec("SELECT v FROM layout WHERE k = 'pos.prev'").toArray()[0];
    return row === undefined ? null : (JSON.parse(String(row.v)) as ArrangeRecord);
  }

  // `seq`, the number of the wall's last stored change (PLAN.md 3.4), without a counter that is written.
  //
  // RetroBeam keeps the number in a row of its own and writes it with every command: a second row for each, where
  // rows written are the limit that binds. Here the number costs none. Every row a change writes carries the
  // number of that change (notes, groups and the layout row have a `seq` column), so the wall's number is the
  // largest one stored. Looking for the largest reads every row, since `seq` is no key and an index on it would be
  // the second row again. So the number is also kept where a hibernating object may keep things beside its
  // storage: in the attachment of every socket of somebody who has joined. A change is stored, then noted on
  // every such socket while it is told (publish()). The next command reads it there: no row read, no row written.
  //
  // The storage stays the truth and the sockets a copy of it. A wall nobody is on has no socket: the next join
  // reads the number from the rows its snapshot reads anyway (readContent()), and every snapshot holds the copy
  // against those rows (buildSync()). A delete leaves no row behind that could carry its number, so it writes it
  // into the row of what is kept for „Rückgängig“ (store()); a step move and the clock write theirs into the row they change ('flow'). With
  // that, the largest stored number is the wall's number at every moment, and it never runs backwards, whoever
  // comes or goes.

  /** The number of the wall's last stored change. */
  private currentSeq(): number {
    return this.carriedSeq() ?? this.storedSeq();
  }

  /** The wall's number as the sockets carry it, or null: no socket of a joined person carries one. */
  private carriedSeq(): number | null {
    let seq: number | null = null;
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = readAttachment(ws);
      if ((attachment?.participantId ?? null) === null || typeof attachment?.seq !== "number") continue;
      seq = Math.max(seq ?? 0, attachment.seq);
    }
    return seq;
  }

  /** The wall's number as the storage has it. Reads every note and every group: the way without a socket, never
   *  the way of a command. */
  private storedSeq(): number {
    const row = this.sql
      .exec(
        `SELECT MAX(seq) AS seq FROM (
           SELECT seq FROM notes UNION ALL SELECT seq FROM groups UNION ALL SELECT seq FROM layout
         )`,
      )
      .one();
    return Math.max(
      Number(row.seq ?? 0),
      this.readFlow().flow.seq,
      this.ballotSeq(),
      this.readTeams()?.seq ?? 0,
      this.readTemplate().seq,
      this.readCategories().seq,
      this.readMerged().seq,
      this.readSummary().seq,
      this.readHeld().seq,
    );
  }

  // ───────────────────────── the step, the clock, the brake ─────────────────────────

  /** A step move (`admin.step.go`): the rules decide (packages/shared/src/domain/flow.ts), this stores the flow and
   *  tells everyone. One row written: the step, the furthest one reached, the clock stopped and the number of the
   *  change (and once, for a wall of schema 3, its agenda and schema beside it: writeFlow()). A move that shows the
   *  hidden notes is revealing: every browser gets the notes it did not have, each its own frame, and then the step.
   *  These are two frames with two numbers, so revealing takes two: a browser counts every frame it gets
   *  (packages/shared/src/domain/wall.ts), and none of them may stand for two. Any other move is one frame with one
   *  number. Going back hides nothing: what is seen follows the furthest step reached. Sent again, the command finds
   *  the wall in its step and changes nothing. The brake never refuses it.
   *
   *  Into a step that votes (stage M2), the first time: its options are frozen into the same row (`openRound`,
   *  packages/shared/src/domain/vote.ts), and the step's frame carries its vote, how many have voted in it and each
   *  person's own ballot in it, so every browser gets a frame of its own there. */
  private async handleStep(ws: WebSocket, participant: Participant, command: StepCommand): Promise<void> {
    const now = Date.now();
    const state = this.readFlow();
    const decision = decideStep(state.flow, state.agenda, command, participant, now);
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, this.currentSeq());
      return;
    }
    const changedSeq = await this.moveStep(state, decision, now);
    this.ack(ws, command.opId, changedSeq);
  }

  /** Stores a step move and tells everyone: the moderation's (handleStep()) or the alarm's, when a step that moves on
   *  by itself has run out of time (alarm()). Returns the number the step's frame carries.
   *
   *  Into a step of teams (stage M4, packages/shared/src/domain/teams.ts) the teams are formed from the people
   *  present (the open sockets), with a seed from `crypto.getRandomValues`, or merged, or the step's teams of before
   *  come back; they are written in the transaction of the flow, one row more. Teams that change widen what is seen:
   *  every browser then gets the notes it may read from now on and could not before (`notes.revealed`, exactly the
   *  difference, with how many stay hidden from it), and its step frame carries the teams as it is told them: the
   *  moderation the map, everybody else their own team. A step that moves on by itself starts its clock, and the
   *  alarm is set for its end (armAlarm()). */
  private async moveStep(
    state: FlowState,
    decision: Extract<StepDecision, { kind: "changed" }>,
    now: number,
  ): Promise<number> {
    const seq = this.currentSeq();
    const to = decision.flow.step;
    const before = this.readTeams();
    // into a step of teams the wall's groups are read first: areas formed anew keep clear of them (`bandTop`); into a
    // step of writing rounds its ideas, for each person's sheet
    const sheeting = state.agenda.steps[to]?.sheets === true;
    const early = state.agenda.steps[to]?.team === undefined && !sheeting ? null : this.readContent();
    const formed = enterTeams(
      before,
      state.agenda.steps[to] ?? {},
      to,
      [...this.onlineIds()],
      randomSeed(),
      now,
      early?.groups ?? [],
    );
    const widens = decision.widens || formed !== null;
    const changedSeq = widens ? seq + 2 : seq + 1;
    const teams = formed === null ? before : { ...formed, seq: changedSeq };
    // Into a step that votes for the first time: what may be chosen is frozen now, in the same row (stage M2).
    const config = state.agenda.steps[to]?.vote;
    // into a step that reveals by turn, a step entered again included: its order, and which of its notes are still
    // there (stage M5)
    const turning = state.agenda.steps[to]?.turns === true;
    const content = widens || decision.opens || turning || sheeting ? (early ?? this.readContent()) : null;
    // what is seen of the notes before the move and after it (stage M5: per note where it differs)
    const was: Sight = { level: sightOf(state.agenda, state.flow), teams: before };
    // Teams formed anew: every note written alone goes into its writer's team's area (`layoutIntoAreas`), one
    // movement in the layout row, written with the flow. What the browsers get below lies where it lies now. A note
    // the whole wall has seen already stays where the wall put it (stage M5: the next round's teams are kept).
    const moves =
      formed === null || content === null
        ? []
        : layoutIntoAreas(
            content.notes.filter((note) => levelFor(was.level, note) !== "all"),
            formed,
          );
    if (content !== null && moves.length > 0) {
      const to = new Map(moves.map((move) => [move.noteId, move]));
      content.notes = content.notes.map((note) => {
        const move = to.get(note.id);
        return move === undefined ? note : { ...note, x: move.x, y: move.y, groupId: null };
      });
    }
    let votes = state.flow.votes;
    if (decision.opens && config !== undefined && content !== null) {
      const sight = stepContext(state.agenda, decision.flow).sight;
      // a vote over the notes of certain steps (stage M5, `optionsFrom`): those notes, and no groups
      const froms = optionsSteps(state.agenda.steps, to);
      // otherwise the wall's groups and notes, of every method before it too (stage M7: the ideas of an earlier
      // method are what a later one votes on), as far as everybody sees them
      const shownNow = sightOf(state.agenda, { reach: decision.flow.reach, turns: state.flow.turns ?? [] });
      const offered =
        froms === null
          ? { ...content, notes: content.notes.filter((note) => levelFor(shownNow, note) === "all") }
          : { notes: content.notes.filter((note) => froms.includes(note.step ?? 0)), groups: [] as Group[] };
      // a score whose criteria are notes (stage M6, `criteriaFrom`): their words, frozen with the options
      const fromCriteria = criteriaSteps(state.agenda.steps, to);
      const criteria =
        fromCriteria === null
          ? undefined
          : criteriaOf(content.notes.filter((note) => fromCriteria.includes(note.step ?? 0)));
      votes = [...(votes ?? []), openRound(to, config, offered, sight === "all", criteria)];
    }
    // Into a step that reveals by turn for the first time (stage M5): the notes nobody but their writer sees (or
    // their team) are put in their order now, interleaved by writer at random, in the same row.
    let turns: TurnRound[] | undefined = state.flow.turns;
    if (decision.turns && content !== null) {
      const unseen = content.notes.filter(
        (note) => levelFor(sightOf(state.agenda, { reach: decision.flow.reach, turns: turns ?? [] }), note) !== "all",
      );
      turns = withTurnRound(turns, { step: to, order: revealOrder(unseen, randomSeed()), shown: 0 });
    }
    // Into a step of writing rounds for the first time („Brainwriting 6-3-5“): the people present are split into
    // groups and every one gets a sheet, in the same row (domain/sheets.ts, `formSheets`).
    const sheets: SheetRound[] | undefined = decision.sheets
      ? withSheetRound(state.flow.sheets, formSheets(to, [...this.onlineIds()], randomSeed()))
      : state.flow.sheets;
    const flow: Flow = {
      v: 2,
      ...decision.flow,
      seq: changedSeq,
      ...(votes === undefined ? {} : { votes }),
      ...(state.flow.manual === undefined ? {} : { manual: state.flow.manual }),
      ...(turns === undefined ? {} : { turns }),
      ...(sheets === undefined ? {} : { sheets }),
    };
    const will: Sight = { level: sightOf(state.agenda, flow), teams };
    // The ideas of the sheets that everybody sees from now on („Brainwriting 6-3-5“): a column for every sheet, below
    // what the wall holds (`layoutSheets`), one movement in the layout row, written with the flow. What the browsers
    // get below lies there.
    const sheetMoves =
      content === null
        ? []
        : (() => {
            const shownNow = content.notes.filter(
              (note) =>
                note.sheet !== undefined && levelFor(was.level, note) !== "all" && levelFor(will.level, note) === "all",
            );
            if (shownNow.length === 0) return [];
            const others = content.notes.filter((note) => note.sheet === undefined);
            const top = fieldsTop(
              content.groups,
              others.map((note) => ({ y: note.y + estimateNoteHeight(note.text) })),
              0,
            );
            return layoutSheets(shownNow, top);
          })();
    if (content !== null && sheetMoves.length > 0) {
      const to = new Map(sheetMoves.map((move) => [move.noteId, move]));
      content.notes = content.notes.map((note) => {
        const move = to.get(note.id);
        return move === undefined ? note : { ...note, x: move.x, y: move.y, groupId: null };
      });
    }
    const placed = [...moves, ...sheetMoves];
    const sheetRound = sheeting ? sheetRoundOf(sheets, to) : null;
    const turnRound = turnRoundOf(turns, to);
    const ids = turnRound === null || content === null ? null : new Set(content.notes.map((note) => note.id));
    const turn = turnRound === null || ids === null ? null : turnViewOf(turnRound, (id) => ids.has(id));
    this.writeFlow(
      state,
      flow,
      formed === null && placed.length === 0
        ? undefined
        : () => {
            if (formed !== null) this.setMeta("teams", JSON.stringify(teams));
            if (placed.length === 0) return;
            const { positions } = this.readPositions();
            for (const move of placed) positions[move.noteId] = [move.x, move.y, null];
            this.writePositions(positions, changedSeq);
          },
    );
    await this.armAlarm(state.agenda, flow);
    // A step that votes: every browser gets its vote, how many have voted in it, and its own ballot in it (one
    // voted there before the wall left the step). Nobody else's.
    const round = roundOf(votes, to);
    const ballots = round === null ? null : this.readBallots(to);
    const admins = teams === null ? null : this.admins();
    const started = decision.flow.clock.endsAt !== null;
    // the movements of the notes a person may read after the move: their own, and their team's
    const writers = new Map((content?.notes ?? []).map((note) => [note.id, note]));
    const movedFor = (viewer: string) =>
      moves.filter((move) => {
        const note = writers.get(move.noteId);
        return note !== undefined && maySeeStored(note, will.level, viewer, will.teams);
      });
    const changedFor = new Map<string, string>();
    const changed = (viewer: string): string => {
      let frame = changedFor.get(viewer);
      if (frame === undefined) {
        const event: ServerEvent = {
          type: "step.changed",
          seq: changedSeq,
          step: to,
          reach: decision.flow.reach,
          ...(round === null || ballots === null
            ? {}
            : { round, voted: ballots.size, ballot: ballots.get(viewer) ?? null }),
          ...(teams === null || admins === null ? {} : { team: teamViewFor(teams, viewer, admins.has(viewer)) }),
          ...(movedFor(viewer).length === 0 ? {} : { moves: movedFor(viewer) }),
          ...(started ? { clock: decision.flow.clock, serverNow: now } : {}),
          ...(turn === null ? {} : { turn }),
          ...(sheetRound === null || content === null
            ? {}
            : { sheet: sheetViewFor(sheetRound, ideasOf(content.notes, to), viewer) }),
        };
        frame = JSON.stringify(event);
        changedFor.set(viewer, frame);
      }
      return frame;
    };
    if (!widens || content === null) {
      this.deliver(changedSeq, (viewer) => ({ frames: [changed(viewer)] }));
      return this.fieldsReached(state, decision.flow.reach, changedSeq);
    }
    const { notes } = content;
    // one text per person, however many tabs they have open
    const revealed = new Map<string, { frame: string; hidden: number }>();
    this.deliver(changedSeq, (viewer) => {
      let told = revealed.get(viewer);
      if (told === undefined) {
        const hidden = hiddenAt(notes, will, viewer);
        const event: ServerEvent = {
          type: "notes.revealed",
          seq: seq + 1,
          notes: revealedFor(notes, viewer, was, will),
          ...(will.level === "all" ? {} : { hidden }),
        };
        told = { frame: JSON.stringify(event), hidden };
        revealed.set(viewer, told);
      }
      return { frames: [told.frame, changed(viewer)], hidden: told.hidden };
    });
    return this.fieldsReached(state, decision.flow.reach, changedSeq);
  }

  /** The fixed fields of a method after the agenda's first (stage M7, „Annahmen prüfen“ as a later method), made when
   *  the wall reaches the method's first step for the first time: groups like any other, below what the wall holds
   *  (`fieldsTop`), titled in the language the moderation's browser named for the method. One row each, written in
   *  one transaction after the step move, and told to everybody, each group under its own number, as if the
   *  moderation had made them. Returns the wall's number after them. */
  private fieldsReached(state: FlowState, reach: number, seq: number): number {
    const made: Group[] = [];
    state.agenda.items.forEach((item, at) => {
      const fields = CATALOGUE[item.methodId].fields;
      const { from } = itemSpan(state.agenda, at);
      if (at === 0 || fields === undefined || from <= state.flow.reach || from > reach) return;
      const content = this.readContent();
      const top = fieldsTop(
        [...content.groups, ...made],
        content.notes.map((note) => ({ y: note.y + estimateNoteHeight(note.text) })),
        0,
      );
      const boxes = fieldBoxes(fields.length, top);
      const ord = Math.max(0, ...content.groups.map((group) => group.ord), ...made.map((group) => group.ord));
      fields.forEach((key, n) => {
        made.push({
          id: generateSecret(),
          title: fieldName(item.language ?? "de", item.methodId, key),
          titleSource: "person",
          locked: true,
          ...(boxes[n] ?? { x: 0, y: top, w: 832, h: 720 }),
          ord: ord + n + 1,
        });
      });
    });
    if (made.length === 0) return seq;
    this.ctx.storage.transactionSync(() => made.forEach((group, n) => this.writeGroup(group, seq + n + 1)));
    const frames = made.map((group, n) =>
      JSON.stringify({ type: "group.created", seq: seq + n + 1, group } satisfies ServerEvent),
    );
    this.deliver(seq + made.length, () => ({ frames }));
    return seq + made.length;
  }

  /** The moderation changes the methods the wall has not reached (`admin.agenda.set`, stage M7): the rules decide
   *  (domain/agenda.ts, `decideAgendaSet`), this stores the agenda (one row, and the flow beside it where a step whose
   *  moving on was switched off goes away) and tells everyone the agenda as it stands (`agenda.changed`). A reached
   *  step never changes. Never refused by the brake, like every move of the moderation's. */
  private async handleAgenda(ws: WebSocket, participant: Participant, command: AgendaCommand): Promise<void> {
    const state = this.readFlow();
    const decision = decideAgendaSet(state.agenda, state.flow, command.items, participant);
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, this.currentSeq());
      return;
    }
    const seq = this.currentSeq() + 1;
    const flow: Flow = { ...state.flow, seq };
    if (decision.manual.length === 0) delete flow.manual;
    else flow.manual = decision.manual;
    // the agenda row, and the flow beside it with the number of the change (a wall of schema 3 never gets here
    // without its agenda: its first step move wrote it); a wall of an older build that is given „Brainwriting 6-3-5“
    // gets the columns of the sheets in the same transaction
    const sheetsAdded = decision.agenda.steps.some((step) => step.sheets === true) && !this.sheetColumns();
    this.writeFlow({ ...state, agenda: decision.agenda, legacy: false }, flow, () => {
      if (sheetsAdded) this.addSheetColumns();
      this.setMeta("agenda", JSON.stringify(decision.agenda));
    });
    await this.armAlarm(decision.agenda, flow);
    const frame = JSON.stringify({
      type: "agenda.changed",
      seq,
      agenda: decision.agenda,
      manual: decision.manual,
    } satisfies ServerEvent);
    this.deliver(seq, () => ({ frames: [frame] }));
    this.ack(ws, command.opId, seq);
  }

  /** The moderation changes the template (`admin.template.set`, PLAN.md 7.2, no. 36): the rules decide
   *  (domain/fields.ts, `decideTemplateSet`), this stores it and tells everyone (`template.changed`). Rows: the
   *  template's row, one for every field made, one for every old field that goes (`templateNumbers`); the template's
   *  row carries the last number. Held by the brake like every change of the content: it writes groups. */
  private handleTemplate(ws: WebSocket, participant: Participant, command: TemplateCommand): void {
    const now = Date.now();
    const { agenda } = this.readFlow();
    const content = this.readContent();
    const counts = new Map<string, number>();
    for (const note of content.notes) {
      if (note.groupId !== null) counts.set(note.groupId, (counts.get(note.groupId) ?? 0) + 1);
    }
    const request = command.template;
    const decision = decideTemplateSet({
      current: this.readTemplate().template,
      request,
      by: participant,
      groups: content.groups,
      members: (groupId) => counts.get(groupId) ?? 0,
      // below what stays on the wall, its notes too (hidden ones among them: their place tells nothing)
      top: (kept) =>
        fieldsTop(
          kept,
          content.notes.map((note) => ({ y: note.y + estimateNoteHeight(note.text) })),
          0,
        ),
      ids: request === null ? [] : Array.from({ length: requestFieldCount(request) }, () => generateSecret()),
      seenByAll: this.stepNow().seen === "all",
      ownFields: !takesTemplate(agenda.items[0]?.methodId ?? "free"),
    });
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    const before = this.currentSeq();
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, before);
      return;
    }
    const brake = wallBrake(this.readDayMark(), before, now, this.dailyRows);
    if (!brake.allowed) {
      this.send(ws, { type: "reject", opId: command.opId, code: "DAY_SPENT", resetsAt: brake.resetsAt });
      return;
    }
    const event = {
      type: "template.changed",
      seq: before + templateNumbers({ groups: decision.made, removed: decision.removed }),
      template: decision.template,
      groups: decision.made,
      removed: decision.removed,
    } satisfies ServerEvent;
    this.ctx.storage.transactionSync(() => {
      if (brake.fresh) this.setMeta("day", JSON.stringify(brake.mark));
      // an old field that goes holds no note: no place on the wall names it
      for (const groupId of decision.removed) this.sql.exec("DELETE FROM groups WHERE id = ?", groupId);
      decision.made.forEach((group, n) => this.writeGroup(group, before + n + 1));
      this.setMeta("template", JSON.stringify({ seq: event.seq, template: decision.template }));
    });
    const frame = JSON.stringify(event);
    this.deliver(event.seq, () => ({ frames: [frame] }));
    this.ack(ws, command.opId, event.seq);
  }

  /** The moderation merges notes that say the same (`admin.notes.merge`, „Doppelte Zettel erkennen“): the rules decide
   *  (domain/merge.ts, `decideMerge`), this stores it and tells everyone (`notes.merged`, the same frame for all: a
   *  merge is only taken where everybody sees every note). Rows (`mergeNumbers`): one for every note that stays (its
   *  text), one for every note that goes, the layout row (the places of the notes that went), and the row of what the
   *  wall remembers to take it back (meta 'merged', over the one before). Held by the brake like every change of the
   *  content. */
  private handleMerge(ws: WebSocket, participant: Participant, command: MergeCommand): void {
    const now = Date.now();
    const content = this.readContent();
    const decision = decideMerge({
      command,
      role: participant.role,
      ctx: this.stepNow(),
      notes: content.notes,
      bound: boundNotes(content.notes, this.readFlow().flow.votes ?? [], content.groups),
      last: this.readMerged().record,
      now,
    });
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    const before = this.currentSeq();
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, before);
      return;
    }
    const brake = wallBrake(this.readDayMark(), before, now, this.dailyRows);
    if (!brake.allowed) {
      this.send(ws, { type: "reject", opId: command.opId, code: "DAY_SPENT", resetsAt: brake.resetsAt });
      return;
    }
    const event = {
      type: "notes.merged",
      seq: 0,
      runId: command.opId,
      source: command.source,
      kept: decision.kept,
      deleted: decision.deleted,
    } satisfies ServerEvent;
    event.seq = before + mergeNumbers(event);
    this.ctx.storage.transactionSync(() => {
      if (brake.fresh) this.setMeta("day", JSON.stringify(brake.mark));
      decision.kept.forEach((kept, n) =>
        this.sql.exec(
          "UPDATE notes SET text = ?, updated_at = ?, seq = ? WHERE id = ?",
          kept.text,
          kept.updatedAt,
          before + n + 1,
          kept.noteId,
        ),
      );
      const { positions } = this.readPositions();
      for (const noteId of decision.deleted) {
        this.sql.exec("DELETE FROM notes WHERE id = ?", noteId);
        delete positions[noteId];
      }
      this.writePositions(positions, event.seq - 1);
      this.setMeta("merged", JSON.stringify({ seq: event.seq, record: decision.record }));
    });
    const frame = JSON.stringify(event);
    this.deliver(event.seq, () => ({ frames: [frame] }));
    this.ack(ws, command.opId, event.seq);
  }

  /** The moderation takes the last merge back (`admin.merge.undo`): the rules decide (domain/merge.ts,
   *  `decideUnmerge`), this stores it and tells everyone; each person gets the notes that come back with their own
   *  `mine` (`unmergedFor`). Rows (`mergeNumbers`): one for every note that comes back, one for every note that gets
   *  its text again, the layout row, and the row of the merge, which goes. Held by the brake like the merge. */
  private handleUnmerge(ws: WebSocket, participant: Participant, command: UnmergeCommand): void {
    const now = Date.now();
    const decision = decideUnmerge({
      command,
      role: participant.role,
      ctx: this.stepNow(),
      record: this.readMerged().record,
      note: (id) => {
        const row = this.sql.exec("SELECT text, updated_at FROM notes WHERE id = ?", id).toArray()[0];
        return row === undefined ? null : { text: String(row.text), updatedAt: Number(row.updated_at) };
      },
      group: (id) => this.sql.exec("SELECT 1 FROM groups WHERE id = ?", id).toArray().length > 0,
      count: Number(this.sql.exec("SELECT COUNT(*) AS n FROM notes").one().n),
      categories: this.readCategories().categories,
    });
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    const before = this.currentSeq();
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, before);
      return;
    }
    const brake = wallBrake(this.readDayMark(), before, now, this.dailyRows);
    if (!brake.allowed) {
      this.send(ws, { type: "reject", opId: command.opId, code: "DAY_SPENT", resetsAt: brake.resetsAt });
      return;
    }
    const { restored, kept } = decision;
    const seq = before + mergeNumbers({ type: "notes.unmerged", notes: restored, kept });
    this.ctx.storage.transactionSync(() => {
      if (brake.fresh) this.setMeta("day", JSON.stringify(brake.mark));
      const { positions } = this.readPositions();
      let n = before;
      for (const note of restored) {
        n += 1;
        const columns = [NOTE_COLUMNS_PLAIN];
        const values: Array<string | number | null> = [
          note.id,
          note.authorId,
          note.text,
          note.x,
          note.y,
          note.createdAt,
          note.updatedAt,
          n,
        ];
        // a note that carries an action or stands on a sheet is never merged (domain/merge.ts): none to restore
        if (this.noteSteps()) {
          columns.push("step, action");
          values.push(note.step ?? 0, null);
        }
        if (note.category !== undefined && this.noteCategories()) {
          columns.push("category");
          values.push(note.category);
        }
        this.sql.exec(
          `INSERT INTO notes (${columns.join(", ")}) VALUES (${values.map(() => "?").join(", ")})`,
          ...values,
        );
        positions[note.id] = [note.x, note.y, note.groupId];
      }
      for (const one of kept) {
        n += 1;
        this.sql.exec(
          "UPDATE notes SET text = ?, updated_at = ?, seq = ? WHERE id = ?",
          one.text,
          one.updatedAt,
          n,
          one.noteId,
        );
      }
      // written also when no note comes back: it carries the undo's number, which the row that goes cannot
      this.writePositions(positions, seq);
      this.sql.exec("DELETE FROM meta WHERE key = 'merged'");
    });
    const runId = command.runId;
    this.deliver(seq, (viewer) => ({ frames: [JSON.stringify(unmergedFor(runId, seq, restored, kept, viewer))] }));
    this.ack(ws, command.opId, seq);
  }

  /** What the wall remembers of its last merge, and the number of the change that wrote it; none and 0 where there is
   *  none (never merged, taken back, or a wall of an older build). One row read. */
  private readMerged(): { record: MergeRecord | null; seq: number } {
    const raw = this.getMeta("merged");
    if (raw === null) return { record: null, seq: 0 };
    const stored = JSON.parse(raw) as { seq: number; record: MergeRecord };
    return { record: stored.record, seq: stored.seq };
  }

  /** The wall's template and the number of the change that wrote it last; none on a wall that never had one, and
   *  none where the row cannot be read (a wall of an older build has no row). */
  private readTemplate(): { template: WallTemplate | null; seq: number } {
    const raw = this.getMeta("template");
    if (raw === null) return { template: null, seq: 0 };
    const stored = JSON.parse(raw) as { seq?: unknown; template?: unknown };
    const parsed = wallTemplateSchema.safeParse(stored.template);
    return { template: parsed.success ? parsed.data : null, seq: typeof stored.seq === "number" ? stored.seq : 0 };
  }

  /** The moderation changes the wall's note categories (`admin.categories.set`): the rules decide
   *  (domain/categories.ts, `decideCategoriesSet`), this stores the list (one row, with the number of the change) and
   *  tells everyone (`categories.changed`). A category taken away is no longer known, and a note that names it in its
   *  row carries none from then on: no note's row is written. A wall of an older build gets its notes' column for a
   *  category the first time, in the same transaction. Never refused by the brake, like every move of the
   *  moderation's. */
  private handleCategories(ws: WebSocket, participant: Participant, command: CategoriesCommand): void {
    const decision = decideCategoriesSet(this.readCategories().categories, command.categories, participant);
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, this.currentSeq());
      return;
    }
    const seq = this.currentSeq() + 1;
    this.ctx.storage.transactionSync(() => {
      if (!this.noteCategories()) this.sql.exec("ALTER TABLE notes ADD COLUMN category TEXT");
      this.writeCategories(decision.categories, seq);
    });
    const frame = JSON.stringify({
      type: "categories.changed",
      seq,
      categories: decision.categories,
    } satisfies ServerEvent);
    this.deliver(seq, () => ({ frames: [frame] }));
    this.ack(ws, command.opId, seq);
  }

  /** The moderation takes a summary over or takes it away (`admin.summary.set`, PLAN.md 7.2, no. 39): the rules decide
   *  (domain/summary.ts, `decideSummarySet`), this stores it (one row, `meta 'summary'`, with the number of the change;
   *  taken away, the row keeps the number and no summary) and tells everyone (`summary.changed`). Never refused by the
   *  brake, like every move of the moderation's. */
  private handleSummary(ws: WebSocket, participant: Participant, command: SummaryCommand): void {
    const { groups } = this.readGroups();
    const decision = decideSummarySet(this.readSummary().summary, command.summary, participant, {
      seenByAll: this.stepNow().seen === "all",
      groups,
      fields: fieldGroupIds(this.readTemplate().template, groups),
    });
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, this.currentSeq());
      return;
    }
    const seq = this.currentSeq() + 1;
    this.setMeta("summary", JSON.stringify({ seq, summary: decision.summary }));
    const frame = JSON.stringify({ type: "summary.changed", seq, summary: decision.summary } satisfies ServerEvent);
    this.deliver(seq, () => ({ frames: [frame] }));
    this.ack(ws, command.opId, seq);
  }

  /** The wall's summary and the number of the change that wrote it last: none and 0 where the wall never had one (a
   *  wall of an older build has no row), none where the row cannot be read. One row read. */
  private readSummary(): { summary: WallSummary | null; seq: number } {
    const raw = this.getMeta("summary");
    if (raw === null) return { summary: null, seq: 0 };
    const stored = JSON.parse(raw) as { seq?: unknown; summary?: unknown };
    const parsed = wallSummarySchema.safeParse(stored.summary);
    return { summary: parsed.success ? parsed.data : null, seq: typeof stored.seq === "number" ? stored.seq : 0 };
  }

  /** The wall's note categories and the number of the change that wrote them last: none and 0 where the wall has never
   *  had any. One row read. */
  private readCategories(): { categories: Category[]; seq: number } {
    const stored = this.getMeta("categories");
    if (stored === null) return { categories: [], seq: 0 };
    const value = JSON.parse(stored) as { seq: number; categories: Category[] };
    return { categories: value.categories, seq: value.seq };
  }

  private writeCategories(categories: readonly Category[], seq: number): void {
    this.setMeta("categories", JSON.stringify({ seq, categories }));
  }

  /** Whether the wall's notes keep a category (schema 7): a wall made by this build, or one of an older build that
   *  got categories since (handleCategories()). One row read. */
  private noteCategories(): boolean {
    return Number(this.getMeta("schemaVersion") ?? "0") >= NOTES_CATEGORIES || this.getMeta("categories") !== null;
  }

  /** The moderation swaps or moves people between the teams of the step (`admin.teams.set`, stage M4): the rules
   *  decide (domain/teams.ts, `decideTeamsSet`), this stores the teams (one row) and tells everyone
   *  (`team.changed`, tellTeams()). The grouping before is kept, so whoever moved keeps what they saw. Never refused
   *  by the brake, like every move of the moderation's. */
  private handleTeams(ws: WebSocket, participant: Participant, command: TeamsCommand): void {
    const now = Date.now();
    const { flow, agenda } = this.readFlow();
    const current = this.readTeams();
    const decision = decideTeamsSet(
      current,
      { at: flow.step, team: agenda.steps[flow.step]?.team !== undefined },
      command,
      participant,
      now,
    );
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    if (decision.kind === "unchanged" || current === null) {
      this.ack(ws, command.opId, this.currentSeq());
      return;
    }
    const seq = this.tellTeams(current, decision.teams);
    this.ack(ws, command.opId, seq);
  }

  /** Somebody joined in a step of teams and is in none of its teams: they join the smallest (`placeLatecomer`), one
   *  row written. The teams before and after, or null: nothing changed. The caller tells the others
   *  (tellTeams()) once the person has their snapshot. */
  private placeLatecomer(participantId: string, now: number): { before: Teams; after: Teams } | null {
    const current = this.readTeams();
    if (current === null) return null;
    const { flow, agenda } = this.readFlow();
    if (agenda.steps[flow.step]?.team === undefined || current.step !== flow.step) return null;
    const placed = placeLatecomer(current.teams, participantId);
    if (placed === null) return null;
    const after = { ...changedTeams(current, placed, now), seq: this.currentSeq() + 1 };
    this.setMeta("teams", JSON.stringify(after));
    return { before: current, after };
  }

  /** Stores teams that changed within a step (unless they are stored: `after.seq` set by the caller) and tells every
   *  browser, but `exclude`: its teams as it is told them, the notes it may read from now on and could not before,
   *  and how many stay hidden from it (`team.changed`). Returns the change's number. */
  private tellTeams(before: Teams, after: Teams, exclude?: WebSocket): number {
    const seq = after.seq > before.seq ? after.seq : this.currentSeq() + 1;
    const stored = { ...after, seq };
    if (after.seq <= before.seq) this.setMeta("teams", JSON.stringify(stored));
    const { notes } = this.readContent();
    const level = this.stepNow().seen;
    const admins = this.admins();
    const told = new Map<string, { frame: string; hidden: number }>();
    this.deliver(
      seq,
      (viewer) => {
        let frame = told.get(viewer);
        if (frame === undefined) {
          const will: Sight = { level, teams: stored };
          const hidden = hiddenAt(notes, will, viewer);
          const event: ServerEvent = {
            type: "team.changed",
            seq,
            team: teamViewFor(stored, viewer, admins.has(viewer)),
            notes: revealedFor(notes, viewer, { level, teams: before }, will),
            hidden,
          };
          frame = { frame: JSON.stringify(event), hidden };
          told.set(viewer, frame);
        }
        return { frames: [frame.frame], hidden: frame.hidden };
      },
      exclude,
    );
    return seq;
  }

  /** The moderation switches a step's moving on by itself off or on (`admin.step.auto`, stage M4): one row, the
   *  flow; the alarm follows (armAlarm()). Everyone hears the list of the steps where it is off. */
  private async handleAuto(ws: WebSocket, participant: Participant, command: AutoCommand): Promise<void> {
    const state = this.readFlow();
    const decision = decideAutoSwitch(state.flow, state.agenda, command, participant);
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, this.currentSeq());
      return;
    }
    const seq = this.currentSeq() + 1;
    const flow: Flow = { ...state.flow, seq, manual: decision.manual };
    // no list where there is none: the row keeps the shape of a wall that never switched
    if (decision.manual.length === 0) delete flow.manual;
    this.writeFlow(state, flow);
    await this.armAlarm(state.agenda, flow);
    const frame = JSON.stringify({ type: "auto.changed", seq, manual: decision.manual } satisfies ServerEvent);
    this.deliver(seq, () => ({ frames: [frame] }));
    this.ack(ws, command.opId, seq);
  }

  /** The teams of the wall, or null: it has formed none (stage M4). One row read. */
  private readTeams(): Teams | null {
    const stored = this.getMeta("teams");
    return stored === null ? null : (JSON.parse(stored) as Teams);
  }

  /** Who moderates: what a frame about the teams asks, since the moderation is told the whole map. */
  private admins(): Set<string> {
    return new Set(
      this.sql
        .exec("SELECT id FROM participants WHERE role = 'admin'")
        .toArray()
        .map((row) => String(row.id)),
    );
  }

  /** In a step of teams: for each person, which of the notes a change is about they may read (eventFor()). Read
   *  before the change is stored, so a note that is deleted is still there to ask about. */
  private seesFor(event: ContentEvent, by: string, seen: Seen): (viewer: string) => (noteId: string) => boolean {
    const ids =
      event.type === "note.created"
        ? []
        : event.type === "note.updated" || event.type === "note.deleted" || event.type === "note.action"
          ? [event.noteId]
          : event.type === "notes.moved"
            ? event.moves.map((move) => move.noteId)
            : [];
    const writers = new Map<string, { id: string; authorId: string; createdAt: number; step: number }>();
    if (event.type === "note.created") {
      const { note } = event;
      writers.set(note.id, { id: note.id, authorId: by, createdAt: note.createdAt, step: note.step ?? 0 });
    }
    const step = this.noteSteps() ? ", step" : "";
    for (const id of ids) {
      const row = this.sql.exec(`SELECT author_id, created_at${step} FROM notes WHERE id = ?`, id).toArray()[0];
      if (row !== undefined) {
        writers.set(id, {
          id,
          authorId: String(row.author_id),
          createdAt: Number(row.created_at),
          step: Number(row.step ?? 0),
        });
      }
    }
    const teams = this.readTeams();
    return (viewer) => (noteId) => {
      const note = writers.get(noteId);
      return note !== undefined && maySeeStored(note, seen, viewer, teams);
    };
  }

  /** A ballot (`ballot.cast`, stage M2): the rules decide (packages/shared/src/domain/vote.ts), this stores it and
   *  tells. One row written: the person's ballot of the step, with the number of the change; the first ballot of a
   *  wall makes the table beside it. Its sender's sockets get the ballot as stored and how many have voted now
   *  (`ballot.stored`), everybody else that number alone (`votes.count`): no ballot and no tally leaves for anybody
   *  else, the moderation included. The same ballot again writes nothing and tells nobody. A ballot is a change of
   *  the wall: the brake of the wall's day counts it and may refuse it. */
  private handleBallot(ws: WebSocket, participant: Participant, command: BallotCommand): void {
    const now = Date.now();
    const state = this.readFlow();
    const stored = this.readBallots(command.step, participant.id).get(participant.id) ?? null;
    const decision = decideBallot(state.flow, state.agenda.steps, command, stored);
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    const seq = this.currentSeq();
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, seq);
      return;
    }
    const brake = wallBrake(this.readDayMark(), seq, now, this.dailyRows);
    if (!brake.allowed) {
      this.send(ws, { type: "reject", opId: command.opId, code: "DAY_SPENT", resetsAt: brake.resetsAt });
      return;
    }
    const next = seq + 1;
    const fresh = !this.hasBallots();
    this.ctx.storage.transactionSync(() => {
      if (brake.fresh) this.setMeta("day", JSON.stringify(brake.mark));
      if (fresh) this.sql.exec(BALLOT_TABLE);
      this.sql.exec(
        `INSERT INTO ballots (step, voter, ballot, seq) VALUES (?, ?, ?, ?)
         ON CONFLICT(step, voter) DO UPDATE SET ballot = excluded.ballot, seq = excluded.seq`,
        command.step,
        participant.id,
        JSON.stringify(decision.ballot),
        next,
      );
    });
    const voted = this.votedIn(command.step);
    const own = JSON.stringify({
      type: "ballot.stored",
      seq: next,
      step: command.step,
      ballot: decision.ballot,
      voted,
    } satisfies ServerEvent);
    const count = JSON.stringify({ type: "votes.count", seq: next, step: command.step, voted } satisfies ServerEvent);
    this.deliver(next, (viewer) => ({ frames: [viewer === participant.id ? own : count] }));
    this.ack(ws, command.opId, next);
  }

  /** The moderation counts (`admin.step.count`, stage M2): the rules decide, `tally` counts the stored ballots, and
   *  the result goes to everybody at once (`results.published`). Two rows written: the result (meta
   *  'result:<step>', with the words of the options as they stand now) and the flow, in which the vote is counted
   *  from now on, with the number of the change. Sent again it finds the vote counted and changes nothing. As a
   *  step move, counting is never refused by the brake: a workshop is not stopped short of its result. */
  private handleCount(ws: WebSocket, participant: Participant, command: CountCommand): void {
    const state = this.readFlow();
    const decision = decideCount(state.flow, state.agenda.steps, command, participant);
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    const seq = this.currentSeq();
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, seq);
      return;
    }
    const { notes, groups } = this.readContent();
    const texts = new Map<string, string>([
      ...notes.map((note): [string, string] => [note.id, note.text]),
      ...groups.map((group): [string, string] => [group.id, group.title]),
    ]);
    const label = (option: VoteOption) => texts.get(option.id) ?? "";
    const ballots = [...this.readBallots(command.step).values()];
    const result = tally(decision.round, decision.config, ballots, label);
    const next = seq + 1;
    this.writeFlow(state, { ...state.flow, votes: countedRounds(state.flow.votes, command.step), seq: next }, () =>
      this.setMeta(`result:${command.step}`, JSON.stringify(result)),
    );
    const frame = JSON.stringify({ type: "results.published", seq: next, result } satisfies ServerEvent);
    this.deliver(next, () => ({ frames: [frame] }));
    this.ack(ws, command.opId, next);
  }

  /** The moderation's „Nächster Zettel“ (`admin.turn.next`, stage M5): the rules decide (packages/shared, domain/turns.ts),
   *  this stores the flow, in which one more note of the step's order is shown (one row), and tells everyone: the note
   *  to whoever did not have it, with the turns as they stand and how many notes stay hidden from them (`turn.shown`).
   *  Sent again it finds the note shown and changes nothing. Never refused by the brake, like every move of the
   *  moderation's. */
  private handleTurn(ws: WebSocket, participant: Participant, command: TurnCommand): void {
    const state = this.readFlow();
    const ids = this.noteIds();
    const decision = decideTurn(state.flow, state.agenda.steps, command, participant, (id) => ids.has(id));
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, this.currentSeq());
      return;
    }
    const seq = this.currentSeq() + 1;
    const flow: Flow = { ...state.flow, turns: withTurnRound(state.flow.turns, decision.round), seq };
    this.writeFlow(state, flow);
    const { notes } = this.readContent();
    const teams = this.readTeams();
    const was: Sight = { level: sightOf(state.agenda, state.flow), teams };
    const will: Sight = { level: sightOf(state.agenda, flow), teams };
    const turn = turnViewOf(decision.round, (id) => ids.has(id));
    const told = new Map<string, { frame: string; hidden: number }>();
    this.deliver(seq, (viewer) => {
      let one = told.get(viewer);
      if (one === undefined) {
        const hidden = hiddenAt(notes, will, viewer);
        const event: ServerEvent = {
          type: "turn.shown",
          seq,
          turn,
          notes: revealedFor(notes, viewer, was, will),
          hidden,
        };
        one = { frame: JSON.stringify(event), hidden };
        told.set(viewer, one);
      }
      return { frames: [one.frame], hidden: one.hidden };
    });
    this.ack(ws, command.opId, seq);
  }

  // ───────────────────────── the sheets of „Brainwriting 6-3-5“ ─────────────────────────

  /** A person's „Fertig für diese Runde“ (`sheet.write`): the rules decide (packages/shared, domain/sheets.ts,
   *  `decideSheetWrite`), this stores the ideas and tells. A row for every idea made, changed or taken away (up to
   *  three; an idea is never moved before the rounds are over, so the layout row is not written), in one transaction
   *  with the mark of the wall's day where the day begins; one number for the whole command, as a delete's two rows
   *  have one. The sender's sockets get their sheet as it stands (`sheet.changed`), everybody else the numbers alone
   *  (`sheet.count`): no idea leaves for anybody else, the moderation included. The same ideas again write nothing and
   *  tell nobody. A change of the wall: the brake of its day counts it and may refuse it. */
  private handleSheetWrite(ws: WebSocket, participant: Participant, command: SheetCommand): void {
    const now = Date.now();
    const state = this.readFlow();
    const content = this.readContent();
    const ids = new Set(content.notes.map((note) => note.id));
    const decision = decideSheetWrite(
      state.flow,
      state.agenda.steps,
      command,
      participant.id,
      ideasOf(content.notes, state.flow.step),
      (id) => ids.has(id),
      { count: content.notes.length, max: MAX_NOTES },
      sheetsShown(state.agenda, state.flow),
    );
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    const seq = this.currentSeq();
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, seq);
      return;
    }
    const brake = wallBrake(this.readDayMark(), seq, now, this.dailyRows);
    if (!brake.allowed) {
      this.send(ws, { type: "reject", opId: command.opId, code: "DAY_SPENT", resetsAt: brake.resetsAt });
      return;
    }
    const next = seq + 1;
    const spot = sheetSpot(decision.place, 0);
    this.ctx.storage.transactionSync(() => {
      if (brake.fresh) this.setMeta("day", JSON.stringify(brake.mark));
      // the ideas in the order of the fields: each a millisecond after the one before, so the order is kept
      decision.create.forEach((idea, at) => {
        this.sql.exec(
          `INSERT INTO notes (${NOTE_COLUMNS_SHEETS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
          idea.noteId,
          participant.id,
          idea.text,
          spot.x,
          spot.y,
          now + at,
          now + at,
          next,
          state.flow.step,
          decision.place.n,
          decision.place.row,
        );
      });
      for (const idea of decision.update) {
        this.sql.exec(
          "UPDATE notes SET text = ?, updated_at = ?, seq = ? WHERE id = ?",
          idea.text,
          now,
          next,
          idea.noteId,
        );
      }
      for (const noteId of decision.remove) this.sql.exec("DELETE FROM notes WHERE id = ?", noteId);
    });
    const after = this.readContent().notes;
    const round = sheetRoundOf(state.flow.sheets, state.flow.step) as SheetRound;
    const ideas = ideasOf(after, state.flow.step);
    const own = sheetViewFor(round, ideas, participant.id);
    // every idea is hidden from everybody until the rounds are over: each count moves by the ideas made and taken away
    const moved = decision.create.length - decision.remove.length;
    const sight: Sight = { level: sightOf(state.agenda, state.flow), teams: this.readTeams() };
    this.deliver(next, (viewer, attachment) => {
      const hidden =
        attachment.hidden === undefined ? hiddenAt(after, sight, viewer) : Math.max(0, attachment.hidden + moved);
      const event: ServerEvent =
        viewer === participant.id
          ? { type: "sheet.changed", seq: next, sheet: own, hidden }
          : {
              type: "sheet.count",
              seq: next,
              step: own.step,
              round: own.round,
              rounds: own.rounds,
              written: own.written,
              writers: own.writers,
              hidden,
            };
      return { frames: [JSON.stringify(event)], hidden };
    });
    this.ack(ws, command.opId, next);
  }

  /** The moderation's „Nächste Runde“ (`admin.round.next`): the rules decide (`decideRoundNext`), moveRound() stores
   *  and tells. Never refused by the brake, like every move of the moderation's. */
  private async handleRoundNext(ws: WebSocket, participant: Participant, command: RoundCommand): Promise<void> {
    const now = Date.now();
    const state = this.readFlow();
    const decision = decideRoundNext(
      state.flow,
      state.agenda.steps,
      command,
      participant,
      now,
      sheetsShown(state.agenda, state.flow),
    );
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    if (decision.kind === "unchanged") {
      this.ack(ws, command.opId, this.currentSeq());
      return;
    }
    const seq = await this.moveRound(state, decision, now);
    this.ack(ws, command.opId, seq);
  }

  /** The sheets pass on, by the moderation's „Nächste Runde“ or by the alarm when the round's time is up: one row, the
   *  flow with the sheets one round on and the new round's clock; the alarm follows (armAlarm()). Every browser gets
   *  the sheet that lies in front of its person now, with the clock and the worker's time (`sheet.changed`). Returns
   *  the change's number. */
  private async moveRound(
    state: FlowState,
    decision: Extract<RoundDecision, { kind: "changed" }>,
    now: number,
  ): Promise<number> {
    const seq = this.currentSeq() + 1;
    const flow: Flow = {
      ...state.flow,
      clock: decision.clock,
      sheets: withSheetRound(state.flow.sheets, decision.round),
      seq,
    };
    this.writeFlow(state, flow);
    await this.armAlarm(state.agenda, flow);
    const { notes } = this.readContent();
    const ideas = ideasOf(notes, flow.step);
    const sight: Sight = { level: sightOf(state.agenda, flow), teams: this.readTeams() };
    const told = new Map<string, { frame: string; hidden: number }>();
    this.deliver(seq, (viewer, attachment) => {
      let one = told.get(viewer);
      if (one === undefined) {
        const hidden = attachment.hidden ?? hiddenAt(notes, sight, viewer);
        const event: ServerEvent = {
          type: "sheet.changed",
          seq,
          sheet: sheetViewFor(decision.round, ideas, viewer),
          hidden,
          clock: decision.clock,
          serverNow: now,
        };
        one = { frame: JSON.stringify(event), hidden };
        told.set(viewer, one);
      }
      return { frames: [one.frame], hidden: one.hidden };
    });
    return seq;
  }

  /** Somebody joined in a step of writing rounds and has no seat: they sit down with a blank sheet (`seatLatecomer`,
   *  domain/sheets.ts), one row written, the flow. A seat can add a round (a group grows past the largest), so the
   *  wall may no longer be in its last round and its round moves on by itself again: the alarm follows (armAlarm(),
   *  a row more only where it moves). Not once the step's ideas are shown to everybody (`sheetsShown`): the rounds
   *  are over. The sheets after it and the change's number, or null: nothing changed. The caller tells the others
   *  (tellSheetCounts()) once the person has their snapshot. */
  private async seatLatecomer(participantId: string): Promise<{ round: SheetRound; seq: number } | null> {
    const state = this.readFlow();
    if (state.agenda.steps[state.flow.step]?.sheets !== true || sheetsShown(state.agenda, state.flow)) return null;
    const round = sheetRoundOf(state.flow.sheets, state.flow.step);
    const seated = round === null ? null : seatLatecomer(round, participantId);
    if (seated === null) return null;
    const seq = this.currentSeq() + 1;
    const flow: Flow = { ...state.flow, sheets: withSheetRound(state.flow.sheets, seated), seq };
    this.writeFlow(state, flow);
    await this.armAlarm(state.agenda, flow);
    return { round: seated, seq };
  }

  /** Tells every browser but `exclude` the numbers of the sheets after a latecomer sat down (`sheet.count`): how many
   *  write in the round, and how many rounds there are now. */
  private tellSheetCounts(seated: { round: SheetRound; seq: number }, exclude: WebSocket): void {
    const { notes } = this.readContent();
    const ideas = ideasOf(notes, seated.round.step);
    const view = sheetViewFor(seated.round, ideas, "");
    const { flow, agenda } = this.readFlow();
    const sight: Sight = { level: sightOf(agenda, flow), teams: this.readTeams() };
    this.deliver(
      seated.seq,
      (viewer, attachment) => {
        const hidden = attachment.hidden ?? hiddenAt(notes, sight, viewer);
        const event: ServerEvent = {
          type: "sheet.count",
          seq: seated.seq,
          step: view.step,
          round: view.round,
          rounds: view.rounds,
          written: view.written,
          writers: view.writers,
          hidden,
        };
        return { frames: [JSON.stringify(event)], hidden };
      },
      exclude,
    );
  }

  /** Whether the wall's notes hold the sheet and the row of an idea (schema 6). One row read. */
  private sheetColumns(): boolean {
    return Number(this.getMeta("schemaVersion") ?? "0") >= NOTES_SHEETS;
  }

  /** Gives the notes of a wall of an older build the columns of the sheets, and of schema 5 where it lacks them
   *  (every note of it counts from step 0 and is no action, which the defaults say), and makes it a wall of schema 6.
   *  Called in the transaction of the change of the agenda that adds „Brainwriting 6-3-5“, never on a visit. */
  private addSheetColumns(): void {
    if (!this.noteSteps()) {
      this.sql.exec("ALTER TABLE notes ADD COLUMN step INTEGER NOT NULL DEFAULT 0");
      this.sql.exec("ALTER TABLE notes ADD COLUMN action TEXT");
    }
    this.sql.exec("ALTER TABLE notes ADD COLUMN sheet INTEGER");
    this.sql.exec("ALTER TABLE notes ADD COLUMN sheet_row INTEGER");
    this.setMeta("schemaVersion", String(NOTES_SHEETS));
  }

  /** Whether the wall has stored a ballot ever: the table is made with the first one. */
  private hasBallots(): boolean {
    return this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ballots'").toArray().length > 0;
  }

  /** The ballots of a step by who cast them; with `voter`, that person's alone. Never leaves the object as it is. */
  private readBallots(step: number, voter?: string): Map<string, Ballot> {
    const ballots = new Map<string, Ballot>();
    if (!this.hasBallots()) return ballots;
    const rows =
      voter === undefined
        ? this.sql.exec("SELECT voter, ballot FROM ballots WHERE step = ?", step).toArray()
        : this.sql.exec("SELECT voter, ballot FROM ballots WHERE step = ? AND voter = ?", step, voter).toArray();
    for (const row of rows) ballots.set(String(row.voter), JSON.parse(String(row.ballot)) as Ballot);
    return ballots;
  }

  /** How many people have voted in a step: a number, the one thing the others learn before counting. */
  private votedIn(step: number): number {
    if (!this.hasBallots()) return 0;
    return Number(this.sql.exec("SELECT COUNT(*) AS n FROM ballots WHERE step = ?", step).one().n);
  }

  /** The largest number a ballot's row carries (currentSeq()). */
  private ballotSeq(): number {
    if (!this.hasBallots()) return 0;
    return Number(this.sql.exec("SELECT MAX(seq) AS seq FROM ballots").one().seq ?? 0);
  }

  /** The results of the counted votes, in the order of their steps. */
  private readResults(rounds: readonly VoteRound[] | undefined): VoteResult[] {
    return (rounds ?? [])
      .filter((round) => round.counted)
      .sort((a, b) => a.step - b.step)
      .flatMap((round) => {
        const stored = this.getMeta(`result:${round.step}`);
        return stored === null ? [] : [JSON.parse(stored) as VoteResult];
      });
  }

  /** A control of the clock: the rules decide (packages/shared/src/domain/clock.ts), this stores the clock and
   *  tells everyone, with the worker's time. One row written. In a step of writing nothing is armed: when the time is
   *  up, nothing happens here, and the object's one alarm stays the day the wall deletes itself. In a step that
   *  moves on by itself (stage M4) the alarm follows the clock's end (armAlarm()): one row more where it moves. The
   *  brake never refuses a control. */
  private async handleClock(ws: WebSocket, participant: Participant, command: ClockCommand): Promise<void> {
    const now = Date.now();
    const state = this.readFlow();
    const decision = decideClock(state.flow.clock, command, participant, stepContext(state.agenda, state.flow), now);
    if (decision.kind === "refused") {
      this.reject(ws, command.opId, decision.code);
      return;
    }
    const seq = this.currentSeq() + 1;
    const flow = { ...state.flow, clock: decision.clock, seq };
    this.writeFlow(state, flow);
    await this.armAlarm(state.agenda, flow);
    const frame = JSON.stringify({
      type: "clock.changed",
      seq,
      clock: decision.clock,
      serverNow: now,
    } satisfies ServerEvent);
    this.deliver(seq, () => ({ frames: [frame] }));
    this.ack(ws, command.opId, seq);
  }

  /** Where the wall stands in its agenda, and the agenda. A wall of schema 3 is read as it stands, and nothing is
   *  written: its old phase stands for a method (readStoredFlow(), packages/shared/src/domain/flow.ts). Every wall of
   *  this build has both rows (initialize(), migrate()); should the flow ever be missing, the wall hides rather than
   *  shows. Two rows read. */
  private readFlow(): FlowState {
    const flow = this.getMeta("flow");
    const agenda = this.getMeta("agenda");
    const stored = agenda === null ? null : (JSON.parse(agenda) as ResolvedAgenda);
    const read = readStoredFlow(flow === null ? null : JSON.parse(flow), stored);
    // without a stored agenda there is always the old phase's (readStoredFlow())
    return { flow: read.flow, agenda: read.legacy ?? (stored as ResolvedAgenda), legacy: read.legacy !== null };
  }

  /** What the step the wall is in allows, and what is seen of the others' notes. */
  private stepNow(): StepContext {
    const { flow, agenda } = this.readFlow();
    return stepContext(agenda, flow);
  }

  /** Writes the flow in the shape of now. A wall of schema 3 that has not changed its flow since writes, in the same
   *  transaction and once, the agenda its old phase stood for and its schema: from then on it is a wall of schema 4.
   *  Two rows more, once, for a wall that was made before the methods. `beside` writes in the same transaction:
   *  counting stores its result so. */
  private writeFlow(state: FlowState, flow: Flow, beside?: () => void): void {
    this.ctx.storage.transactionSync(() => {
      beside?.();
      this.setMeta("flow", JSON.stringify(flow));
      if (!state.legacy) return;
      this.setMeta("agenda", JSON.stringify(state.agenda));
      // its notes' table stays as it is: schema 4, without the step of a note (noteSteps())
      this.setMeta("schemaVersion", String(NOTES_PLAIN));
    });
  }

  /** What the wall remembers about its day, or null: it has stored no change yet. */
  private readDayMark(): DayMark | null {
    const stored = this.getMeta("day");
    return stored === null ? null : (JSON.parse(stored) as DayMark);
  }

  /** How many notes the wall holds that are not this person's, as the storage has it. Reads every note: the way of
   *  a socket that carries no count, never the usual way of a command (publish()). */
  private hiddenFor(participantId: string): number {
    const seen = this.stepNow().seen;
    if (!perNote(seen)) {
      return Number(this.sql.exec("SELECT COUNT(*) AS n FROM notes WHERE author_id != ?", participantId).one().n);
    }
    // in a step of teams, or where what is seen differs from note to note: those this person may not read
    return hiddenAt(this.readContent().notes, { level: seen, teams: this.readTeams() }, participantId);
  }

  // ───────────────────────── time ─────────────────────────

  // The object has exactly ONE alarm slot (PLAN.md 3.2). It holds the day the wall deletes itself, or, earlier, the
  // moment a step that moves on by itself runs out of time (stage M4, docs/architektur-methoden.md 3.3): the
  // earlier of the two (`nextAlarm`); and, earlier than both, the moment the first deletion kept for „Rückgängig“ is
  // to be erased (wakeForHeld()). Nothing is kept in memory: the alarm reads both deadlines from the storage,
  // and an alarm that rings late or twice finds nothing due (`decideAuto`) and only arms the slot again.
  override async alarm(): Promise<void> {
    if (!this.exists()) return;
    this.migrate();
    const now = Date.now();
    const retentionAt = Number(this.getMeta("retentionAt"));
    if (now >= retentionAt - 250) {
      await this.destroy(); // terminal: the storage is empty afterwards
      return;
    }
    // what was deleted more than five minutes ago is gone for good
    const { held, seq } = this.readHeld();
    const kept = heldAt(held, now);
    if (kept.length < held.length) this.writeHeld(kept, seq);
    const state = this.readFlow();
    // a round of writing whose time is up („Brainwriting 6-3-5“): the sheets pass on
    const round = decideSheetAuto(state.flow, state.agenda.steps, now, sheetsShown(state.agenda, state.flow));
    if (round !== null) {
      await this.moveRound(state, round, now);
      return;
    }
    const decision = decideAuto(state.flow, state.agenda, now);
    // the step's time is up: the wall moves on as if the moderation had pressed „Weiter“, and arms the next alarm
    if (decision?.kind === "changed") {
      await this.moveStep(state, decision, now);
      return;
    }
    // Woken early, by an alarm set before a deadline moved, or for a step that has moved on: arm it again.
    await this.armAlarm(state.agenda, state.flow, true);
  }

  /** The moment the one alarm is to ring: the earliest of the wall's deadlines. */
  private nextRing(retentionAt: number, agenda: ResolvedAgenda, flow: Flow): number {
    return Math.min(nextAlarm(retentionAt, agenda, flow), heldUntil(this.readHeld().held) ?? Infinity);
  }

  /** Sets the one alarm to the earliest of the wall's deadlines, where it is not set there already: a set alarm is
   *  a row written. `rung`: called from the alarm itself, whose slot is empty now. */
  private async armAlarm(agenda: ResolvedAgenda, flow: Flow, rung = false): Promise<void> {
    const next = this.nextRing(Number(this.getMeta("retentionAt")), agenda, flow);
    if (!rung && (await this.ctx.storage.getAlarm()) === next) return;
    await this.ctx.storage.setAlarm(next);
  }

  /** Somebody joined: the wall is in use, so its last day moves out, at most once a day. */
  private async keepWall(now: number): Promise<void> {
    const retentionAt = Number(this.getMeta("retentionAt"));
    if (retentionAt - now >= RETENTION_MS - RETENTION_STEP_MS) return;
    const next = now + RETENTION_MS;
    this.setMeta("retentionAt", String(next));
    const { agenda, flow } = this.readFlow();
    await this.ctx.storage.setAlarm(this.nextRing(next, agenda, flow));
  }

  /** Tells everyone, closes every socket and empties the storage: nothing of the wall is left, and the object
   *  ceases to exist once it shuts down. Every entry point asks exists() first, so the instance that is still in
   *  memory never queries a table that is gone. */
  private async destroy(): Promise<void> {
    const frame = JSON.stringify({ type: "wall.deleted" } satisfies ServerEvent);
    for (const ws of this.ctx.getWebSockets()) {
      this.trySend(ws, frame);
      this.close(ws, "wall deleted");
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  // ───────────────────────── reading the wall ─────────────────────────

  /** Brings a wall that an older build made up to this build's tables. Asked where a visit begins (the wall's
   *  info, a new socket) and by the alarm: a deploy closes every socket, so nothing else reaches a wall first.
   *  From FokusBeam's `migrate`. */
  private migrate(): void {
    const from = Number(this.getMeta("schemaVersion") ?? "0");
    // 3 → 4: the agenda and the flow in its new shape (stage M1 of the methods). Nothing is written on a visit:
    // readFlow() reads a wall of schema 3 as it stands, and its next change of the flow writes the new shape
    // (writeFlow()). So a wall of schema 3 shows exactly what it showed, and a look at it costs no row.
    if (from >= READS_AS_IS) return;
    // all of it or none: a wall never stands between two schemas
    this.ctx.storage.transactionSync(() => {
      // 1 → 2: notes, groups and the layout (stage 2). The two tables of stage 1 stay as they were made.
      if (from < 2) for (const table of CONTENT_TABLES) this.sql.exec(table);
      // 2 → 3: the phase and the clock (stage 3). A wall from before the phases showed every note to everyone, and
      // people have read them: it is revealed, and stays as it was. No table changes: a note's row has always held
      // who wrote it, and what a browser gets of that is decided where the frame is built. Written in the shape of
      // schema 4 at once: a „Freie Wand“ at its one step, which is what such a wall was.
      if (from < 3) {
        this.setMeta("flow", JSON.stringify(initialFlow()));
        this.setMeta("agenda", JSON.stringify(agendaFor({ hidden: false })));
      }
      // a wall of stage 1 gets the notes of now; one of stage 2 keeps its notes' table, without the step (schema 4)
      this.setMeta("schemaVersion", String(from < 2 ? SCHEMA_VERSION : NOTES_PLAIN));
    });
  }

  /** Whether the wall's notes keep the step they were written in and their action (schema 5): a wall made by this
   *  build. One row read. */
  private noteSteps(): boolean {
    return Number(this.getMeta("schemaVersion") ?? "0") >= NOTES_STEPS;
  }

  /** The ids of the wall's notes: what tells a turn's note that is gone from one that is there. */
  private noteIds(): Set<string> {
    return new Set(
      this.sql
        .exec("SELECT id FROM notes")
        .toArray()
        .map((row) => String(row.id)),
    );
  }

  /** Whether the wall was made and not deleted. A wall that does not exist has no tables at all. */
  private exists(): boolean {
    const hasSchema =
      this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").toArray().length > 0;
    return hasSchema && this.getMeta("id") !== null;
  }

  private wallInfo(): WallInfo {
    return {
      id: this.getMeta("id") ?? "",
      question: this.getMeta("question") ?? "",
      createdAt: Number(this.getMeta("createdAt") ?? "0"),
    };
  }

  /** Sends the whole wall to a socket of somebody who has joined. From here on the socket carries the wall's
   *  number like every other one (currentSeq()), and how many notes are hidden from its person (publish()). */
  private sendSync(ws: WebSocket, participantId: string): void {
    const sync = this.buildSync(participantId);
    ws.serializeAttachment({
      ...readAttachment(ws),
      participantId,
      seq: sync.seq,
      hidden: sync.hidden,
    } satisfies SocketAttachment);
    this.send(ws, sync);
  }

  /** The whole wall for one person. Built per person, and the one place a snapshot is built: what this person may
   *  read of the notes is decided by the shared rules (`notesFor`), as publish() has them decide it for an event.
   *  Stored notes leave the object through these two, through revealing (handleStep()) and through the export
   *  (exportFor(), which asks the same rule), nowhere else. */
  private buildSync(participantId: string): Sync {
    const { flow, agenda } = this.readFlow();
    const content = this.readContent();
    const teams = this.readTeams();
    const view = notesFor(content.notes, sightOf(agenda, flow), participantId, teams);
    const categories = this.readCategories();
    // a step that votes: one's own ballot in it and how many have voted, never anybody else's ballot; and the
    // results of what is counted
    const round = roundOf(flow.votes, flow.step);
    // a step of writing rounds: the sheet in front of this person, and the counts, nothing of any other sheet
    const sheets = agenda.steps[flow.step]?.sheets === true ? sheetRoundOf(flow.sheets, flow.step) : null;
    const template = this.readTemplate();
    const merged = this.readMerged();
    const summary = this.readSummary();
    return {
      type: "sync",
      protocolVersion: PROTOCOL_VERSION,
      serverNow: Date.now(),
      wall: this.wallInfo(),
      participants: this.roster(),
      you: { participantId },
      // A snapshot reads every row anyway, so it knows the number as the storage has it and takes the larger of
      // the two: sockets and storage agree, and where they ever did not, the snapshot puts it right.
      seq: Math.max(
        this.carriedSeq() ?? 0,
        content.seq,
        flow.seq,
        this.ballotSeq(),
        teams?.seq ?? 0,
        template.seq,
        categories.seq,
        merged.seq,
        summary.seq,
        this.readHeld().seq,
      ),
      agenda,
      step: flow.step,
      reach: flow.reach,
      hidden: view.hidden,
      clock: flow.clock,
      notes: view.notes,
      groups: content.groups,
      categories: categories.categories,
      arrangeRun: this.readArranged()?.runId ?? null,
      votes: flow.votes ?? [],
      ballot: round === null ? null : (this.readBallots(flow.step, participantId).get(participantId) ?? null),
      voted: round === null ? 0 : this.votedIn(flow.step),
      results: this.readResults(flow.votes),
      // the teams as this person is told them: the moderation the map, everybody else their own team
      teams: teams === null ? null : teamViewFor(teams, participantId, this.admins().has(participantId)),
      manual: flow.manual ?? [],
      // the steps that reveal by turn: how many are shown and left, never the order
      turns: (flow.turns ?? []).map((round) => turnViewOf(round, (id) => content.notes.some((note) => note.id === id))),
      sheet: sheets === null ? null : sheetViewFor(sheets, ideasOf(content.notes, flow.step), participantId),
      // the template with the groups that stand for its fields (protocol 13)
      template: template.template,
      // the last merge of notes, while it can be taken back (protocol 14)
      mergeRun: merged.record?.runId ?? null,
      // the summary the moderation took over (protocol 14)
      summary: summary.summary,
    };
  }

  /** Everything the wall holds, each note with who wrote it and at the place it lies now, and the largest number a
   *  row of the content carries. What of it a person gets is not decided here. */
  private readContent(): { notes: StoredNote[]; groups: Group[]; seq: number } {
    const layout = this.readPositions();
    let seq = layout.seq;
    // a note's category only where the wall knows it: one taken away is none (domain/categories.ts)
    const categories = this.readCategories().categories;
    const notes = this.sql
      .exec(`SELECT ${this.noteColumns()} FROM notes ORDER BY created_at, id`)
      .toArray()
      .map((found): StoredNote => {
        const row = found as unknown as NoteRow;
        seq = Math.max(seq, Number(row.seq));
        return rowToNote(row, layout.positions, categories);
      });
    const groups = this.readGroups();
    return { notes, groups: groups.groups, seq: Math.max(seq, groups.seq) };
  }

  private noteColumns(): string {
    return `${this.sheetColumns() ? NOTE_COLUMNS_SHEETS : this.noteSteps() ? NOTE_COLUMNS : NOTE_COLUMNS_PLAIN}${
      this.noteCategories() ? ", category" : ""
    }`;
  }

  /** One note as readContent() has it, or null: the wall holds no such note. */
  private storedNote(id: string, positions: Positions): StoredNote | null {
    const row = this.sql.exec(`SELECT ${this.noteColumns()} FROM notes WHERE id = ?`, id).toArray()[0];
    if (row === undefined) return null;
    return rowToNote(row as unknown as NoteRow, positions, this.readCategories().categories);
  }

  /** Every group of the wall, in the order of the list, and the largest number a group's row carries. */
  private readGroups(): { groups: Group[]; seq: number } {
    let seq = 0;
    const groups = this.sql
      .exec(`SELECT ${GROUP_COLUMNS} FROM groups ORDER BY ord, id`)
      .toArray()
      .map((found) => {
        const row = found as unknown as GroupRow;
        seq = Math.max(seq, Number(row.seq));
        return rowToGroup(row);
      });
    return { groups, seq };
  }

  /** Who is here is read from the open sockets, never written: presence costs no row. */
  private onlineIds(): Set<string> {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const participantId = readAttachment(ws)?.participantId ?? null;
      if (participantId !== null) ids.add(participantId);
    }
    return ids;
  }

  private roster(): Participant[] {
    const online = this.onlineIds();
    return this.sql
      .exec("SELECT id, name, role, demoted FROM participants ORDER BY joined_at, id")
      .toArray()
      .map((row) => rowToParticipant(row as unknown as ParticipantRow, online.has(String(row.id))));
  }

  private participantForSocket(ws: WebSocket): Participant | null {
    const participantId = readAttachment(ws)?.participantId ?? null;
    if (participantId === null) return null;
    const row = this.sql
      .exec("SELECT id, name, role, demoted FROM participants WHERE id = ?", participantId)
      .toArray()[0] as unknown as ParticipantRow | undefined;
    return row ? rowToParticipant(row, true) : null;
  }

  private getMeta(key: string): string | null {
    const row = this.sql.exec("SELECT value FROM meta WHERE key = ?", key).toArray()[0];
    return row ? String(row.value) : null;
  }

  private setMeta(key: string, value: string): void {
    this.sql.exec(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      key,
      value,
    );
  }

  // ───────────────────────── sending ─────────────────────────

  private send(ws: WebSocket, event: ServerEvent): void {
    this.trySend(ws, JSON.stringify(event));
  }

  private sendError(ws: WebSocket, code: ErrorCode): void {
    this.send(ws, { type: "error", code });
  }

  private ack(ws: WebSocket, opId: string, seq: number): void {
    this.send(ws, { type: "ack", opId, seq });
  }

  private reject(ws: WebSocket, opId: string, code: RejectCode): void {
    this.send(ws, { type: "reject", opId, code });
  }

  /** Tells everyone on the wall of a stored change of its content. The one way such a change leaves the object:
   *  what each person hears of it is decided by the shared rules (`eventFor`), per socket, as buildSync() has them
   *  decide it for a snapshot. `event` is the change as `by`, who made it, gets it.
   *
   *  While the notes are hidden, everybody but `by` hears the change's number and how many notes are hidden from
   *  them now. That count is carried on the socket and moved on by the change, so telling it reads no row; a socket
   *  that carries none gets it from the storage. */
  private publish(
    event: ContentEvent,
    by: string,
    ctx: StepContext,
    sees?: (viewer: string) => (noteId: string) => boolean,
  ): void {
    // one text per distinct frame: whoever made the change, everybody else, and each count
    const texts = new Map<string, string>();
    const text = (key: string, viewer: string, hidden: number): string => {
      let frame = texts.get(key);
      if (frame === undefined) {
        frame = JSON.stringify(eventFor(event, by, viewer, ctx.sight, hidden));
        texts.set(key, frame);
      }
      return frame;
    };
    const moved = hiddenChange(event);
    this.deliver(event.seq, (viewer, attachment) => {
      if (viewer === by) return { frames: [text("by", viewer, 0)] };
      if (sees === undefined && ctx.seen === "all") return { frames: [text("others", viewer, 0)] };
      // in a step of teams, or where what is seen differs from note to note: the change itself to whoever may read
      // its notes, its number to everybody else
      if (sees !== undefined) {
        const told = eventFor(event, by, viewer, ctx.sight, 0, sees(viewer));
        if (told.type !== "wall.occupancy") return { frames: [JSON.stringify(told)] };
      }
      // never below none: a count is a frame every browser has to be able to read
      const hidden = attachment.hidden === undefined ? this.hiddenFor(viewer) : Math.max(0, attachment.hidden + moved);
      let frame = texts.get(`hidden ${hidden}`);
      if (frame === undefined) {
        frame = JSON.stringify({ type: "wall.occupancy", seq: event.seq, hidden } satisfies ServerEvent);
        texts.set(`hidden ${hidden}`, frame);
      }
      return { frames: [frame], hidden };
    });
  }

  /** Sends every socket of a joined person the frames `frames` gives for it, and notes on it the wall's number
   *  after them (currentSeq()) and, where `frames` says one, the count of the notes hidden from its person. Every
   *  frame that carries a number goes out through here, so no socket ever misses one. */
  private deliver(
    seq: number,
    frames: (participantId: string, attachment: SocketAttachment) => { frames: string[]; hidden?: number },
    exclude?: WebSocket,
  ): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      const attachment = readAttachment(ws);
      const participantId = attachment?.participantId ?? null;
      if (attachment === null || participantId === null) continue;
      const out = frames(participantId, attachment);
      try {
        ws.serializeAttachment({
          ...attachment,
          seq,
          ...(out.hidden === undefined ? {} : { hidden: out.hidden }),
        } satisfies SocketAttachment);
      } catch {
        // already closed: it sends no command any more, and every other socket has the number
      }
      for (const frame of out.frames) this.trySend(ws, frame);
    }
  }

  /** To everyone who has joined, except `exclude`. */
  private broadcast(event: ServerEvent, exclude?: WebSocket): void {
    const frame = JSON.stringify(event);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude || (readAttachment(ws)?.participantId ?? null) === null) continue;
      this.trySend(ws, frame);
    }
  }

  // A socket can die between getWebSockets() and send() — one dead socket
  // must not stop the others from hearing.
  private trySend(ws: WebSocket, frame: string): void {
    try {
      ws.send(frame);
    } catch {
      // already closed
    }
  }

  private close(ws: WebSocket, reason: string): void {
    try {
      ws.close(1000, reason);
    } catch {
      // already closing
    }
  }
}

function rowToParticipant(row: ParticipantRow, online: boolean): Participant {
  return {
    id: String(row.id),
    name: String(row.name),
    role: String(row.role) as ParticipantRole,
    online,
  };
}

function rowToNote(row: NoteRow, positions: Positions, categories: readonly Category[]): StoredNote {
  return {
    id: String(row.id),
    authorId: String(row.author_id),
    text: String(row.text),
    ...placementOf(Number(row.x0), Number(row.y0), positions[String(row.id)]),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    ...stepAndAction(row),
    ...sheetOf(row),
    ...categoryOf(row.category, categories),
  };
}

function rowToGroup(row: GroupRow): Group {
  return {
    id: String(row.id),
    title: String(row.title),
    titleSource: String(row.title_source) as TitleSource,
    locked: Number(row.locked) === 1,
    x: Number(row.x),
    y: Number(row.y),
    w: Number(row.w),
    h: Number(row.h),
    ord: Number(row.ord),
  };
}

/** A note's step and action as a frame carries them: only where there is one (schema 5). */
function stepAndAction(row: { step?: unknown; action?: unknown }): { step?: number; action?: NoteAction } {
  const step = Number(row.step ?? 0);
  const action = typeof row.action === "string" ? (JSON.parse(row.action) as NoteAction) : null;
  return { ...(step > 0 ? { step } : {}), ...(action === null ? {} : { action }) };
}

/** The sheet and the row of an idea of „Brainwriting 6-3-5“ as a frame carries them: only where there is one
 *  (schema 6). */
function sheetOf(row: { sheet?: unknown; sheet_row?: unknown }): { sheet?: SheetPlace } {
  if (row.sheet === null || row.sheet === undefined || row.sheet_row === null || row.sheet_row === undefined) return {};
  return { sheet: { n: Number(row.sheet), row: Number(row.sheet_row) } };
}

/** The ideas on the sheets of step `step`: the notes written in it that stand on a sheet. */
function ideasOf(notes: readonly StoredNote[], step: number): StoredNote[] {
  return notes.filter((note) => note.sheet !== undefined && (note.step ?? 0) === step);
}

/** A note's category as a frame carries it: only one the wall knows. */
function categoryOf(stored: unknown, categories: readonly Category[]): { category?: string } {
  const category = typeof stored === "string" ? knownCategory(categories, stored) : undefined;
  return category === undefined ? {} : { category };
}

/** Where a note lies: where it was moved to last, or where it was made, in no group. */
function placementOf(x0: number, y0: number, moved: Positions[string] | undefined): Placement {
  return moved === undefined ? { x: x0, y: y0, groupId: null } : { x: moved[0], y: moved[1], groupId: moved[2] };
}

function readAttachment(ws: WebSocket): SocketAttachment | null {
  const attachment: unknown = ws.deserializeAttachment();
  if (attachment === null || typeof attachment !== "object") return null;
  return attachment as SocketAttachment;
}

/** Whether a text frame is larger than the protocol allows, measured as it travels: in UTF-8 bytes. The cap exists
 *  to refuse absurd frames before paying for JSON.parse, so the look is cheap: a string's length bounds its bytes
 *  from both sides (a UTF-16 code unit becomes one to three), and only a frame between the bounds is encoded. */
function tooLarge(frame: string): boolean {
  if (frame.length > MAX_FRAME_BYTES) return true;
  if (frame.length * 3 <= MAX_FRAME_BYTES) return false;
  return new TextEncoder().encode(frame).byteLength > MAX_FRAME_BYTES;
}

/** A seed for forming teams at random (domain/teams.ts): 32 bits from the platform's random source, stored with the
 *  teams. */
function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

/** Whether what a person reads of the notes has to be worked out note by note: in a step of teams, or where what is
 *  seen differs from note to note (stage M5). */
function perNote(seen: Seen): boolean {
  return typeof seen !== "string" || seen === "team";
}

/** How many of the wall's notes a person may not read at `sight`. */
function hiddenAt(notes: readonly StoredNote[], sight: Sight, viewer: string): number {
  return notes.filter((note) => !maySeeStored(note, sight.level, viewer, sight.teams)).length;
}
