// Sheet.tsx: a step of writing rounds („Brainwriting 6-3-5“, PLAN.md 7.2, no. 37), in the place of the surface: a calm
// view of the sheet in front of the person. At its top the sheet's number and the round; under it what already
// stands on the sheet, row by row, read-only, without names (the ideas of whoever had it before); then three fields
// for this round's ideas. „Fertig für diese Runde“ is the view's primary action in the action zone (pages/Wall.tsx),
// at the bottom where a thumb reaches it on a phone, and Ctrl or Cmd with Enter in a field does the same; leaving a
// field sends too, and so does the wall shortly before the time is up (lib/sheet-send.ts). Whether the ideas are sent
// stands under the rows as plain text: the wall's live region says it once the wall has stored them. A person who rests this round (the sheet came
// back to them) or has no seat reads that, and nothing to fill in. Nothing of any other sheet is ever here: the wall
// never sends it (packages/shared, domain/sheets.ts).
import type { FormEvent, KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { NOTE_TEXT_MAX, SHEET_IDEAS, type SheetView } from "@ideabeam/shared";
import { Field } from "../sebaro/react/Field";
import { Icon } from "../sebaro/react/Icon";

/** Whether the person has sent their ideas as they stand in the fields now. */
export type SheetSent = "unsent" | "sending" | "sent" | "sentNone";

export function SheetPanel(props: {
  view: SheetView;
  /** what stands in the three fields */
  drafts: readonly string[];
  sent: SheetSent;
  problem: string | null;
  onDismiss(): void;
  onDraft(at: number, text: string): void;
  onSubmit(): void;
  /** a field was left: the wall sends what it has not stored */
  onLeave(): void;
  /** the round's clock runs: what stands in the fields is sent by itself before the time is up */
  autoSends: boolean;
}) {
  const { view, drafts, sent, problem, onDismiss, onDraft, onSubmit, onLeave, autoSends } = props;
  const last = view.round + 1 >= view.rounds;
  const { t } = useTranslation();
  const sheet = view.sheet;
  const round = t("sheet.round", { round: view.round + 1, rounds: view.rounds });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  const shortcut = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) submit(event);
  };
  if (sheet === null) {
    return (
      <section className="app-ballot app-sheet" aria-labelledby="app-h-sheet">
        <h2 className="sb-list-header" id="app-h-sheet">
          {t(view.rest ? "sheet.restTitle" : "sheet.noneTitle")}
        </h2>
        <p className="app-sheet__round sb-num">{round}</p>
        <p className="app-ballot__note">{t(view.rest ? (last ? "sheet.restLast" : "sheet.rest") : "sheet.none")}</p>
      </section>
    );
  }
  const mine = sheet.mine.length;
  return (
    <section className="app-ballot app-sheet" aria-labelledby="app-h-sheet">
      <h2 className="sb-list-header" id="app-h-sheet">
        {t("sheet.heading", { n: sheet.n })}
      </h2>
      <p className="app-sheet__round sb-num">{round}</p>
      <h3 className="app-sheet__subhead" id="app-h-sheet-before">
        {t("sheet.before")}
      </h3>
      {sheet.rows.length === 0 ? (
        <p className="app-ballot__note">{t("sheet.blank")}</p>
      ) : (
        <ol className="app-sheet__rows" aria-labelledby="app-h-sheet-before">
          {sheet.rows.map((row) => (
            <li key={row.row} className="app-sheet__row">
              <p className="app-sheet__rowhead" id={`app-h-sheet-row-${row.row}`}>
                {t("sheet.row", { n: row.row })}
              </p>
              <ul className="sb-list" aria-labelledby={`app-h-sheet-row-${row.row}`}>
                {row.ideas.map((idea, at) => (
                  <li key={at} className="sb-list-row app-sheet__idea">
                    <span className="sb-list-row__title">{idea}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      <h3 className="app-sheet__subhead" id="app-h-sheet-yours">
        {t("sheet.yours")}
      </h3>
      {/* whether this round's ideas are sent: plain text, the wall's live region announces it (one voice) */}
      <p className="app-ballot__left" data-testid="sheet-sent">
        {sent === "sending"
          ? t("sheet.sending")
          : sent === "sent"
            ? t("sheet.sent", { count: mine })
            : sent === "sentNone"
              ? t("sheet.sentNone")
              : t(autoSends ? "sheet.unsentTimed" : "sheet.unsent")}
      </p>
      <div className="app-surface__problem" role="alert">
        {problem !== null && (
          <>
            <Icon name="error--filled-16" size={16} />
            <p>{problem}</p>
            <button className="sb-icon-button" type="button" aria-label={t("surface.dismiss")} onClick={onDismiss}>
              <Icon name="close" />
            </button>
          </>
        )}
      </div>
      <form className="app-estimate__form" aria-labelledby="app-h-sheet-yours" noValidate onSubmit={submit}>
        {Array.from({ length: SHEET_IDEAS }, (_, at) => (
          <Field
            key={at}
            id={`app-f-idea-${at + 1}`}
            label={t("sheet.idea", { n: at + 1 })}
            optional={t("common.optional")}
            help={at === SHEET_IDEAS - 1 ? t("sheet.ideaHint", { max: NOTE_TEXT_MAX }) : undefined}
          >
            {(control) => (
              <textarea
                {...control}
                rows={2}
                maxLength={NOTE_TEXT_MAX}
                value={drafts[at] ?? ""}
                onChange={(event) => onDraft(at, event.target.value)}
                onKeyDown={shortcut}
                onBlur={onLeave}
              />
            )}
          </Field>
        ))}
      </form>
    </section>
  );
}
