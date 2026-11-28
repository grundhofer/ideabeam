// sebaro-checks.ts: the screen checks every sebaro template runs in Chromium (Playwright).
// Each screen is checked twice, in light at 390 px and in dark at 1440 px; the one screen marked `largeText` a third
// time, at real 200 % text. Each time:
//   - the screen is the one asked for: the page's HTTP status, the text of its one visible h1, its view (a selector it
//     must hold) and exactly the overlays that must be open (dialogs, popovers, toasts; none when the case says null)
//   - the text size really took (200 %: the root is 32 px, set with CDP Page.setFontSizes BEFORE navigation, as a
//     reader sets it in the browser; full-page screenshots lose that setting, so the shots are viewport shots)
//   - the page does not scroll sideways, and neither does a pane of an app frame, which scrolls in its own box
//     (ZUG-09)
//   - no text is cut by a frame with overflow hidden or clip (ZUG-09; the same reading as the guide's
//     tools/check_a11y.mjs and the workshop's OVF4: a deliberate ellipsis with data-sb-truncate is exempt)
//   - no value of a select, no placeholder and no value of a read-only field is cut by its control at the current text
//     size, and no icon or suffix covers the text; a value typed into any editable one-line field may run on sideways
//     inside it (D110, D111 (4): „as in every text field“, the caret shows the place), and a placeholder that does not
//     fit may end in „…“ drawn by the field (text-overflow: ellipsis) while the field has a label of its own (D111 (3));
//     both are counted in annotations, and neither lets a frame around the field cut the text the field shows (its
//     visible text box is followed up its ancestors like a text node, as the workshop's check_demo.mjs does). A
//     textarea's value is no one-line field: cut by the textarea's own overflow hidden or clip, or by a frame around
//     it, it is a fault (a textarea that scrolls holds it). Not seen: date and time fields (the browser draws their
//     parts), a textarea's placeholder and the open list of a select (drawn by the system)
//   - axe-core: 0 violations of WCAG 2.0 / 2.1 / 2.2 A and AA (ZUG-01, ZUG-08)
//   - with `viewCheck`: the copy's check of a view (checks/sb-colour-count.js) passes for every view on the screen:
//     one primary action where one is expected and at most one in an app frame, at most one outlined action per area,
//     no theme button in the head of a web app, no colour without a role, no text on a coloured fill (TEC-03)
//   - no console error, no page error and no Content-Security-Policy violation
// A viewport screenshot of each run lands in test-results/screens/ (uploaded by CI).
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type ConsoleMessage, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export type Screen = {
  /** short name, used in test titles and screenshot names */
  name: string;
  /** path relative to the server root, e.g. "/" or "/#/liste" */
  path: string;
  /** optional steps after loading, e.g. open a dialog; must leave the page in the state to check */
  prepare?: (page: Page) => Promise<void>;
  /** the text of the screen's one visible h1; null: the screen has none (said on purpose, e.g. a window with no
   *  document open) */
  heading: string | RegExp | null;
  /** a selector the screen must hold once, e.g. its view id `[data-sb-view="liste"]` */
  view?: string;
  /** the id of the one overlay that must be open (dialog, popover, toast), several for nested menus, null for none;
   *  a function where it depends on the screen's width and text size (e.g. a popover only on a narrow screen) */
  overlay: Overlay | ((width: number, scale: number) => Overlay);
  /** HTTP status of the page itself, 200 when not given */
  status?: number;
  /** control cuts of this screen that sebaro's own CSS causes (see ControlWaiver) */
  controlWaivers?: ControlWaiver[];
  /** also checked at real 200 % text (light, 1440 px): one screen of the product, the one large text is hardest on */
  largeText?: boolean;
};

/** A control cut that sebaro's own CSS causes and the template cannot change (the export is never edited): the control,
 *  its text, the text size and, if only there, the width where it happens, and why. Reported as an annotation on every
 *  run, never silent; each one is a workshop request named in the pull request of this template. */
export type ControlWaiver = { at: string; text: string; scale: number; width?: number; reason: string };

type Overlay = string | string[] | null;

export type Options = {
  /** screens that only one of the two runs shows: "narrow" (light, 390 px) or "wide" (dark, 1440 px) */
  only?: "narrow" | "wide";
  /** control cuts on every screen that sebaro's own CSS causes (see ControlWaiver) */
  controlWaivers?: ControlWaiver[];
  /** the path of checks/sb-colour-count.js in the sebaro copy: every screen then runs the copy's check of a view */
  viewCheck?: string;
};

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

