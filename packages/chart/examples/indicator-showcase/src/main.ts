/**
 * Indicator Showcase — Main Entry
 *
 * Demonstrates every preset available in `indicatorPresets` (104 as of 2026-06-08)
 * with a categorized sidebar UI, search, parameter controls, and active indicator
 * bar. The sidebar is auto-generated from indicatorPresets metadata, so the count
 * stays accurate as the preset registry grows.
 *
 * A Daily / 1H timeframe toggle swaps between the bundled daily sample data and
 * a synthetic intraday dataset (see `data-intraday.ts`) so intraday-only plugins
 * such as Session Zones can be demo'd meaningfully. Items that need intraday
 * data are tagged in the sidebar, and a notice above the chart offers the
 * switch when one is on with the daily data (see `timeframe-notes.ts`).
 */

import {
  connectIndicators,
  createChart,
  type IndicatorConnection,
  type IndicatorHandle,
} from "@trendcraft/chart";
import { registerDrawingTools } from "@trendcraft/chart/features";
import { registerTrendCraftPresets } from "@trendcraft/chart/presets";
import type { NormalizedCandle } from "trendcraft";
import { indicatorPresets } from "trendcraft";
import dailySampleData from "../../simple-chart/data.json";
import {
  ANCHOR_BAR_PARAM,
  ANCHORED_VWAP_ID,
  anchorHint,
  anchorIndex,
  extraAnchorParams,
  resolveAnchoredVwapParams,
} from "./anchored-vwap";
import { generateIntradayCandles } from "./data-intraday";
import type { SidebarEntry } from "./instances";
import { createLivePanel, type LivePanelHandle, type Mode } from "./live-panel";
import { createLiveSimulator, type SimulatorHandle } from "./live-simulator";
import { createPluginsPanel, type PluginsPanelHandle } from "./plugins-panel";
import { createSidebar } from "./sidebar";
import { createSignalsPanel, type RsiPaneProvider, type SignalsPanelHandle } from "./signals-panel";
import { createSmaLineProvider } from "./sma-lines";
import { buildNotice, intradayTag, renderNotice } from "./timeframe-notes";

type Timeframe = "daily" | "intraday";

const dailyCandles = dailySampleData as NormalizedCandle[];
const intradayCandles = generateIntradayCandles();

// ============================================
// Build sidebar catalog from indicatorPresets
// ============================================

const catalog: SidebarEntry[] = [];
// Heikin-Ashi is a chart type, which the "Chart:" button cycles to, not a series.
const HIDDEN_PRESETS = new Set(["heikinAshi"]);
for (const [id, preset] of Object.entries(indicatorPresets)) {
  if (!preset.category || HIDDEN_PRESETS.has(id)) continue;
  const entry: SidebarEntry = {
    id,
    shortName: preset.meta.label,
    name: preset.name ?? preset.meta.label,
    description: preset.description ?? "",
    category: preset.category,
    overlay: preset.meta.overlay,
    params: preset.paramSchema ?? [],
    tag: intradayTag(id) ?? undefined,
  };
  // The anchor is a bar the user picks: a field, the pill, "+" and a chart
  // click set it (see anchored-vwap.ts).
  if (id === ANCHORED_VWAP_ID) {
    entry.params = [ANCHOR_BAR_PARAM, ...entry.params];
    entry.hint = (params) => anchorHint(params, currentCandles);
    entry.extraParams = (params, existing) =>
      extraAnchorParams(params, existing, currentCandles.length);
    // Bars past the end of the data all anchor on the last one
    entry.sameParams = (a, b) =>
      anchorIndex(a, currentCandles.length) === anchorIndex(b, currentCandles.length);
  }
  catalog.push(entry);
}

// ============================================
// Chart
// ============================================

const chartEl = document.getElementById("chart") as HTMLElement;
const sidebarEl = document.getElementById("sidebar") as HTMLElement;
const noticeEl = document.getElementById("chart-notice") as HTMLElement;
// index.html sets data-theme from prefers-color-scheme before first paint.
const initialTheme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
const chart = createChart(chartEl, { theme: initialTheme });
registerTrendCraftPresets(chart);
// The Plugins panel's fib / trend / channel toggles add drawings
registerDrawingTools(chart);

// ============================================
// Timeframe-scoped state (re-created on switch)
// ============================================

