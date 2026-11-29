// sheet-send.ts: what a browser sends of the ideas in the three fields of a writing round („Brainwriting 6-3-5“,
// PLAN.md 7.2, no. 37), and when it sends them by itself. „Fertig für diese Runde“ sends them; so does leaving a
// field, and shortly before the round's time is up the browser sends what stands in the fields that the wall has not
// stored yet: on paper what one wrote stays on the sheet when it is passed on, and here it shall too. Each send is
// the whole of the round's ideas (`sheet.write` is absolute) and writes a row only for an idea made, changed or taken
// away, so sending the same again costs nothing. What is changed after the last send and before the round moves on
// (the moderation's „Nächste Runde“ before the time is up) is lost, and the wall's view says so (pages/Wall.tsx).
import { clockLeftMs, clockState, type Clock } from "@ideabeam/shared";

/** How long before the round's time is up the browser sends what stands in the fields. */
export const SHEET_SEND_LEAD_MS = 5000;
/** Within that time, how long after the last keystroke it sends again. */
export const SHEET_SEND_PAUSE_MS = 800;
/** Within that time, how close to the end it no longer waits for a pause. */
export const SHEET_SEND_LAST_MS = 500;

/** The round's ideas as they stand in the fields: trimmed, the empty ones left out, each with the id it has on the
 *  wall (the stored idea of the same place), a new one for a new idea; an id twice (a field emptied above a written
 *  one) gives the later one a new id. */
export function sheetIdeas(
  drafts: readonly string[],
  mine: ReadonlyArray<{ id: string }>,
  mint: () => string,
  max: number,
): Array<{ noteId: string; text: string }> {
  const seen = new Set<string>();
  return drafts.flatMap((draft, at) => {
    const text = draft.trim();
    if (text === "") return [];
    let noteId = mine[at]?.id ?? mint();
    if (seen.has(noteId)) noteId = mint();
    seen.add(noteId);
    return [{ noteId, text: text.slice(0, max) }];
  });
}

/** Whether the fields hold other ideas than the wall stored of this person's round. */
export function sheetUnsent(drafts: readonly string[], mine: readonly string[]): boolean {
  const tidy = drafts.map((draft) => draft.trim()).filter((text) => text !== "");
  return tidy.join("\n") !== mine.join("\n");
}

/** In how many milliseconds the browser sends by itself what the wall has not stored, at the worker's time `now`:
 *  SHEET_SEND_LEAD_MS before the round's time is up; within that time a short pause after the last change, at once
 *  in the very last moment. null: the clock does not run (there is none, it is paused, the time is up). */
export function sheetSendIn(clock: Clock, now: number): number | null {
  if (clockState(clock, now) !== "running") return null;
  const left = clockLeftMs(clock, now) ?? 0;
  if (left > SHEET_SEND_LEAD_MS) return left - SHEET_SEND_LEAD_MS;
  return Math.max(0, Math.min(SHEET_SEND_PAUSE_MS, left - SHEET_SEND_LAST_MS));
}
