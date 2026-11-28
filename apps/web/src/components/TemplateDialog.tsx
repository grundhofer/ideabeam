// TemplateDialog.tsx: „Vorlage“ under „Mehr“, the moderation's template of the wall (PLAN.md 7.2, no. 36). The same
// choice as on `/neu` (components/TemplateChoice.tsx), set to the template the wall has. „Übernehmen“ sends it
// (`admin.template.set`, store/wall.ts); it shows once the wall has said so, to everybody at once. The text says what
// happens to the fields of the template before, and, while notes are hidden, that empty fields stay. A choice lives in
// this dialog only: closing it without „Übernehmen“ changes nothing.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { TemplateId, TemplateLanguage } from "@ideabeam/shared";
import { Dialog } from "../sebaro/react/Dialog";
import { TemplateChoice } from "./TemplateChoice";

type Props = {
  open: boolean;
  lang: TemplateLanguage;
  /** the wall's template as it stands, or null */
  current: TemplateId | null;
  /** while notes are hidden from somebody: empty fields of the template before stay */
  hidden: boolean;
  onSave(template: TemplateId | null): void;
  onClose(): void;
};

export function TemplateDialog({ open, lang, current, hidden, onSave, onClose }: Props) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<TemplateId | null>(current);
  // the choice starts from the wall's template whenever the dialog opens
  const [wasOpen, setWasOpen] = useState(false);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setChoice(current);
  }
  return (
    <Dialog
      id="app-dlg-template"
      open={open}
      title={t("template.dialogTitle")}
      text={hidden ? t("template.dialogTextHidden") : t("template.dialogText")}
      body={
        // the choice only while the dialog is open: its ids would stand twice on the page otherwise
        open && <TemplateChoice id="app-template-wall" lang={lang} value={choice} onChange={setChoice} bare />
      }
      onClose={(value) => {
        // the same template again makes the fields anew where some were deleted; with all of them there it changes nothing
        if (value === "save") onSave(choice);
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