// Text cut by a frame, ported from tools/check_a11y.mjs (collectCut) of the sebaro guide: each visible text node is
// followed up its ancestors; an ancestor with overflow hidden or clip must hold the text's line boxes in that axis
// (1 px tolerance), each axis on its own; in a scrolling axis only the part the scroll box shows counts further up.
// Not counted: the visually hidden pattern (a cutting box of at most 2 px) and, in the inline axis, a deliberate
// ellipsis (text-overflow: ellipsis with data-sb-truncate on it or above).
export function collectCut() {
  const out: Array<{ text: string; at: string; frame: string; over: number }> = [];
  const seen = new Set<string>();
  const path = (el: Element) => {
    const parts: string[] = [];
    for (let e: Element | null = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      parts.unshift(e.id ? `${e.localName}#${e.id}` : e.localName + (e.classList[0] ? "." + e.classList[0] : ""));
      if (e.id) break;
    }
    return parts.join(" > ");
  };
  const range = document.createRange();
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n: Node | null; (n = tw.nextNode()); ) {
    const textNode = n as Text;
    if (!textNode.data.trim()) continue;
    const el = textNode.parentElement;
    if (!el || el.closest("script, style, template, noscript, select") || !el.checkVisibility({ visibilityProperty: true })) continue;
    range.selectNodeContents(textNode);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    if (!rects.length) continue;
    let xs = rects.map((rc) => [rc.left, rc.right]);
    let ys = rects.map((rc) => [rc.top, rc.bottom]);
    for (let a: Element | null = el; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const sx = /auto|scroll/.test(cs.overflowX), sy = /auto|scroll/.test(cs.overflowY);
      const hx = /hidden|clip/.test(cs.overflowX), hy = /hidden|clip/.test(cs.overflowY);
      if (!hx && !hy && !sx && !sy) continue;
      const b = a.getBoundingClientRect();
      if ((hx || hy) && (b.width <= 2 || b.height <= 2)) break;
      const l = b.left + a.clientLeft, t = b.top + a.clientTop, r = l + a.clientWidth, btm = t + a.clientHeight;
      let over = 0;
      if (hx && !(cs.textOverflow === "ellipsis" && a.closest("[data-sb-truncate]"))) for (const [x0, x1] of xs) over = Math.max(over, x1 - r, l - x0);
      if (hy) for (const [y0, y1] of ys) over = Math.max(over, y1 - btm, t - y0);
      if (over > 1) {
        const text = textNode.data.replace(/\s+/g, " ").trim().slice(0, 40);
        const key = path(el) + "|" + text;
        if (!seen.has(key)) { seen.add(key); out.push({ text, at: path(el), frame: path(a), over: Math.round(over) }); }
        break;
      }
      if (sx || hx) xs = xs.map(([x0, x1]) => [Math.max(x0, l), Math.min(x1, r)]);
      if (sy || hy) ys = ys.map(([y0, y1]) => [Math.max(y0, t), Math.min(y1, btm)]);
    }
  }
  return out;
}

/** How far the page, or a pane of an app frame (it scrolls in its own box), scrolls sideways, in px. */
export function sidewaysScroll() {
  const boxes = [document.documentElement, ...document.querySelectorAll(".sb-app-frame__pane")];
  return Math.max(...boxes.map((box) => box.scrollWidth - box.clientWidth));
}

type ViewCount = {
  view: string; pass: boolean; line: string; primary: number; expected: number; framePrimary: number | null;
  outlinedAreas: Array<{ area: string; outlined: number }>; headerThemeButtons: number;
  viewType: string | null; viewTypeErrors: string[]; unknown: string[]; textOnColour: number; areaErrors: string[];
};

/** The copy's check of a view (`script`: checks/sb-colour-count.js of the sebaro copy) on every [data-sb-view] of the
 *  page, as it is now: after the page has loaded and its transitions have ended. One line for each view that fails,
 *  with what is wrong. The script is evaluated, not added as a tag: the page's Content-Security-Policy allows no
 *  inline script. */
