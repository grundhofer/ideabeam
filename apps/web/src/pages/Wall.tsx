// Wall.tsx: the wall behind an address. Whoever opens the address is first asked nothing: the app looks whether the
// wall exists. A browser that was on it before goes back on under its name; a new one joins with a name, at the
// wall's door. On the wall stand its question, its state with what to do now, its notes and groups as a
// surface (components/Surface.tsx) or as a list (components/WallList.tsx), and the people on it (docs/ANSICHTEN.md). The wall's tools are in its head: the link to copy and, in „Mehr“, the moderation's. The address is the capability: whoever has it may join. Who moderates holds a second one, the
// admin token: in the browser that made the wall, or from a moderation link opened here (lib/links.ts).
//
// A wall runs a method (PLAN-METHODEN.md): the steps of its agenda, which stand at the top as the wall's navigation
// (components/WallSteps.tsx), under them what to do now, and the method with its short description. The moderation
// moves on with „Weiter: <next step>“, its primary action where the step has no other, and goes back with „Zurück“
// beside the steps; going back never hides. „Weiter“ is the moderation's alone: everybody else has the action of
// their own at the window's bottom. „Still sammeln“ starts with hidden writing: everyone sees their own
// notes and how many the others have written, the state says so, and the moderation reveals, for good („Weiter:
// Aufdecken“, which asks first). In a writing step the moderation can set a clock; everybody reads the time left at
// the wall's top and in the tab's title (lib/clock.ts). A „Freie Wand“ has one step, and every note is there for
// everyone at once.
//
// Once the notes are revealed the moderation's primary action is „Ordnen“ (PLAN.md 4.3): the AI proposes groups, the
// proposal stands on the wall as a preview in the moderation's browser alone, and „Anwenden“ makes it the wall's for
// everyone, „Verwerfen“ lets it go (store/arrange.ts, lib/arrange.ts). The line under the action says where it is
// computed, before anything is sent. The last arrangement can be taken back: at once while nothing has changed
// since, after a question once something has.
//
// A step that votes (stage M2, „Wählen“ in „Still sammeln“) shows a ballot in the place of the surface
// (components/Ballot.tsx): the options with − and +, the points left, and „Abgeben“ as the primary action, which names what is missing until there is something to hand in; the
// moderation's primary action is „Auszählen“, with „Abgeben“ beside it. The state says the person's own standing and
// how many have voted („Abgegeben. 5 von 8 haben abgegeben.“, with the view's one track), never what. Once counted, everybody sees the result
// as a ranked list at once; the moderation goes on with „Weiter“, and in the steps after it the result stands beside
// the surface.
//
// A step that estimates (stage M3, „Schätzen – Diskutieren – Schätzen“) shows the estimate in the place of the
// surface (components/Estimate.tsx): a number field with the step's unit, in the first round the short reason under
// it, which is a note of this person's, hidden until the next step shows it without a name; „Abgeben“ sends both.
// The moderation counts as in a vote; everybody then sees the summary of the round (median, middle half, range, how
// many), never a single estimate. The second round shows the first round's summary above its field, and its counted
// view both rounds; in the steps after, they stand beside the surface.
//
// A step of pairs or small groups (stage M4, „1-2-4-Alle“) says at the top which team the person is in and with whom
// („Du bist in Team 3 mit Anna und Ben.“), and the breakout room of the video tool to talk in; each team's area stands
// on the surface, and the list has a heading per team. The moderation sees every team and swaps people under „Mehr“ →
// „Teams“ (components/Teams.tsx). A step that moves on by itself says so with its time; the moderation can switch that
// off under „Mehr“. The method's attribution (Liberating Structures) stands under its description.
//
// Stage M5: a step of a method that says what to do now carries that sentence under the step. A step that reveals by
// turn („Reihum aufdecken“) shows the notes one at a time as the moderation presses „Nächster Zettel“, its primary
// action while notes are left; the state says how many are shown, the zone how many are left. A step that ranks
// shows the ranking in the place of the surface (components/Rank.tsx). A step that decides shows the method's
// actions in the place of the surface (components/Actions.tsx), where the moderation agrees on each with „Wer“ and
// „Bis wann“. A step in which somebody presents and nobody writes offers no „Neuer Zettel“.
//
// „Brainwriting 6-3-5“ (PLAN.md 7.2, no. 37): its writing rounds show the sheet in front of the person in the place of
// the surface (components/Sheet.tsx): the earlier rows of that sheet, read-only and without names, and three fields
// for the round's ideas; „Fertig für diese Runde“ is everybody's primary action, the moderation's is „Nächste Runde“
// (in the last round „Weiter“, which reveals every sheet and asks first). The state says the round and how many have
// written; the live region says when a new sheet lies in front of the person.
//
// With a key of its own (PLAN.md 4.5, „Eigener KI-Schlüssel“ in „Mehr“, store/key.ts) the moderation's browser asks
// its own provider instead: the line under the action then names that provider, and a quiet line at the wall's top
// says so and how to go back.
//
// A wall with a template (PLAN.md 7.2, no. 36) shows its fields as groups with their prompt inside while they are
// empty, and how full each is as a word (components/Surface.tsx, WallList.tsx, lib/fields.ts). Its state says, in a
// line under what to do now, which fields are still empty and which thin; for the moderation in the state's own type,
// for everybody else as a quiet line; while notes are hidden from this browser it says that the gaps show after
// revealing. Under it the moderation finds „In Felder ordnen“ wherever „Ordnen“ is offered: the AI puts the notes
// that lie in no field into the fields, through the same preview, „Anwenden“ and „Rückgängig“ (store/arrange.ts).
// „Mehr“ → „Vorlage“ changes the template (components/TemplateDialog.tsx).
//
// „KI-Zusammenfassung“ (PLAN.md 7.2, no. 39): once the wall holds groups with notes and every note is seen by
// everybody, the moderation finds „Zusammenfassen“ in the wall's bar beside „Neue Gruppe“ where „Ordnen“ is offered,
// else (and on a phone) under „Mehr“. The dialog first says where the texts go, then shows the AI's texts as a preview
// (components/SummaryDialog.tsx, store/summary.ts), and „Übernehmen“ shows them to everybody: at the top of the list
// with each group's sentences under its heading, and in the column beside the surface (components/SummaryParts.tsx).
// A quiet line says when the groups have changed since. „Mehr“ → „Zusammenfassung entfernen“ takes it away at once,
// with „Rückgängig“.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { customName, PROVIDERS, providerOf, type KeyProviderId } from "@ideabeam/arrange";
import {
  ARRANGE_MIN_NOTES,
  areaBox,
  areaHead,
  categoryCounts,
  extendClock,
  criterionName,
  fieldGroupIds,
  generateHexId,
  itemSpan,
  MAX_GROUPS,
  MAX_NOTES,
  methodOfStep,
  NOTE_TEXT_MAX,
  methodAttribution,
  methodTexts,
  nameInitials,
  roleOf,
  roleTexts,
  roundOf,
  self,
  shown,
  stepContextOf,
  stepHint,
  stepName,
  stepReveals,
  summarySource,
  summaryStale,
  takesTemplate,
  templateTexts,
  THIN_BELOW,
  WALL_DAILY_RUNS,
  WALL_ID_PATTERN,
  type Ballot,
  type EstimateResult,
  type MethodId,
  type Note,
  type NoteAction,
  type Participant,
  type RankingResult,
  type RecordKind,
  type VoteResult,
  type WallInfo,
} from "@ideabeam/shared";
import { ActionsPanel, type Goal } from "../components/Actions";
import { AgendaDialog } from "../components/AgendaDialog";
import { CategoriesDialog } from "../components/CategoriesDialog";
import { CategoryFilter } from "../components/CategoryParts";
import { BallotPanel, Results, type Marks } from "../components/Ballot";
import { ConsentPanel, ConsentResults, type Consent } from "../components/Consent";
import { ScorePanel, ScoreResults, halfScored, scored, type Scores } from "../components/Score";
import { EstimatePanel, EstimateResults, summarySentence } from "../components/Estimate";
import { ClockControls } from "../components/ClockControls";
import { CopyKey } from "../components/CopyKey";
import { useDoneLight } from "../components/doneLight";
import { DuplicatesPanel } from "../components/Duplicates";
import { OwnKeyAsk, providerFacts } from "../components/OwnKeyAsk";
import { QrCode } from "../components/QrCode";
import { RankPanel } from "../components/Rank";
import { SheetPanel, type SheetSent } from "../components/Sheet";
import { Spur } from "../components/Spur";
import { Surface, type WallHandle } from "../components/Surface";
import { TeamsDialog } from "../components/Teams";
import { SummaryDialog } from "../components/SummaryDialog";
import { SummarySection, type SummaryView } from "../components/SummaryParts";
import { TemplateDialog } from "../components/TemplateDialog";
import { View } from "../components/View";
import { WallList } from "../components/WallList";
import { WallSteps } from "../components/WallSteps";
import { WallZone } from "../components/WallZone";
import { useLang } from "../i18n";
import { exportWall, findWall } from "../lib/api";
import { arrangeable, previewOf, undoAsks } from "../lib/arrange";
import { fieldMarks, fieldsOf, fieldsPreviewOf } from "../lib/fields";
import { mayFindDuplicates } from "../lib/duplicates";
import { clockLine, useClockTurns, workerTime } from "../lib/clock";
import { sheetIdeas, sheetSendIn, sheetUnsent } from "../lib/sheet-send";
import { parseEstimate } from "../lib/estimate";
import { saveText } from "../lib/download";
import { laterDay, clock as timeOfDay, unit } from "../lib/format";
import { guide, summary } from "../lib/guide";
import { checkText, DISPLAY_NAME_MAX, tidy, type TextFault } from "../lib/input";
import { adminLink, wallLink } from "../lib/links";
import { usePaced } from "../lib/paced";
import { looseSpot } from "../lib/surface/groups";
import { sizeOf } from "../lib/surface/notes";
import { rejectKey } from "../lib/rejected";
import { forgetDeleted } from "../lib/undo";
import { firstView, storeView, type WallView } from "../lib/wall-view";
import { ActionZone } from "../sebaro/react/ActionZone";
import { Dialog } from "../sebaro/react/Dialog";
import { Field } from "../sebaro/react/Field";
import { Icon } from "../sebaro/react/Icon";
import { Segmented } from "../sebaro/react/Segmented";
import { Status } from "../sebaro/react/Status";
import { useArrange } from "../store/arrange";
import { useDuplicates } from "../store/duplicates";
import { useSummary } from "../store/summary";
import { useOwnKey } from "../store/key";
import { useToast } from "../store/toast";
import { useWall, type Refusal, type Rejected } from "../store/wall";
import { useWalls } from "../store/walls";

const START = "/";

/** What the app knows about the address: still asking, no such wall, the request failed, or the wall. */
type Found = { is: "asking" } | { is: "unknown" } | { is: "failed" } | { is: "found"; wall: WallInfo };

export default function Wall() {
  const { id = "" } = useParams();
  // A wall's address is its capability: no search index may list one that was posted in public. The host says
  // so in a header (static/_headers); this tag is the half for a crawler that runs the script.
  useEffect(() => {
    const tag = document.createElement("meta");
    tag.name = "robots";
    tag.content = "noindex";
    document.head.append(tag);
    return () => tag.remove();
  }, []);
  // another address is another wall: nothing of the last one stays
  return <WallAt key={id} wallId={id} />;
}

function WallAt({ wallId }: { wallId: string }) {
  const { t } = useTranslation();
  const wellFormed = WALL_ID_PATTERN.test(wallId);
  const [found, setFound] = useState<Found>(wellFormed ? { is: "asking" } : { is: "unknown" });
  const [attempt, setAttempt] = useState(0);
  const as = useWalls((state) => state.walls.find((wall) => wall.id === wallId)?.as);
  const live = useWall();
  const mine = live.wallId === wallId;

  // does the wall exist?
  useEffect(() => {
    if (!wellFormed) return;
    let current = true;
    void findWall(wallId).then((result) => {
      if (!current) return;
      if (result.ok) setFound({ is: "found", wall: result.wall });
      else {
        setFound({ is: result.why });
        if (result.why === "unknown") useWalls.getState().forget(wallId);
      }
    });
    return () => {
      current = false;
    };
  }, [wallId, wellFormed, attempt]);

  // leaving the view leaves the wall
  useEffect(() => () => useWall.getState().leave(), [wallId]);

  // a browser that was on this wall before goes back on under its name, as the same person
  const exists = found.is === "found";
  useEffect(() => {
    if (!exists || as === undefined) return;
    const wall = useWall.getState();
    if (wall.wallId !== wallId) wall.enter(wallId, as);
  }, [exists, wallId, as]);

  // What stands at this address now. It changes while the address stays: asking, then the door or the wall, perhaps
  // the wall's end. Each time the view is another one, and its heading takes the focus, as after a navigation; the
  // first one took it from Shell, or, on the page's first load, leaves it to the browser.
  const joining = mine && live.refusal === null && !live.state.wall;
  const stage =
    found.is !== "found"
      ? found.is
      : mine && live.state.deleted
        ? "deleted"
        : mine && live.erased
          ? "erased"
          : mine && live.state.wall
            ? "on"
            : joining && as !== undefined
              ? "opening"
              : "door";
  const shown = useRef(stage);
  useLayoutEffect(() => {
    if (shown.current === stage) return;
    shown.current = stage;
    document.querySelector<HTMLElement>("[data-sb-view] h1")?.focus();
  }, [stage]);

  if (found.is === "asking") return <Opening />;
  if (found.is === "unknown") {
    return (
      <View name="wand" type="state-error" title={t("wall.unknownTitle")} back={START} noPrimary>
        <div className="sb-container">
          <p>{t("wall.unknownText")}</p>
        </div>
      </View>
    );
  }
  if (found.is === "failed") {
    const again = () => {
      setFound({ is: "asking" });
      setAttempt(attempt + 1);
    };
    return (
      <View
        name="wand"
        type="state-error"
        title={t("wall.title")}
        back={START}
        zone={
          <ActionZone>
            <button className="sb-primary-action" type="button" onClick={again}>
              <span className="sb-primary-action__label">{t("wall.retry")}</span>
            </button>
          </ActionZone>
        }
      >
        <div className="sb-container">
          <p>{t("wall.failedText")}</p>
        </div>
      </View>
    );
  }

  if (stage === "deleted") {
    return (
      <View name="wand" type="state-error" title={t("wall.deletedTitle")} back={START} noPrimary>
        <div className="sb-container">
          <p>{t("wall.deletedText")}</p>
        </div>
      </View>
    );
  }
  // „Meine Angaben löschen“: the wall has forgotten this person, and this browser the wall
  if (stage === "erased") {
    return (
      <View name="wand" type="state-error" title={t("wall.erasedTitle")} back={START} noPrimary>
        <div className="sb-container">
          <p>{t("wall.erasedText")}</p>
        </div>
      </View>
    );
  }
  // on the wall: the first `sync` of this visit has arrived
  if (stage === "on") return <OnWall wallId={wallId} />;
  // on the way, as somebody the wall knows
  if (stage === "opening") return <Opening />;
  // new here, or not let on. The door stays while the wall is asked, so the name typed stays too
  return (
    <Door
      wall={found.wall}
      refusal={mine ? live.refusal : null}
      busy={joining}
      onJoin={(name) => useWall.getState().enter(wallId, name)}
    />
  );
}

