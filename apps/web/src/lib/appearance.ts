// appearance.ts: „Hell oder Dunkel“, „Bewegung immer reduzieren“, „Licht am Hauptknopf“ and „Hauptknopf links“. Each is
// an attribute of <html> and a key in localStorage; theme-init.js of the copy reads the keys and sets the attributes
// before the first paint.

export type Theme = "system" | "light" | "dark";

const SETTINGS = {
  theme: { attribute: "theme", key: "sb-theme" },
  motion: { attribute: "sbMotion", key: "sb-motion" },
  light: { attribute: "sbLight", key: "sb-light" },
  hand: { attribute: "sbHand", key: "sb-left-hand" },
} as const;

/** What <html> says now (data-theme, data-sb-motion, data-sb-light, data-sb-hand); undefined: not set. */
export function readSetting(name: keyof typeof SETTINGS): string | undefined {
  return document.documentElement.dataset[SETTINGS[name].attribute];
}

/** Sets a setting and stores it; null takes it away, so the page follows the system or the standard again. `stored`:
 *  what theme-init.js reads, where that is not the attribute's own value. */
export function writeSetting(name: keyof typeof SETTINGS, value: string | null, stored = value): void {
  const { attribute, key } = SETTINGS[name];
  if (value === null) delete document.documentElement.dataset[attribute];
  else document.documentElement.dataset[attribute] = value;
  try {
    if (stored === null) localStorage.removeItem(key);
    else localStorage.setItem(key, stored);
  } catch {
    // storage blocked: the setting holds until the page closes
  }
}
