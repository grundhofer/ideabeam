import { expect, test } from "vitest";
import { NO_CLOCK, type Clock } from "@ideabeam/shared";
import { SHEET_SEND_LEAD_MS, SHEET_SEND_PAUSE_MS, sheetIdeas, sheetSendIn, sheetUnsent } from "./sheet-send";

const NOW = 1_795_300_000_000;
const running = (leftMs: number): Clock => ({ rev: 1, endsAt: NOW + leftMs, leftMs: null });

test("the ideas in the fields: trimmed, empty ones left out, the stored ids kept, an id never twice", () => {
  let n = 0;
  const mint = () => `new${(n += 1)}`;
  expect(sheetIdeas([" a ", "", "c"], [{ id: "x" }, { id: "y" }], mint, 280)).toEqual([
    { noteId: "x", text: "a" },
    { noteId: "new1", text: "c" },
  ]);
  expect(sheetIdeas(["", "", ""], [{ id: "x" }], mint, 280)).toEqual([]);
  expect(sheetIdeas(["abcdef"], [], mint, 3)).toEqual([{ noteId: "new2", text: "abc" }]);
});

test("unsent: the fields hold other ideas than the wall stored", () => {
  expect(sheetUnsent(["", "", ""], [])).toBe(false);
  expect(sheetUnsent(["a ", "", "b"], ["a", "b"])).toBe(false);
  expect(sheetUnsent(["a", "b2", ""], ["a", "b"])).toBe(true);
  expect(sheetUnsent(["", "", ""], ["a"])).toBe(true);
});

test("the browser sends by itself shortly before the round's time is up, never without a running clock", () => {
  expect(sheetSendIn(running(60_000), NOW)).toBe(60_000 - SHEET_SEND_LEAD_MS);
  expect(sheetSendIn(running(SHEET_SEND_LEAD_MS - 1000), NOW)).toBe(SHEET_SEND_PAUSE_MS);
  expect(sheetSendIn(running(600), NOW)).toBe(100);
  expect(sheetSendIn(running(200), NOW)).toBe(0);
  expect(sheetSendIn(running(-1), NOW)).toBeNull();
  expect(sheetSendIn(NO_CLOCK, NOW)).toBeNull();
  expect(sheetSendIn({ rev: 2, endsAt: null, leftMs: 30_000 }, NOW)).toBeNull();
});
