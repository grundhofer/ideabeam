import { act, fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { version } from "../../package.json";
import { name } from "../../sebaro.product.json";
import i18n from "../i18n";
import { renderApp } from "../test-app";

test("„Über“ shows the tile, the name, the version and the sender, in German and in English", async () => {
  renderApp("/einstellungen");
  expect(await screen.findByRole("heading", { level: 3, name })).toBeTruthy();
  expect(document.querySelector(".sb-about-head > .sb-sign-tile.sb-sign-tile--64 > svg")).toBeTruthy();
  expect(document.querySelector(".sb-about-head__meta")?.textContent).toBe(`Version ${version}`);
  expect(screen.getByText("Ein Werkzeug von").closest(".sb-sender")).toBeTruthy();
  expect(document.querySelector('.sb-sender > .sb-keymark[role="img"]')?.getAttribute("aria-label")).toBe("sebaro");
  await act(() => i18n.changeLanguage("en"));
  expect(screen.getByRole("heading", { level: 2, name: "About" })).toBeTruthy();
  expect(screen.getByText("A tool by")).toBeTruthy();
});

test("„Lizenzen“ lists what the dependencies and the copy bring, each with its licence", async () => {
  renderApp("/einstellungen");
  fireEvent.click(await screen.findByRole("link", { name: "Lizenzen" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Lizenzen" })).toBeTruthy();
  const rows = [...document.querySelectorAll(".sb-list-row")].map((row) => row.textContent);
  expect(rows).toContainEqual(expect.stringMatching(/^react\d+\.\d+\.\d+ · MIT$/));
  expect(rows).toContain("sebaro Sans, sebaro MonoOFL-1.1");
});

test("the light on the main button and its side are switches, kept on this device", async () => {
  renderApp("/einstellungen");
  const root = document.documentElement;
  const light = await screen.findByRole("switch", { name: "Licht am Hauptknopf" });
  const left = screen.getByRole("switch", { name: "Hauptknopf links" });
  const on = () => [light, left].map((one) => one.getAttribute("aria-checked"));
  expect(on()).toEqual(["true", "false"]);
  fireEvent.click(light);
  fireEvent.click(left);
  expect(on()).toEqual(["false", "true"]);
  expect([root.getAttribute("data-sb-light"), root.getAttribute("data-sb-hand")]).toEqual(["off", "left"]);
  expect([localStorage.getItem("sb-light"), localStorage.getItem("sb-left-hand")]).toEqual(["off", "true"]);
  // back again: nothing of it stays stored
  fireEvent.click(light);
  fireEvent.click(left);
  expect([root.hasAttribute("data-sb-light"), root.hasAttribute("data-sb-hand")]).toEqual([false, false]);
  expect([localStorage.getItem("sb-light"), localStorage.getItem("sb-left-hand")]).toEqual([null, null]);
});