/** Remote work that may take more than a moment says so where its result will stand. */
function Opening() {
  const { t } = useTranslation();
  return (
    <View name="wand" type="state-loading" title={t("wall.title")} back={START} noPrimary>
      <div className="sb-container">
        <p role="status">{t("wall.opening")}</p>
      </div>
    </View>
  );
}

const FIELD = "app-f-as";

/** The wall's door: its question is the heading, and the one thing asked is the name to join with. */
function Door(props: { wall: WallInfo; refusal: Refusal | null; busy: boolean; onJoin(name: string): void }) {
  const { t } = useTranslation();
  const { wall, refusal, busy, onJoin } = props;
  const [as, setAs] = useState(useWalls.getState().displayName);
  const [fault, setFault] = useState<TextFault>();
  // the name the wall refused: its sentence stands until another name is typed
  const [sent, setSent] = useState("");
  const taken = refusal === "NAME_TAKEN" && tidy(as) === sent;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const found = checkText(as, DISPLAY_NAME_MAX);
    setFault(found);
    if (found) {
      document.getElementById(FIELD)?.focus();
      return;
    }
    setSent(tidy(as));
    onJoin(tidy(as));
  };
  // the wall said no: the focus goes to the field the answer is about
  useEffect(() => {
    if (refusal === "NAME_TAKEN") document.getElementById(FIELD)?.focus();
  }, [refusal]);

  // the action waits for a name, and says so; pressed, it leads to the field
  const nameless = !busy && tidy(as) === "";
  const label = t("common.yourName");
  const error =
    fault === "missing"
      ? t("common.missing", { label })
      : fault === "tooLong"
        ? t("common.tooLong", { label, max: DISPLAY_NAME_MAX })
        : taken
          ? t("join.taken")
          : undefined;

  return (
    <View name="beitreten" type="form" title={wall.question} back={START}>
      <div className="sb-container">
        <form className="sb-form-grid" id="app-form" aria-label={t("join.title")} noValidate onSubmit={onSubmit}>
          <Field id={FIELD} label={label} help={t("common.yourNameHelp")} error={error}>
            {(control) => (
              <input
                {...control}
                type="text"
                autoComplete="nickname"
                required
                value={as}
                onChange={(e) => {
                  setAs(e.target.value);
                  setFault(undefined);
                }}
              />
            )}
          </Field>
          <p className="sb-action-hint sb-form-grid__wide">{t("common.toServer")}</p>
          <div className="sb-form-grid__actions">
            {/* the reason of a refusal that is no field's: a line of its own in the action's row, right before it */}
            <p className="sb-form-grid__message" role="alert">
              {refusal === "WALL_FULL" && (
                <>
                  <Icon name="error--filled-16" size={16} />
                  {t("join.full")}
                </>
              )}
            </p>
            <button
              className="sb-primary-action"
              type="submit"
              aria-busy={busy || undefined}
              data-sb-progress={busy ? "indeterminate" : undefined}
              data-sb-waiting={nameless ? "" : undefined}
            >
              <span className="sb-primary-action__label">
                {t(
                  busy
                    ? "join.joining"
                    : nameless
                      ? "join.waiting"
                      : refusal === "WALL_FULL"
                        ? "join.retry"
                        : "join.title",
                )}
              </span>
              <i className="sb-primary-action__bar" aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </View>
  );
}

function Person({ person, you }: { person: Participant; you: boolean }) {
  const { t } = useTranslation();
  const admin = person.role === "admin";
  return (
    <li className="sb-list-row">
      <span className="sb-list-row__lead">
        {/* the avatar's ring and shield repeat for the eye what the row says in words */}
        <span
          className="sb-avatar sb-avatar--32"
          aria-hidden="true"
          data-sb-presence={person.online ? undefined : "offline"}
        >
          {nameInitials(person.name)}
          {admin && <Icon name="shield--16" size={16} className="sb-avatar__role" />}
        </span>
      </span>
      <div className="sb-list-row__main">
        <p className="sb-list-row__title">
          {person.name}
          {you && <> {t("wall.you")}</>}
        </p>
        {admin && <p className="sb-list-row__meta">{t("wall.admin")}</p>}
      </div>
      <span className="sb-list-row__trail">
        {person.online ? (
          <Status tone="success" icon="success--16" small>
            {t("wall.here")}
          </Status>
        ) : (
          <Status tone="neutral" icon="pending--16" small>
            {t("wall.away")}
          </Status>
        )}
      </span>
    </li>
  );
}

/** What „Abgeben“ waits for, and the control that is asked for: the key leads there */
type VoteMissing = "dots" | "approval" | "rank" | "score" | "consent" | "consentReason" | "estimate";
const MISSING_AT: Record<VoteMissing, string> = {
  dots: ".app-ballot__stepper > button:last-of-type",
  approval: ".app-ballot__stepper > button:last-of-type",
  rank: ".app-ballot__list button",
  score: ".app-score__fields select",
  consent: ".app-consent__form input",
  consentReason: ".app-consent__form textarea",
  estimate: ".app-estimate__form input",
};

// below this width the people stand under the surface, behind their heading; from it on, beside the surface
const NARROW = "(max-width: 63.99rem)";
// below the first page breakpoint (640 px) the wall's bar has no room for „Zusammenfassen“: it stands under „Mehr“
const PHONE = "(max-width: 39.99rem)";

/** While the AI arranges: one sentence that says what happens, and how long it has taken so far. Both stand once the
 *  answer has taken a second (a run that is refused answers at once, and never worked), the sentence as large as the
 *  state. It is said to a screen reader once, when it appears; the seconds are read, not announced. No steps and no
 *  bar: the Worker answers once, when the whole run is over, and the app knows nothing in between. `provider`: the
 *  moderation's own, by its name, where its key is asked with. */
function Waiting(props: {
  since: number;
  notes: number;
  provider: string | null;
  /** „In Felder ordnen“: the sentence says the notes go into the fields */
  fields: boolean;
  /** „Doppelte suchen“ (PLAN.md 7.2, no. 41): the sentence says the AI looks for notes that say the same */
  duplicates?: boolean;
  say(sentence: string): void;
}) {
  const { since, notes, provider, fields, duplicates = false, say } = props;
  const { t } = useTranslation();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - since) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [since]);
  // with the moderation's own key the sentence names its provider, and says nothing of how long: that is measured
  // for Cloudflare alone
  const sentence = duplicates
    ? provider === null
      ? t("duplicates.runningState", { count: notes })
      : t("duplicates.runningStateKey", { count: notes, provider })
    : fields
      ? provider === null
        ? t("field.runningState", { count: notes })
        : t("field.runningStateKey", { count: notes, provider })
      : provider === null
        ? t("arrange.runningState", { count: notes })
        : t("arrange.runningStateKey", { count: notes, provider });
  const shows = seconds >= 1;
  useEffect(() => {
    if (shows) say(sentence);
  }, [shows, sentence, say]);
  if (!shows) return null;
  return (
    <>
      <p className="app-state__clock">{sentence}</p>
      <p className="app-state__note sb-num">{t("arrange.elapsed", { count: seconds })}</p>
    </>
  );
}

