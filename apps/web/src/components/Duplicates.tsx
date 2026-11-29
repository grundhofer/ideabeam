// Duplicates.tsx: the preview of „Doppelte Zettel erkennen“ (PLAN.md 7.2, no. 41), for the moderation alone, in the
// place of the surface: a form (`form`, docs/ANSICHTEN.md). Each set the AI found is a group of its own with a
// checkbox („Zusammenlegen“, on for every set at first), the texts of its notes as flat rows (which one stays, which
// ones go), and the text the note that stays gets, in a field: the AI's at first; „Text nehmen“ beside a note takes
// that note's text, „Vorschlag der KI nehmen“ the AI's again. „Zusammenlegen“ and „Verwerfen“ are the action zone's
// (pages/Wall.tsx). The column is the one of the ballot (`app-ballot`, docs/sebaro-luecken.md A21); the parts beside the
// copy are C44.
import { useTranslation } from "react-i18next";
import { earlier, NOTE_TEXT_MAX, type Note } from "@ideabeam/shared";
import { noteText, type Choice } from "../lib/duplicates";
import { Field } from "../sebaro/react/Field";
import { Icon } from "../sebaro/react/Icon";

export function DuplicatesPanel(props: {
  choices: readonly Choice[];
  /** the notes as this browser shows them: a note deleted meanwhile is left out of its set */
  notes: readonly Note[];
  /** the wall is on its way to merge: nothing changes meanwhile */
  busy: boolean;
  problem: string | null;
  onDismiss(): void;
  onToggle(at: number, on: boolean): void;
  onText(at: number, text: string): void;
}) {
  const { choices, notes, busy, problem, onDismiss, onToggle, onText } = props;
  const { t } = useTranslation();
  const byId = new Map(notes.map((note) => [note.id, note]));
  const chosen = choices.filter((choice) => choice.on).length;
  return (
    <section className="app-ballot app-duplicates" aria-labelledby="app-h-duplicates">
      <h2 className="sb-list-header" id="app-h-duplicates">
        {t("duplicates.heading")} <span className="sb-list-header__count">{choices.length}</span>
      </h2>
      <p className="app-ballot__note">{t("duplicates.intro")}</p>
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
      <ol className="app-duplicates__sets">
        {choices.map((choice, at) => {
          const n = at + 1;
          const present = choice.noteIds.flatMap((noteId) => {
            const note = byId.get(noteId);
            return note === undefined ? [] : [note];
          });
          const stays = [...present].sort(earlier)[0]?.id;
          const wrong = choice.on && noteText(choice.text) === null;
          return (
            <li key={choice.noteIds.join(" ")} className="app-duplicates__set">
              <fieldset className="app-duplicates__group" disabled={busy}>
                <legend className="app-duplicates__legend">{t("duplicates.set", { n })}</legend>
                <label className="sb-checkbox">
                  <input
                    type="checkbox"
                    checked={choice.on}
                    onChange={(event) => onToggle(at, event.currentTarget.checked)}
                  />
                  <span>{t("duplicates.choose")}</span>
                </label>
                <p className="app-duplicates__subhead" id={`app-h-dup-${n}`}>
                  {t("duplicates.notes")}
                </p>
                <ul className="sb-list" aria-labelledby={`app-h-dup-${n}`}>
                  {present.map((note) => (
                    <li key={note.id} className="sb-list-row app-duplicates__note">
                      <span className="app-duplicates__text">
                        <span className="sb-list-row__title" id={`app-dup-${n}-${note.id}`}>
                          {note.text}
                        </span>
                        <span className="app-duplicates__fate">
                          {t(note.id === stays ? "duplicates.stays" : "duplicates.goes")}
                        </span>
                      </span>
                      <button
                        className="sb-text-action"
                        type="button"
                        aria-describedby={`app-dup-${n}-${note.id}`}
                        onClick={() => onText(at, note.text)}
                      >
                        {t("duplicates.take")}
                      </button>
                    </li>
                  ))}
                </ul>
                <Field
                  id={`app-f-dup-${n}`}
                  label={t("duplicates.text")}
                  help={t("duplicates.textHelp", { max: NOTE_TEXT_MAX })}
                  error={wrong ? t("duplicates.textError", { max: NOTE_TEXT_MAX }) : undefined}
                >
                  {(control) => (
                    <textarea
                      {...control}
                      rows={2}
                      maxLength={NOTE_TEXT_MAX}
                      value={choice.text}
                      onChange={(event) => onText(at, event.target.value)}
                    />
                  )}
                </Field>
                {choice.text !== choice.proposed && (
                  <button className="sb-text-action" type="button" onClick={() => onText(at, choice.proposed)}>
                    {t("duplicates.takeProposed")}
                  </button>
                )}
              </fieldset>
            </li>
          );
        })}
      </ol>
      {chosen === 0 && <p className="app-ballot__left">{t("duplicates.chosenNone")}</p>}
    </section>
  );
}
