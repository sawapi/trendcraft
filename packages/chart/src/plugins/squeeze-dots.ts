/**
 * Squeeze Dots Plugin — Visualizes squeeze events as a horizontal row of
 * dots at the bottom of the price pane, after the TTM Squeeze convention:
 * a red dot on each bar the squeeze is on, a green dot on the bar it releases
 * ("fires"), the first bar with the squeeze off after a run of squeeze bars.
 * The red and green are the theme's candle colours.
 *
 * Two kinds of input are accepted:
 *
 * - A per-bar state, `{ time, value: boolean }` for every bar (`true` while
 *   the squeeze is on, e.g. Bollinger Bands inside the Keltner Channel).
 *   Red dots mark the bars that are on, and a green dot marks each bar
 *   whose state turns from on to off.
 * - Squeeze events such as `bollingerSqueeze()` output (`{ time, type:
 *   "squeeze" }`). These mark the bar a squeeze started, once per squeeze,
 *   not every bar it lasts, so a bar without an event says nothing about
 *   whether the squeeze ended. They get a red dot each; no release is drawn
 *   from them. Pass a per-bar state to draw the whole squeeze.
 *
 * The dots ride along a faint guide rail near the pane's bottom edge so they
 * never collide with candles.
 *
 * @example
 * ```typescript
 * import { createChart, connectSqueezeDots } from '@trendcraft/chart';
 * import { bollingerBands, keltnerChannel } from 'trendcraft';
 *
 * const chart = createChart(el);
 * chart.setCandles(candles);
 * // TTM-style squeeze: Bollinger Bands (20, 2) inside Keltner (20, 1.5 ATR)
 * const bb = bollingerBands(candles, { period: 20, stdDev: 2 });
 * const kc = keltnerChannel(candles, { emaPeriod: 20, atrPeriod: 20, multiplier: 1.5 });
 * const state = bb.map((b, i) => {
 *   const k = kc[i].value;
 *   const { upper, lower } = b.value;
 *   const on = upper != null && lower != null && k.upper != null && k.lower != null &&
 *     upper < k.upper && lower > k.lower;
 *   return { time: b.time, value: on };
 * });
 * const handle = connectSqueezeDots(chart, state, candles);
 * // Later: handle.remove();
 * ```
 */

import { directionRgb } from "../core/color-utils";
import { withPaneClip } from "../core/draw-helper";
import type { PrimitivePlugin, PrimitiveRenderContext } from "../core/plugin-types";
import { definePrimitive } from "../core/plugin-types";
import type { ChartInstance } from "../core/types";

// ---- Types (duck-typed; no core dependency) ----

/** A detected squeeze, e.g. one entry of `bollingerSqueeze()` output. */
type SqueezeSignal = {
  time: number;
  type: "squeeze";
  bandwidth?: number;
  percentile?: number;
};

/** The squeeze state of one bar: `true` while the squeeze is on. */
type SqueezeState = {
  time: number;
  value: boolean;
};

/**
 * One entry of the squeeze input: a per-bar state or a squeeze event (see
 * the module comment for how each is drawn).
 */
export type SqueezeDotsInput = SqueezeSignal | SqueezeState;

type CandleRef = { time: number };

export type SqueezeDotsOptions = {
  /**
   * Color for active-squeeze dots (rgba components, e.g. "239,83,80").
   * Default: the theme's `downColor`.
   */
  squeezeColor?: string;
  /** Color for release dots (rgba components). Default: the theme's `upColor`. */
  releaseColor?: string;
  /** Dot radius in pixels */
  radius?: number;
  /** Vertical offset from the pane's bottom edge */
  offsetFromBottom?: number;
  /** Whether to draw the faint guide rail */
  showRail?: boolean;
};

type SqueezeDotsState = {
  /** Sorted, unique times of the bars where squeeze is active */
  squeezeTimes: readonly number[];
  /** Times of the first squeeze-off bar after a run of squeeze bars */
  releaseTimes: readonly number[];
  options: typeof DEFAULT_OPTIONS & SqueezeDotsOptions;
};

// ---- Defaults ----

const DEFAULT_OPTIONS = {
  radius: 2.5,
  offsetFromBottom: 10,
  showRail: true,
};

// ---- Helpers ----

/**
 * The bars to mark, by time. `candles` decides which bar follows which (for
 * the release bar); the chart places each time on its own candles when
 * drawing, so the dots stay on their bars even when `candles` is not the
 * chart's full history.
 */
