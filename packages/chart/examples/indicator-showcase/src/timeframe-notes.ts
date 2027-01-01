/**
 * Notes for items the default daily sample does not show well.
 *
 * Some indicators and plugins are built from the hours inside each trading
 * day: they reset every session, or split the day into windows. On daily bars
 * every bar is a whole session, so they only trace the bars (VWAP and its
 * bands collapse onto the typical price, ORB onto the bar's high and low,
 * Session Breakout onto the previous bar's), fill the whole chart (Session
 * Zones) or profile a single bar (Market Profile). The sidebar tags these
 * rows "intraday",
 * and the notice above the chart names the ones that are on while the daily
 * data is loaded, with a button that switches to the 1H data.
 *
 * Others draw correctly but show little in the bundled data; the notice says
 * why while they are on. Those notes give counts from that data, so they
 * name the dataset that is loaded. A last kind is shown in Live mode only.
 */

import type { Mode } from "./live-panel";

type Timeframe = "daily" | "intraday";

/** Why each intraday item needs intraday bars, shown on its "intraday" tag. */
export const INTRADAY_ONLY: Readonly<Record<string, string>> = {
  // Indicator presets
  vwap: "Resets every session: on daily bars VWAP and its bands equal each bar's typical price.",
  twap: "Resets every session: on daily bars it equals each bar's typical price.",
  orb: "Takes the range of each session's first minutes: on daily bars it is the bar's own high and low.",
  sessionBreakout:
    "Compares the sessions inside a day: on daily bars its range is just the previous bar's high and low.",
  // Plugins
  sessionZones: "Colours hours of the day: a daily bar covers them all.",
  marketProfile:
    "Builds a profile from the bars inside a session: on daily bars a session is one bar.",
};

const FVG_NOTE =
  "FVG draws only the gaps still open at the chart's right edge, so scroll back to see earlier ones while they were open.";

/** Notes for items that show little in the bundled data, by dataset. */
export const DATA_NOTES: Readonly<Record<string, Readonly<Record<Timeframe, string>>>> = {
  fvg: {
    daily: `${FVG_NOTE} With the default settings, about half of the 112 gaps in the daily data (57) fill on the next bar, and one is still open at the last bar.`,
    intraday: `${FVG_NOTE} With the default settings, 16 of the 28 gaps in the 1H data fill on the next bar, and one is still open at the last bar.`,
  },
  gapAnalysis: {
    daily:
      "Gap Analysis looks for bars that open away from the previous close (by Min Gap %). In the daily data every bar opens at the previous close, so it finds no gaps.",
    intraday:
      "Gap Analysis looks for bars that open away from the previous close (by Min Gap %). In the 1H data every bar opens at the previous close, so it finds no gaps.",
  },
};

/** Notes for items that look different while bars stream in. */
const LIVE_NOTES: Readonly<Record<string, string>> = {
  ichimoku:
    "Ichimoku's Chikou Span (the close drawn back in time) does not follow new bars in Live mode: it stops where it was when Ichimoku was added.",
};

/** Tag text and tooltip for a sidebar or plugin row, or null. */
export function intradayTag(id: string): { text: string; title: string } | null {
  const why = INTRADAY_ONLY[id];
  return why ? { text: "intraday", title: `Needs intraday data. ${why}` } : null;
}

/** A small tag for a sidebar or plugin row; `css` adds to its style. */
export function createTag(tag: { text: string; title: string }, css = ""): HTMLSpanElement {
  const el = document.createElement("span");
  el.style.cssText = `font-size:9px;padding:1px 4px;border-radius:3px;border:1px solid var(--accent);color:var(--accent);flex-shrink:0;${css}`;
  el.textContent = tag.text;
  el.title = tag.title;
  return el;
}

export type TimeframeNotice = {
  /** Names of the intraday items that are on while daily data is loaded. */
  intraday: string[];
  /** Data and Live mode notes for the items that are on. */
  notes: string[];
};

/**
 * The notice for the items that are on, or null when there is nothing to say.
 * `active` lists each item once, as `[id, display name]`.
 */
export function buildNotice(
  timeframe: Timeframe,
  mode: Mode,
  active: readonly (readonly [id: string, name: string])[],
): TimeframeNotice | null {
  const intraday: string[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  for (const [id, name] of active) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (timeframe === "daily" && INTRADAY_ONLY[id]) intraday.push(name);
    if (DATA_NOTES[id]) notes.push(DATA_NOTES[id][timeframe]);
    if (mode === "live" && LIVE_NOTES[id]) notes.push(LIVE_NOTES[id]);
  }
  return intraday.length > 0 || notes.length > 0 ? { intraday, notes } : null;
}

/** "A", "A and B", "A, B and C". */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Show the notice in `el` (hidden when null). `onSwitch` runs from the
 * "Switch to 1H" button.
 */
export function renderNotice(
  el: HTMLElement,
  notice: TimeframeNotice | null,
  onSwitch: () => void,
): void {
  el.replaceChildren();
  el.hidden = notice === null;
  if (!notice) return;
  if (notice.intraday.length > 0) {
    const line = document.createElement("div");
    line.className = "notice-line";
    const text = document.createElement("span");
    const one = notice.intraday.length === 1;
    text.textContent = `${joinNames(notice.intraday)} ${one ? "needs" : "need"} intraday data: on daily bars every bar is a whole session, so ${one ? "it" : "they"} cannot show the hours inside it.`;
    const btn = document.createElement("button");
    btn.className = "toolbar-btn";
    btn.dataset.role = "switch-intraday";
    btn.textContent = "Switch to 1H";
    btn.addEventListener("click", onSwitch);
    line.append(text, btn);
    el.appendChild(line);
  }
  for (const note of notice.notes) {
    const line = document.createElement("div");
    line.className = "notice-line";
    line.textContent = note;
    el.appendChild(line);
  }
}
