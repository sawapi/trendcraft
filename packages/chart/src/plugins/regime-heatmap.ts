/**
 * Regime Heatmap Plugin — Visualizes HMM regime detection as background coloring.
 *
 * Renders per-bar background rectangles colored by regime state:
 * - trending-up → the theme's up colour
 * - ranging → yellow
 * - trending-down → the theme's down colour
 *
 * Alpha is modulated by confidence (higher confidence = more opaque). The
 * shading draws under the candles and the regime badge over them.
 *
 * @example
 * ```typescript
 * import { createChart, connectRegimeHeatmap } from '@trendcraft/chart';
 * import { hmmRegimes } from 'trendcraft';
 *
 * const chart = createChart(el);
 * chart.setCandles(candles);
 * const regimes = hmmRegimes(candles);
 * const handle = connectRegimeHeatmap(chart, regimes);
 * // Later: handle.remove();
 * ```
 */

import { alignToCandles } from "../core/align-to-candles";
import { directionRgb, pickReadableTextColor } from "../core/color-utils";
import { barFillSpans, roundRectPath, withPaneClip } from "../core/draw-helper";
import { canvasFont } from "../core/font";
import type { PrimitivePlugin, PrimitiveRenderContext } from "../core/plugin-types";
import { definePrimitive } from "../core/plugin-types";
import type { ChartInstance, DataPoint, ThemeColors } from "../core/types";

// ---- Types (duck-typed, no core dependency) ----

type RegimeDataPoint = DataPoint<{
  regime: number;
  label?: string;
  confidence?: number;
  /** Per-state probabilities (trendcraft's hmmRegimes); used when `confidence` is absent. */
  probabilities?: number[];
}>;

/** Confidence of the assigned regime: explicit, else its state probability. */
function regimeConfidence(v: RegimeDataPoint["value"]): number | undefined {
  return v.confidence ?? v.probabilities?.[v.regime];
}

export type RegimeHeatmapOptions = {
  /**
   * Whether to draw a corner badge showing the current regime + confidence:
   * a "trending-up · 72%" style pill in the top-left so the analyst can
   * read the active regime without decoding background colors. Default `true`.
   */
  showBadge?: boolean;
};

type RegimeHeatmapState = {
  data: readonly RegimeDataPoint[];
  options: Required<RegimeHeatmapOptions>;
};

// ---- Colors ----

const RANGING = "255,193,7"; // amber

/** Regimes by index, for a label that is absent or not one of these */
const REGIMES = ["trending-down", "ranging", "trending-up"];

/** The candle colours for a trend, amber for anything else. */
function regimeToRgb(theme: ThemeColors, regime: number, label = ""): string {
  const name = REGIMES.includes(label) ? label : REGIMES[regime];
  if (name === "trending-up") return directionRgb(theme, true);
  return name === "trending-down" ? directionRgb(theme, false) : RANGING;
}

// ---- Render ----

/** Per-bar regime shading under the candles. */
function renderRegimeHeatmap(
  { ctx, pane, timeScale, dataLayer, theme }: PrimitiveRenderContext,
  state: RegimeHeatmapState,
): void {
  if (state.data.length === 0) return;
  const data = alignToCandles(state.data, dataLayer);

  const start = timeScale.startIndex;
  const end = timeScale.endIndex;
  const span = barFillSpans(timeScale.barSpacing);

  withPaneClip(ctx, pane, () => {
    for (let i = start; i < end && i < data.length; i++) {
      const point = data[i];
      if (!point?.value) continue;

      const { regime, label } = point.value;
      const rgb = regimeToRgb(theme, regime, label);
      // Light enough that the candles drawn over it stay readable in both
      // themes; confidence still deepens the shade, from 0.06 to 0.16
      const alpha = 0.06 + (regimeConfidence(point.value) ?? 0.5) * 0.1;
      const s = span(timeScale.indexToX(i));
      if (!s) continue;

      ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
      ctx.fillRect(s[0], pane.y, s[1], pane.height);
    }
  });
}

/** The corner badge, over the candles so a tall bar can't cover it. */
function renderRegimeOverlay(
  { ctx, pane, timeScale, dataLayer, theme, fontFamily }: PrimitiveRenderContext,
  { data, options }: RegimeHeatmapState,
): void {
  if (options.showBadge && data.length > 0) {
    renderRegimeBadge(
      ctx,
      pane,
      alignToCandles(data, dataLayer),
      timeScale.startIndex,
      timeScale.endIndex,
      theme,
      fontFamily,
    );
  }
}

