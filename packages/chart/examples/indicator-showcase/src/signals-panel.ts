/**
 * Signals Panel — Toggle buttons for derived trading signals (crossovers,
 * divergences, squeezes, price patterns) layered on top of the chart.
 *
 * Signals don't fit the `indicatorPresets` series-line model — they're sparse
 * events with their own visual idiom (markers, connecting lines, background
 * shading). Each entry computes signals from the current candles on toggle
 * and registers a primitive plugin that paints them on the main pane.
 *
 * Visual conventions follow the standard chart-pattern idiom (zigzag connectors
 * + neckline + measured-move target labels for price patterns; teal #26a69a /
 * coral #ef5350 color-pair with shape never relying on color alone).
 */

import type { ChartInstance, PrimitiveRenderContext } from "@trendcraft/chart";
import {
  connectPricePatterns,
  connectSqueezeDots,
  definePrimitive,
  filterPricePatterns,
} from "@trendcraft/chart";
import type { LiveSource } from "@trendcraft/chart/replay";
import type { NormalizedCandle, PatternSignal } from "trendcraft";
import {
  bollingerBands,
  deadCross,
  doubleBottom,
  doubleTop,
  goldenCross,
  headAndShoulders,
  inverseHeadAndShoulders,
  keltnerChannel,
  rsiDivergence,
} from "trendcraft";

type PluginHandle = { remove: () => void };

type SignalSpec = {
  id: string;
  label: string;
  description: string;
  /** Mirrors onto an RSI sub-pane, which the host's `RsiPaneProvider` keeps mounted. */
  usesRsiPane?: boolean;
  /** Periods of the SMA lines drawn with it, which the host's `SmaLineProvider` keeps mounted. */
  smaLines?: readonly number[];
  connect: (candles: NormalizedCandle[], env: SignalEnv) => PluginHandle | null;
};

/** Pane id of the RSI(14) preset under its own default snapshotName. */
const DEFAULT_RSI_PANE_ID = "rsi14";

/** Host-provided context passed to `SignalSpec.connect`. */
type SignalEnv = {
  /** Pane id of the RSI sub-pane the divergence connectors are mirrored into. */
  rsiPaneId: string;
};

/**
 * Lets the host keep an RSI sub-pane on the chart while RSI Divergence is on.
 * `acquire` makes sure an RSI indicator is mounted and returns its pane id;
 * `release` is called when the user turns the signal off (not on `destroy`,
 * so a panel rebuild does not drop the RSI the host restores).
 */
export type RsiPaneProvider = {
  acquire(): string;
  release(): void;
};

/**
 * Lets the host show the SMA lines a signal is read from as ordinary SMA
 * indicators, so they appear in the host's own indicator list and an SMA
 * that is already on is not drawn a second time. `acquire` makes sure an SMA
 * of each period is mounted, reusing one that is already on; `release`
 * removes only the ones `acquire` added. Like `RsiPaneProvider.release`,
 * `release` is called when the user turns the signal off, not on `destroy`.
 */
export type SmaLineProvider = {
  acquire(periods: readonly number[]): void;
  release(): void;
};

export type SignalsPanelHandle = {
  /** Ids of the signals currently shown, in activation order. */
  getActiveIds(): string[];
  destroy(): void;
};

// ---- Color tokens -----------------------------------------------------------

const BULL = "#26a69a";
const BEAR = "#ef5350";
const BULL_RGB = "38,166,154";
const BEAR_RGB = "239,83,80";

// ---- Render helpers ---------------------------------------------------------

function clipToPane(ctx: CanvasRenderingContext2D, pane: PrimitiveRenderContext["pane"]): void {
  ctx.beginPath();
  ctx.rect(pane.x, pane.y, pane.width, pane.height);
  ctx.clip();
}

function drawTriangle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  direction: "up" | "down",
  fill: string,
): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  if (direction === "up") {
    ctx.moveTo(x, y);
    ctx.lineTo(x - size, y + size * 1.4);
    ctx.lineTo(x + size, y + size * 1.4);
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x - size, y - size * 1.4);
    ctx.lineTo(x + size, y - size * 1.4);
  }
  ctx.closePath();
  ctx.fill();
}

type LabelRect = { x: number; y: number; w: number; h: number };

/** Whether `r` overlaps any rectangle in `placed`. */
function overlapsAny(r: LabelRect, placed: readonly LabelRect[]): boolean {
  return placed.some(
    (p) => r.x < p.x + p.w && p.x < r.x + r.w && r.y < p.y + p.h && p.y < r.y + r.h,
  );
}