function computeTimes(
  signals: readonly SqueezeDotsInput[],
  candles: readonly CandleRef[],
): { squeezeTimes: number[]; releaseTimes: number[] } {
  const timeToIdx = new Map<number, number>();
  for (let i = 0; i < candles.length; i++) timeToIdx.set(candles[i].time, i);

  // Bars known to be on, and bars known to be off. Only a per-bar state can
  // say a bar is off; a bar with no entry is unknown, not off.
  const squeezeSet = new Set<number>();
  const offSet = new Set<number>();
  for (const s of signals) {
    const idx = timeToIdx.get(s.time);
    if (idx == null) continue;
    if ("value" in s && typeof s.value === "boolean") {
      (s.value ? squeezeSet : offSet).add(idx);
    } else {
      squeezeSet.add(idx);
    }
  }
  const squeezeIndices = Array.from(squeezeSet).sort((a, b) => a - b);

  // Release = a bar reported off whose previous bar is on.
  const releaseIndices: number[] = [];
  for (const i of squeezeIndices) {
    if (offSet.has(i + 1)) releaseIndices.push(i + 1);
  }

  return {
    squeezeTimes: squeezeIndices.map((i) => candles[i].time),
    releaseTimes: releaseIndices.map((i) => candles[i].time),
  };
}

// ---- Render ----

function renderSqueezeDots(
  { ctx, pane, timeScale, dataLayer, theme }: PrimitiveRenderContext,
  state: SqueezeDotsState,
): void {
  const { squeezeTimes, releaseTimes, options } = state;
  if (squeezeTimes.length === 0 && releaseTimes.length === 0) return;

  const start = timeScale.startIndex;
  const end = timeScale.endIndex;
  // Carter's TTM Squeeze convention: small *circular dots* riding a faint
  // zero-line guide rail. The dots sit just above the pane's bottom edge so
  // they never collide with candles. `offsetFromBottom` continues to mean
  // "distance from the pane bottom to the bottom of the marker" (matching
  // the previous bar-style implementation), so we lift the center by
  // `radius` to keep the dot fully inside that gap.
  const squeeze = options.squeezeColor ?? directionRgb(theme, false);
  const release = options.releaseColor ?? directionRgb(theme, true);
  const railY = pane.y + pane.height - options.offsetFromBottom - options.radius;

  withPaneClip(ctx, pane, () => {
    // Faint guide rail spanning the visible range
    if (options.showRail) {
      ctx.save();
      ctx.setLineDash([1, 3]);
      ctx.strokeStyle = "rgba(120,123,134,0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pane.x, railY);
      ctx.lineTo(pane.x + pane.width, railY);
      ctx.stroke();
      ctx.restore();
    }

    const drawDot = (time: number, color: string) => {
      const i = dataLayer.indexAtTime(time);
      if (i < start || i >= end || dataLayer.timeAt(i) !== time) return;
      const x = timeScale.indexToX(i);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, railY, options.radius, 0, Math.PI * 2);
      ctx.fill();
    };

    for (const t of squeezeTimes) drawDot(t, `rgba(${squeeze},1)`);
    for (const t of releaseTimes) drawDot(t, `rgba(${release},1)`);
  });
}

// ---- Factory ----

/**
 * Create a PrimitivePlugin that renders TTM-style squeeze dots along the
 * bottom of the price pane.
 *
 * @param signals - Per-bar squeeze state (`{ time, value: boolean }`), or
 *   squeeze events such as `bollingerSqueeze()` output (no release dots)
 * @param candles - Candle array used to map signal timestamps → bar indices
 * @param options - Visual customization
 */
export function createSqueezeDots(
  signals: readonly SqueezeDotsInput[],
  candles: readonly CandleRef[],
  options: SqueezeDotsOptions = {},
): PrimitivePlugin<SqueezeDotsState> {
  const merged = { ...DEFAULT_OPTIONS, ...options };
  const { squeezeTimes, releaseTimes } = computeTimes(signals, candles);
  return definePrimitive<SqueezeDotsState>({
    name: "squeezeDots",
    pane: "main",
    zOrder: "above",
    defaultState: { squeezeTimes, releaseTimes, options: merged },
    render: renderSqueezeDots,
  });
}

// ---- Convenience connector ----

type SqueezeDotsHandle = {
  /** Replace the squeeze data with a new computation */
  update(signals: readonly SqueezeDotsInput[], candles: readonly CandleRef[]): void;
  /** Remove the dots from the chart */
  remove(): void;
};

/**
 * Connect squeeze dots to a chart instance.
 *
 * @param chart - ChartInstance to attach to
 * @param signals - Per-bar squeeze state (`{ time, value: boolean }`), or
 *   squeeze events such as `bollingerSqueeze()` output (no release dots)
 * @param candles - Candle array used to map signal timestamps → bar indices
 * @param options - Visual customization
 */
export function connectSqueezeDots(
  chart: ChartInstance,
  signals: readonly SqueezeDotsInput[],
  candles: readonly CandleRef[],
  options: SqueezeDotsOptions = {},
): SqueezeDotsHandle {
  chart.registerPrimitive(createSqueezeDots(signals, candles, options));

  return {
    update(newSignals, newCandles) {
      chart.registerPrimitive(createSqueezeDots(newSignals, newCandles, options));
    },
    remove() {
      chart.removePrimitive("squeezeDots");
    },
  };
}
