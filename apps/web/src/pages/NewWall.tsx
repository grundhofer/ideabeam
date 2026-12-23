// NewWall.tsx: „Neue Wand“: make a wall and go to its door. A wall has no name: the question it asks is its title,
// and the one field here. Under it stands the choice of the method the wall runs (components/MethodChoice.tsx,
// PLAN-METHODEN.md): „Still sammeln, bündeln, verdeckt wählen“ unless another is chosen, every method with its short
// description, „Freie Wand“ last. „Weitere Methode anhängen“ makes an agenda of several methods, one after the other
// on the same wall (stage M7, components/AgendaBuilder.tsx), each with a prompt of its own where it should not ask the
// wall's question. The primary action stays enabled: its press says at the field what is wrong and moves
// the focus there. While the wall is made the action shows its own progress; a failure stands as a sentence right
// before it and the field keeps its value: also when the day's walls are taken, where the sentence names the time
// it goes on. Leaving with a question typed asks first. A method that estimates („Schätzen – Diskutieren – Schätzen“,
// stage M3) asks for the unit of its number under the choice, as an optional field: „Tage“, „€“, „%“. Under the
// methods stands „Vorlage“ (PLAN.md 7.2, no. 36, components/TemplateChoice.tsx): „Ohne Vorlage“ unless a template is
// chosen, each with its short description and a small drawing of its fields; for a first method that brings fields of
// its own („Annahmen prüfen“) a line says why there is none. Last among the templates stands „Eigene Felder“ (PLAN.md
// 7.2, no. 40): two to eight fields the moderation titles itself, a fault stands at its field when the wall is made.
// Last, and optional, the wall's note categories (components/CategoryEditor.tsx, PLAN.md 7.2, no. 38): none unless
// the moderation adds some or takes a suggestion.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useBlocker, useNavigate } from "react-router";
import {
  CATALOGUE,
  methodTexts,
  takesTemplate,
  UNIT_MAX,
  type AgendaItemRequest,
  type CustomFieldFault,
} from "@ideabeam/shared";
import {
  AgendaBuilder,
  agendaFaults,
  estimates as estimatesOf,
  newItem,
  RoundMinutes,
  writesOnSheets,
  type AgendaItem,
} from "../components/AgendaBuilder";
import { TemplateChoice } from "../components/TemplateChoice";
import { CategoryEditor } from "../components/CategoryEditor";
import { View } from "../components/View";
import { useLang } from "../i18n";
import { createWall, type Made } from "../lib/api";
import { categoryFaults, tidyCategories, type CategoryDraft, type CategoryFault } from "../lib/categories";
import { draftFaults, requestOf, type CustomFieldDraft, type TemplatePick } from "../lib/custom-fields";
import { clock } from "../lib/format";
import { checkText, QUESTION_MAX, tidy, type TextFault } from "../lib/input";
import { Dialog } from "../sebaro/react/Dialog";
import { Field } from "../sebaro/react/Field";
import { Icon } from "../sebaro/react/Icon";
import { useWalls } from "../store/walls";

const FIELD = "app-f-question";
const UNIT_FIELD = "app-f-unit";

