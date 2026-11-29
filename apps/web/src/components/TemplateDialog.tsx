// TemplateDialog.tsx: „Vorlage“ under „Mehr“, the moderation's template of the wall (PLAN.md 7.2, no. 36). The same
// choice as on `/neu` (components/TemplateChoice.tsx), set to the template the wall has. „Übernehmen“ sends it
// (`admin.template.set`, store/wall.ts); it shows once the wall has said so, to everybody at once. The text says what
// happens to the fields of the template before, and, while notes are hidden, that empty fields stay. A choice lives in
// this dialog only: closing it without „Übernehmen“ changes nothing. „Eigene Felder“ (PLAN.md 7.2, no. 40) opens with
// the wall's own fields when it has them; a fault keeps the dialog open and stands at its field.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CustomFieldFault, TemplateLanguage, TemplateRequest, WallTemplate } from "@ideabeam/shared";
import { draftFaults, pickOf, requestOf, type CustomFieldDraft, type TemplatePick } from "../lib/custom-fields";
import { Dialog } from "../sebaro/react/Dialog";
import { TemplateChoice } from "./TemplateChoice";

type Props = {
  open: boolean;
  lang: TemplateLanguage;
  /** the wall's template as it stands, or null */
  current: WallTemplate | null;
  /** while notes are hidden from somebody: empty fields of the template before stay */
  hidden: boolean;
  onSave(template: TemplateRequest | null): void;
  onClose(): void;
};

export function TemplateDialog({ open, lang, current, hidden, onSave, onClose }: Props) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<TemplatePick>(null);
  // „Eigene Felder“ as typed in this dialog, and what is wrong with them after „Übernehmen“
  const [custom, setCustom] = useState<CustomFieldDraft[]>([]);
  const [faults, setFaults] = useState<Record<string, CustomFieldFault>>({});
  // the choice starts from the wall's template whenever the dialog opens; a custom template with its fields
  const [wasOpen, setWasOpen] = useState(false);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      const start = pickOf(current);
      setChoice(start.pick);
      setCustom(start.fields);
      setFaults({});
    }
  }

  /** „Übernehmen“: whether the dialog may close. A fault of „Eigene Felder“ keeps it open and stands at its field. */
  const save = (): boolean => {
    if (choice === "eigene") {
      const found = draftFaults(custom);
      if (found !== null) {
        setFaults(found);
        const first = custom.findIndex((draft) => found[draft.id] !== undefined);
        const part = found[custom[first]?.id ?? ""]?.title === undefined ? "prompt" : "title";
        requestAnimationFrame(() => document.getElementById(`app-template-wall-custom-${part}-${first + 1}`)?.focus());
        return false;
      }
    }
    // the same template again makes only the deleted fields anew; with all of them there it changes nothing
    onSave(requestOf(choice, custom, lang));
    return true;
  };

  return (
    <Dialog
      id="app-dlg-template"
      open={open}
      title={t("template.dialogTitle")}
      text={hidden ? t("template.dialogTextHidden") : t("template.dialogText")}
      body={
        // the choice only while the dialog is open: its ids would stand twice on the page otherwise
        open && (
          <TemplateChoice
            id="app-template-wall"
            lang={lang}
            value={choice}
            onChange={setChoice}
            custom={custom}
            customFaults={faults}
            onCustomChange={(next) => {
              setCustom(next);
              setFaults({});
            }}
            bare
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
        {t("template.apply")}
      </button>
    </Dialog>
  );
}
