// CategoryParts.tsx: the note categories where a note is shown, written and filtered (PLAN.md 7.2, no. 38). A
// category is always its sign and its word together, never a colour (sebaro, core rules 4 and 20): the sign is
// decoration, the word is what a screen reader reads, after „Kategorie:“.
//  - `CategoryMark`: on a note, on the surface and in the list.
//  - `CategoryPick`: the choice when a note is written or changed, a native select with its label above it, so the
//    keyboard reaches it by Tab and chooses with the arrow keys.
//  - `CategoryFilter`: filter chips (sebaro „Chips“, one chosen) with how many notes each category has: „Alle“, then
//    every category with its sign. The counts are of the notes this browser holds.
import type { KeyboardEvent, FocusEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Category } from "@ideabeam/shared";
import { Field } from "../sebaro/react/Field";
import { Icon } from "../sebaro/react/Icon";

/** A note's category: its sign and its word. */
export function CategoryMark({ category, className }: { category: Category; className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={className === undefined ? "app-category" : `app-category ${className}`}
      data-category={category.id}
    >
      <Icon name={category.sign} size={16} />
      <span className="sb-visually-hidden">{t("category.prefix")} </span>
      <span className="app-category__word">{category.word}</span>
    </span>
  );
}

type PickProps = {
  id: string;
  categories: readonly Category[];
  /** the category chosen, or null: none */
  value: string | null;
  onChange(value: string | null): void;
  onKeyDown?(event: KeyboardEvent<HTMLSelectElement>): void;
  onBlur?(event: FocusEvent<HTMLSelectElement>): void;
};

/** The choice of a note's category: „Ohne Kategorie“, then the wall's categories. */
export function CategoryPick({ id, categories, value, onChange, onKeyDown, onBlur }: PickProps) {
  const { t } = useTranslation();
  const chosen = categories.find((category) => category.id === value);
  return (
    <div className="app-category-pick">
      <Field id={id} label={t("category.label")} frame="sb-select">
        {(control) => (
          <>
            <select
              {...control}
              value={chosen?.id ?? ""}
              onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
              onKeyDown={onKeyDown}
              onBlur={onBlur}
            >
              <option value="">{t("category.none")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.word}
                </option>
              ))}
            </select>
            <Icon name="chevron-down" />
          </>
        )}
      </Field>
      {/* the sign of the category chosen, beside the choice: a select's options show no icon */}
      {chosen !== undefined && (
        <span className="app-category-pick__sign" aria-hidden="true">
          <Icon name={chosen.sign} />
        </span>
      )}
    </div>
  );
}

type FilterProps = {
  categories: readonly Category[];
  /** how many of the notes this browser holds carry each category, by id, and all of them (`total`) */
  counts: ReadonlyMap<string | null, number>;
  total: number;
  /** the category shown alone, or null: every note */
  value: string | null;
  onChange(value: string | null): void;
};

/** „Nur zeigen“: every note, or the notes of one category, each chip with its count. */
export function CategoryFilter({ categories, counts, total, value, onChange }: FilterProps) {
  const { t } = useTranslation();
  return (
    <div className="sb-chips app-category-filter" role="group" aria-label={t("category.filter")}>
      <button
        className="sb-chip"
        type="button"
        aria-pressed={value === null}
        aria-label={t("category.countAll", { count: total })}
        onClick={() => onChange(null)}
      >
        <Icon name="check--16" size={16} />
        {t("category.all")} <span className="sb-num app-category-filter__count">{total}</span>
      </button>
      {categories.map((category) => {
        const count = counts.get(category.id) ?? 0;
        return (
          <button
            key={category.id}
            className="sb-chip"
            type="button"
            aria-pressed={value === category.id}
            aria-label={t("category.count", { word: category.word, count })}
            data-category={category.id}
            onClick={() => onChange(category.id)}
          >
            <Icon name="check--16" size={16} />
            <span className="app-category-filter__sign" aria-hidden="true">
              <Icon name={category.sign} size={16} />
            </span>
            {category.word} <span className="sb-num app-category-filter__count">{count}</span>
          </button>
        );
      })}
    </div>
  );
}