let currentTimeframe: Timeframe = "daily";
let currentMode: Mode = "static";
let currentCandles: NormalizedCandle[] = dailyCandles;
let conn: IndicatorConnection;
let pluginsPanel: PluginsPanelHandle;
let signalsPanel: SignalsPanelHandle;
let livePanel: LivePanelHandle | null = null;
let simulator: SimulatorHandle | null = null;

/** What the user has turned on — carried across mode / timeframe switches. */
type Selection = {
  indicators: {
    presetId: string;
    snapshotName: string;
    params: Record<string, unknown>;
    color: string | undefined;
    /** Hidden from the chart's legend. */
    hidden: boolean;
  }[];
  plugins: string[];
  signals: string[];
};

const EMPTY_SELECTION: Selection = { indicators: [], plugins: [], signals: [] };

/** Whether an instance is hidden from the chart's legend. */
function isHidden(handle: IndicatorHandle): boolean {
  return chart.getAllSeries().some((s) => s.id === handle.series.id && !s.visible);
}

function captureSelection(): Selection {
  return {
    indicators: (conn?.list() ?? []).map((h) => ({
      presetId: h.presetId,
      snapshotName: h.snapshotName,
      params: { ...h.params },
      color: h.colorSpec,
      hidden: isHidden(h),
    })),
    plugins: pluginsPanel?.getActiveIds() ?? [],
    signals: signalsPanel?.getActiveIds() ?? [],
  };
}

// ============================================
// Sidebar (built once; its selection state outlives every mount)
// ============================================

const sidebarAPI = createSidebar(sidebarEl, catalog, {
  onToggle(id, active, params, snapshotName) {
    // A manual change to RSI hands it back to the user (see rsiPane below).
    if (id === "rsi") rsiAddedBySignal = false;
    if (!active) {
      conn.remove(snapshotName);
      updateNotice();
      return true;
    }
    // An explicit snapshotName, so editing params later
    // removes just this instance (not every SMA, etc.).
    return tryAdd(id, { ...resolveParams(id, params), snapshotName });
  },
  onParamChange(id, params, snapshotName) {
    if (id === "rsi") rsiAddedBySignal = false;
    // Preserve the current color across the remove+add round-trip so
    // editing a period in the active-bar pill doesn't re-roll the palette
    // and hand the same instance a different color mid-session.
    return replaceIndicator(id, snapshotName, params);
  },
  onAddExtra({ presetId, snapshotName, params, paletteColor }) {
    const overrides: Record<string, unknown> = { ...resolveParams(presetId, params), snapshotName };
    // A "+" copy gets its own colour, so two MACDs or two bands can be told
    // apart; replaceIndicator keeps it across later param edits. A copy a
    // signal adds takes the palette's next colour like any other line.
    if (!paletteColor) {
      overrides.series = { color: EXTRA_COLORS[extraColorIndex % EXTRA_COLORS.length] };
    }
    const added = tryAdd(presetId, overrides, true);
    if (added && !paletteColor) extraColorIndex++;
    return added;
  },
  onRemoveExtra(snapshotName) {
    // A manual change to a signal's SMA line hands it back to the user.
    smaLines.forget(snapshotName);
    conn.remove(snapshotName);
    updateNotice();
  },
  onChangeExtraParams({ presetId, snapshotName, params }) {
    smaLines.forget(snapshotName);
    return replaceIndicator(presetId, snapshotName, params);
  },
});

/** Colours for "+" copies, in turn: distinct from the presets' own blues and oranges. */
const EXTRA_COLORS = ["#e91e63", "#26a69a", "#9c27b0", "#8bc34a", "#00bcd4", "#ffc107", "#3f51b5"];
let extraColorIndex = 0;

/** Add an indicator instance; false (with a console warning unless `quiet`) if it throws. */
function tryAdd(presetId: string, overrides: Record<string, unknown>, quiet = false): boolean {
  try {
    conn.add(presetId, overrides);
    return true;
  } catch (err) {
    // In Live mode a rejected indicator may have been registered already, which
    // would keep it running unseen and its name taken. (conn.remove would take
    // the name of a row for the preset and remove every copy.)
    const name = overrides.snapshotName as string;
    if (!conn.get(name)) simulator?.live.removeIndicator?.(name);
    if (!quiet) console.warn(`${presetId}: these params could not be applied`, err);
    return false;
  } finally {
    updateNotice();
  }
}