export default function NewWall() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useLang();
  const [question, setQuestion] = useState("");
  // the best supported method is how a wall starts; another one, „Freie Wand“ among them, is asked for. Further
  // methods follow it on the same wall (stage M7); `active` is the one the choice chooses for
  const [items, setItems] = useState<AgendaItem[]>(() => [newItem()]);
  const [active, setActive] = useState(0);
  const [itemFaults, setItemFaults] = useState<Record<string, { prompt?: string; unit?: string }>>({});
  const single = items.length === 1;
  const first = items[0] as AgendaItem;
  // the unit of a method that estimates; empty: a bare number. With one method its field stands under the choice
  const unit = first.unit;
  const setUnit = (value: string) =>
    setItems((now) => now.map((item, at) => (at === 0 ? { ...item, unit: value } : item)));
  const estimates = single && estimatesOf(first.methodId);
  const [fault, setFault] = useState<TextFault>();
  const [unitFault, setUnitFault] = useState<TextFault>();
  // the template whose fields the wall begins with; null: „Ohne Vorlage“
  const [template, setTemplate] = useState<TemplatePick>(null);
  // the fields of „Eigene Felder“ as typed, and what is wrong with them
  const [custom, setCustom] = useState<CustomFieldDraft[]>([]);
  const [customFault, setCustomFault] = useState<Record<string, CustomFieldFault>>({});
  const templated = takesTemplate(first.methodId);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Exclude<Made, { ok: true }> | null>(null);
  const [asking, setAsking] = useState(false);
  // the wall's note categories: none unless some are added
  const [categories, setCategories] = useState<CategoryDraft[]>([]);
  const [categoryFault, setCategoryFault] = useState<Record<string, CategoryFault>>({});
  const done = useRef(false);

  const dirty = question.trim() !== "";
  // every way out of the form with a question typed (a link, „Abbrechen“, Back, Forward) is held back and asks.
  // `asking` is set at once; the router's own state follows a moment later, and the question shows when both agree
  const blocker = useBlocker(() => {
    const unsaved = dirty && !done.current;
    if (unsaved) setAsking(true);
    return unsaved;
  });

  // closing or reloading the page with a question typed: the browser's own question, whose text cannot be changed
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      if (dirty && !done.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const found = checkText(question, QUESTION_MAX);
    setFault(found);
    if (found) {
      document.getElementById(FIELD)?.focus();
      return;
    }
    const unitFound = estimates && tidy(unit) !== "" ? checkText(unit, UNIT_MAX) : undefined;
    setUnitFault(unitFound);
    if (unitFound) {
      document.getElementById(UNIT_FIELD)?.focus();
      return;
    }
    // the prompts and units of an agenda of several methods
    const faults = single
      ? null
      : agendaFaults(items, {
          prompt: (max) => t("common.tooLong", { label: t("agenda.promptLabel"), max }),
          unit: (max) => t("common.tooLong", { label: t("new.unit"), max }),
        });
    setItemFaults(faults ?? {});
    if (faults !== null) {
      const key = Object.keys(faults)[0] ?? "";
      const part = faults[key]?.prompt === undefined ? "unit" : "prompt";
      document.getElementById(`app-agenda-${part}-${key}`)?.focus();
      return;
    }
    // „Eigene Felder“: every title there and each once, every prompt one short line
    const customWrong = templated && template === "eigene" ? draftFaults(custom) : null;
    setCustomFault(customWrong ?? {});
    if (customWrong !== null) {
      const at = custom.findIndex((draft) => customWrong[draft.id] !== undefined);
      const part = customWrong[custom[at]?.id ?? ""]?.title === undefined ? "prompt" : "title";
      document.getElementById(`app-template-custom-${part}-${at + 1}`)?.focus();
      return;
    }
    const wrong = categoryFaults(categories);
    setCategoryFault(wrong ?? {});
    if (wrong !== null) {
      const first = categories.findIndex((draft) => wrong[draft.id] !== undefined);
      document.getElementById(`app-categories-new-word-${first + 1}`)?.focus();
      return;
    }
    setBusy(true);
    setFailure(null);
    const request: AgendaItemRequest[] = items.map((item) => ({
      methodId: item.methodId,
      ...(estimatesOf(item.methodId) && tidy(item.unit) !== "" ? { unit: tidy(item.unit) } : {}),
      // the time of a writing round („Brainwriting 6-3-5“)
      ...(writesOnSheets(item.methodId) ? { minutes: item.minutes } : {}),
      // a method that begins with fixed fields titles them in this language (stage M6, „Annahmen prüfen“)
      ...(CATALOGUE[item.methodId].fields === undefined ? {} : { language: lang }),
      ...(!single && tidy(item.prompt) !== "" ? { prompt: tidy(item.prompt) } : {}),
    }));
    const made = await createWall(
      tidy(question),
      request,
      undefined,
      undefined,
      (templated ? requestOf(template, custom, lang) : null) ?? undefined,
      tidyCategories(categories),
    );
    setBusy(false);
    if (!made.ok) {
      setFailure(made);
      return;
    }
    // this browser made the wall: it knows it from now on and keeps its admin token. At the wall's door it gives
    // its name, and joins as the moderation
    done.current = true;
    const { remember, keepToken } = useWalls.getState();
    remember({ id: made.wall.wallId, question: tidy(question) });
    keepToken(made.wall.wallId, made.wall.adminToken);
    void navigate(`/w/${made.wall.wallId}`);
  };

  const onAnswer = (value: string) => {
    setAsking(false);
    if (blocker.state !== "blocked") return;
    if (value === "discard") blocker.proceed();
    else blocker.reset();
  };

  const label = t("new.question");
  const error =
    fault === "missing"
      ? t("common.missing", { label })
      : fault === "tooLong"
        ? t("common.tooLong", { label, max: QUESTION_MAX })
        : undefined;
  const title = t("new.title");
  // with one method that estimates: the unit of its number, under the choice
  const unitField = (
    <div className="app-agenda__unit">
      <Field
        id={UNIT_FIELD}
        label={t("new.unit")}
        optional={t("common.optional")}
        help={t("new.unitHelp")}
        error={unitFault === "tooLong" ? t("common.tooLong", { label: t("new.unit"), max: UNIT_MAX }) : undefined}
      >
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            value={unit}
            onChange={(e) => setUnit(e.target.value.replace(/[\p{Cc}\u2028\u2029]/gu, ""))}
          />
        )}
      </Field>
    </div>
  );

  // with one method that writes on sheets: the time of a writing round, under the choice („Brainwriting 6-3-5“)
  const minutesField = (
    <div className="app-agenda__unit">
      <RoundMinutes
        id="app-f-minutes"
        label={t("new.minutes")}
        value={first.minutes}
        onChange={(minutes) => setItems((now) => now.map((item, at) => (at === 0 ? { ...item, minutes } : item)))}
      />
    </div>
  );

  return (
    <View name="neu" type="form" title={title} back="/">
      <div className="sb-container">
        <form className="sb-form-grid" id="app-form" aria-label={title} noValidate onSubmit={(e) => void onSubmit(e)}>
          {/* the question is the form: its field takes the whole width, so more of a long one shows */}
          <div className="sb-form-grid__wide">
            <Field id={FIELD} label={label} help={t("new.questionHelp")} error={error}>
              {(control) => (
                <input
                  {...control}
                  type="text"
                  autoComplete="off"
                  required
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="sb-form-grid__wide">
            <AgendaBuilder
              lang={lang}
              id="app-agenda"
              items={items}
              active={active}
              faults={itemFaults}
              onChange={(next, nextActive) => {
                setItems(next);
                setActive(nextActive);
              }}
              afterChoice={estimates ? unitField : writesOnSheets(first.methodId) ? minutesField : undefined}
            />
          </div>
          <div className="sb-form-grid__wide">
            {templated ? (
              <TemplateChoice
                id="app-template"
                lang={lang}
                value={template}
                onChange={setTemplate}
                custom={custom}
                customFaults={customFault}
                onCustomChange={(next) => {
                  setCustom(next);
                  setCustomFault({});
                }}
              />
            ) : (
              <p className="sb-field__help" data-testid="template-own">
                {t("template.ownFields", { method: methodTexts(lang, first.methodId).name })}
              </p>
            )}
            <CategoryEditor
              id="app-categories-new"
              drafts={categories}
              faults={categoryFault}
              help={t("category.newHelp")}
              onChange={(next) => {
                setCategories(next);
                setCategoryFault({});
              }}
            />
          </div>
          <p className="sb-action-hint sb-form-grid__wide">{t("common.toServer")}</p>
          <div className="sb-form-grid__actions">
            {/* the reason of a failure: a line of its own in the actions' row, right before them */}
            <p className="sb-form-grid__message" role="alert">
              {failure && (
                <>
                  <Icon name="error--filled-16" size={16} />
                  {failure.why === "spent"
                    ? t("new.spent", { time: clock(lang, failure.resetsAt) })
                    : t(failure.why === "limited" ? "new.limited" : "new.failed")}
                </>
              )}
            </p>
            <button className="sb-secondary-action" type="button" onClick={() => void navigate("/")}>
              {t("common.cancel")}
            </button>
            <button
              className="sb-primary-action"
              type="submit"
              aria-busy={busy || undefined}
              data-sb-progress={busy ? "indeterminate" : undefined}
              data-sb-waiting={!busy && !dirty ? "" : undefined}
            >
              <span className="sb-primary-action__label">
                {t(busy ? "new.making" : !dirty ? "new.waiting" : failure ? "new.retry" : "new.submit")}
              </span>
              <i className="sb-primary-action__bar" aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
      <Dialog
        id="app-dlg-unsaved"
        open={asking && blocker.state === "blocked"}
        title={t("new.unsavedTitle")}
        text={t("new.unsavedText")}
        onClose={onAnswer}
      >
        <button className="sb-secondary-action" value="cancel">
          {t("common.cancel")}
        </button>
        <button className="sb-danger-action" value="discard">
          {t("common.discard")}
        </button>
      </Dialog>
    </View>
  );
}
