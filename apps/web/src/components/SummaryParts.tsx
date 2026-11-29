// SummaryParts.tsx: the wall's summary as everybody sees it (PLAN.md 7.2, no. 39), once the moderation has taken it
// over from the AI: a section „Zusammenfassung“ with the summary of the whole wall, marked as the AI's taken over by the
// moderation, and a quiet line when the groups have changed since (worked out in this browser from the fingerprint,
// domain/summary.ts). It stands at the top of the list, and on the surface in the column beside it (under it on a
// phone), where it also lists the sentences about each group under the group's title. In the list those stand under
// each group's heading (`GroupSummary`). docs/sebaro-luecken.md, C40.
import { useTranslation } from "react-i18next";
import type { WallSummary } from "@ideabeam/shared";

/** The summary as a view shows it: its texts, the groups' titles as they stand now, and whether it is older than the
 *  wall. */
export type SummaryView = {
  summary: WallSummary;
  /** the title each group has now, by its id; a group that is gone is not in it */
  titles: ReadonlyMap<string, string>;
  stale: boolean;
};

type Props = {
  view: SummaryView;
  /** the sentences about each group too, under its title: where the groups' own headings do not show them */
  withGroups: boolean;
  /** the id of the section's heading (the list and the column each have one) */
  id: string;
};

export function SummarySection({ view, withGroups, id }: Props) {
  const { t } = useTranslation();
  const groups = withGroups ? view.summary.groups.filter((group) => view.titles.has(group.groupId)) : [];
  return (
    <section className="app-summary" aria-labelledby={id} data-testid="summary">
      <h2 className="sb-list-header" id={id} tabIndex={-1}>
        {t("aiSummary.heading")}
      </h2>
      <p className="app-summary__made">{t("aiSummary.made")}</p>
      {view.stale && (
        <p className="app-summary__stale" data-testid="summary-stale">
          {t("aiSummary.stale")}
        </p>
      )}
      <p className="app-summary__overall">{view.summary.overall}</p>
      {groups.length > 0 && (
        <ul className="sb-list app-summary__groups" aria-label={t("aiSummary.groups")}>
          {groups.map((group) => {
            const title = view.titles.get(group.groupId) ?? "";
            return (
              <li key={group.groupId} className="sb-list-row app-summary__row">
                <span className="sb-list-row__main">
                  <span className="sb-list-row__title">{title === "" ? t("group.untitled") : title}</span>
                  <span className="app-summary__text">{group.text}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The summary's sentences about one group, under its heading in the list: marked as the AI's. */
export function GroupSummary({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <p className="app-summary__group" data-testid="group-summary">
      <span className="app-summary__label">{t("aiSummary.groupLabel")}</span> {text}
    </p>
  );
}
