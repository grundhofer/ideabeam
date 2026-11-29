// SummaryDialog.tsx: „Zusammenfassen“, the moderation's dialog (PLAN.md 7.2, no. 39, store/summary.ts). It opens with
// the run and follows it: from „Mehr“ it first says where the wall's texts go and asks („Zusammenfassen“); while the AI
// works, a sentence of what happens and the seconds so far, and „Abbrechen“; then the AI's texts as a preview, only
// in this browser: the whole wall's and each group's in a field of its own, each editable within its limit, with
// „Verwerfen“ and „Übernehmen“ and the line where it goes; or why there is none, with „Schließen“. A dialog with
// several fields: docs/sebaro-luecken.md, A26.
//
// A failure follows the waiting in the same open dialog, which the sebaro Dialog does not focus again: „Schließen“
// takes the focus, described by the dialog's sentence, so a screen reader reads why there is no summary. The wall's
// live region would not do: everything beside an open modal dialog is inert. Escape or a press beside the preview
// discards it at once only while nobody changed its texts; after a change the dialog asks first (core rule: ask
// before something is lost), and its first action goes back to the texts.
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { KeyProviderId } from "@ideabeam/arrange";
import { SUMMARY_GROUP_MAX, SUMMARY_OVERALL_MAX, WALL_DAILY_RUNS } from "@ideabeam/shared";
import { useLang } from "../i18n";
import { laterDay, clock as timeOfDay } from "../lib/format";
import { summaryKey } from "../lib/rejected";
import { Dialog } from "../sebaro/react/Dialog";
import { Field } from "../sebaro/react/Field";
import type { SummaryDraft, Summarising } from "../store/summary";

type Props = {
  open: boolean;
  summarising: Summarising;
  /** the title each group has now, by its id */
  titles: ReadonlyMap<string, string>;
  /** the moderation's own key, as the wall names it: its provider and what that does with the texts; null: Cloudflare */
  keyOf: { name: string; facts: string } | null;
  /** how the wall names a provider by its id (a provider of the list, or the address typed) */
  providerName(id: KeyProviderId): string;
  /** how many groups with notes stay out: made by hand or renamed, their notes never go to the AI (privacy 3.4) */
  leftOut: number;
  onStart(): void;
  onEdit(draft: SummaryDraft): void;
  /** „Übernehmen“; false: the whole wall's text is empty */
  onTake(): boolean;
  onClose(): void;
};

const ID = "app-dlg-summary";

