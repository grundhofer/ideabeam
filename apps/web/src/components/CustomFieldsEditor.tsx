// CustomFieldsEditor.tsx: „Eigene Felder“ (PLAN.md 7.2, no. 40), the fields of a custom template as a form, under the
// choice of the template (components/TemplateChoice.tsx) on `/neu` and in „Mehr“ → „Vorlage“. Two to eight rows, each
// the field's title (required) and its prompt (optional, one line), numbered; every row has its keys „Nach oben“,
// „Nach unten“ and „Entfernen“, buttons all of them: no dragging, and after a key moved a row the focus goes with it
// to the same key in its new place (as components/AgendaBuilder.tsx does). „Feld hinzufügen“ under the rows.
// „Mit einer Vorlage beginnen“ and its key „In die Felder kopieren“ fill the rows with the fields of one of the six
// templates, in the browser's language, to be edited (the verb „übernehmen“ stays the dialog's, which sends). Rows
// with text it replaced come back with „Rückgängig“ beside the line that says so, until the list changes again. A
// fault (a title missing, too long or another field's; a prompt too long) stands at its field. Every key is a plain
// button and Enter in a field sends nothing: inside the dialog's form either would close it.
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  CUSTOM_FIELDS_MAX,
  CUSTOM_FIELDS_MIN,
  CUSTOM_PROMPT_MAX,
  CUSTOM_TITLE_MAX,
  TEMPLATE_IDS,
  templateTexts,
  type CustomFieldFault,
  type TemplateId,
  type TemplateLanguage,
} from "@ideabeam/shared";
import { emptyField, fieldsFromTemplate, oneLine, type CustomFieldDraft } from "../lib/custom-fields";
import { Field } from "../sebaro/react/Field";
import { Icon } from "../sebaro/react/Icon";

type Props = {
  /** the ids of the fields begin with it: `/neu` and the dialog may stand on one page */
  id: string;
  lang: TemplateLanguage;
  drafts: CustomFieldDraft[];
  faults: Record<string, CustomFieldFault>;
  onChange(next: CustomFieldDraft[]): void;
};

type Focus = { key: string; part: "up" | "down" | "title" } | { key: null; part: "add" } | null;

/** Enter in a field sends nothing: around the list stands a form, in the dialog with „Abbrechen“ first. */
const holdEnter = (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
};