/**
 * Pill-shaped label with a small triangular tail pointing back toward
 * (anchorX, anchorY). The pill itself is offset; the tail visually connects
 * label → anchor.
 *
 * The label is skipped when it would overlap one in `placed` (the labels
 * already drawn this frame): two signals a few bars apart would otherwise
 * stack their labels, one peeking out from behind the other. Returns whether
 * the label was drawn.
 */
function drawAnchoredLabel(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  anchorY: number,
  text: string,
  bg: string,
  placement: "above" | "below",
  placed: LabelRect[],
): boolean {
  ctx.font = "11px system-ui, sans-serif";
  const padX = 6;
  const w = ctx.measureText(text).width + padX * 2;
  const h = 18;
  const gap = 12;
  const labelY = placement === "above" ? anchorY - gap - h : anchorY + gap;
  const labelX = anchorX - w / 2;
  const r = 3;
  const rect = { x: labelX, y: labelY, w, h };
  if (overlapsAny(rect, placed)) return false;
  placed.push(rect);

  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(labelX + r, labelY);
  ctx.lineTo(labelX + w - r, labelY);
  ctx.quadraticCurveTo(labelX + w, labelY, labelX + w, labelY + r);
  ctx.lineTo(labelX + w, labelY + h - r);
  ctx.quadraticCurveTo(labelX + w, labelY + h, labelX + w - r, labelY + h);
  ctx.lineTo(labelX + r, labelY + h);
  ctx.quadraticCurveTo(labelX, labelY + h, labelX, labelY + h - r);
  ctx.lineTo(labelX, labelY + r);
  ctx.quadraticCurveTo(labelX, labelY, labelX + r, labelY);
  ctx.closePath();
  ctx.fill();

  // Small tail
  ctx.beginPath();
  if (placement === "above") {
    ctx.moveTo(anchorX - 4, labelY + h);
    ctx.lineTo(anchorX + 4, labelY + h);
    ctx.lineTo(anchorX, labelY + h + 4);
  } else {
    ctx.moveTo(anchorX - 4, labelY);
    ctx.lineTo(anchorX + 4, labelY);
    ctx.lineTo(anchorX, labelY - 4);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(text, anchorX, labelY + h / 2);
  ctx.textAlign = "start";
  return true;
}

// ---- Signal: MA Cross (5/25) -----------------------------------------------

/** Periods of the fast and slow SMA the cross is read from. */
const MA_CROSS_FAST = 5;
const MA_CROSS_SLOW = 25;

type CrossEvent = { index: number; price: number; type: "golden" | "dead" };

function makeMaCrossPlugin(candles: NormalizedCandle[]) {
  const periods = { short: MA_CROSS_FAST, long: MA_CROSS_SLOW };
  const gc = goldenCross(candles, periods);
  const dc = deadCross(candles, periods);
  const events: CrossEvent[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (gc[i]?.value) events.push({ index: i, price: candles[i].low, type: "golden" });
    if (dc[i]?.value) events.push({ index: i, price: candles[i].high, type: "dead" });
  }
  if (events.length === 0) return null;

  return definePrimitive<{ events: CrossEvent[] }>({
    name: "showcase-ma-cross",
    pane: "main",
    zOrder: "above",
    defaultState: { events },
    render({ ctx, pane, timeScale, priceScale }, state) {
      ctx.save();
      clipToPane(ctx, pane);
      const start = timeScale.startIndex;
      const end = timeScale.endIndex;
      // A cross whose triangle would cover one already drawn is skipped
      // (newest first, so the latest cross keeps its mark): zoomed out,
      // crosses a few bars apart would otherwise pile up into one blot. The
      // two lines still show every cross, and zooming in marks each of them.
      const size = 6;
      const placed: LabelRect[] = [];
      for (let k = state.events.length - 1; k >= 0; k--) {
        const ev = state.events[k];
        if (ev.index < start || ev.index >= end) continue;
        const x = timeScale.indexToX(ev.index);
        const y = priceScale.priceToY(ev.price);
        const golden = ev.type === "golden";
        const apexY = golden ? y + size : y - size;
        const rect = {
          x: x - size,
          y: golden ? apexY : apexY - size * 1.4,
          w: size * 2,
          h: size * 1.4,
        };
        if (overlapsAny(rect, placed)) continue;
        placed.push(rect);
        drawTriangle(ctx, x, apexY, size, golden ? "up" : "down", golden ? BULL : BEAR);
      }
      ctx.restore();
    },
  });
}

/**
 * Connect the MA Cross signal's triangles. The SMA(5) and SMA(25) lines the
 * cross is read from are mounted by the host's `SmaLineProvider` (see
 * `smaLines` on the spec), so the reader can see why each triangle is there.
 */
function connectMaCross(candles: NormalizedCandle[]): PluginHandle | null {
  const plugin = makeMaCrossPlugin(candles);
  if (!plugin) return null;
  chartRef.registerPrimitive(plugin);
  return { remove: () => chartRef.removePrimitive(plugin.name) };
}

// ---- Signal: RSI Divergence (drawn on price pane) --------------------------

/**
 * Build a divergence-drawing primitive for either the price pane or the RSI
 * sub-pane. The price pane uses `price.first`/`price.second`; the RSI pane
 * uses `indicator.first`/`indicator.second`. Both anchor to the same swing
 * indices so the two lines are visually mirrored.
 */
function makeDivergencePrimitive(
  signals: ReturnType<typeof rsiDivergence>,
  paneId: string,
  name: string,
  pickValue: (sig: (typeof signals)[number]) => { first: number; second: number },
  withLabel: boolean,
) {
  return definePrimitive<{ signals: typeof signals }>({
    name,
    pane: paneId,
    zOrder: "above",
    defaultState: { signals },
    render({ ctx, pane, timeScale, priceScale }, state) {
      ctx.save();
      clipToPane(ctx, pane);
      const start = timeScale.startIndex;
      const end = timeScale.endIndex;
      const placed: LabelRect[] = [];
      // Newest first, so where two labels would overlap the latest one is kept
      for (const sig of [...state.signals].reverse()) {
        if (sig.secondIdx < start || sig.firstIdx >= end) continue;
        const v = pickValue(sig);
        const x1 = timeScale.indexToX(sig.firstIdx);
        const x2 = timeScale.indexToX(sig.secondIdx);
        const y1 = priceScale.priceToY(v.first);
        const y2 = priceScale.priceToY(v.second);
        const color = sig.type === "bullish" ? BULL : BEAR;
        const rgb = sig.type === "bullish" ? BULL_RGB : BEAR_RGB;

        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x1, y1, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x2, y2, 3, 0, Math.PI * 2);
        ctx.fill();

        if (withLabel) {
          const label = sig.type === "bullish" ? "Bull Div" : "Bear Div";
          drawAnchoredLabel(
            ctx,
            x2,
            y2,
            label,
            `rgba(${rgb},0.9)`,
            sig.type === "bullish" ? "below" : "above",
            placed,
          );
        }
      }
      ctx.restore();
    },
  });
}

