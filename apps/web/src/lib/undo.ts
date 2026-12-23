// undo.ts: „Zettel gelöscht. Rückgängig“: a note, or a group with nothing in it, goes at once, and the toast brings it
// back. The wall keeps what was deleted for five minutes and gives it back whole (packages/shared, domain/undo.ts);
// this browser keeps no copy. A second deletion while the toast stands joins it, so nothing slips out of reach.
import type { TFunction } from "i18next";
import { useToast, type ToastMessage } from "../store/toast";
import { useWall } from "../store/wall";

type Deleted = { kind: "note" | "group"; id: string };

let last: { message: ToastMessage | null; all: Deleted[] } = { message: null, all: [] };

export function sayDeleted(t: TFunction, deleted: Deleted): void {
  const { message, show } = useToast.getState();
  const all = message !== null && message === last.message ? [...last.all, deleted] : [deleted];
  const groups = all.filter(({ kind }) => kind === "group").length;
  const text =
    groups === 0
      ? t("undo.notes", { count: all.length })
      : groups === all.length
        ? t("undo.groups", { count: all.length })
        : t("undo.mixed", { count: all.length });
  // the last one first: a group is there again before a note that lay in it
  show(text, () => {
    for (const { id } of [...all].reverse()) useWall.getState().undoDelete(id);
  });
  last = { message: useToast.getState().message, all };
}

/** Leaving the wall: what the toast could bring back is out of reach. */
export function forgetDeleted(): void {
  if (last.message !== null && useToast.getState().message === last.message) useToast.getState().hide();
  last = { message: null, all: [] };
}