export async function viewFaults(page: Page, script: string) {
  const views = await page.evaluate<ViewCount[]>(`${readFileSync(script, "utf8")}
    [...document.querySelectorAll("[data-sb-view]")].map((view) => ({ view: view.dataset.sbView, ...sbColourCount(view) }))`);
  return views.filter((v) => !v.pass).map((v) => [v.view, [
    v.primary !== v.expected && `${v.primary} primary action fills, ${v.expected} expected`,
    v.framePrimary !== null && v.framePrimary > 1 && `${v.framePrimary} primary actions in the app frame`,
    ...v.outlinedAreas.filter((a) => a.outlined > 1).map((a) => `${a.outlined} outlined actions in the area ${a.area}`),
    // the wall's head has its one „Hell oder Dunkel“: a decided deviation (docs/sebaro-luecken.md A23, NAV-06)
    v.headerThemeButtons > (v.view === "wand" ? 1 : 0) && "a theme button in the head of the web app",
    v.viewTypeErrors.length > 0 && `view type ${v.viewType}: ${v.viewTypeErrors.join(", ")}`,
    v.unknown.length > 0 && `colours without a role: ${v.unknown.join(", ")}`,
    v.textOnColour > 0 && `${v.textOnColour} texts on a coloured fill`,
    v.areaErrors.length > 0 && `product area: ${v.areaErrors.join(", ")}`,
  ].filter(Boolean).join("; ")] as const).filter(([, faults]) => faults !== "").map(([view, faults]) => `${view}: ${faults}`);
}

/** The ids of every open overlay: modal and non-modal dialogs, open popovers, toasts on screen. */
function openOverlays() {
  const ids = new Set<string>();
  const name = (e: Element) => e.id || `${e.localName}.${e.classList[0] ?? ""}`;
  document.querySelectorAll("dialog[open]").forEach((d) => ids.add(name(d)));
  document.querySelectorAll("[popover]").forEach((p) => { if (p.matches(":popover-open")) ids.add(name(p)); });
  document.querySelectorAll<HTMLElement>(".sb-toast").forEach((t) => { if (!t.hidden && t.checkVisibility()) ids.add(name(t)); });
  return [...ids].sort();
}