/**
 * Connect RSI divergence visualization. Draws on the price pane (the
 * label-bearing primitive) and a mirrored connector on the RSI sub-pane
 * `rsiPaneId`, so the divergence reads on both the price and the oscillator.
 */
function connectRsiDivergence(candles: NormalizedCandle[], rsiPaneId: string): PluginHandle | null {
  const signals = rsiDivergence(candles);
  if (signals.length === 0) return null;

  const pricePlugin = makeDivergencePrimitive(
    signals,
    "main",
    "showcase-rsi-divergence-price",
    (s) => s.price,
    true,
  );
  chartRef.registerPrimitive(pricePlugin);

  // An indicator's sub-pane id is its snapshotName. If that pane goes away
  // (the user removes RSI) the registered primitive is harmless — the chart
  // simply has no such pane to render into.
  const rsiPlugin = makeDivergencePrimitive(
    signals,
    rsiPaneId,
    "showcase-rsi-divergence-rsi",
    (s) => s.indicator,
    false,
  );
  chartRef.registerPrimitive(rsiPlugin);

  return {
    remove: () => {
      chartRef.removePrimitive(pricePlugin.name);
      chartRef.removePrimitive(rsiPlugin.name);
    },
  };
}

// ---- Signal: Bollinger Squeeze (TTM-style dots via chart plugin) -----------
//
// The TTM Squeeze is on while the Bollinger Bands (20, 2σ) sit inside the
// Keltner Channel (20, 1.5 × ATR) and fires on the first bar they leave it.
// The plugin needs that state for every bar to place the release dot.