function OnWall({ wallId }: { wallId: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { state, status, outdated, rejected, skew, now, arranged } = useWall();
  // the store's actions: they are the same functions as long as the app runs
  const {
    look,
    deleteWall,
    erase,
    send,
    goStep,
    setClock,
    dismissRejected,
    castBallot,
    countVotes,
    setTeams,
    setAuto,
    setAgenda,
    setTemplate,
    setCategories,
    setSummary,
    nextTurn,
    writeSheet,
    nextRound,
  } = useWall.getState();
  // off the wall, its „Rückgängig“ has nothing to act on
  useEffect(() => forgetDeleted, []);
  const adminToken = useWalls((walls) => walls.adminTokens[wallId]);
  // the session key this browser joined the wall with: it says who asks for the wall as a file
  const sessionKey = useWalls((walls) => walls.walls.find((wall) => wall.id === wallId)?.sessionKey);
  // „Ordnen“ as it stands in this browser: asked, a proposal as a preview, on its way to the wall
  const { arranging, runsLeft } = useArrange();
  // „Doppelte suchen“ as it stands in this browser (PLAN.md 7.2, no. 41): asked, the sets as a preview, on their way
  const { finding, found, merged } = useDuplicates();
  // „Zusammenfassen“ as it stands in this browser: asked, the AI's texts as a preview (store/summary.ts)
  const { summarising } = useSummary();
  // the moderation's own key, in this tab's memory alone, and the providers this tab offers for one
  const { own } = useOwnKey();
  // how the wall names whom a run asks: a provider of the list by its name, an address the moderation typed by its
  // host (or, once its key is gone, as „die eigene Adresse“)
  const keyName = (id: KeyProviderId) =>
    id !== "custom" ? providerOf(id).name : own?.provider === "custom" ? customName(own.url) : t("key.customGone");
  // the key that is set, as the wall speaks of it: whom it asks and what that one does with the notes. Of an address
  // the moderation typed the app knows nothing, and says so
  const keyOf =
    own === null
      ? null
      : own.provider === "custom"
        ? { name: customName(own.url), facts: t("key.customFacts") }
        : {
            name: providerOf(own.provider).name,
            facts: providerFacts(t, providerOf(own.provider)),
          };
  // the dialog that asks first: deleting the wall, having the wall forget oneself, revealing the notes, or taking
  // an arrangement back once the wall has changed since; the dialog of the moderation's own key; and the one that
  // shows the wall's link as a QR code
  const [asking, setAsking] = useState<
    | "delete"
    | "erase"
    | "reveal"
    | "undo"
    | "key"
    | "qr"
    | "teams"
    | "agenda"
    | "template"
    | "categories"
    | "early"
    | null
  >(null);
  // The wall as its surface or as its list: the browser's choice, else the list in a narrow window (lib/wall-view.ts).
  // Either one answers the wall's two actions, „Neuer Zettel“ and „Neue Gruppe“.
  const [mode, setMode] = useState<WallView>(firstView);
  const shownAs = useRef<WallHandle>(null);
  // what the surface or the list says to a screen reader about the person's own doing: a note put down, notes
  // moved into a group, a selection
  const [said, setSaid] = useState("");
  // the people: open beside the surface, behind their heading under it
  const [listed, setListed] = useState(() => !window.matchMedia(NARROW).matches);
  useEffect(() => {
    const narrow = window.matchMedia(NARROW);
    const follow = () => setListed(!narrow.matches);
    narrow.addEventListener?.("change", follow);
    return () => narrow.removeEventListener?.("change", follow);
  }, []);

  const me = self(state);
  const admin = me?.role === "admin";
  const question = state.wall?.question ?? "";
  // The wall as this browser shows it. While a proposal of the AI stands (or is on its way to the wall), that is the
  // wall with the proposal laid over it, worked out anew from whatever the wall holds: nobody else sees it, and
  // what the others change meanwhile arrives underneath (lib/arrange.ts).
  const stored = shown(state);
  const proposed = arranging.is === "preview" || arranging.is === "applying" ? arranging : null;
  const preview = useMemo(
    () =>
      proposed === null
        ? null
        : proposed.target === "fields"
          ? fieldsPreviewOf(stored, state.template, proposed.proposal, proposed.groupIds)
          : previewOf(stored, proposed.proposal, proposed.groupIds),
    [stored, proposed, state.template],
  );
  const { notes, groups } = preview?.content ?? stored;
  // The note categories (PLAN.md 7.2, no. 38): how many of the notes this browser holds carry each (a note hidden from
  // it is in no count), and the one whose notes are shown alone, on the surface and in the list: this tab's choice,
  // which ends when its category does.
  const categories = state.categories;
  const categoryCount = useMemo(() => categoryCounts(notes, categories), [notes, categories]);
  const [chosenFilter, setFilter] = useState<string | null>(null);
  const filter =
    chosenFilter !== null && categories.some((category) => category.id === chosenFilter) ? chosenFilter : null;
  // The wall's summary (PLAN.md 7.2, no. 39), as everybody sees it: with the groups' titles as they stand, and whether
  // the groups it was made from have changed since, worked out here from what this browser holds (no row is written
  // for it). What the AI may sum up: the groups that hold notes, once every note is seen by everybody.
  const summarySourceNow = useMemo(
    () => summarySource(stored.groups, stored.notes, fieldGroupIds(state.template, stored.groups)),
    [stored.groups, stored.notes, state.template],
  );
  const summaryView: SummaryView | null = useMemo(
    () =>
      state.summary === null
        ? null
        : {
            summary: state.summary,
            titles: new Map(stored.groups.map((group) => [group.id, group.title])),
            stale: summaryStale(state.summary, summarySourceNow),
          },
    [state.summary, stored.groups, summarySourceNow],
  );
  const summaryTitles = useMemo(() => new Map(stored.groups.map((group) => [group.id, group.title])), [stored.groups]);
  // the moderation waits for a proposal or looks at one: its own changing of the wall rests
  const paused = arranging.is !== "idle" || finding.is !== "idle";
  const link = wallLink(location.origin, wallId);
  // Where the wall stands in its agenda: what the step allows, and what is seen of the others' notes (packages/shared,
  // domain/flow.ts). While the notes are hidden this browser holds its own notes alone; of the others' it knows how
  // many there are, and nothing else.
  const step = stepContextOf(state);
  // what a note written now is to the others: hidden, the team's, or everybody's (in a later round of writing it is
  // hidden again while what was shown stays shown); a step that reveals by turn is no writing
  const writing = step.writes !== "all" && !step.can.turn;
  const steps = state.agenda?.steps ?? [];
  const methodId = state.agenda === null ? null : methodOfStep(state.agenda, state.step);
  const method = methodId === null ? null : methodTexts(lang, methodId);
  const attribution = methodId === null ? null : methodAttribution(lang, methodId);
  /** a step's name, in the words of its own method */
  const nameOf = (at: number) =>
    state.agenda === null || steps[at] === undefined
      ? ""
      : stepName(lang, methodOfStep(state.agenda, at), steps[at].key);
  // An agenda of several methods (stage M7): which method of how many the wall is in, its steps counted within it,
  // and the prompt it asks where it has one. A step of the next method is named by its method: „Weiter: Methode 2:
  // Nutzen und Aufwand“.
  const items = state.agenda?.items ?? [];
  const itemAt = (at: number) => steps[at]?.item ?? 0;
  const spanOf = (item: number) => (state.agenda === null ? { from: 0, end: 0 } : itemSpan(state.agenda, item));
  const itemHere = itemAt(state.step);
  const span = spanOf(itemHere);
  const prompt = items.length > 1 ? (items[itemHere]?.prompt ?? null) : null;
  /** a step, as the moderation's key names where it goes: within the method its step, else the method */
  const goName = (at: number) =>
    itemAt(at) === itemHere || items[itemAt(at)] === undefined
      ? nameOf(at)
      : t("wall.step.nextMethod", {
          n: itemAt(at) + 1,
          name: methodTexts(lang, (items[itemAt(at)] as { methodId: MethodId }).methodId).name,
        });
  const nextStep = state.step + 1 < steps.length ? state.step + 1 : null;
  const backStep = state.step > 0 && state.step - 1 < steps.length ? state.step - 1 : null;
  // the next step shows the notes that are hidden now to everybody: moving there is revealing, and asks first. (Into
  // a step of teams the notes go to the team alone: that is the step's own doing, and asks nothing.)
  // (after revealing by turn with every note shown there is nothing left to show)
  const nextReveals =
    nextStep !== null &&
    state.agenda !== null &&
    stepReveals(state.agenda, state, nextStep) &&
    !(step.can.turn && (state.turns.find((one) => one.step === state.step)?.left ?? 0) === 0);
  // Pairs and small groups (stage M4): the teams in force, if the step the wall is in works in them; the person's own
  // team, its number and the names of the others in it; every team's area on the surface, once the wall has teams.
  const stepHere = steps[state.step];
  // the sentence of what to do now, where the method says one (stage M5)
  const hint =
    state.agenda === null || stepHere === undefined
      ? null
      : stepHint(lang, methodOfStep(state.agenda, state.step), stepHere.key);
  // a step that reveals by turn (stage M5): how many notes are shown, and how many are left
  const turning = step.can.turn;
  const turnView = turning ? (state.turns.find((one) => one.step === state.step) ?? null) : null;
  const turnLeft = turnView?.left ?? 0;
  const turnTotal = (turnView?.shown ?? 0) + turnLeft;
  // Writing rounds on sheets („Brainwriting 6-3-5“): the sheet in front of this person and the counts, as the wall
  // told them; the three fields of the round's ideas, which stay in this browser until they are sent („Fertig für
  // diese Runde“, leaving a field, or by itself shortly before the time is up: lib/sheet-send.ts), and begin again
  // with every new sheet from what the wall stored of them.
  const sheetView = step.can.sheet ? state.sheet : null;
  const sheeting = sheetView !== null;
  const lastRound = sheetView !== null && sheetView.round + 1 >= sheetView.rounds;
  const ownSheet = sheetView?.sheet ?? null;
  const sheetKey =
    sheetView === null ? "" : `${sheetView.step}:${sheetView.round}:${ownSheet?.n ?? (sheetView.rest ? "rest" : "-")}`;
  const sheetMine = useMemo(() => (ownSheet?.mine ?? []).map((idea) => idea.text), [ownSheet]);
  const [sheetDraft, setSheetDraft] = useState({ key: "", texts: [] as string[], sentNone: false });
  const sheetDrafts =
    sheetDraft.key === sheetKey ? sheetDraft.texts : Array.from({ length: 3 }, (_, at) => sheetMine[at] ?? "");
  // the ideas this browser sent and the wall has not answered yet, as the texts it sent
  const [sheetPending, setSheetPending] = useState<{ key: string; texts: string } | null>(null);
  const pendingHere = sheetPending !== null && sheetPending.key === sheetKey && sheetKey !== "";
  const [mineWas, setMineWas] = useState(sheetMine);
  if (mineWas !== sheetMine) {
    setMineWas(sheetMine);
    if (pendingHere) {
      setSheetPending(null);
      setSaid(sheetMine.length === 0 ? t("sheet.saidSentNone") : t("sheet.saidSent", { count: sheetMine.length }));
    }
  }
  const sheetTidy = sheetDrafts.map((text) => text.trim());
  // the fields hold what the wall stored (sent; also when sent again unchanged, which the wall only acknowledges),
  // or on its way, or not sent
  const sheetSent: SheetSent =
    sheetMine.length > 0 && sheetTidy.filter((text) => text !== "").join("\n") === sheetMine.join("\n")
      ? "sent"
      : sheetMine.length === 0 &&
          sheetDraft.key === sheetKey &&
          sheetDraft.sentNone &&
          sheetTidy.every((text) => text === "")
        ? "sentNone"
        : pendingHere && rejected?.command !== "sheet.write"
          ? "sending"
          : "unsent";
  /** „Fertig für diese Runde“: the round's ideas as they stand in the fields, the empty ones left out, each with the
   *  id it has on the wall, a new one for a new idea (lib/sheet-send.ts). The same texts while they are on their way
   *  are not sent again (a field left by pressing the key): a second send would give the new ideas other ids. */
  const submitSheet = () => {
    if (ownSheet === null) return;
    const unique = sheetIdeas(sheetDrafts, ownSheet.mine, generateHexId, NOTE_TEXT_MAX);
    const texts = unique.map((idea) => idea.text).join("\n");
    if (pendingHere && sheetPending?.texts === texts && rejected?.command !== "sheet.write") return;
    setSheetDraft({ key: sheetKey, texts: sheetDrafts, sentNone: unique.length === 0 });
    setSheetPending({ key: sheetKey, texts });
    writeSheet(unique);
  };
  // What the wall has not stored is sent when a field is left, and by itself shortly before the round's time is up
  // (lib/sheet-send.ts): on paper what one wrote stays on the sheet when it passes on.
  const sheetOpen = ownSheet !== null && sheetUnsent(sheetDrafts, sheetMine);
  const leaveSheetField = () => {
    if (sheetOpen) submitSheet();
  };
  const submitLatest = useRef(submitSheet);
  useEffect(() => {
    submitLatest.current = submitSheet;
  });
  const sheetTyped = sheetDrafts.join("\n");
  useEffect(() => {
    if (!sheetOpen) return;
    const wait = sheetSendIn(state.clock, workerTime(Date.now(), skew));
    if (wait === null) return;
    const timer = setTimeout(() => submitLatest.current(), wait);
    return () => clearTimeout(timer);
  }, [sheetOpen, sheetKey, sheetTyped, state.clock, skew]);
  // The round moved on (the moderation's „Nächste Runde“ before the time was up, or the step) while the fields held
  // what the wall had not stored: it is not on the sheet, and the view says so in its line of problems (an alert).
  const [openWas, setOpenWas] = useState({ key: sheetKey, open: sheetOpen, round: sheetView?.round ?? 0 });
  const [sheetLost, setSheetLost] = useState<number | null>(null);
  if (openWas.key !== sheetKey) {
    setOpenWas({ key: sheetKey, open: sheetOpen, round: sheetView?.round ?? 0 });
    if (openWas.open && openWas.key !== "") setSheetLost(openWas.round + 1);
    else if (sheetLost !== null) setSheetLost(null);
  } else if (openWas.open !== sheetOpen) setOpenWas({ ...openWas, open: sheetOpen });
  const lostLine = sheetLost === null ? null : t("sheet.lost", { round: sheetLost });
  // a step that decides (stage M5): the actions of the method, in the order of the vote on them where there was one
  const deciding = step.can.decide;
  // stage M6: a step of type `decide` records actions, decisions or measurable results, by the kind of its notes
  const recordKind: RecordKind =
    stepHere?.noteKind === "decision" ? "decision" : stepHere?.noteKind === "result" ? "result" : "action";
  const teams = state.teams;
  const teamStep = stepHere?.team !== undefined && teams !== null && teams.step === state.step;
  const ownTeam = teamStep && teams !== null ? teams.own : null;
  const names = new Map(state.participants.map((person) => [person.id, person.name]));
  const mates =
    ownTeam === null || teams === null
      ? []
      : (teams.members[ownTeam] ?? []).flatMap((id) => {
          const name = id === state.you ? undefined : names.get(id);
          return name === undefined ? [] : [name];
        });
  const teamLine = !teamStep
    ? null
    : ownTeam === null
      ? t("wall.team.none")
      : mates.length > 0
        ? t("wall.team.with", {
            n: ownTeam + 1,
            names: new Intl.ListFormat(lang, { type: "conjunction" }).format(mates),
          })
        : t("wall.team.alone", { n: ownTeam + 1 });
  // a step whose teams have roles (stage M6, „Gegenposition prüfen“): each team's role, by its number, in the words of
  // the method; the person's own, with what the team does
  const roleWords = (n: number) => {
    if (teams === null || state.agenda === null) return null;
    const teamsStep = steps[teams.step];
    const role = teamsStep === undefined ? null : roleOf(teamsStep, n);
    return role === null ? null : roleTexts(lang, methodOfStep(state.agenda, teams.step), role);
  };
  const ownRole = teamStep && ownTeam !== null ? roleWords(ownTeam) : null;
  // In a step of teams a member is shown their own team's area alone, where their notes are; the moderation every
  // team's. A view fits an area by its head (`areaHead`), not its empty rest, so the notes stay readable.
  const areas = useMemo(
    () =>
      teams === null
        ? null
        : teams.areas.flatMap((area, n) =>
            teamStep && !admin && n !== teams.own
              ? []
              : [
                  {
                    n: n + 1,
                    box: areaBox(area),
                    head: areaHead(area),
                    own: n === teams.own,
                    label: (() => {
                      const role = roleWords(n);
                      if (role === null)
                        return t(n === teams.own ? "wall.team.areaOwn" : "wall.team.area", { n: n + 1 });
                      return t(n === teams.own ? "wall.team.areaOwnRole" : "wall.team.areaRole", {
                        n: n + 1,
                        role: role.name,
                      });
                    })(),
                  },
                ],
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the roles follow from the teams and the agenda
    [teams, teamStep, admin, t, state.agenda, lang],
  );
  const ownAreaOf = teams !== null && ownTeam !== null ? teams.areas[ownTeam] : undefined;
  // a step that moves on by itself when its time is up, unless the moderation switched that off
  const timed = stepHere?.advance === "auto";
  // (the last writing round of „Brainwriting 6-3-5“ waits for „Weiter“)
  const movesOn = timed && !state.manual.includes(state.step) && !(sheeting && lastRound);
  // „Weiter: <next step>“: where it would reveal, it asks first; any other step move acts at once
  const goNext = () => {
    if (nextStep === null) return;
    if (nextReveals) setAsking("reveal");
    else goStep(nextStep);
  };
  const total = notes.length + state.hidden;
  // The clock of the writing: what is left at the worker's time as this browser reckons it. The browser counts: it
  // looks again whenever the minute turns.
  useClockTurns(state.clock, skew, look);
  const time = clockLine(state.clock, now);

  // A step that votes (domain/vote.ts): its options and budget, frozen when the wall entered it; this person's
  // ballot as the wall stored it; the draft of „Abgeben“, which stays in this browser until it is sent; and, once
  // counted, the result.
  const voteConfig = steps[state.step]?.vote;
  const round = voteConfig === undefined ? null : roundOf(state.votes, state.step);
  const voting = step.can.ballot && round !== null;
  const result = state.results.find((one) => one.step === state.step) ?? null;
  const counted = voting && round.counted && result !== null;
  const ballotKind = voteConfig?.kind === "dots" || voteConfig?.kind === "approval" ? voteConfig.kind : null;
  // a step that ranks (stage M5): the options chosen, in order; the draft until „Abgeben“
  const ranking = voteConfig?.kind === "rank";
  const [rankDraft, setRankDraft] = useState<string[] | null>(null);
  // a step that scores (stage M6): the scores by option and criterion; the criteria are the round's (notes) or the
  // step's own, in the words of the method
  const scoring = voteConfig?.kind === "score";
  const criteriaOf = (config: typeof voteConfig, frozen: readonly string[] | undefined, at: number): string[] => {
    if (frozen !== undefined) return [...frozen];
    if (config?.kind !== "score" || state.agenda === null) return [];
    const methodHere = methodOfStep(state.agenda, at);
    return config.criteria.map((key) => criterionName(lang, methodHere, key));
  };
  const criteria = scoring && round !== null ? criteriaOf(voteConfig, round.criteria, state.step) : [];
  /** a counted vote over options: a score with criteria as its table, any other as the ranked list */
  const rankingResults = (one: RankingResult, compact = false) => {
    const words = criteriaOf(steps[one.step]?.vote, one.criteria, one.step);
    return one.kind === "score" && words.length > 0 ? (
      <ScoreResults key={one.step} result={one} criteria={words} compact={compact} />
    ) : (
      <Results key={one.step} result={one} notes={stored.notes} compact={compact} />
    );
  };
  const [scoreDraft, setScoreDraft] = useState<Scores | null>(null);
  // a consent round (stage M6): the answer and the reason of an objection
  const consenting = voteConfig?.kind === "consent";
  const [consentDraft, setConsentDraft] = useState<Consent | null>(null);
  const cap = voteConfig?.kind === "dots" ? (voteConfig.maxPerOption ?? round?.limit ?? 0) : 1;
  const [draft, setDraft] = useState<Marks | null>(null);
  const [voteProblem, setVoteProblem] = useState<string | null>(null);
  // A step that estimates (stage M3): what stands in the number field and in the reason, each null while untouched:
  // then the field shows what the wall stored. The reason is this person's own note of the step (its first one).
  const estimating = voteConfig?.kind === "estimate";
  const estimateUnit = voteConfig?.kind === "estimate" ? voteConfig.unit : null;
  const [typed, setTyped] = useState<string | null>(null);
  const [reasonTyped, setReasonTyped] = useState<string | null>(null);
  const storedValue = state.ballot?.kind === "estimate" ? state.ballot.value : null;
  // only a note of this step: never one of an earlier step or method, which a submit would change or take away
  const ownReason =
    estimating && step.can.write
      ? (stored.notes.find((note) => note.mine && (note.step ?? 0) === state.step) ?? null)
      : null;
  // after the rounds: whether the wall still talks before it estimates again, or shows its result (lib/guide.ts)
  const estimateStage =
    voting || estimatesUpTo(state.results, state.step).length === 0
      ? null
      : steps.some((later, at) => at > state.step && later.vote?.kind === "estimate")
        ? ("talk" as const)
        : ("result" as const);
  // a ballot the wall stored (this tab's, or another tab's of the same person) and another step put the draft away
  const [draftOf, setDraftOf] = useState({ ballot: state.ballot, step: state.step });
  if (draftOf.ballot !== state.ballot || draftOf.step !== state.step) {
    setDraftOf({ ballot: state.ballot, step: state.step });
    setDraft(null);
    setRankDraft(null);
    setScoreDraft(null);
    setConsentDraft(null);
    setTyped(null);
    if (draftOf.step !== state.step) setReasonTyped(null);
    setVoteProblem(null);
  }
  const marks = draft ?? marksOf(state.ballot);
  const rankOrder = rankDraft ?? (state.ballot?.kind === "rank" ? state.ballot.order : []);
  const scores: Scores = scoreDraft ?? (state.ballot?.kind === "score" ? state.ballot.scores : {});
  const consent: Consent =
    consentDraft ??
    (state.ballot?.kind === "consent"
      ? { answer: state.ballot.answer, reason: state.ballot.reason ?? "" }
      : { answer: "", reason: "" });
  /** „Abgeben“ of an estimate: the number, and in the first round the reason beside it, as a note of this person's
   *  (made, changed or, emptied, taken away). Nothing is sent while the number cannot be read. */
  const submitEstimate = () => {
    const read = parseEstimate(typed ?? (storedValue === null ? "" : String(storedValue)), lang);
    if (!read.ok) {
      setVoteProblem(t(`estimate.problem.${read.why}`));
      return;
    }
    const bounds = voteConfig?.kind === "estimate" ? voteConfig : null;
    if (
      bounds !== null &&
      ((bounds.min !== null && read.value < bounds.min) || (bounds.max !== null && read.value > bounds.max))
    ) {
      setVoteProblem(t("estimate.problem.outside"));
      return;
    }
    setVoteProblem(null);
    castBallot({ kind: "estimate", value: read.value });
    if (!step.can.write || reasonTyped === null) return;
    const text = reasonTyped.trim().slice(0, NOTE_TEXT_MAX);
    if (ownReason === null) {
      if (text === "") return;
      const spot = looseSpot(sizeOf(text), stored.notes, stored.groups);
      send({ type: "note.create", opId: generateHexId(), noteId: generateHexId(), text, x: spot.x, y: spot.y });
    } else if (text === "") send({ type: "note.delete", opId: generateHexId(), noteId: ownReason.id });
    else if (text !== ownReason.text) send({ type: "note.update", opId: generateHexId(), noteId: ownReason.id, text });
    setReasonTyped(null);
  };
  const submit = () => {
    if (estimating) return submitEstimate();
    if (scoring && round !== null) {
      const width = Math.max(1, criteria.length);
      const half = round.options.find((option) => halfScored(scores[option.id]));
      if (half !== undefined) {
        const name =
          half.kind === "note"
            ? (stored.notes.find((note) => note.id === half.id)?.text ?? "")
            : (stored.groups.find((group) => group.id === half.id)?.title ?? "");
        setVoteProblem(t("score.problemHalf", { name: name.trim() === "" ? t("group.untitled") : name }));
        return;
      }
      const full = Object.fromEntries(
        round.options.flatMap((option) => {
          const row = scores[option.id];
          return scored(row, width) && row !== undefined ? [[option.id, row.map((value) => value ?? 0)]] : [];
        }),
      );
      if (Object.keys(full).length === 0) {
        setVoteProblem(t("score.problemEmpty"));
        return;
      }
      setVoteProblem(null);
      castBallot({ kind: "score", scores: full });
      return;
    }
    if (consenting) {
      if (consent.answer === "") {
        setVoteProblem(t("consent.problemEmpty"));
        return;
      }
      const reason = consent.reason.replace(/\s+/g, " ").trim().slice(0, NOTE_TEXT_MAX);
      if (consent.answer === "object" && reason === "") {
        setVoteProblem(t("consent.problemReason"));
        return;
      }
      setVoteProblem(null);
      castBallot(
        consent.answer === "object"
          ? { kind: "consent", answer: "object", reason }
          : { kind: "consent", answer: consent.answer },
      );
      return;
    }
    if (ranking) {
      if (rankOrder.length === 0) {
        setVoteProblem(t("rank.problemEmpty"));
        return;
      }
      setVoteProblem(null);
      castBallot({ kind: "rank", order: [...rankOrder] });
      return;
    }
    const ballot = ballotKind === null ? null : ballotOf(ballotKind, marks);
    if (ballot === null) {
      setVoteProblem(t(ballotKind === "approval" ? "vote.choices.empty" : "vote.points.empty"));
      return;
    }
    setVoteProblem(null);
    castBallot(ballot);
  };
  // the result arrived while this browser was on the wall: said once, with what came first
  const [resultsKnown, setResultsKnown] = useState(state.results.length);
  if (resultsKnown !== state.results.length) {
    setResultsKnown(state.results.length);
    const newest = state.results.at(-1);
    if (newest?.kind === "estimate") setSaid(t("estimate.said", { summary: summarySentence(t, lang, newest) }));
    else if (newest?.kind === "consent") {
      setSaid(t("wall.vote.saidConsent", { agree: newest.agree, live: newest.live, object: newest.object }));
    } else if (newest !== undefined) {
      const first = newest.rows[0];
      setSaid(
        newest.voters === 0 || first === undefined
          ? t("wall.vote.saidNone")
          : t("wall.vote.said", { name: first.label.trim() === "" ? t("group.untitled") : first.label }),
      );
    }
  }

  // The wall moved to another step while this browser was on it: said once. Where the notes were revealed with it,
  // that is said, for all of them (PLAN.md 3.7), and a question about revealing that still stood is answered.
  const [was, setWas] = useState({ step: state.step, sight: step.writes });
  if (was.step !== state.step || was.sight !== step.writes) {
    setWas({ step: state.step, sight: step.writes });
    if (was.sight !== "all" && step.writes === "all") {
      setSaid(notes.length === 0 ? t("wall.revealedNone") : t("wall.revealed", { count: notes.length }));
    } else if (was.step !== state.step && items.length > 1 && method !== null) {
      // the method is said with its short description whenever the wall enters it (stage M7)
      const entered = itemAt(was.step) !== itemHere;
      setSaid(
        entered
          ? t("wall.step.saidItem", {
              item: itemHere + 1,
              items: items.length,
              method: method.name,
              short: method.short,
              n: state.step - span.from + 1,
              of: span.end - span.from,
              name: nameOf(state.step),
            })
          : t("wall.step.said", { n: state.step - span.from + 1, of: span.end - span.from, name: nameOf(state.step) }),
      );
    } else if (was.step !== state.step) {
      setSaid(t("wall.step.said", { n: state.step + 1, of: steps.length, name: nameOf(state.step) }));
    }
    if (asking === "reveal") setAsking(null);
  }
  // A new sheet lies in front of this person (the next round, or a seat for a latecomer): said once, with its rows
  // („Brainwriting 6-3-5“). Entering the rounds is said as every step is.
  const [sheetWas, setSheetWas] = useState(sheetKey);
  if (sheetWas !== sheetKey) {
    setSheetWas(sheetKey);
    if (sheetWas !== "" && sheetView !== null) {
      const words = { round: sheetView.round + 1, rounds: sheetView.rounds };
      if (ownSheet === null) setSaid(t("sheet.saidRest", words));
      else if (ownSheet.rows.length === 0) setSaid(t("sheet.saidBlank", { ...words, n: ownSheet.n }));
      else setSaid(t("sheet.said", { ...words, n: ownSheet.n, count: ownSheet.rows.length }));
    }
  }
  // „Nächster Zettel“ showed one more note while this browser was on the wall: said once, with how many (stage M5)
  const turnShown = turnView?.shown ?? 0;
  const [turnWas, setTurnWas] = useState({ step: state.step, shown: turnShown });
  if (turnWas.step !== state.step || turnWas.shown !== turnShown) {
    setTurnWas({ step: state.step, shown: turnShown });
    if (turnWas.step === state.step && turnShown > turnWas.shown) {
      setSaid(t("wall.turn.said", { shown: turnShown, total: turnTotal }));
    }
  }
  // The person's team changed (formed, merged, a swap): said once, with whom; the surface looks at the areas from
  // the top of their band at the readable zoom of the notes this browser holds (Surface.tsx, `lookAtTeams`).
  const teamKey = teamStep && teams !== null ? `${teams.rev}:${ownTeam ?? ""}` : "";
  const [teamWas, setTeamWas] = useState(teamKey);
  if (teamWas !== teamKey) {
    setTeamWas(teamKey);
    if (teamLine !== null) setSaid(teamLine);
  }
  useEffect(() => {
    if (!teamStep || teamKey === "") return;
    shownAs.current?.lookAtTeams();
    // when the team changes, not when its box is worked out anew
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamKey]);
  // The wall was arranged, or an arrangement was taken back, while this browser was on it: said once, for the whole
  // of it (PLAN.md 3.7: „Geordnet: 7 Gruppen.“), to everybody.
  const [run, setRun] = useState(state.arrangeRun);
  if (run !== state.arrangeRun) {
    setRun(state.arrangeRun);
    setSaid(
      state.arrangeRun === null
        ? t("arrange.saidUndone")
        : // „In Felder ordnen“ makes no group: it says how many notes went into the fields
          arranged?.runId === state.arrangeRun && arranged.placed !== undefined
          ? t("field.saidApplied", { count: arranged.placed })
          : t("arrange.saidApplied", { count: groups.length }),
    );
    if (state.arrangeRun === null && asking === "undo") setAsking(null);
  }
  // Taking the last arrangement back is the moderation's. Right after the run it loses nothing and acts at once;
  // once the wall has changed since, it asks first (lib/arrange.ts).
  const undoable = admin && step.can.arrange && !paused && state.arrangeRun !== null;
  const undoAsksFirst = undoAsks(state, arranged);
  const undo = () => {
    if (state.arrangeRun === null) return;
    send({ type: "admin.arrange.undo", opId: generateHexId(), runId: state.arrangeRun });
  };
  // Notes were merged, or a merge was taken back, while this browser was on it („Doppelte Zettel erkennen“): said once
  // to everybody; the moderation that merged reads „3 Zettel zusammengelegt“ in the state as well
  const [mergeSeen, setMergeSeen] = useState(state.mergeRun);
  if (mergeSeen !== state.mergeRun) {
    setMergeSeen(state.mergeRun);
    setSaid(
      state.mergeRun === null
        ? t("duplicates.saidUndone")
        : merged?.runId === state.mergeRun
          ? t("duplicates.merged", { count: merged.notes })
          : t("duplicates.saidMerged"),
    );
  }
  // the moderation's „Doppelte suchen“: where „Ordnen“ may run, every note seen by everybody, a few notes or more
  const findsDuplicates = admin && step.can.arrange && !paused && mayFindDuplicates(state, me?.role);
  // taking the last merge back: the moderation's, in a step that arranges; it loses nothing, so it asks nothing
  const unmergeable = admin && step.can.arrange && !paused && state.mergeRun !== null;
  // the notes that stay on the wall without a name when this person has the wall forget them
  const ownNotes = me === null ? 0 : notes.filter((note) => note.mine).length;

  // How the wall stands: what is wrong with the line, or how many notes lie on it and how many people are here.
  // Notes arrive in bursts, and the sentence is a live region: a change shows at once, what follows in the next
  // moment shows together, so a burst is said in a sentence or two (lib/paced.ts). The numbers are paced, not the
  // words: another language shows at once.
  const here = state.participants.filter((person) => person.online).length;
  const line = outdated ? "outdated" : status !== "online" ? "reconnecting" : "online";
  // a note counts as lying in a group while that group is on the wall
  const framed = new Set(groups.map((group) => group.id));
  const inGroups = notes.filter((note) => note.groupId !== null && framed.has(note.groupId)).length;
  const unnamed = groups.filter((group) => group.title === "").length;
  // how many notes the AI may arrange: those in no group a person made by hand or renamed
  const free = useMemo(() => arrangeable({ notes, groups }), [notes, groups]);
  // the template's fields as this browser shows them, and the line of their gaps (PLAN.md 7.2, no. 36): the empty
  // ones by name, then the thin ones; while notes are hidden from this browser it cannot tell, and says so
  const untitledWord = t("group.untitled");
  const fieldViews = useMemo(
    () => fieldsOf(state.template, { notes, groups }, untitledWord, lang),
    [state.template, notes, groups, untitledWord, lang],
  );
  const fieldMarksOf = useMemo(() => (fieldViews.length === 0 ? undefined : fieldMarks(fieldViews)), [fieldViews]);
  const gaps = (() => {
    if (fieldViews.length === 0) return null;
    if (writing || state.hidden > 0) return t("field.hidden");
    const named = (fill: "empty" | "thin") =>
      fieldViews.filter((field) => field.fill === fill).map((field) => field.title);
    const empty = named("empty");
    const thin = named("thin");
    const said = [
      empty.length === 0
        ? t("field.full", { count: fieldViews.length })
        : t("field.gaps", { count: fieldViews.length, empty: empty.length, names: empty.join(", ") }),
    ];
    if (thin.length > 0) said.push(t("field.thinList", { min: THIN_BELOW, names: thin.join(", ") }));
    return said.join(" ");
  })();
  // In a step of teams the sentence counts the team: its notes (the person's own and the team's, all this browser
  // holds) and its people. Not paced: a team writes few notes, and a sentence that lags behind the notes on the
  // surface (or names the wall's people where it speaks of the team) would say something else than it shows.
  const teamSize = teamStep && teams !== null && ownTeam !== null ? (teams.members[ownTeam]?.length ?? 0) : 0;
  const [held, together] = [notes.length, teamSize];
  const [stood, count, present, known, frames, sorted, untitled, open] = usePaced(
    [line, total, here, state.participants.length, groups.length, inGroups, unnamed, free].join(" "),
  ).split(" ");
  // the phase, the clock and whether the wall was arranged are not paced: what the wall offers changes with them at
  // once
  const standing = {
    admin,
    notes: Number(count),
    people: Number(known),
    groups: Number(frames),
    grouped: Number(sorted),
    untitled: Number(untitled),
    hidden: writing,
    step: steps[state.step]?.type,
    timeUp: time?.is === "over",
    arrangeable: Number(open),
    arranged: state.arrangeRun === null ? null : undoAsksFirst ? ("changed" as const) : ("fresh" as const),
    vote: voting
      ? {
          cast: state.ballot !== null,
          counted,
          estimate: estimating,
          rank: ranking,
          score: scoring,
          consent: consenting,
        }
      : null,
    records: deciding ? recordKind : undefined,
    turn: turning ? { left: turnLeft } : null,
    sheet:
      sheetView === null
        ? null
        : {
            is: ownSheet !== null ? ("write" as const) : sheetView.rest ? ("rest" as const) : ("none" as const),
            written: (ownSheet?.mine.length ?? 0) > 0,
            last: lastRound,
          },
    estimates: estimateStage,
    // pairs merged into fours present their core idea („1-2-4-Alle“); other small groups what they found (stage M5);
    // before pairs that form when the time is up, the clock; before small groups that wait for „Weiter“, that
    teams: teamStep
      ? ("team" as const)
      : stepHere?.mode === "presentation" && teams !== null
        ? steps[state.step - 1]?.team?.form === "merge"
          ? ("present" as const)
          : ("presentGroups" as const)
        : nextStep !== null && steps[nextStep]?.team !== undefined
          ? stepHere?.advance === "auto"
            ? ("before" as const)
            : ("beforeGroups" as const)
          : null,
  };
  // the first half of the state sentence: how many notes, and once the wall has groups, what the groups hold
  const noteCount = t("wall.noteCount", { count: standing.notes });
  const groupCount = t("wall.groupCount", { count: standing.groups });
  // on a wall with a template the empty fields are named in the line of the gaps: the sentence counts only the
  // other empty groups, and says none where there are no others
  const plainGroups = standing.groups - fieldViews.length;
  const emptyGroups = t("wall.emptyGroupCount", { count: fieldViews.length > 0 ? plainGroups : standing.groups });
  const summed = summary({ ...standing, notes: standing.teams === "team" && writing ? held : standing.notes });
  const holdsKey =
    fieldViews.length > 0 && plainGroups <= 0
      ? summed === "noNotesGroups"
        ? "none"
        : summed === "noneGrouped"
          ? "plain"
          : summed
      : summed;
  const holds = {
    none: t("wall.noNotes"),
    plain: t("wall.notes", { count: standing.notes }),
    allGrouped: t("wall.allGrouped", { notes: noteCount, groups: groupCount }),
    someGrouped: t("wall.someGrouped", { notes: noteCount, grouped: standing.grouped, groups: groupCount }),
    noneGrouped: t("wall.noneGrouped", { notes: noteCount, groups: emptyGroups }),
    noNotesGroups: t("wall.noNotesGroups", { groups: emptyGroups }),
    hiddenNone: t("wall.hiddenNone"),
    hiddenNotes: t("wall.hiddenNotes", { count: standing.notes }),
    teamNone: t("wall.teamNone"),
    teamNotes: t("wall.teamNotes", { count: held }),
  }[holdsKey];
  // A proposal stands: the state says so, with its numbers, and that nobody else sees it. It takes the place of the
  // wall's own sentence, which would count groups that are on no wall yet.
  const proposal =
    preview === null
      ? null
      : proposed?.target === "fields"
        ? // into fields: how many notes into how many fields, and how many stay where they lie
          t(preview.loose > 0 ? "field.proposalLoose" : "field.proposal", {
            notes: t("wall.noteCount", { count: preview.placed ?? 0 }),
            fields: t("field.count", { count: preview.groups }),
            count: preview.loose,
          })
        : t(preview.loose > 0 ? "arrange.proposalLoose" : "arrange.proposal", {
            groups: t("wall.groupCount", { count: preview.groups }),
            loose: t("wall.noteCount", { count: preview.loose }),
          });
  const trouble = stood === "outdated" ? t("wall.outdated") : stood === "reconnecting" ? t("wall.reconnecting") : null;
  // in a step that votes the state says this person's standing and how many have voted, never what
  const voteSentence = !voting
    ? null
    : counted
      ? t(estimating ? "estimate.counted" : "wall.vote.counted", { count: result.voters })
      : t(
          state.ballot === null
            ? estimating
              ? "estimate.open"
              : "wall.vote.open"
            : estimating
              ? "estimate.cast"
              : "wall.vote.cast",
          {
            voted: state.voted,
            of: Math.max(state.voted, Number(present)),
          },
        );
  // in a step that reveals by turn the state says how many of its notes are shown
  const turnSentence = turning ? t("wall.turn.state", { shown: turnView?.shown ?? 0, total: turnTotal }) : null;
  // in a writing round the state says the round and how many have written in it, never what
  const sheetSentence =
    sheetView === null
      ? null
      : t("sheet.state", {
          round: sheetView.round + 1,
          rounds: sheetView.rounds,
          written: sheetView.written,
          writers: Math.max(sheetView.written, sheetView.writers),
        });
  // the sets of „Doppelte suchen“ stand: the state says how many, and that nobody else sees them
  const dupSentence =
    finding.is === "preview" || finding.is === "applying"
      ? t("duplicates.state", { count: finding.choices.length })
      : null;
  const sentence =
    trouble ??
    proposal ??
    dupSentence ??
    voteSentence ??
    turnSentence ??
    sheetSentence ??
    t("wall.summary", {
      notes: holds,
      // in a step of teams, how many are in the person's team; else how many are on the wall
      people:
        standing.teams === "team" && together > 0
          ? t("wall.teamSize", { count: together })
          : t("wall.count", { count: Number(present) }),
    });
  // after a run: how many runs 24 hours allow a wall and how many of them this one has left now, said to the
  // moderation in a quiet line
  const runs =
    // (not with the moderation's own key: such a run is none of the wall's)
    !admin || runsLeft === null || arranging.is === "running" || own !== null
      ? null
      : runsLeft > 0
        ? t("arrange.runsLeft", { count: runsLeft, runs: WALL_DAILY_RUNS })
        : t("arrange.runsNone", { runs: WALL_DAILY_RUNS });
  // The time left as a sentence in whole minutes, and the same, shorter, as the tab's title: the minutes first, so
  // they stay readable in a narrow tab. No bar, no seconds, no sound (sebaro „Collaboration“).
  // a step that is no writing has its time as the step's; one that moves on by itself says so
  const timeSentence =
    time === null
      ? ""
      : time.is === "over"
        ? t("wall.clock.over")
        : [
            stepHere?.type === "write"
              ? t(`wall.clock.${time.is}`, { count: time.minutes })
              : t(time.is === "left" ? "wall.clock.stepLeft" : "wall.clock.stepPaused", { count: time.minutes }),
            ...(movesOn && time.is === "left" ? [t("wall.clock.autoNext")] : []),
          ].join(" ");
  const tab =
    time === null
      ? undefined
      : time.is === "left"
        ? t("wall.clock.tab.left", { left: unit(lang, time.minutes, t("wall.clock.min")), question })
        : t(`wall.clock.tab.${time.is}`, { question });

  // The moderation link is copied from the menu, where no key stays to say „Kopiert“: the one toast without
  // „Rückgängig“. It says what the link is good for.
  const copyAdminLink = (token: string) => {
    const say = useToast.getState().show;
    navigator.clipboard.writeText(adminLink(location.origin, wallId, token)).then(
      () => say(t("wall.adminLinkCopied")),
      () => say(t("wall.copyFailed")),
    );
  };

  // „Als Markdown sichern“ (PLAN.md 2.1): the wall as this person may see it, fetched from the Worker through the same
  // filter as the snapshot, and handed to the browser as a file made here (lib/download.ts), which works on a phone
  // too. Past a second the key says it is busy (sebaro: remote work over 1 s says so); a failure is said in a toast,
  // as a copy from the menu is, since the menu keeps no key to say it in.
  const [saving, setSaving] = useState<"no" | "quiet" | "busy">("no");
  const saveMarkdown = () => {
    if (saving !== "no") return;
    const say = useToast.getState().show;
    if (sessionKey === undefined) return say(t("wall.exportStranger"));
    setSaving("quiet");
    const busy = window.setTimeout(() => setSaving((now) => (now === "quiet" ? "busy" : now)), 1000);
    void exportWall(wallId, sessionKey, lang).then((exported) => {
      window.clearTimeout(busy);
      setSaving("no");
      if (exported.ok) {
        saveText(exported.fileName, exported.text);
        setSaid(t("wall.exported", { name: exported.fileName }));
      } else say(t(exported.why === "stranger" ? "wall.exportStranger" : "wall.exportFailed"));
    });
  };

  const refuse = useCallback((refused: Rejected) => useWall.setState({ rejected: refused }), []);
  // the sentence of a change that was not taken, or of „Ordnen“ that gave no proposal; a full wall names the limit
  // that was met, a wall whose day is spent the time of this device's clock at which it goes on, too few notes how
  // many it takes
  const problemKey = rejected === null ? null : rejectKey(rejected);
  // The AI's budget and a wall's runs go on within 24 hours, at any time of day: the sentence names the time of
  // this device's clock and says „morgen“ where that lies on the next day
  const resumes =
    (rejected?.command !== "arrange" && rejected?.command !== "duplicates") || rejected.resetsAt === undefined
      ? ""
      : t(laterDay(rejected.resetsAt, rejected.at ?? rejected.resetsAt) ? "reject.whenTomorrow" : "reject.whenToday", {
          time: timeOfDay(lang, rejected.resetsAt),
        });
  const problem =
    rejected === null || problemKey === null
      ? null
      : t(`reject.${problemKey}`, {
          max: problemKey === "limitGroups" ? MAX_GROUPS : MAX_NOTES,
          time: !("resetsAt" in rejected) || rejected.resetsAt === undefined ? "" : timeOfDay(lang, rejected.resetsAt),
          when: resumes,
          min: "min" in rejected ? rejected.min : undefined,
          runs: WALL_DAILY_RUNS,
          // the moderation's own provider, by its name: nothing else of what it answered enters a sentence
          provider:
            rejected.command === "arrange.key" || rejected.command === "duplicates.key"
              ? keyName(rejected.provider)
              : undefined,
        });
  // A run with the moderation's own key that gave no proposal: its sentence is brought into view, above the action
  // zone. On a phone the wall's top takes most of the window, the key that was pressed stands at its bottom, and
  // these sentences are long: without this their end lies under the zone.
  const keyProblem = rejected?.command === "arrange.key" || rejected?.command === "duplicates.key" ? problem : null;
  useEffect(() => {
    if (keyProblem === null) return;
    // The zone changes its height in the same moment („Ordnen läuft …“ becomes „Ordnen“ with its lines), and the
    // page learns the room it has to keep free above it only after the next layout (View.tsx): two frames on
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        document.querySelector(".app-surface__problem")?.scrollIntoView({ block: "nearest" });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [keyProblem]);
  const choose = (next: WallView) => {
    storeView(next);
    setMode(next);
  };
  // „Ordnen“ is the moderation's, once the notes are revealed: its zone is the zone of arranging from then on, also
  // on a wall that is still empty, as „Aufdecken“ is the zone's action before. So the zone has one height whatever
  // lies on the wall, and the surface above it does not jump when the first note arrives.
  const arranges = admin && step.can.arrange;
  const { ask, askWithKey, cancel, discard, apply } = useArrange.getState();
  const startArranging = () => {
    // what was said last is put away: the same sentence said again is heard again
    setSaid("");
    // with a key of its own the moderation's browser asks its provider, and the Worker is not asked at all
    if (own !== null) askWithKey(wallId, own, lang);
    // The request carries the admin token. A browser that moderates and no longer holds it (the wall was taken out
    // of this device's list in another tab) cannot ask, and says so
    else if (adminToken !== undefined) ask(wallId, adminToken, lang);
    else useWall.setState({ rejected: { code: "NOT_ADMIN", command: "arrange" } });
  };
  // „In Felder ordnen“ (PLAN.md 7.2, no. 36): the same way as „Ordnen“, into the template's fields
  const startFields = () => {
    setSaid("");
    if (own !== null) askWithKey(wallId, own, lang, "fields");
    else if (adminToken !== undefined) ask(wallId, adminToken, lang, "fields");
    else useWall.setState({ rejected: { code: "NOT_ADMIN", command: "arrange" } });
  };
  // „Doppelte suchen“ (PLAN.md 7.2, no. 41): the same way, to its own route or with the moderation's own key
  const duplicates = useDuplicates.getState();
  const startDuplicates = () => {
    setSaid("");
    if (own !== null) duplicates.askWithKey(wallId, own, lang);
    else if (adminToken !== undefined) duplicates.ask(wallId, adminToken, lang);
    else useWall.setState({ rejected: { code: "NOT_ADMIN", command: "duplicates" } });
  };
  const dupPreview = finding.is === "preview" || finding.is === "applying" ? finding : null;
  const pressMerge = () => {
    const held = duplicates.apply();
    if (held !== null) setSaid(t(`duplicates.${held}`));
  };
  // „Zusammenfassen“ (PLAN.md 7.2, no. 39): the moderation's, once the wall holds groups with notes and every note is
  // seen by everybody; never while it waits for a proposal or looks at one. With a key of its own its provider is
  // asked, else the Worker.
  // groups with notes the summary leaves out: made by hand or renamed (locked), not a field of the template
  const summaryLeftOut = useMemo(() => {
    const fields = fieldGroupIds(state.template, stored.groups);
    const held = new Set(stored.notes.map((note) => note.groupId));
    return stored.groups.filter((group) => group.locked && !fields.includes(group.id) && held.has(group.id)).length;
  }, [state.template, stored.groups, stored.notes]);
  const summarisable = admin && !paused && step.seen === "all" && state.hidden === 0 && summarySourceNow.length > 0;
  const summaryStore = useSummary.getState();
  // on a phone „Zusammenfassen“ stands under „Mehr“ alone, where the bar beside „Neue Gruppe“ has no room
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  useEffect(() => {
    const query = window.matchMedia(PHONE);
    const follow = () => setPhone(query.matches);
    query.addEventListener?.("change", follow);
    return () => query.removeEventListener?.("change", follow);
  }, []);
  // the list is what the wall shows: it holds the summary at its top, the column then does not
  const listShown = !voting && sheetView === null && !deciding && mode === "list";
  const startSummary = () => {
    setSaid("");
    if (own !== null) summaryStore.askWithKey(wallId, own, lang);
    else if (adminToken !== undefined) summaryStore.ask(wallId, adminToken, lang);
    else useSummary.setState({ summarising: { is: "failed", failure: { code: "NOT_ADMIN" } } });
  };
  // the summary was taken over or taken away while this browser was on the wall: said once, to everybody
  const [summaryWas, setSummaryWas] = useState(state.summary);
  if (summaryWas !== state.summary) {
    setSummaryWas(state.summary);
    if ((summaryWas === null) !== (state.summary === null) || summaryWas?.overall !== state.summary?.overall) {
      setSaid(state.summary === null ? t("aiSummary.saidRemoved") : t("aiSummary.saidTaken"));
    }
  }
  const removeSummary = () => {
    const removed = state.summary;
    if (removed === null) return;
    setSummary(null);
    useToast.getState().show(t("aiSummary.removed"), () => setSummary(removed));
  };
  // the provider a run that is out asks: the moderation's own, or none: the Worker asks
  const asked =
    arranging.is === "running" && arranging.provider !== null
      ? keyName(arranging.provider)
      : finding.is === "running" && finding.provider !== null
        ? keyName(finding.provider)
        : null;
  const cancelArranging = () => {
    if (finding.is === "running") {
      duplicates.cancel();
      setSaid(t("duplicates.saidCancelled"));
      return;
    }
    cancel();
    setSaid(asked === null ? t("arrange.saidCancelled") : t("arrange.saidCancelledKey", { provider: asked }));
  };
  const discardProposal = () => {
    if (dupPreview !== null) {
      duplicates.discard();
      setSaid(t("duplicates.saidDiscarded"));
      return;
    }
    // everything goes back to where it lay, and the view to where it looked
    shownAs.current?.lookBack();
    discard();
    setSaid(t("arrange.saidDiscarded"));
  };
  // The preview opens: the view shows the proposal whole, „Alles zeigen“ of what it places, and remembers where it
  // looked before. „Anwenden“ is through: the zone under the wall has another height by then, and the surface with
  // it, so the arrangement is shown whole once more. On this device alone: nobody else's view is moved.
  const previewing = preview !== null;
  const bounds = preview?.bounds ?? null;
  const placed = useRef<{ box: typeof bounds; looked: boolean; was: typeof arranging.is }>({
    box: null,
    looked: false,
    was: arranging.is,
  });
  useLayoutEffect(() => {
    const before = placed.current;
    const looked = previewing && (before.looked || bounds !== null);
    placed.current = { box: previewing ? bounds : before.box, looked, was: arranging.is };
    if (previewing && !before.looked && bounds !== null) shownAs.current?.lookAt(bounds, true);
    else if (before.was === "applying" && arranging.is === "idle" && before.box !== null) {
      shownAs.current?.lookAt(before.box, false);
    }
  }, [previewing, bounds, arranging.is]);
  // What the surface glides for: another arrangement on the wall, and the preview of one in this browser.
  const motion = `${state.arrangeRun ?? ""}:${previewing ? "preview" : ""}`;
  // The zone's actions change under the focus: „Ordnen“ becomes „Anwenden“ in the same place, a key goes when its
  // time is over. Whether the focus stands in the zone is read here, before the change; afterwards it is put where
  // the next step is. After „Anwenden“ that is the wall itself, which the action changed: a key pressed twice must
  // not start the next run. Where the key that had the focus is gone, it is the zone's primary action.
  const zoneNow = `${arranging.is}:${finding.is}:${undoable && !undoAsksFirst}`;
  const focusInZone = document.activeElement?.closest(".sb-bottom-block") != null;
  const zoneWas = useRef({ zone: zoneNow, is: arranging.is });
  useLayoutEffect(() => {
    const before = zoneWas.current;
    zoneWas.current = { zone: zoneNow, is: arranging.is === "idle" ? finding.is : arranging.is };
    if (before.zone === zoneNow || !focusInZone) return;
    const active = document.activeElement;
    const gone = active === null || active === document.body || !active.isConnected;
    if (before.is === "applying" && arranging.is === "idle" && finding.is === "idle") shownAs.current?.focus();
    else if (gone) document.querySelector<HTMLElement>(".sb-bottom-block .sb-primary-action")?.focus();
    // only when the zone's actions have changed: `focusInZone` is the reading of that render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneNow]);
  // what both ways of looking at the wall get: the same notes and groups, and the same way to change them
  const wall = me !== null && {
    ref: shownAs,
    notes,
    groups,
    // how many notes of the others are hidden from this browser, or null: the wall is revealed
    hidden: writing ? state.hidden : null,
    you: me,
    send,
    // a refusal, or what a round that moved on took with it (the step after the rounds shows the surface)
    problem: problem ?? lostLine,
    onRefuse: refuse,
    onDismiss: () => {
      setSheetLost(null);
      dismissRejected();
    },
    say: setSaid,
    paused,
    motion,
    areas,
    // in a step of teams a new note goes into the person's own team's area
    ownArea: teamStep && ownAreaOf !== undefined ? areaBox(ownAreaOf) : null,
    teamStep,
    // the template's fields: their prompt and how full they are (PLAN.md 7.2, no. 36)
    fields: fieldMarksOf,
    categories,
    filter,
    // the wall's summary: the list shows it at its top and each group's sentences under its heading
    summary: summaryView,
  };

  // The wall's tools stand in its head, out of the content's way: the link as a key, and in „Mehr“ what belongs to
  // the moderation. Only a browser that holds the token can hand it on; what deletes stands last, after a line.
  // the clock's controls are the moderation's, in a writing step
  const clocked = admin && step.can.clock && stood !== "outdated";

  // The wall's primary action stands in the zone above the footer, with the line that says where a note goes. It is
  // everyone's: „Neuer Zettel“. In a step that does not arrange the moderation's next step is the next step of the
  // method, and so is its primary action: „Weiter: <next step>“ („Weiter: Aufdecken“ while the notes are hidden);
  // „Neuer Zettel“ stays beside it as the zone's second action. In a step that arranges the moderation's next step
  // is „Ordnen“, with „Neuer Zettel“ beside it in the same way, and „Weiter“ stands in the state above. While the AI is
  // asked the zone holds the waiting and „Abbrechen“, while a proposal stands „Anwenden“ and „Verwerfen“: always one
  // primary action and at most one with an outline. The two keys keep their places through all of it, so the focus
  // stays where it is.
  const compose = () => shownAs.current?.compose();
  // The actions of the method (stage M5): the notes written in a step that takes actions, those the vote on them
  // ranked first in its order, the rest in the order they were made.
  const actionSteps =
    recordKind === "decision" ? step.decisionSteps : recordKind === "result" ? step.resultSteps : step.actionSteps;
  // the goals a measurable result may belong to: what the vote on the goals chose, those with votes, the first three
  // places
  const goals: Goal[] = (() => {
    if (recordKind !== "result") return [];
    const vote = state.results
      .filter((one): one is RankingResult => one.kind !== "estimate" && one.kind !== "consent" && one.step < state.step)
      .at(-1);
    return (vote?.rows ?? [])
      .filter((row) => row.points > 0 && row.rank <= 3)
      .map((row) => ({ id: row.id, label: row.label.trim() === "" ? t("group.untitled") : row.label }));
  })();
  const actions = (() => {
    const listed = stored.notes.filter((note) => actionSteps.includes(note.step ?? 0));
    const ranked = new Map<string, number>();
    for (const result of state.results) {
      if (result.kind === "estimate" || result.kind === "consent") continue;
      for (const row of result.rows) if (row.kind === "note" && !ranked.has(row.id)) ranked.set(row.id, row.rank);
    }
    return listed
      .map((note, at) => ({ note, at, rank: ranked.get(note.id) ?? Number.POSITIVE_INFINITY }))
      .sort((a, b) => a.rank - b.rank || a.at - b.at)
      .map(({ note }): Note => note);
  })();
  const agree = (noteId: string, action: NoteAction | null) => {
    send({ type: "note.action", opId: generateHexId(), noteId, action });
    const text = actions.find((note) => note.id === noteId)?.text ?? "";
    setSaid(t(action === null ? "actions.saidUndone" : "actions.said", { text }));
  };
  const addAction = (text: string) => {
    const spot = looseSpot(sizeOf(text), stored.notes, stored.groups);
    send({ type: "note.create", opId: generateHexId(), noteId: generateHexId(), text, x: spot.x, y: spot.y });
  };
  // a step in which nobody writes and the moderation does the one thing there is: the others have no primary action
  const listening = !voting && !deciding && !arranges && !sheeting && (turning || !step.can.write);
  const applying = arranging.is === "applying" || finding.is === "applying";
  const waiting = arranging.is === "running" || finding.is === "running";
  // the sets of „Doppelte suchen“ stand: the zone is theirs, as it is a proposal's of „Ordnen“
  const proposing = previewing || dupPreview !== null;
  // the zone's second key: „Neuer Zettel“, then „Abbrechen“, then „Verwerfen“
  const secondWord = waiting ? t("common.cancel") : proposing ? t("common.discard") : t("note.new");
  const pressSecond = waiting ? cancelArranging : proposing ? discardProposal : compose;
  // its primary key: „Ordnen“, which shows its own progress while the AI is asked, then „Anwenden“, which shows its
  // own while the proposal is on its way to the wall; „Doppelte suchen“ shows its progress here too, and its sets
  // are merged with „Zusammenlegen“ in the same place: one primary action
  const firstBusy = waiting || applying;
  const firstWord =
    dupPreview !== null
      ? t(applying ? "duplicates.applying" : "duplicates.apply")
      : previewing
        ? t(applying ? "arrange.applying" : "arrange.apply")
        : t(finding.is === "running" ? "duplicates.running" : waiting ? "arrange.running" : "arrange.start");
  const pressFirst = dupPreview !== null ? pressMerge : previewing ? apply : startArranging;
  // „Ordnen“ rests once the AI has arranged, or while too few notes lie free for it: the light goes calm
  const restingFirst = !firstBusy && !proposing && (state.arrangeRun !== null || free < ARRANGE_MIN_NOTES);
  // What this person's „Abgeben“ still waits for, or null: the key names it, and leads there. The moderation's stands
  // beside „Auszählen“ and says it in the line of problems.
  const voteMissing = ((): VoteMissing | null => {
    if (!voting || counted) return null;
    if (estimating) {
      return parseEstimate(typed ?? (storedValue === null ? "" : String(storedValue)), lang).ok ? null : "estimate";
    }
    if (scoring) {
      const width = Math.max(1, criteria.length);
      const some = round.options.some((option) => scored(scores[option.id], width));
      return some && !round.options.some((option) => halfScored(scores[option.id])) ? null : "score";
    }
    if (consenting) {
      if (consent.answer === "") return "consent";
      return consent.answer === "object" && consent.reason.trim() === "" ? "consentReason" : null;
    }
    if (ranking) return rankOrder.length === 0 ? "rank" : null;
    if (ballotKind === null || ballotOf(ballotKind, marks) !== null) return null;
    return ballotKind === "approval" ? "approval" : "dots";
  })();
  const leadToMissing = () => {
    // the sentence that says what is missing, and the focus where it is entered
    submit();
    if (voteMissing !== null) document.querySelector<HTMLElement>(MISSING_AT[voteMissing])?.focus();
  };
  // the ballot stands on the wall as the panel shows it: nothing is left to press
  const drafting = [draft, rankDraft, scoreDraft, consentDraft, typed, reasonTyped].some((one) => one !== null);
  const voteSent = voting && !counted && state.ballot !== null && !drafting;
  const sheetDone = sheeting && (sheetSent === "sent" || sheetSent === "sentNone");
  const justDone = useDoneLight(voteSent || sheetDone, voteSent || sheetDone);
  // How many others the moderation would cut off: who is here and has not handed in. Counted only: who they are stays
  // secret. Once the time is up nobody is waited for.
  const votesOpen = voting && !counted ? Math.max(0, here - 1 - (state.voted - (state.ballot === null ? 0 : 1))) : 0;
  const sheetsOpen =
    sheetView === null || time?.is === "over"
      ? 0
      : Math.max(
          0,
          sheetView.writers -
            sheetView.written -
            (ownSheet !== null && ownSheet.mine.length === 0 && !sheetDone ? 1 : 0),
        );
  // the „x von y“ of the state sentence, where the step has one
  const spur =
    trouble !== null
      ? null
      : voting && !counted
        ? { done: state.voted, of: Math.max(state.voted, Number(present)) }
        : sheetView !== null
          ? { done: sheetView.written, of: Math.max(sheetView.written, sheetView.writers) }
          : turning && turnTotal > 0
            ? { done: turnShown, of: turnTotal }
            : null;
  /** „Weiter: <next step>“, the moderation's primary action; `calm`: others are still at it */
  const nextKey = (calm = false) =>
    nextStep !== null && (
      <button className="sb-primary-action" type="button" data-sb-light={calm ? "calm" : undefined} onClick={goNext}>
        <Icon name={nextReveals ? "eye" : "arrow-right"} />
        <span className="sb-primary-action__label">{t("wall.step.forward", { name: goName(nextStep) })}</span>
      </button>
    );
  /** „Als Markdown sichern“ where nothing else is left to do; calm while the moderation still goes on */
  const saveKey = () => (
    <button
      className="sb-primary-action"
      type="button"
      aria-busy={saving === "busy" || undefined}
      data-sb-light={nextStep !== null ? "calm" : undefined}
      onClick={saveMarkdown}
    >
      <Icon name="download" />
      <span className="sb-primary-action__label">{saving === "busy" ? t("wall.exporting") : t("wall.export")}</span>
    </button>
  );
  return (
    <View
      name="wand"
      wall
      wide
      type={
        voting
          ? counted
            ? "result"
            : "form"
          : sheeting || dupPreview !== null
            ? "form"
            : deciding
              ? "list"
              : mode === "list"
                ? "list"
                : "tool"
      }
      noPrimary={(listening || (sheeting && ownSheet === null)) && !admin}
      title={question}
      tab={tab}
      tools={<CopyKey quiet word={t("wall.copyLink")} text={link} />}
      more={{
        first: [
          // the moderation's map of the teams, to fill the breakout rooms and to swap people
          ...(admin && teamStep
            ? [{ id: "app-more-teams", label: t("wall.teams.open"), onPress: () => setAsking("teams") }]
            : []),
          // a step that moves on by itself: the moderation may let it wait for „Weiter“ instead, and back
          ...(admin && timed && nextStep !== null
            ? [
                {
                  id: "app-more-auto",
                  label: t(movesOn ? "wall.auto.off" : "wall.auto.on"),
                  onPress: () => {
                    setAuto(state.step, !movesOn);
                    setSaid(t(movesOn ? "wall.auto.saidOff" : "wall.auto.saidOn"));
                  },
                },
              ]
            : []),
          ...(admin && adminToken !== undefined
            ? [{ id: "app-more-adminlink", label: t("wall.copyAdminLink"), onPress: () => copyAdminLink(adminToken) }]
            : []),
          // the moderation's own key: every provider of the list and an address of its own (the owner's word,
          // 2026-11-28)
          ...(admin ? [{ id: "app-more-key", label: t("key.entry"), onPress: () => setAsking("key") }] : []),
          // „Doppelte suchen“ (PLAN.md 7.2, no. 41): where „Ordnen“ may run and everybody sees every note, from a few
          // notes on; never a second primary action. Where the texts go stands under the zone while it runs
          ...(findsDuplicates
            ? [{ id: "app-more-duplicates", label: t("duplicates.find"), onPress: startDuplicates }]
            : []),
          // the moderation's template: another one, or none (PLAN.md 7.2, no. 36); not for a method with fields of its own
          ...(admin && state.agenda !== null && takesTemplate(state.agenda.items[0]?.methodId ?? "free")
            ? [{ id: "app-more-template", label: t("template.open"), onPress: () => setAsking("template") }]
            : []),
          // the moderation's agenda: the methods not reached yet may change (stage M7)
          ...(admin && state.agenda !== null
            ? [{ id: "app-more-agenda", label: t("wall.agenda.open"), onPress: () => setAsking("agenda") }]
            : []),
          // „Zusammenfassen“ where „Ordnen“ is not offered, and on a phone (else it stands in the wall's bar): the dialog
          // asks first
          ...(summarisable && (!arranges || phone)
            ? [{ id: "app-more-summary", label: t("aiSummary.start"), onPress: () => summaryStore.offer() }]
            : []),
          // the moderation's note categories, in every step (PLAN.md 7.2, no. 38)
          ...(admin
            ? [{ id: "app-more-categories", label: t("category.open"), onPress: () => setAsking("categories") }]
            : []),
          // everybody's: the wall's link as a code to scan, and the wall as a file, at any time (while the notes are
          // hidden, a person's own notes)
          { id: "app-more-qr", label: t("wall.qrShow"), onPress: () => setAsking("qr") },
          { id: "app-more-export", label: t("wall.export"), onPress: saveMarkdown },
        ],
        last: [
          // Taking the arrangement back once the wall has changed since loses what was done since: it stands here,
          // with what deletes, and asks first. Right after the run it stands in the action zone and acts at once.
          ...(undoable && undoAsksFirst
            ? [{ id: "app-more-undo", label: t("arrange.undoName"), danger: true, onPress: () => setAsking("undo") }]
            : []),
          // the summary the moderation took over: it goes at once, „Rückgängig“ gives everybody its texts back
          ...(admin && state.summary !== null
            ? [
                {
                  id: "app-more-summary-remove",
                  label: t("aiSummary.remove"),
                  danger: true,
                  onPress: removeSummary,
                },
              ]
            : []),
          { id: "app-more-erase", label: t("wall.erase"), danger: true, onPress: () => setAsking("erase") },
          ...(admin
            ? [{ id: "app-more-delete", label: t("wall.delete"), danger: true, onPress: () => setAsking("delete") }]
            : []),
        ],
      }}
      zone={
        voting ? (
          // a step that votes: „Abgeben“, and the moderation's „Auszählen“; once counted, „Weiter“ for the
          // moderation and keeping the result for everybody
          <WallZone
            hint={
              counted
                ? // the line belongs to „Als Markdown sichern“; „Weiter“ needs none
                  admin && nextStep !== null
                  ? null
                  : t("wall.exportHint")
                : t(
                    estimating
                      ? "estimate.hint"
                      : ranking
                        ? "rank.hint"
                        : scoring
                          ? "score.hint"
                          : consenting
                            ? "consent.hint"
                            : "wall.vote.hint",
                  )
            }
          >
            {counted ? (
              admin && nextStep !== null ? (
                nextKey()
              ) : (
                saveKey()
              )
            ) : admin ? (
              <>
                <button className="sb-secondary-action" type="button" onClick={submit}>
                  {voteSent && <Icon name="check" />}
                  {t(voteSent ? "wall.vote.submitted" : "wall.vote.submit")}
                </button>
                <button
                  className="sb-primary-action"
                  type="button"
                  data-sb-light={votesOpen > 0 ? "calm" : undefined}
                  onClick={() => (votesOpen > 0 ? setAsking("early") : countVotes())}
                >
                  <span className="sb-primary-action__label">{t("wall.vote.count")}</span>
                </button>
              </>
            ) : (
              <button
                className="sb-primary-action"
                type="button"
                data-sb-waiting={voteMissing !== null ? "" : undefined}
                data-sb-light={voteSent ? (justDone ? "done" : "calm") : undefined}
                onClick={voteMissing !== null ? leadToMissing : submit}
              >
                {voteSent && <Icon name="check" />}
                <span className="sb-primary-action__label">
                  {voteMissing !== null
                    ? t(`wall.missing.${voteMissing}`)
                    : t(voteSent ? "wall.vote.submitted" : "wall.vote.submit")}
                </span>
              </button>
            )}
          </WallZone>
        ) : sheeting ? (
          // a writing round: „Fertig für diese Runde“ for everybody with a sheet; the moderation's „Nächste Runde“, in
          // the last round „Weiter“ into the step that reveals every sheet
          <WallZone hint={t("sheet.hint")}>
            {admin ? (
              <>
                {ownSheet !== null && (
                  <button className="sb-secondary-action" type="button" onClick={submitSheet}>
                    {sheetDone && <Icon name="check" />}
                    {t("sheet.done")}
                  </button>
                )}
                {!lastRound ? (
                  <button
                    className="sb-primary-action"
                    type="button"
                    data-sb-light={sheetsOpen > 0 ? "calm" : undefined}
                    onClick={() => (sheetsOpen > 0 ? setAsking("early") : nextRound())}
                  >
                    <Icon name="arrow-right" />
                    <span className="sb-primary-action__label">{t("sheet.next")}</span>
                  </button>
                ) : (
                  nextStep !== null && nextKey(sheetsOpen > 0)
                )}
              </>
            ) : ownSheet !== null ? (
              <button
                className="sb-primary-action"
                type="button"
                data-sb-light={sheetDone ? (justDone ? "done" : "calm") : undefined}
                onClick={submitSheet}
              >
                {sheetDone && <Icon name="check" />}
                <span className="sb-primary-action__label">{t("sheet.done")}</span>
              </button>
            ) : null}
          </WallZone>
        ) : deciding ? (
          // a step that decides: „Weiter“ for the moderation where a step follows, else keeping the result
          <WallZone
            hint={t(
              recordKind === "action"
                ? "actions.hint"
                : recordKind === "decision"
                  ? "records.decision.hint"
                  : "records.result.hint",
            )}
          >
            {admin && nextStep !== null ? nextKey() : saveKey()}
          </WallZone>
        ) : listening ? (
          // A step that reveals by turn: „Nächster Zettel“ for the moderation while notes are left, then „Weiter“. A
          // step in which somebody presents: „Weiter“ for the moderation. Nobody else has anything to press.
          <WallZone
            hint={
              turning
                ? turnLeft > 0
                  ? t("wall.turn.left", { count: turnLeft })
                  : t("wall.turn.leftNone")
                : t("wall.listen.hint")
            }
          >
            {admin && turning && turnLeft > 0 ? (
              <button className="sb-primary-action" type="button" onClick={nextTurn}>
                <Icon name="eye" />
                <span className="sb-primary-action__label">{t("wall.turn.next")}</span>
              </button>
            ) : admin && nextStep !== null ? (
              nextKey()
            ) : null}
          </WallZone>
        ) : arranges ? (
          // where it goes, before the action that sends it. Before the moderation arranges: where it is computed
          // (PLAN.md 4.2), with the way to the privacy notice's section on it
          <WallZone
            hint={
              finding.is === "running" ? (
                <>
                  <p className="sb-action-hint">
                    {asked === null ? t("duplicates.findHint") : t("duplicates.findHintKey", { provider: asked })}
                  </p>
                  <p className="sb-action-hint">
                    {asked === null
                      ? t("arrange.cancelHint", { runs: WALL_DAILY_RUNS })
                      : t("arrange.cancelHintKey", { provider: asked })}
                  </p>
                </>
              ) : waiting ? (
                asked === null ? (
                  t("arrange.cancelHint", { runs: WALL_DAILY_RUNS })
                ) : (
                  t("arrange.cancelHintKey", { provider: asked })
                )
              ) : dupPreview !== null ? (
                t("duplicates.applyHint")
              ) : previewing ? (
                t("arrange.applyHint")
              ) : (
                <>
                  <p className="sb-action-hint">
                    {keyOf === null ? (
                      <Trans i18nKey="arrange.where" components={{ privacy: <Link to="/datenschutz#ordnen" /> }} />
                    ) : (
                      // with the moderation's own key: its provider, and what that provider does with the notes
                      <Trans
                        i18nKey="arrange.whereKey"
                        values={{ provider: keyOf.name, facts: keyOf.facts }}
                        components={{ privacy: <Link to="/datenschutz#eigener-ki-schluessel" /> }}
                      />
                    )}
                  </p>
                  <p className="sb-action-hint">{t("arrange.whereNote")}</p>
                </>
              )
            }
          >
            {/* right after an arrangement, while nothing has changed since: taking it back loses nothing. A quiet
                third key; on a phone its icon alone, so the three stand in one row */}
            {undoable && !undoAsksFirst && (
              <button
                key="undo"
                className="sb-text-action app-tool"
                type="button"
                aria-label={t("arrange.undoName")}
                onClick={() => {
                  undo();
                  // the key goes with the arrangement: the wall, which it changes, takes the focus
                  shownAs.current?.focus();
                }}
              >
                <Icon name="undo" />
                <span className="app-tool__word">{t("common.undo")}</span>
              </button>
            )}
            <button key="second" className="sb-secondary-action" type="button" onClick={pressSecond}>
              {!paused && <Icon name="plus" />}
              {secondWord}
            </button>
            <button
              key="first"
              className="sb-primary-action"
              type="button"
              aria-busy={firstBusy || undefined}
              data-sb-progress={firstBusy ? "indeterminate" : undefined}
              data-sb-light={restingFirst ? "calm" : undefined}
              onClick={firstBusy ? undefined : pressFirst}
            >
              <span className="sb-primary-action__label">{firstWord}</span>
              <i className="sb-primary-action__bar" aria-hidden="true" />
            </button>
          </WallZone>
        ) : (
          <WallZone hint={t(writing ? "common.toServerHidden" : "common.toServer")}>
            {admin && nextStep !== null ? (
              <>
                <button className="sb-secondary-action" type="button" onClick={compose}>
                  <Icon name="plus" />
                  {t("note.new")}
                </button>
                {nextKey(total === 0 || time?.is === "left")}
              </>
            ) : (
              <button className="sb-primary-action" type="button" onClick={compose}>
                <Icon name="plus" />
                <span className="sb-primary-action__label">{t("note.new")}</span>
              </button>
            )}
          </WallZone>
        )
      }
    >
      {/* the wall's navigation: the steps of the method, and for the moderation the way back to the step before
          (nothing that was shown is hidden again) */}
      <WallSteps
        item={items.length > 1 ? { n: itemHere + 1, of: items.length, name: method?.name ?? "" } : null}
        words={steps.slice(span.from, span.end).map((_, at) => nameOf(span.from + at))}
        current={state.step - span.from}
        back={
          admin && backStep !== null
            ? {
                name: goName(backStep),
                // the method before: its number is enough to read, its name is in the key's own name
                short:
                  itemAt(backStep) === itemHere
                    ? nameOf(backStep)
                    : t("wall.step.methodNumber", { n: itemAt(backStep) + 1 }),
                go: () => goStep(backStep),
              }
            : null
        }
      />
      {/* the state of the wall, large: how many notes in how many groups, who is here, or what is wrong with the
          connection; under it what to do now, a sentence per role (lib/guide.ts). Beside it, under it on a phone:
          for the moderation of a hidden wall the clock's controls, how the wall is looked at, and the wall's second
          action, „Neue Gruppe“ */}
      <div className="app-wall-top">
        <section className="app-state" aria-label={t("wall.state")}>
          {/* the prompt of the method the wall is in, where it asks something other than the wall's question
              (stage M7) */}
          {prompt !== null && (
            <p className="app-state__prompt" data-testid="prompt">
              {t("wall.step.prompt", { prompt })}
            </p>
          )}
          {/* what to do now, in the method's words (stage M5) */}
          {hint !== null && (
            <p className="app-state__hint" data-testid="hint">
              {hint}
            </p>
          )}
          <p className="app-state__sentence" role="status">
            {sentence}
          </p>
          {/* how many have handed in, or how many notes are shown: the sentence's „x von y“ as a track */}
          {spur !== null && <Spur done={spur.done} of={spur.of} />}
          {/* in a step of teams: which team, with whom, and the breakout room to talk in */}
          {teamLine !== null && (
            <p className="app-state__team" data-testid="team">
              {teamLine}
              {ownTeam !== null && <> {t("wall.team.room", { n: ownTeam + 1 })}</>}
            </p>
          )}
          {/* in a step whose teams have roles (stage M6): the team's role, and what it does */}
          {ownRole !== null && (
            <p className="app-state__team" data-testid="role">
              {t("wall.team.role", { role: ownRole.name, hint: ownRole.hint })}
            </p>
          )}
          {stood !== "outdated" && (
            <>
              {/* the clock of the writing, as large as the state: said when the minute turns. The region is there
                  before its sentence, so a clock that starts is said too */}
              {step.can.clock && (
                <p className="app-state__clock" role="status">
                  {timeSentence}
                </p>
              )}
              {arranging.is === "running" ? (
                // the AI is asked: what happens, and for how long by now
                <Waiting
                  since={arranging.since}
                  notes={arranging.notes}
                  provider={asked}
                  fields={arranging.target === "fields"}
                  say={setSaid}
                />
              ) : finding.is === "running" ? (
                <Waiting
                  since={finding.since}
                  notes={finding.notes}
                  provider={asked}
                  fields={false}
                  duplicates
                  say={setSaid}
                />
              ) : dupPreview !== null ? (
                <>
                  {trouble !== null && dupSentence !== null && <p className="app-state__clock">{dupSentence}</p>}
                  <p className="app-state__note">{t("duplicates.previewNote")}</p>
                </>
              ) : preview !== null ? (
                <>
                  {/* a connection that is cut is said first; the proposal stands all the same */}
                  {trouble !== null && <p className="app-state__clock">{proposal}</p>}
                  {proposed?.partial && <p className="app-state__note">{t("arrange.partial")}</p>}
                  <p className="app-state__note">{t("arrange.previewNote")}</p>
                </>
              ) : (
                <>
                  <p className="app-state__note">{t(`wall.guide.${guide(standing)}`)}</p>
                  {/* the template's gaps (PLAN.md 7.2, no. 36): for the moderation in the state's type, for everybody
                      else as a quiet line; while notes are hidden from this browser, that they show after revealing */}
                  {gaps !== null && (
                    <p className={admin ? "app-state__note" : "app-state__note app-muted"} data-testid="gaps">
                      {gaps}
                    </p>
                  )}
                  {/* „In Felder ordnen“: the moderation's, where „Ordnen“ is offered and notes lie in no field */}
                  {arranges && fieldViews.length > 0 && free > 0 && (
                    <div className="app-state__key">
                      <button className="sb-text-action" type="button" onClick={startFields}>
                        <Icon name="move-to-folder" />
                        {t("field.arrange")}
                      </button>
                      <p className="sb-action-hint">{t("field.arrangeHint")}</p>
                    </div>
                  )}
                  {/* „Doppelte Zettel erkennen“ (PLAN.md 7.2, no. 41): what the last merge did, for the moderation that
                      merged, said in the state (a live region), and taking it back. „Doppelte suchen“ itself stands in
                      „Mehr“, where it takes none of the surface's height (docs/sebaro-luecken.md, A29) */}
                  {admin && merged !== null && merged.runId === state.mergeRun && (
                    <p className="app-state__note" role="status" data-testid="merged">
                      {t("duplicates.merged", { count: merged.notes })}
                    </p>
                  )}
                  {admin && found === "none" && (
                    <p className="app-state__note" role="status" data-testid="duplicates-none">
                      {t("duplicates.none")}
                    </p>
                  )}
                  {unmergeable && (
                    <div className="app-state__key">
                      <button
                        className="sb-text-action"
                        type="button"
                        onClick={() => state.mergeRun !== null && useWall.getState().undoMerge(state.mergeRun)}
                      >
                        <Icon name="undo" />
                        {t("duplicates.undo")}
                      </button>
                    </div>
                  )}
                  {/* in a step that arranges, „Ordnen“ is the zone's primary action: the way to the next step
                      stands here */}
                  {/* revealing by turn: the moderation may go on before every note is shown; the next step shows
                      the rest */}
                  {/* the writing rounds: the moderation may reveal before the last round */}
                  {admin && sheeting && !lastRound && nextStep !== null && (
                    <div className="app-state__key">
                      <button className="sb-text-action" type="button" onClick={goNext}>
                        <Icon name="arrow-right" />
                        {t("wall.step.forward", { name: goName(nextStep) })}
                      </button>
                    </div>
                  )}
                  {admin && turning && turnLeft > 0 && nextStep !== null && (
                    <div className="app-state__key">
                      <button className="sb-text-action" type="button" onClick={goNext}>
                        <Icon name="arrow-right" />
                        {t("wall.step.forward", { name: goName(nextStep) })}
                      </button>
                    </div>
                  )}
                  {arranges && nextStep !== null && !paused && (
                    <div className="app-state__key">
                      <button className="sb-text-action" type="button" onClick={goNext}>
                        <Icon name="arrow-right" />
                        {t("wall.step.forward", { name: goName(nextStep) })}
                      </button>
                    </div>
                  )}
                  {voting ? null : state.arrangeRun !== null ? (
                    // The wall is arranged: it is the result now (`result`, docs/ANSICHTEN.md), and what one does
                    // with a result is to keep it. For everybody, right under what to do now; the zone keeps the
                    // wall's own actions (docs/sebaro-luecken.md, A20)
                    <div className="app-state__key">
                      <button
                        className="sb-secondary-action"
                        type="button"
                        aria-busy={saving === "busy" || undefined}
                        onClick={saveMarkdown}
                      >
                        <Icon name="download" />
                        {saving === "busy" ? t("wall.exporting") : t("wall.export")}
                      </button>
                      <p className="sb-action-hint">{t("wall.exportHint")}</p>
                    </div>
                  ) : (
                    // nobody else has come yet: the link the sentence speaks of, to copy right here
                    standing.people <= 1 && (
                      <div className="app-state__key">
                        <CopyKey word={t("wall.copyLink")} text={link} />
                      </div>
                    )
                  )}
                </>
              )}
              {runs !== null && <p className="app-state__note app-muted">{runs}</p>}
              {/* the moderation's own key is set: who „Ordnen“ asks now, and how to go back to Cloudflare. While a
                  run is out or a proposal stands, the state says what goes on, and this line rests */}
              {admin && keyOf !== null && !paused && (
                <p className="app-state__note app-muted">{t("arrange.keyOn", { provider: keyOf.name })}</p>
              )}
            </>
          )}
        </section>
        <div className="app-wall-bar" data-clock={clocked ? "" : undefined}>
          {/* the clock is the moderation's, and the writing's: once the notes are revealed there is none */}
          {clocked && (
            <ClockControls line={time} canExtend={extendClock(state.clock, now) !== null} onControl={setClock} />
          )}
          {/* a step that votes shows its ballot or its result, neither the surface nor the list; a step that decides
              its actions */}
          {/* (nor the sets of „Doppelte suchen“, which stand in the surface's place for the moderation) */}
          {!voting && !deciding && !sheeting && dupPreview === null && (
            <Segmented
              legend={t("wall.view")}
              legendHidden
              options={[
                { value: "surface", label: t("wall.viewSurface") },
                { value: "list", label: t("wall.viewList") },
              ]}
              value={mode}
              onChange={choose}
            />
          )}
          {/* groups come in a step that sorts: while the notes are hidden there are none (PLAN.md 2.1); and none is
              made while the moderation waits for a proposal or looks at one */}
          {step.can.group && !paused && (
            <button className="sb-text-action app-tool" type="button" onClick={() => shownAs.current?.group()}>
              <Icon name="plus" />
              <span>{t("group.new")}</span>
            </button>
          )}
          {/* „Zusammenfassen“ (PLAN.md 7.2, no. 39): the moderation's, where „Ordnen“ is offered and groups hold notes;
              the dialog says where the texts go before anything is sent (core rule 16). Here, beside „Neue Gruppe“,
              it takes none of the surface's height; on a phone under „Mehr“ */}
          {arranges && summarisable && !phone && (
            <button
              className="sb-text-action app-tool"
              type="button"
              aria-label={t("aiSummary.start")}
              onClick={() => summaryStore.offer()}
            >
              <Icon name="file-text" />
              <span className="app-tool__word">{t("aiSummary.start")}</span>
            </button>
          )}
          {/* the note categories: every note, or one category's alone, each with how many notes it has here */}
          {!voting && !deciding && dupPreview === null && categories.length > 0 && (
            <CategoryFilter
              categories={categories}
              counts={categoryCount}
              total={notes.length}
              value={filter}
              onChange={(next) => {
                setFilter(next);
                const chosen = categories.find((category) => category.id === next);
                setSaid(
                  chosen === undefined
                    ? t("category.saidAll")
                    : t("category.saidFilter", { word: chosen.word, count: categoryCount.get(chosen.id) ?? 0 }),
                );
              }}
            />
          )}
        </div>
      </div>
      {/* the wall's content: the notes and groups as a surface or as a list, and the people beside or under it */}
      <div className="app-wall">
        {wall &&
          (voting ? (
            counted ? (
              result.kind === "estimate" ? (
                <EstimateResults results={estimatesUpTo(state.results, state.step)} />
              ) : result.kind === "consent" ? (
                <ConsentResults result={result} />
              ) : (
                rankingResults(result)
              )
            ) : estimating ? (
              <EstimatePanel
                unit={estimateUnit}
                value={typed ?? (storedValue === null ? "" : typedOf(storedValue, lang))}
                stored={storedValue}
                reason={step.can.write ? (reasonTyped ?? ownReason?.text ?? "") : null}
                before={estimatesUpTo(state.results, state.step - 1)}
                problem={voteProblem ?? problem}
                onDismiss={() => {
                  setVoteProblem(null);
                  dismissRejected();
                }}
                onValue={(next) => {
                  setVoteProblem(null);
                  setTyped(next);
                }}
                onReason={setReasonTyped}
                onSubmit={submit}
              />
            ) : scoring ? (
              <ScorePanel
                round={round}
                criteria={criteria}
                scores={scores}
                notes={stored.notes}
                groups={stored.groups}
                problem={voteProblem ?? problem}
                onDismiss={() => {
                  setVoteProblem(null);
                  dismissRejected();
                }}
                onChange={(next) => {
                  setVoteProblem(null);
                  setScoreDraft(next);
                }}
              />
            ) : consenting ? (
              <ConsentPanel
                round={round}
                consent={consent}
                notes={stored.notes}
                problem={voteProblem ?? problem}
                onDismiss={() => {
                  setVoteProblem(null);
                  dismissRejected();
                }}
                onChange={(next) => {
                  setVoteProblem(null);
                  setConsentDraft(next);
                }}
              />
            ) : ranking ? (
              <RankPanel
                round={round}
                order={rankOrder}
                notes={stored.notes}
                groups={stored.groups}
                problem={voteProblem ?? problem}
                onDismiss={() => {
                  setVoteProblem(null);
                  dismissRejected();
                }}
                onChange={(next) => {
                  setVoteProblem(null);
                  setRankDraft(next);
                }}
              />
            ) : ballotKind !== null ? (
              <BallotPanel
                round={round}
                kind={ballotKind}
                cap={cap}
                marks={marks}
                notes={stored.notes}
                groups={stored.groups}
                problem={voteProblem ?? problem}
                onDismiss={() => {
                  setVoteProblem(null);
                  dismissRejected();
                }}
                onChange={(next) => {
                  setVoteProblem(null);
                  setDraft(next);
                }}
              />
            ) : null
          ) : sheetView !== null ? (
            <SheetPanel
              view={sheetView}
              drafts={sheetDrafts}
              sent={sheetSent}
              problem={problem ?? lostLine}
              onDismiss={() => {
                setSheetLost(null);
                dismissRejected();
              }}
              onLeave={leaveSheetField}
              autoSends={time?.is === "left"}
              onDraft={(at, text) => {
                const texts = [...sheetDrafts];
                texts[at] = text;
                setSheetDraft({ key: sheetKey, texts, sentNone: false });
              }}
              onSubmit={submitSheet}
            />
          ) : deciding ? (
            <ActionsPanel
              kind={recordKind}
              goals={goals}
              actions={actions}
              admin={admin}
              canWrite={step.can.write}
              problem={problem}
              onDismiss={dismissRejected}
              onAgree={agree}
              onAdd={addAction}
            />
          ) : dupPreview !== null ? (
            <DuplicatesPanel
              choices={dupPreview.choices}
              notes={stored.notes}
              busy={dupPreview.is === "applying"}
              problem={problem}
              onDismiss={dismissRejected}
              onToggle={duplicates.toggle}
              onText={duplicates.setText}
            />
          ) : mode === "list" ? (
            <WallList {...wall} />
          ) : (
            <Surface {...wall} />
          ))}
        <section className="app-wall__people" aria-labelledby="app-h-people">
          {/* the method the wall runs, with its short description: never its name alone (PLAN-METHODEN.md 2). It
              stands at the head of the people's column, where it takes none of the surface's height: beside the
              surface on a wide window, under it on a phone */}
          {method !== null && (
            <p className="app-wall__method" data-testid="method">
              {t("wall.step.method", { name: method.name, short: method.short })}
            </p>
          )}
          {/* the attribution the method's licence asks for (Liberating Structures, CC BY-SA 4.0) */}
          {attribution !== null && (
            <p className="app-wall__attribution app-muted" data-testid="attribution">
              {attribution.credit} {attribution.licence}
            </p>
          )}
          {/* in the steps after a vote, its result beside the surface: what „Ergebnis besprechen“ talks about */}
          {!voting &&
            state.results.map((one) =>
              one.kind === "estimate" ? null : one.kind === "consent" ? (
                <ConsentResults key={one.step} result={one} compact />
              ) : (
                rankingResults(one, true)
              ),
            )}
          {/* the wall's summary (PLAN.md 7.2, no. 39): beside the surface, under it on a phone, with each group's
              sentences; the list shows it at its top */}
          {summaryView !== null && !listShown && (
            <SummarySection view={summaryView} withGroups id="app-h-summary-side" />
          )}
          {/* the rounds of the estimates, together, beside the surface in the steps after them */}
          {!voting && estimatesUpTo(state.results, state.step).length > 0 && (
            <EstimateResults results={estimatesUpTo(state.results, state.step)} compact />
          )}
          <details className="app-people" open={listed} onToggle={(event) => setListed(event.currentTarget.open)}>
            <summary className="app-people__head">
              <h2 className="sb-list-header" id="app-h-people">
                {t("wall.people")} <span className="sb-list-header__count">{state.participants.length}</span>
              </h2>
              <Icon name="chevron-down" />
            </summary>
            <ul className="sb-list" aria-labelledby="app-h-people">
              {state.participants.map((person) => (
                <Person key={person.id} person={person} you={person.id === state.you} />
              ))}
            </ul>
          </details>
        </section>
      </div>
      <p className="sb-visually-hidden" role="status">
        {said}
      </p>
      {/* others are still at it: the moderation may count or move on all the same. How many, never who */}
      <Dialog
        id="app-dlg-early"
        open={asking === "early" && (votesOpen > 0 || (sheetsOpen > 0 && !lastRound))}
        title={t(voting ? "wall.early.countTitle" : "wall.early.roundTitle")}
        text={
          voting ? t("wall.early.countText", { count: votesOpen }) : t("wall.early.roundText", { count: sheetsOpen })
        }
        onClose={(value) => {
          setAsking(null);
          if (value !== "confirm") return;
          if (voting) countVotes();
          else nextRound();
        }}
      >
        <button className="sb-secondary-action" value="cancel" data-sb-dialog-cancel>
          {t("wall.early.wait")}
        </button>
        <button className="sb-secondary-action" value="confirm">
          {t(voting ? "wall.vote.count" : "sheet.next")}
        </button>
      </Dialog>
      {/* revealing asks first: it cannot be taken back, and afterwards everyone sees every note */}
      <Dialog
        id="app-dlg-reveal"
        open={asking === "reveal" && nextReveals}
        title={t("wall.revealTitle")}
        text={[
          total === 0 ? t("wall.revealTextNone") : t("wall.revealText", { count: total }),
          ...(time !== null ? [t("wall.revealClock")] : []),
          t("wall.revealFinal"),
        ].join(" ")}
        onClose={(value) => {
          setAsking(null);
          if (value === "confirm" && nextStep !== null) goStep(nextStep);
        }}
      >
        <button className="sb-secondary-action" value="cancel" data-sb-dialog-cancel>
          {t("common.cancel")}
        </button>
        <button className="sb-secondary-action" value="confirm">
          {t("wall.reveal")}
        </button>
      </Dialog>
      {/* taking an arrangement back once the wall has changed since: what is lost, and that it cannot be taken back */}
      <Dialog
        id="app-dlg-undo"
        open={asking === "undo" && undoable}
        title={t("arrange.undoTitle")}
        text={t("arrange.undoText")}
        onClose={(value) => {
          setAsking(null);
          if (value === "confirm") undo();
        }}
      >
        <button className="sb-secondary-action" value="cancel" data-sb-dialog-cancel>
          {t("common.cancel")}
        </button>
        <button className="sb-danger-action" value="confirm">
          {t("arrange.undoConfirm")}
        </button>
      </Dialog>
      <Dialog
        id="app-dlg-erase"
        open={asking === "erase"}
        title={t("wall.eraseTitle")}
        text={[
          t("wall.eraseText"),
          ...(ownNotes > 0 ? [t("wall.eraseNotes", { count: ownNotes })] : []),
          ...(admin ? [t("wall.eraseAdmin")] : []),
          t("wall.eraseFinal"),
        ].join(" ")}
        body={
          admin && adminToken !== undefined ? (
            <CopyKey inline word={t("wall.copyAdminLink")} text={adminLink(location.origin, wallId, adminToken)} />
          ) : undefined
        }
        onClose={(value) => {
          setAsking(null);
          if (value === "confirm") erase();
        }}
      >
        <button className="sb-secondary-action" value="cancel" data-sb-dialog-cancel>
          {t("common.cancel")}
        </button>
        <button className="sb-danger-action" value="confirm">
          {t("wall.eraseConfirm")}
        </button>
      </Dialog>
      {/* the moderation's own key: which provider „Ordnen“ asks, and the key for it. Taken or removed, a sentence says
          what „Ordnen“ does from now on */}
      <OwnKeyAsk
        open={asking === "key" && admin}
        providers={PROVIDERS}
        current={own}
        onClose={(answer) => {
          setAsking(null);
          if (answer === null) return;
          if (answer.is === "removed") {
            useOwnKey.getState().drop();
            setSaid(t("key.saidRemoved"));
          } else {
            useOwnKey.getState().take(answer.own);
            setSaid(
              t("key.saidTaken", {
                provider:
                  answer.own.provider === "custom" ? customName(answer.own.url) : providerOf(answer.own.provider).name,
              }),
            );
          }
        }}
      />
      {admin && state.agenda !== null && (
        <AgendaDialog
          open={asking === "agenda"}
          lang={lang}
          agenda={state.agenda}
          reach={state.reach}
          onSave={(next) => {
            setAgenda(next);
            setSaid(t("wall.agenda.saved"));
          }}
          onClose={() => setAsking(null)}
        />
      )}
      {admin && (
        <TemplateDialog
          open={asking === "template"}
          lang={lang}
          current={state.template ?? null}
          hidden={step.seen !== "all"}
          onSave={(next) => {
            setTemplate(next);
            setSaid(
              next === null
                ? t("template.saidNone")
                : t("template.saidSet", {
                    name: next.id === "eigene" ? t("customTemplate.name") : templateTexts(lang, next.id).name,
                  }),
            );
          }}
          onClose={() => setAsking(null)}
        />
      )}
      {/* „Zusammenfassen“: the question first (from „Mehr“), the waiting, the AI's texts to edit, or why there are none */}
      {admin && (
        <SummaryDialog
          open={summarising.is !== "idle"}
          summarising={summarising}
          titles={summaryTitles}
          keyOf={keyOf}
          providerName={keyName}
          leftOut={summaryLeftOut}
          onStart={startSummary}
          onEdit={summaryStore.edit}
          onTake={summaryStore.take}
          onClose={() => {
            if (summarising.is === "preview") setSaid(t("aiSummary.saidDiscarded"));
            summaryStore.close();
          }}
        />
      )}
      {admin && (
        <CategoriesDialog
          open={asking === "categories"}
          categories={categories}
          counts={categoryCount}
          hidden={state.hidden > 0}
          onSave={(next) => {
            setCategories(next);
            setSaid(t("category.saved"));
          }}
          onClose={() => setAsking(null)}
        />
      )}
      {admin && teams !== null && (
        <TeamsDialog
          open={asking === "teams" && teamStep}
          teams={teams}
          participants={state.participants}
          you={state.you}
          onSwap={(next) => {
            setTeams(next);
            setSaid(t("wall.teams.said"));
          }}
          onClose={() => setAsking(null)}
        />
      )}
      {/* the wall's link as a QR code, large, with the link as text under it: what a team scans from across the room.
          Never the moderation link. Showing, not asking: its actions are secondary, „Schließen“ last */}
      <Dialog
        id="app-dlg-qr"
        open={asking === "qr"}
        title={t("wall.qrTitle")}
        text={t("wall.qrText")}
        body={
          <div className="app-qr-body">
            {asking === "qr" && <QrCode value={link} label={t("wall.qrLabel")} />}
            <p className="app-qr-link" data-testid="qr-link">
              {link}
            </p>
          </div>
        }
        onClose={() => setAsking(null)}
      >
        <CopyKey inline word={t("wall.copyLink")} text={link} />
        <button className="sb-secondary-action" value="close">
          {t("common.close")}
        </button>
      </Dialog>
      <Dialog
        id="app-dlg-delete"
        open={asking === "delete"}
        title={t("wall.deleteTitle")}
        text={t("wall.deleteText", { question })}
        onClose={(value) => {
          setAsking(null);
          if (value === "confirm") deleteWall();
        }}
      >
        <button className="sb-secondary-action" value="cancel" data-sb-dialog-cancel>
          {t("common.cancel")}
        </button>
        <button className="sb-danger-action" value="confirm">
          {t("wall.deleteConfirm")}
        </button>
      </Dialog>
    </View>
  );
}

/** The counted estimates of the wall up to step `step`, in the order of their steps. */
function estimatesUpTo(results: readonly VoteResult[], step: number): EstimateResult[] {
  return results
    .filter((one): one is EstimateResult => one.kind === "estimate" && one.step <= step)
    .sort((a, b) => a.step - b.step);
}

/** A stored estimate as the number field shows it again: no grouping, the language's decimal separator. */
function typedOf(value: number, lang: "de" | "en"): string {
  const plain = String(value);
  return lang === "de" ? plain.replace(".", ",") : plain;
}

/** The draft a stored ballot stands for: its marks by option. */
function marksOf(ballot: Ballot | null): Marks {
  if (ballot === null) return {};
  if (ballot.kind === "dots") return ballot.points;
  if (ballot.kind === "approval") return Object.fromEntries(ballot.chosen.map((id) => [id, 1]));
  return {};
}

/** The ballot a draft makes, or null: it gives nothing, and an empty ballot is no vote (domain/vote.ts). */
function ballotOf(kind: "dots" | "approval", marks: Marks): Ballot | null {
  const given = Object.entries(marks).filter(([, value]) => value > 0);
  if (given.length === 0) return null;
  return kind === "dots"
    ? { kind: "dots", points: Object.fromEntries(given) }
    : { kind: "approval", chosen: given.map(([id]) => id) };
}
