// WallSteps.tsx: the navigation of a wall, under its head: the steps of the method the wall is in, where everybody
// reads how far it is, and for the moderation the way back to the step before. Going on is the zone's primary action
// („Weiter“), so the steps themselves are no keys. With several methods a line above says which of them this is.
import { useTranslation } from "react-i18next";
import { Icon } from "../sebaro/react/Icon";
import { Steps } from "../sebaro/react/Steps";

type Props = {
  /** the method, where the wall runs several: its place among them and its name */
  item: { n: number; of: number; name: string } | null;
  /** the names of the method's steps; fewer than two are no steps to show */
  words: readonly string[];
  /** the index of the step the wall is in */
  current: number;
  /** the moderation's way back: where it leads (`short`: as the key shows it), and going there. null: nobody goes back
   *  from here */
  back: { name: string; short: string; go(): void } | null;
};

export function WallSteps({ item, words, current, back }: Props) {
  const { t } = useTranslation();
  const stepped = words.length > 1;
  if (item === null && !stepped && back === null) return null;
  return (
    <div className="app-steps">
      <div className="app-steps__line">
        {item !== null && (
          <p className="app-steps__item" data-testid="position">
            {t("wall.step.item", item)}
          </p>
        )}
        {stepped && (
          <div data-testid="steps">
            <Steps
              words={words}
              current={current}
              stepOf={t("wall.step.of", { n: current + 1, of: words.length })}
              doneWord={t("wall.step.done")}
            />
          </div>
        )}
      </div>
      {back !== null && (
        <button
          className="sb-text-action app-tool"
          type="button"
          aria-label={t("wall.step.back", { name: back.name })}
          onClick={back.go}
        >
          <Icon name="arrow-left" />
          <span className="app-tool__word">{t("wall.step.back", { name: back.short })}</span>
        </button>
      )}
    </div>
  );
}