function squeezeState(candles: NormalizedCandle[]): { time: number; value: boolean }[] {
  const bb = bollingerBands(candles, { period: 20, stdDev: 2 });
  const kc = keltnerChannel(candles, { emaPeriod: 20, atrPeriod: 20, multiplier: 1.5 });
  return bb.map((b, i) => {
    const k = kc[i]?.value;
    const { upper, lower } = b.value;
    const on =
      upper != null &&
      lower != null &&
      k?.upper != null &&
      k.lower != null &&
      upper < k.upper &&
      lower > k.lower;
    return { time: b.time, value: on };
  });
}

// ---- Signal: Price Patterns (Double Top/Bottom + H&S) ----------------------
//
// Rendered through `connectPricePatterns` from `@trendcraft/chart` — the
// zigzag + neckline + measured-move idiom is now a generic chart primitive
// reusable across hosts.

// ---- Specs ------------------------------------------------------------------

const SPECS: SignalSpec[] = [
  {
    id: "maCross",
    label: "MA Cross (5/25)",
    description:
      "SMA(5) and SMA(25) lines (added if not on); a triangle where they cross (up = golden, down = death cross)",
    smaLines: [MA_CROSS_FAST, MA_CROSS_SLOW],
    connect: (candles) => connectMaCross(candles),
  },
  {
    id: "rsiDivergence",
    label: "RSI Divergence",
    description:
      "Mirrored dashed connectors on price pane + RSI sub-pane (adds RSI(14) if it is not on)",
    usesRsiPane: true,
    connect: (candles, env) => connectRsiDivergence(candles, env.rsiPaneId),
  },
  {
    id: "bbSqueeze",
    label: "Bollinger Squeeze",
    description:
      "TTM-style dots along the pane bottom — red = Bollinger Bands inside Keltner (squeeze on), green = first bar after (release)",
    connect: (candles) => {
      const state = squeezeState(candles);
      if (!state.some((s) => s.value)) return null;
      return connectSqueezeDots(chartRef, state, candles);
    },
  },
  {
    id: "pricePatterns",
    label: "Price Patterns",
    description:
      "Double Top/Bottom + Head & Shoulders rendered as zigzag + neckline + measured-move target",
    connect: (candles) => {
      const signals: PatternSignal[] = [
        ...doubleBottom(candles),
        ...doubleTop(candles),
        ...inverseHeadAndShoulders(candles),
        ...headAndShoulders(candles),
      ];
      // `connectPricePatterns` applies the same confidence + dedup filter
      // internally; pre-filter here so we can keep the toggle off (and
      // preserve the panel's empty-state warning) when nothing survives.
      if (filterPricePatterns(signals).length === 0) return null;
      return connectPricePatterns(chartRef, signals);
    },
  },
];

let chartRef: ChartInstance = null as unknown as ChartInstance;