// The text of a control cut by the control itself: a select's chosen option, a placeholder, a read-only value, each
// measured in the control's own font against its text box (its width without padding), and any icon or suffix of the
// field that lies over that box. Editable values that run on sideways (D110, D111 (4)) and placeholders that end in
// „…“ beside a label of their own (D111 (3)) come back in `allowed`, not as faults. Whatever the field does with its
// own text, its visible text box is then followed up its ancestors as collectCut follows a text node (workshop
// check_demo.mjs 1.10, review r13 finding 2): an allowed scroll or „…“ inside the field never allows a frame to cut
// it. A textarea's value is measured by the textarea's layout (scrollWidth, scrollHeight): its own overflow hidden or
// clip must hold it, and its visible part is followed up its ancestors; D110 and D111 stay with one-line fields.
export function collectControlCuts() {
  const cut: Array<{ at: string; kind: string; text: string; over: number }> = [];
  const allowed: string[] = [];
  // a label of the field's own with text: <label>, aria-labelledby or aria-label (a title or the placeholder is none)
  const labelled = (el: HTMLInputElement) => [...(el.labels ?? [])].some((l) => l.textContent?.trim())
    || (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).some((id) => id && document.getElementById(id)?.textContent?.trim())
    || !!el.getAttribute("aria-label")?.trim();
  const ctx = document.createElement("canvas").getContext("2d")!;
  const TEXTLIKE = new Set(["text", "search", "email", "url", "tel", "number", "password"]);
  const where = (el: Element) => (el.id ? `#${el.id}` : `${el.localName}[name="${el.getAttribute("name") ?? ""}"]`);
  const path = (el: Element) => {
    const parts: string[] = [];
    for (let e: Element | null = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
      parts.unshift(e.id ? `${e.localName}#${e.id}` : e.localName + (e.classList[0] ? "." + e.classList[0] : ""));
      if (e.id) break;
    }
    return parts.join(" > ");
  };
  // the control's visible text box [x0, x1, y0, y1] followed up from its parent, read as collectCut reads a text node:
  // the first frame with overflow hidden or clip that does not hold it in an axis is a fault
  const frameCut = (el: Element, text: string, kind: string, [x0, x1, y0, y1]: number[]) => {
    for (let a: Element | null = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const sx = /auto|scroll/.test(cs.overflowX), sy = /auto|scroll/.test(cs.overflowY);
      const hx = /hidden|clip/.test(cs.overflowX), hy = /hidden|clip/.test(cs.overflowY);
      if (!hx && !hy && !sx && !sy) continue;
      const b = a.getBoundingClientRect();
      if ((hx || hy) && (b.width <= 2 || b.height <= 2)) return;
      const l = b.left + a.clientLeft, t = b.top + a.clientTop, r = l + a.clientWidth, btm = t + a.clientHeight;
      let over = 0;
      if (hx && !(cs.textOverflow === "ellipsis" && a.closest("[data-sb-truncate]"))) over = Math.max(over, x1 - r, l - x0);
      if (hy) over = Math.max(over, y1 - btm, t - y0);
      if (over > 1) { cut.push({ at: where(el), kind: `${kind} cut by the frame ${path(a)}`, text: text.slice(0, 40), over: Math.round(over) }); return; }
      if (sx || hx) [x0, x1] = [Math.max(x0, l), Math.min(x1, r)];
      if (sy || hy) [y0, y1] = [Math.max(y0, t), Math.min(y1, btm)];
    }
  };
  for (const el of document.querySelectorAll<HTMLTextAreaElement>("textarea")) {
    if (!el.value.trim() || !el.checkVisibility({ visibilityProperty: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.width <= 2 || box.height <= 2) continue;
    const cs = getComputedStyle(el);
    const [pl, pr, pt, pb] = [cs.paddingLeft, cs.paddingRight, cs.paddingTop, cs.paddingBottom].map(parseFloat);
    const text = el.value.replace(/\s+/g, " ").trim();
    const overX = el.scrollWidth - el.clientWidth, overY = el.scrollHeight - el.clientHeight;
    const over = Math.max(/hidden|clip/.test(cs.overflowX) ? overX : 0, /hidden|clip/.test(cs.overflowY) ? overY : 0);
    if (over > 1) cut.push({ at: where(el), kind: "textarea value", text: text.slice(0, 40), over: Math.round(over) });
    const l = box.left + el.clientLeft, t = box.top + el.clientTop;
    frameCut(el, text, "textarea value",
      [l + pl, l + Math.min(el.scrollWidth, el.clientWidth) - pr, t + pt, t + Math.min(el.scrollHeight, el.clientHeight) - pb]);
  }
  for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")) {
    const isSelect = el instanceof HTMLSelectElement;
    if (isSelect ? el.multiple || el.size > 1 : !TEXTLIKE.has(el.type)) continue;
    if (!el.checkVisibility({ visibilityProperty: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.width <= 2 || box.height <= 2) continue;
    let text: string, kind: string;
    if (isSelect) [text, kind] = [el.selectedOptions[0]?.text ?? "", "select"];
    else if (el.value) [text, kind] = [el.type === "password" ? "•".repeat(el.value.length) : el.value, "value"];
    else [text, kind] = [el.placeholder, "placeholder"];
    if (!text.trim()) continue;
    const cs = getComputedStyle(el);
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
    const width = ctx.measureText(text).width;
    const start = box.left + el.clientLeft + parseFloat(cs.paddingLeft);
    const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const over = Math.round(width - room);
    // an icon or suffix in the field's frame that covers the part of the text box the text uses
    const used = [start, start + Math.min(width, room)];
    const frame = el.parentElement;
    const covered = frame ? [...frame.children].filter((k) => k !== el && k.checkVisibility()).some((k) => {
      const r = k.getBoundingClientRect();
      return r.width > 0 && r.left < used[1] - 1 && r.right > used[0] + 1 && r.top < box.bottom && r.bottom > box.top;
    }) : false;
    if (covered) cut.push({ at: where(el), kind: `${kind} covered by an icon or suffix`, text: text.slice(0, 40), over: 0 });
    // the field's visible text box against its ancestors, whatever the field does with its own text
    const top = box.top + el.clientTop;
    frameCut(el, text, kind, [used[0], used[1], top, top + el.clientHeight]);
    if (over <= 1) continue;
    const busy = el.getAttribute("aria-busy") === "true" || !!el.closest("form[aria-busy='true']");
    if (kind === "value" && !(el as HTMLInputElement).readOnly && !el.disabled && !busy) {
      allowed.push(`${where(el)} runs on ${over} px inside its field (D110, D111 (4))`);
      continue;
    }
    if (kind === "placeholder" && cs.textOverflow === "ellipsis" && labelled(el as HTMLInputElement)) {
      allowed.push(`${where(el)} placeholder ends in „…“ beside its label (D111 (3))`);
      continue;
    }
    cut.push({ at: where(el), kind, text: text.slice(0, 40), over });
  }
  return { cut, allowed };
}

// the two runs of every screen, and the third of the screen with `largeText`
const NARROW = { scheme: "light", width: 390, scale: 1 } as const;
const WIDE = { scheme: "dark", width: 1440, scale: 1 } as const;
const LARGE_TEXT = { scheme: "light", width: 1440, scale: 2 } as const;

/** Registers the tests of each screen: light at 390 px, dark at 1440 px, and real 200 % text where the screen asks. */
export function checkScreens(screens: Screen[], options: Options = {}) {
  for (const screen of screens) {
    const runs = [
      ...(options.only === "wide" ? [] : [NARROW]),
      ...(options.only === "narrow" ? [] : [WIDE]),
      ...(screen.largeText ? [LARGE_TEXT] : []),
    ];
    for (const { scheme, width, scale } of runs) {
      const label = `${screen.name} ${scheme} ${width}px ${scale * 100}%`;
      test(label, async ({ browser }) => {
        const context = await browser.newContext({
          viewport: { width, height: width < 640 ? 844 : 900 },
          colorScheme: scheme,
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        const problems: string[] = [];
        // a case that asks for an error status (a 404 page) gets Chromium's line for that one response, nothing else
        const ownStatusLine = (m: ConsoleMessage) => (screen.status ?? 200) !== 200 && m.text().startsWith("Failed to load resource")
          && new URL(m.location().url).pathname === new URL(screen.path, "http://x").pathname;
        page.on("console", (m) => { if (m.type() === "error" && !ownStatusLine(m)) problems.push(`console: ${m.text()}`); });
        page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
        await page.addInitScript(() => {
          document.addEventListener("securitypolicyviolation", (e) => {
            // eslint-disable-next-line no-console -- runs in the page: the test reads the page's console
            console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI || "inline"}`);
          });
        });
        if (scale !== 1) {
          const cdp = await context.newCDPSession(page);
          await cdp.send("Page.setFontSizes", { fontSizes: { standard: Math.round(16 * scale), fixed: Math.round(13 * scale) } });
        }
        const response = await page.goto(screen.path);
        expect(response?.status(), "HTTP status of the page").toBe(screen.status ?? 200);
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => document.fonts.ready.then(() => true));
        if (screen.prepare) await screen.prepare(page);
        // an opened overlay fades in for 200 ms even under reduced motion (BEW-04); check it once it stands (endless
        // animations such as a spinner do not count)
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity));
        // let sb-fit.js and layout settle after fonts and any prepared state
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));

        // the screen asked for, and nothing else open
        if (screen.heading === null) await expect(page.locator("h1:visible"), "no visible h1").toHaveCount(0);
        else await expect(page.locator("h1:visible"), "the screen's one visible h1").toHaveText([screen.heading]);
        if (screen.view) await expect(page.locator(screen.view), `the view ${screen.view}`).toHaveCount(1);
        const expected = typeof screen.overlay === "function" ? screen.overlay(width, scale) : screen.overlay;
        const overlays = expected === null ? [] : [expected].flat().sort();
        expect(await page.evaluate(openOverlays), "open overlays").toEqual(overlays);

        const root = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
        expect(root, "root text size").toBeGreaterThanOrEqual(16 * scale - 0.5);

        expect(await page.evaluate(sidewaysScroll), "page or pane scrolls sideways (px)").toBeLessThanOrEqual(1);

        const cut = await page.evaluate(collectCut);
        expect(cut, "text cut by a frame").toEqual([]);

        const controls = await page.evaluate(collectControlCuts);
        const waivers = [...(options.controlWaivers ?? []), ...(screen.controlWaivers ?? [])];
        const waived = (c: { at: string; text: string }) => waivers.find((w) => w.at === c.at && w.text === c.text && w.scale === scale && (w.width ?? width) === width);
        for (const c of controls.cut.filter(waived)) test.info().annotations.push({ type: "waiver", description: `${c.at} „${c.text}“ cut by ${c.over} px: ${waived(c)!.reason}` });
        expect(controls.cut.filter((c) => !waived(c)), "control text cut by its control").toEqual([]);
        for (const line of controls.allowed) test.info().annotations.push({ type: "D111", description: line });

        if (options.viewCheck) expect(await viewFaults(page, options.viewCheck), "the copy's check of a view").toEqual([]);

        const axe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
        const violations = axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
        expect(violations, "axe violations").toEqual([]);

        await page.screenshot({ path: path.join(test.info().project.outputDir, "screens", `${screen.name}-${scheme}-${width}-${scale * 100}.png`) });
        expect(problems, "console, page errors and CSP violations").toEqual([]);
        await context.close();
      });
    }
  }
}