/**
 * Swap an indicator instance for one with new params, keeping its colour and
 * whether it is hidden.
 * If the new params make the indicator throw, the previous instance is put
 * back and this returns false, so the sidebar can restore its own state.
 */
function replaceIndicator(
  presetId: string,
  snapshotName: string,
  params: Record<string, unknown>,
): boolean {
  const old = conn.get(snapshotName);
  const oldColor = old?.colorSpec;
  const oldParams = old ? { ...old.params } : undefined;
  const wasHidden = old !== undefined && isHidden(old);
  const build = (p: Record<string, unknown>) => {
    const overrides: Record<string, unknown> = { ...resolveParams(presetId, p), snapshotName };
    if (oldColor) overrides.series = { color: oldColor };
    return overrides;
  };
  conn.remove(snapshotName);
  const applied = tryAdd(presetId, build(params));
  if (!applied && oldParams) tryAdd(presetId, build(oldParams));
  if (wasHidden) conn.get(snapshotName)?.setVisible(false);
  return applied;
}

// ============================================
// RSI pane for the RSI Divergence signal
// ============================================
//
// Turning RSI Divergence on adds the primary RSI (default RSI(14)) through the
// sidebar when no RSI is mounted, so the mirrored RSI-pane connectors are
// visible. Turning the signal off removes that RSI again only if the signal
// added it and the user has not touched it since; an RSI the user added (or
// edited) stays.

let rsiAddedBySignal = false;

const rsiPane: RsiPaneProvider = {
  acquire() {
    // A sub-pane's id is its indicator's snapshotName.
    const existing = conn.get("rsi") ?? conn.listByPreset("rsi")[0];
    if (existing) return existing.snapshotName;
    sidebarAPI.setPrimaryActive("rsi", true);
    rsiAddedBySignal = true;
    return conn.listByPreset("rsi")[0]?.snapshotName ?? "rsi";
  },
  release() {
    if (!rsiAddedBySignal) return;
    sidebarAPI.setPrimaryActive("rsi", false);
    rsiAddedBySignal = false;
  },
};

// ============================================
// SMA lines for the MA Cross signal
// ============================================
//
// MA Cross draws its SMA(5) and SMA(25) as sidebar SMA copies: an SMA of
// that period already on (from the row or a "+" copy) is reused, and turning
// the signal off removes only the copies it added that the user has not
// edited or removed since.

const smaLines = createSmaLineProvider({
  conn: () => conn,
  add: (period) => sidebarAPI.addExtra("sma", { period }),
  remove: (snapshotName) => sidebarAPI.removeExtra(snapshotName),
});

// ============================================
// Mount / unmount
// ============================================

function mount(timeframe: Timeframe, mode: Mode, selection: Selection = EMPTY_SELECTION): void {
  currentTimeframe = timeframe;
  currentMode = mode;
  currentCandles = timeframe === "daily" ? dailyCandles : intradayCandles;

  if (mode === "live") {
    simulator = createLiveSimulator({ candles: currentCandles });
    chart.setCandles(simulator.seedCandles as NormalizedCandle[]);
    conn = connectIndicators(chart, {
      presets: indicatorPresets,
      candles: simulator.seedCandles,
      live: simulator.live,
    });
  } else {
    simulator = null;
    chart.setCandles(currentCandles);
    conn = connectIndicators(chart, { presets: indicatorPresets, candles: currentCandles });
  }

  // Re-add the previous selection on the new connection, keeping each
  // instance's snapshotName (= its sidebar identity), color and visibility.
  // resolveParams re-derives candle-dependent params (anchoredVwap's anchor
  // time, from its bar number in the new data).
  for (const ind of selection.indicators) {
    const overrides: Record<string, unknown> = {
      ...resolveParams(ind.presetId, ind.params),
      snapshotName: ind.snapshotName,
    };
    if (ind.color) overrides.series = { color: ind.color };
    const handle = conn.add(ind.presetId, overrides);
    if (ind.hidden) handle.setVisible(false);
  }

  const scrollSlot = sidebarAPI.getScrollSlot();
  // Live panel goes ABOVE the indicator list and other panels.
  livePanel = createLivePanel(scrollSlot, {
    onModeChange(next) {
      if (next === currentMode) return;
      remount(currentTimeframe, next);
    },
    onReset() {
      // Rebuild the entire live pipeline. simulator.reset() alone would strand
      // the chart at its streamed state and leave conn/livePrimsConn subscribed
      // to the disposed LiveCandle.
      remount(currentTimeframe, "live");
    },
  });
  livePanel.setMode(currentMode);
  // createLivePanel appended its root after the indicator list; move it to
  // the top of the scroll viewport, above the list and the panels below.
  if (scrollSlot.firstChild && scrollSlot.firstChild !== scrollSlot.lastChild) {
    scrollSlot.prepend(scrollSlot.lastChild as Node);
  }
  // Plugins and signals capture the candles they are built from, so they are
  // rebuilt here against the new dataset rather than carried over. In Live
  // mode they start from the seed bars that are on screen and follow the
  // stream from there, never from bars that have not been played yet.
  const shownCandles = simulator ? (simulator.seedCandles as NormalizedCandle[]) : currentCandles;
  pluginsPanel = createPluginsPanel(scrollSlot, shownCandles, chart, {
    live: simulator?.live,
    initialActive: selection.plugins,
    onChange: updateNotice,
  });
  signalsPanel = createSignalsPanel(scrollSlot, shownCandles, chart, {
    live: simulator?.live,
    initialActive: selection.signals,
    rsiPane,
    smaLines,
  });
  if (mode === "live" && simulator) {
    livePanel.bindSimulator(simulator);
  }
  chart.fitContent();
  // The anchor date shown under the Anchored VWAP settings follows the data.
  sidebarAPI.refresh();
  updateNotice();
}

