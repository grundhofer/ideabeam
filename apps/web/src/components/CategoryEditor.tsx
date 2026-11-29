// CategoryEditor.tsx: the note categories of a wall as a form (PLAN.md 7.2, no. 38): up to six rows, each a word and a
// sign from sebaro's set, with the sign shown beside its choice; a row is removed by its key, a new one added at the
// end. Three templates fill the list at once („Idee · Problem · Frage“ and others), in the browser's language. Used on
// `/neu` (the wall's categories from its start) and in „Mehr“ → „Kategorien“ (components/CategoriesDialog.tsx). Every
// key here is a plain button: inside a dialog's form a button without a type would send it.
import { useTranslation } from "react-i18next";
import { CATEGORY_SIGNS, CATEGORY_WORD_MAX, generateHexId, MAX_CATEGORIES, type CategorySign } from "@ideabeam/shared";
import { fromTemplate, nextSign, TEMPLATES, type CategoryDraft, type CategoryFault } from "../lib/categories";
import { Field } from "../sebaro/react/Field";
import { Icon } from "../sebaro/react/Icon";

type Props = {
  /** the ids of the fields begin with it: two editors may stand on one page */
  id: string;
  drafts: CategoryDraft[];
  faults: Record<string, CategoryFault>;
  /** a sentence under the legend */
  help?: string;
  /** in the dialog „Kategorien“: no visible legend, and the list is no option there */
  inDialog?: boolean;
  onChange(next: CategoryDraft[]): void;
};

export function CategoryEditor({ id, drafts, faults, help, inDialog = false, onChange }: Props) {
  const { t } = useTranslation();
  const set = (at: number, change: Partial<CategoryDraft>) =>
    onChange(drafts.map((draft, n) => (n === at ? { ...draft, ...change } : draft)));
  const remove = (at: number) => {
    onChange(drafts.filter((_, n) => n !== at));
    // the focus goes to the row that takes the place, or to the key that adds one
    requestAnimationFrame(() => {
      const next = document.getElementById(`${id}-word-${Math.min(at, drafts.length - 2) + 1}`);
      (next ?? document.getElementById(`${id}-add`))?.focus();
    });
  };
  const add = () => {
    onChange([...drafts, { id: generateHexId(), word: "", sign: nextSign(drafts, CATEGORY_SIGNS) }]);
    requestAnimationFrame(() => document.getElementById(`${id}-word-${drafts.length + 1}`)?.focus());
  };
  const faultOf = (fault: CategoryFault | undefined, n: number, word: string) =>
    fault === "missing"
      ? t("common.missing", { label: t("category.word", { n }) })
      : fault === "tooLong"
        ? t("common.tooLong", { label: t("category.word", { n }), max: CATEGORY_WORD_MAX })
        : fault === "twice"
          ? t("category.twice", { word: word.trim() })
          : undefined;

  return (
    <fieldset className="app-categories" aria-describedby={help === undefined ? undefined : `${id}-help`}>
      {/* in a dialog its title says what the list is, and there the list is what is asked for: the legend is for a
          screen reader alone */}
      {inDialog ? (
        <legend className="sb-visually-hidden">{t("category.legend")}</legend>
      ) : (
        <legend className="sb-field__label">
          {t("category.legend")} <span className="sb-optional">{t("common.optional")}</span>
        </legend>
      )}
      {help !== undefined && (
        <p className="sb-field__help app-categories__help" id={`${id}-help`}>
          {help}
        </p>
      )}
      <div className="app-categories__templates" role="group" aria-label={t("category.presets")}>
        <p className="app-categories__templates-label">{t("category.presets")}</p>
        {TEMPLATES.map((template) => (
          <button
            key={template.key}
            className="sb-text-action"
            type="button"
            onClick={() => onChange(fromTemplate(template, (key) => t(`category.words.${key}`)))}
          >
            {t(`category.preset.${template.key}`)}
          </button>
        ))}
      </div>
      {drafts.length === 0 ? (
        <p className="app-categories__empty app-muted">{t("category.empty")}</p>
      ) : (
        <ol className="app-categories__rows">
          {drafts.map((draft, at) => {
            const n = at + 1;
            return (
              <li key={draft.id} className="app-categories__row">
                <span className="app-categories__sign" aria-hidden="true">
                  <Icon name={draft.sign} />
                </span>
                <Field
                  id={`${id}-word-${n}`}
                  label={t("category.word", { n })}
                  error={faultOf(faults[draft.id], n, draft.word)}
                >
                  {(control) => (
                    <input
                      {...control}
                      type="text"
                      autoComplete="off"
                      maxLength={CATEGORY_WORD_MAX + 10}
                      value={draft.word}
                      // Enter would send the form around the list: in a dialog its first key, „Abbrechen“
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
                      }}
                      onChange={(event) => set(at, { word: event.target.value.replace(/[\p{Cc}\u2028\u2029]/gu, "") })}
                    />
                  )}
                </Field>
                <Field id={`${id}-sign-${n}`} label={t("category.sign", { n })} frame="sb-select">
                  {(control) => (
                    <>
                      <select
                        {...control}
                        value={draft.sign}
                        onChange={(event) => set(at, { sign: event.target.value as CategorySign })}
                      >
                        {CATEGORY_SIGNS.map((sign) => (
                          <option key={sign} value={sign}>
                            {t(`category.signs.${sign}`)}
                          </option>
                        ))}
                      </select>
                      <Icon name="chevron-down" />
                    </>
                  )}
                </Field>
                <button
                  className="sb-icon-button app-categories__remove"
                  type="button"
                  aria-label={t("category.remove", { n })}
                  onClick={() => remove(at)}
                >
                  <Icon name="close" />
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {drafts.length < MAX_CATEGORIES && (
        <button className="sb-text-action" type="button" id={`${id}-add`} onClick={add}>
          <Icon name="plus" />
          {t("category.add")}
        </button>
      )}
    </fieldset>
  );
}