export function CustomFieldsEditor({ id, lang, drafts, faults, onChange }: Props) {
  const { t } = useTranslation();
  const [from, setFrom] = useState<TemplateId | "">("");
  const [said, setSaid] = useState("");
  // the rows a copy replaced while they had text, and the list the copy made: „Rückgängig“ stands while it is shown
  const [undo, setUndo] = useState<{ before: CustomFieldDraft[]; after: CustomFieldDraft[] } | null>(null);
  const keys = useRef(new Map<string, HTMLElement>());
  const focus = useRef<Focus>(null);
  // the focus follows what a key moved, once the list shows where it went
  useLayoutEffect(() => {
    const next = focus.current;
    if (next === null) return;
    focus.current = null;
    if (next.part === "add") document.getElementById(`${id}-add`)?.focus();
    else keys.current.get(`${next.part}:${next.key}`)?.focus();
  });
  const ref = (key: string) => (element: HTMLElement | null) => {
    if (element === null) keys.current.delete(key);
    else keys.current.set(key, element);
  };
  const full = drafts.length >= CUSTOM_FIELDS_MAX;
  const fewest = drafts.length <= CUSTOM_FIELDS_MIN;

  const set = (at: number, change: Partial<CustomFieldDraft>) =>
    onChange(drafts.map((draft, n) => (n === at ? { ...draft, ...change } : draft)));
  const move = (from: number, to: number, part: "up" | "down") => {
    const next = [...drafts];
    const [draft] = next.splice(from, 1);
    if (draft === undefined) return;
    next.splice(to, 0, draft);
    focus.current = { key: draft.id, part };
    onChange(next);
    setSaid(t("customTemplate.saidMoved", { n: to + 1, of: next.length }));
  };
  const remove = (at: number) => {
    const next = drafts.filter((_, n) => n !== at);
    const target = next[Math.min(at, next.length - 1)];
    focus.current = target === undefined ? { key: null, part: "add" } : { key: target.id, part: "title" };
    onChange(next);
    setSaid(t("customTemplate.saidRemoved", { n: at + 1 }));
  };
  const add = () => {
    if (full) return;
    const draft = emptyField();
    focus.current = { key: draft.id, part: "title" };
    onChange([...drafts, draft]);
  };
  const take = () => {
    if (from === "") return;
    const next = fieldsFromTemplate(lang, from);
    const first = next[0];
    if (first !== undefined) focus.current = { key: first.id, part: "title" };
    const typed = drafts.some((draft) => draft.title.trim() !== "" || draft.prompt.trim() !== "");
    setUndo(typed ? { before: drafts, after: next } : null);
    onChange(next);
    setSaid(t("customTemplate.saidFrom", { name: templateTexts(lang, from).name }));
  };
  // shown only while the list is still the one the copy made: any edit after it ends the offer
  const undoable = undo !== null && undo.after === drafts;
  const restore = () => {
    if (undo === null) return;
    const first = undo.before[0];
    if (first !== undefined) focus.current = { key: first.id, part: "title" };
    onChange(undo.before);
    setUndo(null);
    setSaid(t("customTemplate.saidRestored"));
  };

  const titleFault = (fault: CustomFieldFault | undefined, n: number, title: string) => {
    const label = t("customTemplate.title", { n });
    return fault?.title === "missing"
      ? t("common.missing", { label })
      : fault?.title === "tooLong"
        ? t("common.tooLong", { label, max: CUSTOM_TITLE_MAX })
        : fault?.title === "twice"
          ? t("customTemplate.twice", { title: title.trim() })
          : undefined;
  };

  return (
    <fieldset className="app-custom-fields" id={id} aria-describedby={`${id}-help`}>
      <legend className="sb-field__label">{t("customTemplate.legend")}</legend>
      <p className="sb-field__help app-custom-fields__help" id={`${id}-help`}>
        {t("customTemplate.help", { min: CUSTOM_FIELDS_MIN, max: CUSTOM_FIELDS_MAX })}
      </p>
      <div className="app-custom-fields__from">
        <Field id={`${id}-from`} label={t("customTemplate.fromLabel")} frame="sb-select">
          {(control) => (
            <>
              <select {...control} value={from} onChange={(event) => setFrom(event.target.value as TemplateId | "")}>
                <option value="">{t("customTemplate.fromNone")}</option>
                {TEMPLATE_IDS.map((template) => (
                  <option key={template} value={template}>
                    {templateTexts(lang, template).name}
                  </option>
                ))}
              </select>
              <Icon name="chevron-down" />
            </>
          )}
        </Field>
        <button className="sb-text-action" type="button" aria-disabled={from === "" || undefined} onClick={take}>
          {t("customTemplate.fromApply")}
        </button>
      </div>
      {undoable && (
        <p className="sb-field__help app-custom-fields__replaced">
          {t("customTemplate.replaced")}
          <button className="sb-text-action" type="button" onClick={restore}>
            {t("common.undo")}
          </button>
        </p>
      )}
      <ol className="app-custom-fields__rows">
        {drafts.map((draft, at) => {
          const n = at + 1;
          const fault = faults[draft.id];
          const first = at === 0;
          const last = at === drafts.length - 1;
          return (
            <li key={draft.id} className="app-custom-fields__row" data-field={n}>
              <p className="app-custom-fields__number" aria-hidden="true">
                <span className="sb-num">{n}.</span>
              </p>
              <div className="app-custom-fields__inputs">
                <Field
                  id={`${id}-title-${n}`}
                  label={t("customTemplate.title", { n })}
                  error={titleFault(fault, n, draft.title)}
                >
                  {(control) => (
                    <input
                      {...control}
                      ref={ref(`title:${draft.id}`)}
                      type="text"
                      autoComplete="off"
                      maxLength={CUSTOM_TITLE_MAX + 10}
                      value={draft.title}
                      onKeyDown={holdEnter}
                      onChange={(event) => set(at, { title: oneLine(event.target.value) })}
                    />
                  )}
                </Field>
                <Field
                  id={`${id}-prompt-${n}`}
                  label={t("customTemplate.prompt", { n })}
                  optional={t("common.optional")}
                  error={
                    fault?.prompt === "tooLong"
                      ? t("common.tooLong", { label: t("customTemplate.prompt", { n }), max: CUSTOM_PROMPT_MAX })
                      : undefined
                  }
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      autoComplete="off"
                      maxLength={CUSTOM_PROMPT_MAX + 20}
                      value={draft.prompt}
                      onKeyDown={holdEnter}
                      onChange={(event) => set(at, { prompt: oneLine(event.target.value) })}
                    />
                  )}
                </Field>
              </div>
              {/* a key that cannot act stays where it is and in the tab order: aria-disabled */}
              <div className="app-custom-fields__keys" role="group" aria-label={t("customTemplate.keys", { n })}>
                <button
                  ref={ref(`up:${draft.id}`)}
                  className="sb-icon-button"
                  type="button"
                  aria-label={t("customTemplate.up", { n })}
                  aria-disabled={first || undefined}
                  onClick={() => !first && move(at, at - 1, "up")}
                >
                  <Icon name="arrow-up" />
                </button>
                <button
                  ref={ref(`down:${draft.id}`)}
                  className="sb-icon-button"
                  type="button"
                  aria-label={t("customTemplate.down", { n })}
                  aria-disabled={last || undefined}
                  onClick={() => !last && move(at, at + 1, "down")}
                >
                  <Icon name="arrow-down" />
                </button>
                <button
                  className="sb-icon-button"
                  type="button"
                  aria-label={t("customTemplate.remove", { n })}
                  aria-disabled={fewest || undefined}
                  onClick={() => !fewest && remove(at)}
                >
                  <Icon name="close" />
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      {full ? (
        <p className="sb-field__help app-custom-fields__help">{t("customTemplate.full", { max: CUSTOM_FIELDS_MAX })}</p>
      ) : (
        <button className="sb-text-action app-custom-fields__add" type="button" id={`${id}-add`} onClick={add}>
          <Icon name="plus" />
          {t("customTemplate.add")}
        </button>
      )}
      <p className="sb-visually-hidden" role="status">
        {said}
      </p>
    </fieldset>
  );
}
