import { afterEach, beforeEach, expect, test, vi } from "vitest";
import i18n from "../i18n";
import { useToast } from "../store/toast";
import { useWall } from "../store/wall";
import { forgetDeleted, sayDeleted } from "./undo";

const text = () => useToast.getState().message?.text;
const asked: string[] = [];

beforeEach(() => {
  asked.length = 0;
  vi.spyOn(useWall.getState(), "undoDelete").mockImplementation((id) => void asked.push(id));
});
afterEach(() => {
  forgetDeleted();
  useToast.getState().hide();
  vi.restoreAllMocks();
});

test("a deleted note says so, and „Rückgängig“ asks the wall for it", () => {
  sayDeleted(i18n.t, { kind: "note", id: "a" });
  expect(text()).toBe("Zettel gelöscht.");
  useToast.getState().message?.undo?.();
  expect(asked).toEqual(["a"]);
});

test("a second deletion joins the toast that stands; the last one comes back first", () => {
  sayDeleted(i18n.t, { kind: "note", id: "a" });
  sayDeleted(i18n.t, { kind: "note", id: "b" });
  expect(text()).toBe("2 Zettel gelöscht.");
  sayDeleted(i18n.t, { kind: "group", id: "g" });
  expect(text()).toBe("3 Einträge gelöscht.");
  useToast.getState().message?.undo?.();
  expect(asked).toEqual(["g", "b", "a"]);
});

test("a toast that has gone, or another one, takes nothing along", () => {
  sayDeleted(i18n.t, { kind: "note", id: "a" });
  useToast.getState().hide();
  sayDeleted(i18n.t, { kind: "group", id: "g" });
  expect(text()).toBe("Gruppe gelöscht.");
  useToast.getState().show("Etwas anderes.");
  sayDeleted(i18n.t, { kind: "note", id: "b" });
  useToast.getState().message?.undo?.();
  expect(asked).toEqual(["b"]);
});

test("leaving the wall takes its toast away, and only its own", () => {
  sayDeleted(i18n.t, { kind: "note", id: "a" });
  forgetDeleted();
  expect(text()).toBeUndefined();
  sayDeleted(i18n.t, { kind: "note", id: "a" });
  useToast.getState().show("Etwas anderes.");
  forgetDeleted();
  expect(text()).toBe("Etwas anderes.");
});