/** The seconds since the run began, counted while it runs. */
function useSeconds(since: number | null): number {
  const [counted, setCounted] = useState<{ since: number | null; seconds: number }>({ since: null, seconds: 0 });
  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(() => setCounted({ since, seconds: Math.floor((Date.now() - since) / 1000) }), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return counted.since === since ? counted.seconds : 0;
}

export function SummaryDialog({
  open,
  summarising,
  titles,
  keyOf,
  providerName,
  leftOut,
  onStart,
  onEdit,
  onTake,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const lang = useLang();
  const [empty, setEmpty] = useState(false);
  // a refused „Übernehmen“ draws the dialog again, which opens it again (the press closed it)
  const [, setRefusals] = useState(0);
  const seconds = useSeconds(summarising.is === "running" ? summarising.since : null);
  // a new preview begins without the error of the last one; its first field takes the focus
  const previewing = summarising.is === "preview";
  const [wasPreviewing, setWasPreviewing] = useState(previewing);
  // whether the moderation changed a text of this preview, and whether the dialog asks before it is discarded
  const [edited, setEdited] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (wasPreviewing !== previewing) {
    setWasPreviewing(previewing);
    setEmpty(false);
    setEdited(false);
    setConfirming(false);
  }
  useEffect(() => {
    if (previewing) requestAnimationFrame(() => document.getElementById(`${ID}-overall`)?.focus());
  }, [previewing]);
  // a failure: „Schließen“ takes the focus (after the Dialog's own focus, which it gives only when it opens)
  const failed = summarising.is === "failed";
  useEffect(() => {
    if (failed) requestAnimationFrame(() => document.getElementById(`${ID}-close`)?.focus());
  }, [failed]);

  const where =
    keyOf === null ? (
      <Trans i18nKey="aiSummary.where" components={{ privacy: <Link to="/datenschutz#zusammenfassen" /> }} />
    ) : (
      <Trans
        i18nKey="aiSummary.whereKey"
        values={{ provider: keyOf.name, facts: keyOf.facts }}
        components={{ privacy: <Link to="/datenschutz#zusammenfassen" /> }}
      />
    );

  if (summarising.is === "asking" || summarising.is === "idle") {
    return (
      <Dialog
        id={ID}
        open={open}
        title={t("aiSummary.title")}
        text={t("aiSummary.askText")}
        body={
          open && (
            <>
              {leftOut > 0 && <p className="sb-action-hint">{t("aiSummary.leftOut", { count: leftOut })}</p>}
              <p className="sb-action-hint">{where}</p>
            </>
          )
        }
        onClose={(value) => (value === "start" ? onStart() : onClose())}
      >
        <button className="sb-secondary-action" value="cancel" data-sb-dialog-cancel>
          {t("common.cancel")}
        </button>
        <button className="sb-secondary-action" value="start">
          {t("aiSummary.start")}
        </button>
      </Dialog>
    );
  }

  if (summarising.is === "running") {
    const provider = summarising.provider === null ? null : providerName(summarising.provider);
    const counts = {
      groups: t("aiSummary.groupCount", { count: summarising.groups }),
      notes: t("wall.noteCount", { count: summarising.notes }),
    };
    return (
      <Dialog
        id={ID}
        open={open}
        title={t("aiSummary.title")}
        text={provider === null ? t("aiSummary.running", counts) : t("aiSummary.runningKey", { ...counts, provider })}
        body={
          <>
            <p className="sb-num" aria-live="off">
              {t("arrange.elapsed", { count: seconds })}
            </p>
            <p className="sb-action-hint">
              {provider === null
                ? t("aiSummary.cancelHint", { runs: WALL_DAILY_RUNS })
                : t("arrange.cancelHintKey", { provider })}
            </p>
          </>
        }
        onClose={onClose}
      >
        <button className="sb-secondary-action" value="cancel">
          {t("common.cancel")}
        </button>
      </Dialog>
    );
  }

  if (summarising.is === "failed") {
    const { failure } = summarising;
    const key = summaryKey(failure);
    const when =
      "resetsAt" in failure && failure.resetsAt !== undefined
        ? t(laterDay(failure.resetsAt, failure.at ?? failure.resetsAt) ? "reject.whenTomorrow" : "reject.whenToday", {
            time: timeOfDay(lang, failure.resetsAt),
          })
        : "";
    return (
      <Dialog
        id={ID}
        open={open}
        title={t("aiSummary.title")}
        text={t(`reject.${key}`, {
          when,
          runs: WALL_DAILY_RUNS,
          provider: "provider" in failure ? providerName(failure.provider) : undefined,
        })}
        onClose={onClose}
      >
        {/* a button of its own, not the one „Abbrechen“ was: its sentence is read when it takes the focus */}
        <button
          key="close"
          id={`${ID}-close`}
          className="sb-secondary-action"
          value="close"
          aria-describedby={`${ID}-text`}
        >
          {t("common.close")}
        </button>
      </Dialog>
    );
  }

  if (confirming) {
    return (
      <Dialog
        id={ID}
        open={open}
        title={t("aiSummary.discardTitle")}
        text={t("aiSummary.discardText")}
        onClose={(value) => {
          if (value === "discard") return onClose();
          // „Weiter bearbeiten“, Escape, a press beside it: back to the texts, as they were
          setConfirming(false);
          requestAnimationFrame(() => document.getElementById(`${ID}-overall`)?.focus());
        }}
      >
        <button className="sb-secondary-action" value="back" data-sb-dialog-cancel>
          {t("aiSummary.keepEditing")}
        </button>
        <button className="sb-secondary-action" value="discard">
          {t("common.discard")}
        </button>
      </Dialog>
    );
  }

  const { draft } = summarising;
  // „1.000“, „1,000“: a number as the language writes it
  const number = (value: number) => new Intl.NumberFormat(lang).format(value);
  const titleOf = (groupId: string) => {
    const title = titles.get(groupId);
    return title === undefined ? null : title === "" ? t("group.untitled") : title;
  };
  return (
    <Dialog
      id={ID}
      open={open}
      title={t("aiSummary.previewTitle")}
      text={t("aiSummary.previewText")}
      body={
        <div className="app-summary-edit">
          <Field
            id={`${ID}-overall`}
            label={t("aiSummary.overallLabel")}
            help={t("aiSummary.limit", { max: number(SUMMARY_OVERALL_MAX) })}
            {...(empty ? { error: t("aiSummary.overallEmpty") } : {})}
          >
            {(control) => (
              <textarea
                {...control}
                rows={4}
                maxLength={SUMMARY_OVERALL_MAX}
                value={draft.overall}
                onChange={(event) => {
                  setEmpty(false);
                  setEdited(true);
                  onEdit({ ...draft, overall: event.target.value });
                }}
              />
            )}
          </Field>
          {draft.groups.map((group, at) => {
            const title = titleOf(group.groupId);
            // a group deleted while the preview stood: its sentences go nowhere
            if (title === null) return null;
            return (
              <Field
                key={group.groupId}
                id={`${ID}-group-${at + 1}`}
                label={t("aiSummary.groupField", { title })}
                optional={t("common.optional")}
                help={t("aiSummary.limit", { max: number(SUMMARY_GROUP_MAX) })}
              >
                {(control) => (
                  <textarea
                    {...control}
                    rows={2}
                    maxLength={SUMMARY_GROUP_MAX}
                    value={group.text}
                    onChange={(event) => {
                      setEdited(true);
                      onEdit({
                        ...draft,
                        groups: draft.groups.map((one, index) =>
                          index === at ? { ...one, text: event.target.value } : one,
                        ),
                      });
                    }}
                  />
                )}
              </Field>
            );
          })}
          <p className="sb-action-hint">{t("aiSummary.takeHint")}</p>
        </div>
      }
      onClose={(value) => {
        if (value === "take") {
          if (!onTake()) {
            setEmpty(true);
            setRefusals((n) => n + 1);
            requestAnimationFrame(() => document.getElementById(`${ID}-overall`)?.focus());
          }
          return;
        }
        // Escape or a press beside it after a change: asked first; „Verwerfen“ itself says what it does
        if (value === "" && edited) return setConfirming(true);
        onClose();
      }}
    >
      <button className="sb-secondary-action" value="cancel" data-sb-dialog-cancel>
        {t("common.discard")}
      </button>
      <button className="sb-secondary-action" value="take">
        {t("aiSummary.take")}
      </button>
    </Dialog>
  );
}