function unmount(): void {
  signalsPanel?.destroy();
  pluginsPanel?.destroy();
  livePanel?.destroy();
  livePanel = null;
  conn?.disconnect();
  simulator?.dispose();
  simulator = null;
}

/** Rebuild the pipeline for a new timeframe / mode, keeping the selection. */
function remount(timeframe: Timeframe, mode: Mode): void {
  const selection = captureSelection();
  unmount();
  mount(timeframe, mode, selection);
}

/**
 * Show or hide the notice above the chart for the items that are on: those
 * that need intraday data while the daily data is loaded, and those with a
 * note about the sample data or Live mode.
 */
function updateNotice(): void {
  const active: [string, string][] = [];
  for (const h of conn?.list() ?? []) {
    active.push([h.presetId, indicatorPresets[h.presetId]?.meta.label ?? h.presetId]);
  }
  for (const id of pluginsPanel?.getActiveIds() ?? []) {
    active.push([id, pluginsPanel.getLabel(id)]);
  }
  renderNotice(noticeEl, buildNotice(currentTimeframe, currentMode, active), () =>
    setTimeframe("intraday"),
  );
}

/** Switch the data to daily or 1H bars, keeping the selection. */
function setTimeframe(next: Timeframe): void {
  if (next !== currentTimeframe) remount(next, currentMode);
  timeframeBtn.textContent = `Timeframe: ${next === "daily" ? "Daily" : "1H"}`;
}

/**
 * Resolve special-case params for specific indicators. Anchored VWAP's
 * anchor bar becomes the `anchorTime` the preset takes. Live mode replays
 * `currentCandles` from its first bar, so bar numbers match there too.
 */
function resolveParams(id: string, params: Record<string, unknown>): Record<string, unknown> {
  if (id === ANCHORED_VWAP_ID) return resolveAnchoredVwapParams(params, currentCandles);
  return params;
}

// With the Anchored VWAP settings open, a click on a bar moves its anchor
// there (the "+" copies keep theirs; edit them in their pills).
chart.on("click", (e) => {
  if (e.index === null || !sidebarAPI.isParamsOpen(ANCHORED_VWAP_ID)) return;
  sidebarAPI.setParam(ANCHORED_VWAP_ID, ANCHOR_BAR_PARAM.key, e.index);
});

mount("daily", "static");

// ============================================
// Toolbar Controls
// ============================================

// Timeframe toggle
const timeframeBtn = document.getElementById("btn-timeframe") as HTMLElement;
timeframeBtn.addEventListener("click", () => {
  setTimeframe(currentTimeframe === "daily" ? "intraday" : "daily");
});

// Toolbar toggles are labelled "Name: current state".

// Theme toggle
const themeBtn = document.getElementById("btn-theme") as HTMLElement;
let isDark = initialTheme === "dark";
themeBtn.textContent = `Theme: ${isDark ? "Dark" : "Light"}`;
themeBtn.addEventListener("click", () => {
  isDark = !isDark;
  const theme = isDark ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
  chart.setTheme(theme);
  themeBtn.textContent = `Theme: ${isDark ? "Dark" : "Light"}`;
});