export function createSignalsPanel(
  container: HTMLElement,
  candles: NormalizedCandle[],
  chart: ChartInstance,
  opts: {
    /** Signals to show right away (used when the panel is rebuilt). */
    initialActive?: readonly string[];
    rsiPane?: RsiPaneProvider;
    /** Mounts the SMA lines of signals with `smaLines`; without it they are not drawn. */
    smaLines?: SmaLineProvider;
    /**
     * In Live mode, the stream the signals follow. `candles` is then the seed
     * history, and each completed bar recomputes the active signals from the
     * bars streamed so far, so no signal is drawn from a bar not yet shown.
     */
    live?: LiveSource;
  } = {},
): SignalsPanelHandle {
  chartRef = chart;
  /**
   * Signals that are on, with their drawing. In Live mode a signal can be on
   * with no drawing yet (`null`) until the streamed bars produce an event.
   */
  const active = new Map<string, PluginHandle | null>();
  /** RSI pane each active signal was connected with, reused when it is rebuilt. */
  const paneIds = new Map<string, string>();
  /** The bars each signal's current drawing was built from. */
  const drawnFrom = new Map<string, NormalizedCandle[]>();
  const toggles = new Map<string, () => void>();
  const live = opts.live;
  /** The bars shown so far: the seed plus the bars streamed in Live mode (a copy). */
  const currentCandles = (): NormalizedCandle[] =>
    live ? [...(live.completedCandles as NormalizedCandle[])] : candles;
  const panelRoot = document.createElement("div");
  panelRoot.dataset.role = "signals-panel";
  container.appendChild(panelRoot);

  const header = document.createElement("div");
  header.style.cssText =
    "padding:10px 12px;background:var(--bg);border-top:1px solid var(--border);border-bottom:1px solid var(--border);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:0.5px;";
  header.textContent = "\u25BC Signals";
  panelRoot.appendChild(header);

  for (const spec of SPECS) {
    const row = document.createElement("div");
    row.style.cssText =
      "padding:8px 12px 8px 24px;cursor:pointer;border-bottom:1px solid var(--border);display:flex;align-items:flex-start;gap:10px;user-select:none;";

    const checkbox = document.createElement("div");
    checkbox.style.cssText =
      "width:14px;height:14px;border:1px solid var(--text-muted);border-radius:3px;margin-top:2px;flex-shrink:0;";

    const text = document.createElement("div");
    text.style.cssText = "flex:1;min-width:0;";
    const title = document.createElement("div");
    title.textContent = spec.label;
    title.style.cssText = "font-weight:500;";
    const desc = document.createElement("div");
    desc.textContent = spec.description;
    desc.style.cssText = "font-size:11px;color:var(--text-muted);margin-top:2px;";
    text.appendChild(title);
    text.appendChild(desc);

    row.appendChild(checkbox);
    row.appendChild(text);
    panelRoot.appendChild(row);

    const applyActive = (isActive: boolean) => {
      if (isActive) {
        checkbox.style.background = "var(--accent)";
        checkbox.style.borderColor = "var(--accent)";
        row.style.background = "color-mix(in srgb, var(--accent) 12%, transparent)";
      } else {
        checkbox.style.background = "transparent";
        checkbox.style.borderColor = "var(--text-muted)";
        row.style.background = "transparent";
      }
    };

    const flashEmpty = () => {
      const original = desc.textContent;
      const originalColor = desc.style.color;
      desc.textContent = "No events detected on the current dataset";
      desc.style.color = "var(--down)";
      setTimeout(() => {
        desc.textContent = original;
        desc.style.color = originalColor;
      }, 1800);
    };

    const rsiPane = spec.usesRsiPane ? opts.rsiPane : undefined;
    const smaLines = spec.smaLines ? opts.smaLines : undefined;
    const toggle = () => {
      if (active.has(spec.id)) {
        active.get(spec.id)?.remove();
        active.delete(spec.id);
        paneIds.delete(spec.id);
        drawnFrom.delete(spec.id);
        applyActive(false);
        rsiPane?.release();
        smaLines?.release();
      } else {
        const rsiPaneId = rsiPane?.acquire() ?? DEFAULT_RSI_PANE_ID;
        if (spec.smaLines) smaLines?.acquire(spec.smaLines);
        const bars = currentCandles();
        const handle = spec.connect(bars, { rsiPaneId });
        if (!handle && !live) {
          rsiPane?.release();
          smaLines?.release();
          console.warn(`Signal ${spec.id} produced no events for the current dataset`);
          flashEmpty();
          return;
        }
        // In Live mode a signal with no events yet stays on and is drawn
        // once the streamed bars produce one.
        if (!handle) flashEmpty();
        active.set(spec.id, handle);
        paneIds.set(spec.id, rsiPaneId);
        if (handle) drawnFrom.set(spec.id, bars);
        applyActive(true);
      }
    };
    toggles.set(spec.id, toggle);
    row.addEventListener("click", toggle);
  }

  for (const id of opts.initialActive ?? []) {
    if (!active.has(id)) toggles.get(id)?.();
  }

  // Rebuild each active signal from the bars streamed so far. The old
  // drawing goes first, because a signal registers its drawing under a fixed
  // name. A rebuild that finds no events draws the previous bars again.
  const unsubscribe = live?.on("candleComplete", () => {
    const bars = currentCandles();
    for (const [id, handle] of active) {
      const spec = SPECS.find((s) => s.id === id);
      if (!spec) continue;
      const env = { rsiPaneId: paneIds.get(id) ?? DEFAULT_RSI_PANE_ID };
      try {
        handle?.remove();
        let next = spec.connect(bars, env);
        const previous = drawnFrom.get(id);
        if (next) drawnFrom.set(id, bars);
        else if (previous) next = spec.connect(previous, env);
        active.set(id, next);
      } catch (e) {
        active.set(id, null);
        console.error(`Signal ${id} could not be rebuilt`, e);
      }
    }
  });

  return {
    getActiveIds() {
      return [...active.keys()];
    },
    destroy() {
      unsubscribe?.();
      for (const h of active.values()) h?.remove();
      active.clear();
      panelRoot.remove();
    },
  };
}
