// CategoriesDialog.tsx: „Kategorien“ under „Mehr“, the moderation's note categories of a wall (PLAN.md 7.2, no. 38),
// in every step. The list is edited in a draft (components/CategoryEditor.tsx); „Übernehmen“ sends it whole
// (`admin.categories.set`, store/wall.ts), and it shows once the wall has said so, to everybody at once. A category
// that is renamed or gets another sign stays the same category: its notes keep it. One that is taken away leaves its
// notes without a category: where notes carry it, the dialog asks first and says how many (of the notes this browser
// holds; while the others' notes are hidden it says that theirs lose it too). Closing without „Übernehmen“ changes
// nothing.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_CATEGORIES, sameCategories, type Category } from "@ideabeam/shared";
import { categoryFaults, tidyCategories, type CategoryDraft, type CategoryFault } from "../lib/categories";
import { Dialog } from "../sebaro/react/Dialog";
import { CategoryEditor } from "./CategoryEditor";

type Props = {
  open: boolean;
  categories: readonly Category[];
  /** how many of the notes this browser holds carry each category, by id */
  counts: ReadonlyMap<string | null, number>;
  /** the wall hides notes of the others from this browser: they may carry a category too */
  hidden: boolean;
  onSave(categories: Category[]): void;
  onClose(): void;
};

export function CategoriesDialog({ open, categories, counts, hidden, onSave, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const [drafts, setDrafts] = useState<CategoryDraft[]>([]);
  const [faults, setFaults] = useState<Record<string, CategoryFault>>({});
  // the categories the draft takes away that notes carry: asked about before anything is sent
  const [asking, setAsking] = useState<Category[] | null>(null);
  // a draft is made when the dialog opens, from the categories as they stand then
  const [wasOpen, setWasOpen] = useState(false);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setDrafts(categories.map((category) => ({ ...category })));
      setFaults({});
      setAsking(null);
    }
  }

  const send = () => {
    const next = tidyCategories(drafts);
    if (!sameCategories(categories, next)) onSave(next);
  };

  /** „Übernehmen“: whether the dialog may close. A fault keeps it open and says what is wrong at its field; taking
   *  away what notes carry asks first. */
  const save = (): boolean => {
    const found = categoryFaults(drafts);
    if (found !== null) {
      setFaults(found);
      const first = drafts.findIndex((draft) => found[draft.id] !== undefined);
      requestAnimationFrame(() => document.getElementById(`app-categories-dlg-word-${first + 1}`)?.focus());
      return false;
    }
    const kept = new Set(drafts.map((draft) => draft.id));
    const gone = categories.filter((category) => !kept.has(category.id));
    const carried = gone.filter((category) => (counts.get(category.id) ?? 0) > 0 || hidden);
    if (carried.length > 0) {
      setAsking(carried);
      return false;
    }
    send();
    return true;
  };

  const carriedCount = asking === null ? 0 : asking.reduce((sum, category) => sum + (counts.get(category.id) ?? 0), 0);
  const words =
    asking === null
      ? ""
      : new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(
          asking.map((category) => `„${category.word}“`),
        );

  if (asking !== null) {
    return (
      <Dialog
        id="app-dlg-categories"
        open={open}
        title={t("category.removeTitle")}
        text={[
          ...(carriedCount > 0 ? [t("category.removeText", { count: carriedCount, words })] : []),
          ...(hidden ? [t("category.removeHidden")] : []),
        ].join(" ")}
        onClose={(value) => {
          if (value === "confirm") {
            send();
            onClose();
            return;
          }
          // back to the list, as it was edited
          setAsking(null);
        }}
      >
        <button className="sb-secondary-action" value="cancel" data-sb-dialog-cancel>
          {t("common.cancel")}
        </button>
        <button className="sb-danger-action sb-danger-action--outlined" value="confirm">
          {t("category.removeConfirm")}
        </button>
      </Dialog>
    );
  }

  return (
    <Dialog
      id="app-dlg-categories"
      open={open}
      title={t("category.title")}
      text={t("category.text", { max: MAX_CATEGORIES })}
      body={
        open && (
          <CategoryEditor
            id="app-categories-dlg"
            inDialog
            drafts={drafts}
            faults={faults}
            onChange={(next) => {
              setDrafts(next);
              setFaults({});
            }}
          />
        )
      }
      onClose={(value) => {
        if (value === "save" && !save()) return;
        onClose();
      }}
    >
      <button className="sb-secondary-action" value="cancel" data-sb-dialog-cancel>
        {t("common.cancel")}
      </button>
      <button className="sb-secondary-action" value="save">
        {t("category.save")}
      </button>
    </Dialog>
  );
}