/**
 * Top-left corner pill: "trending-up · 72%" using the active regime's color.
 * The regime is read from the most recent *visible* bar in `data` — we walk
 * back from `end-1` only as far as `start`, so panning into a sparse region
 * with no regime data can't surface a stale label from an off-screen bar.
 * No visible regime → no badge at all.
 */
function renderRegimeBadge(
  ctx: CanvasRenderingContext2D,
  pane: { x: number; y: number; width: number; height: number },
  data: readonly (RegimeDataPoint | undefined)[],
  visibleStart: number,
  visibleEnd: number,
  theme: ThemeColors,
  fontFamily: string,
): void {
  const lastVisibleIdx = Math.min(visibleEnd - 1, data.length - 1);
  const firstVisibleIdx = Math.max(0, visibleStart);
  let value: RegimeDataPoint["value"] | null = null;
  for (let i = lastVisibleIdx; i >= firstVisibleIdx; i--) {
    const v = data[i]?.value;
    if (v) {
      value = v;
      break;
    }
  }
  if (!value) return;

  const rgb = regimeToRgb(theme, value.regime, value.label);
  // Treat empty string the same as missing — upstream normalizers sometimes
  // emit `""` for "no label", and `??` would otherwise produce `" · 72%"`
  // or a blank pill.
  const text = value.label && value.label.length > 0 ? value.label : `regime ${value.regime}`;
  const conf = regimeConfidence(value);
  const display = conf != null ? `${text} · ${Math.round(conf * 100)}%` : text;

  ctx.save();
  ctx.font = canvasFont(11, fontFamily, "bold");
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  const padX = 8;
  const padY = 4;
  const metrics = ctx.measureText(display);
  const textW = metrics.width;
  const textH = 11;
  const pillX = pane.x + 8;
  const pillY = pane.y + 8;
  const pillW = textW + padX * 2;
  const pillH = textH + padY * 2;

  // Pill background — saturated regime tint with rounded corners.
  ctx.fillStyle = `rgba(${rgb},0.85)`;
  roundRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fill();

  // White text, unless the theme's candle colour is too light for it
  ctx.fillStyle = rgb === RANGING ? "#fff" : pickReadableTextColor(`rgb(${rgb})`);
  ctx.fillText(display, pillX + padX, pillY + padY);
  ctx.restore();
}

// ---- Factory ----

const DEFAULT_OPTIONS: Required<RegimeHeatmapOptions> = {
  showBadge: true,
};

function resolveOptions(options: RegimeHeatmapOptions = {}): Required<RegimeHeatmapOptions> {
  return { ...DEFAULT_OPTIONS, ...options };
}

/**
 * Create a PrimitivePlugin that renders regime heatmap background.
 *
 * @param data - Series data from hmmRegimes() or any compatible shape
 * @param options - Visual customization (badge on/off, etc.)
 * @returns PrimitivePlugin to register via chart.registerPrimitive()
 */
export function createRegimeHeatmap(
  data: readonly RegimeDataPoint[],
  options: RegimeHeatmapOptions = {},
): PrimitivePlugin<RegimeHeatmapState> {
  return definePrimitive<RegimeHeatmapState>({
    name: "regimeHeatmap",
    pane: "main",
    zOrder: "below",
    defaultState: { data, options: resolveOptions(options) },
    render: renderRegimeHeatmap,
    renderAbove: renderRegimeOverlay,
  });
}

// ---- Convenience connector ----

type RegimeHeatmapHandle = {
  /** Update with new regime data */
  update(data: readonly RegimeDataPoint[], options?: RegimeHeatmapOptions): void;
  /** Remove the heatmap from the chart */
  remove(): void;
};

/**
 * Connect regime heatmap to a chart instance.
 *
 * @param chart - ChartInstance to attach to
 * @param data - Series data from hmmRegimes()
 * @param options - Visual customization (badge on/off, etc.)
 * @returns Handle for updating or removing the heatmap
 */
export function connectRegimeHeatmap(
  chart: ChartInstance,
  data: readonly RegimeDataPoint[],
  options: RegimeHeatmapOptions = {},
): RegimeHeatmapHandle {
  // Track the last-applied options so a host that toggles the badge once
  // (`handle.update(data, { showBadge: false })`) and then keeps streaming
  // data (`handle.update(nextData)`) doesn't see the toggle silently revert
  // to the original options on the next refresh.
  let appliedOptions = options;
  chart.registerPrimitive(createRegimeHeatmap(data, appliedOptions));

  return {
    update(newData: readonly RegimeDataPoint[], newOptions?: RegimeHeatmapOptions) {
      if (newOptions !== undefined) appliedOptions = newOptions;
      chart.registerPrimitive(createRegimeHeatmap(newData, appliedOptions));
    },
    remove() {
      chart.removePrimitive("regimeHeatmap");
    },
  };
}
