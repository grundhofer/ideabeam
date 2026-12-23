// appearance.ts: the chosen theme, motion setting, light and side of the main action. The values live on <html> and in localStorage
// (lib/appearance.ts); the store lets the views follow them.
import { create } from "zustand";
import { readSetting, writeSetting, type Theme } from "../lib/appearance";

type Appearance = {
  theme: Theme;
  reduceMotion: boolean;
  /** „Licht am Hauptknopf“ */
  light: boolean;
  /** „Hauptknopf links“ */
  leftHand: boolean;
  setTheme(theme: Theme): void;
  setReduceMotion(on: boolean): void;
  setLight(on: boolean): void;
  setLeftHand(on: boolean): void;
};

const themeNow = (): Theme => {
  const set = readSetting("theme");
  return set === "light" || set === "dark" ? set : "system";
};

export const useAppearance = create<Appearance>()((set) => ({
  theme: themeNow(),
  reduceMotion: readSetting("motion") === "reduce",
  light: readSetting("light") !== "off",
  leftHand: readSetting("hand") === "left",
  setTheme(theme) {
    writeSetting("theme", theme === "system" ? null : theme);
    set({ theme });
  },
  setReduceMotion(on) {
    writeSetting("motion", on ? "reduce" : null);
    set({ reduceMotion: on });
  },
  setLight(on) {
    writeSetting("light", on ? null : "off");
    set({ light: on });
  },
  setLeftHand(on) {
    writeSetting("hand", on ? "left" : null, on ? "true" : null);
    set({ leftHand: on });
  },
}));

// „Hell oder Dunkel“ in the site's head is the copy's theme-button.js: it sets the attribute and the stored key
// itself and says so with this event. The store follows, so the command palette shows the same choice.
document.addEventListener("sb-theme-change", () => useAppearance.setState({ theme: themeNow() }));