// Chart type cycle
const chartTypes = ["candlestick", "line", "mountain", "ohlc", "heikinAshi"] as const;
let chartTypeIdx = 0;
const typeBtn = document.getElementById("btn-type") as HTMLElement;
typeBtn.addEventListener("click", () => {
  chartTypeIdx = (chartTypeIdx + 1) % chartTypes.length;
  const t = chartTypes[chartTypeIdx];
  chart.setChartType(t);
  const label =
    t === "candlestick"
      ? "Candle"
      : t === "ohlc"
        ? "OHLC"
        : t === "heikinAshi"
          ? "Heikin-Ashi"
          : t.charAt(0).toUpperCase() + t.slice(1);
  typeBtn.textContent = `Chart: ${label}`;
});

// Fit button
const fitBtn = document.getElementById("btn-fit") as HTMLElement;
fitBtn.addEventListener("click", () => {
  chart.fitContent();
});

// Last-value badges toggle
const badgesBtn = document.getElementById("btn-badges") as HTMLElement;
let badgesOn = false;
badgesBtn.addEventListener("click", () => {
  badgesOn = !badgesOn;
  chart.applyOptions({ showSeriesBadges: badgesOn });
  badgesBtn.textContent = `Badges: ${badgesOn ? "on" : "off"}`;
});

// Badge mode toggle: absolute (live / latest) ⇄ visible (right-edge of viewport)
const badgeModeBtn = document.getElementById("btn-badge-mode") as HTMLElement;
let badgeMode: "absolute" | "visible" = "absolute";
badgeModeBtn.addEventListener("click", () => {
  badgeMode = badgeMode === "absolute" ? "visible" : "absolute";
  chart.applyOptions({ seriesBadgeMode: badgeMode });
  badgeModeBtn.textContent = `Mode: ${badgeMode}`;
});

// Export PNG button — demonstrates toImage() with pane titles composited
const exportBtn = document.getElementById("btn-export") as HTMLElement;
exportBtn.addEventListener("click", async () => {
  try {
    const blob = await chart.toImage("image/png");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chart-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("Export failed:", err);
    alert(`Export failed: ${(err as Error).message}`);
  }
});

// ============================================
// Responsive sidebar toggle
// ============================================

// The narrow-screen drawer opens below the toolbar, whose height changes as
// its buttons wrap; keep --toolbar-h in sync for the #sidebar `top` offset.
const toolbarEl = document.querySelector(".toolbar") as HTMLElement;
new ResizeObserver(() => {
  document.documentElement.style.setProperty("--toolbar-h", `${toolbarEl.offsetHeight}px`);
}).observe(toolbarEl);

const menuBtn = document.getElementById("btn-menu") as HTMLElement;
menuBtn.addEventListener("click", () => {
  sidebarEl.classList.toggle("open");
});

// Close sidebar when clicking chart on mobile
chartEl.addEventListener("click", () => {
  if (window.innerWidth < 768) {
    sidebarEl.classList.remove("open");
  }
});

// ============================================
// Test hooks (window.__showcase) — for AI-agent / e2e access
// ============================================
//
// Exposes the chart, the live IndicatorConnection, and a few helpers so an
// external driver (agent-browser, Playwright, etc.) can add/remove indicators
// without depending on the sidebar DOM. `conn` is a getter because the
// connection is rebuilt on every mode/timeframe switch.

declare global {
  interface Window {
    __showcase?: {
      chart: typeof chart;
      readonly conn: IndicatorConnection | null;
      add(id: string, params?: Record<string, unknown>): void;
      remove(id: string): void;
      list(): string[];
    };
  }
}

window.__showcase = {
  chart,
  get conn() {
    return conn;
  },
  add(id, params = {}) {
    if (!conn) throw new Error("connection not ready");
    // Named after the preset id, so a second add() replaces the first, or the
    // sidebar row's instance unless that was a copy before. By handle:
    // conn.remove(id) removes every copy when none has that name.
    conn.get(id)?.remove();
    conn.add(id, { ...resolveParams(id, params), snapshotName: id });
    updateNotice();
  },
  remove(id) {
    conn?.remove(id);
    updateNotice();
  },
  list() {
    return conn ? conn.list().map((c) => c.snapshotName) : [];
  },
};
