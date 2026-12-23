import { expect, test } from "vitest";
import { readSetting, writeSetting } from "./appearance";

test("a setting stands on <html> and in the storage, where theme-init.js reads it", () => {
  writeSetting("light", "off");
  expect(document.documentElement.getAttribute("data-sb-light")).toBe("off");
  expect(localStorage.getItem("sb-light")).toBe("off");
  expect(readSetting("light")).toBe("off");
  writeSetting("light", null);
  expect(document.documentElement.hasAttribute("data-sb-light")).toBe(false);
  expect(localStorage.getItem("sb-light")).toBeNull();
});

test("„Hauptknopf links“ is stored under the word theme-init.js reads", () => {
  writeSetting("hand", "left", "true");
  expect(document.documentElement.getAttribute("data-sb-hand")).toBe("left");
  expect(localStorage.getItem("sb-left-hand")).toBe("true");
  writeSetting("hand", null);
  expect(document.documentElement.hasAttribute("data-sb-hand")).toBe(false);
  expect(localStorage.getItem("sb-left-hand")).toBeNull();
});
