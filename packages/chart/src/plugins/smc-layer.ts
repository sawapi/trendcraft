/**
 * SMC (Smart Money Concepts) Visual Layer Plugin.
 *
 * Renders Order Blocks, Fair Value Gaps, Liquidity Sweeps, and
 * Break of Structure as a single composite PrimitivePlugin. The zones draw
 * under the candles; their labels, the BOS/CHoCH levels and the sweep
 * markers (with a line at the level each sweep took) draw over them.
 *
 * @example
 * ```typescript
 * import { createChart, connectSmcLayer } from '@trendcraft/chart';
 * import { orderBlock, fairValueGap, liquiditySweep, breakOfStructure, changeOfCharacter } from 'trendcraft';
 *
 * const chart = createChart(el);
 * chart.setCandles(candles);
 * const handle = connectSmcLayer(chart, {
 *   orderBlocks: orderBlock(candles),
 *   fvgs: fairValueGap(candles, { minGapAtr: 0.25 }), // skip hairline gaps
 *   sweeps: liquiditySweep(candles),
 *   bos: breakOfStructure(candles),
 *   choch: changeOfCharacter(candles),  // optional — trend-reversing breaks only
 * }, { showFvgMidline: true });
 * // Later: handle.remove();
 * ```
 */

import { directionRgb } from "../core/color-utils";
import { withPaneClip } from "../core/draw-helper";
import type { PrimitivePlugin, PrimitiveRenderContext } from "../core/plugin-types";
import { definePrimitive } from "../core/plugin-types";
import type { ChartInstance, DataPoint, ThemeColors } from "../core/types";
import { buildSmcState, placeSmcState } from "./smc-adapter";
import { drawSmcLabels } from "./smc-labels";

// ---- Public types ----

export type SmcZone = {
  type: "bullish" | "bearish";
  high: number;
  low: number;
  startIndex: number;
  /** null = extends to current visible end */
  endIndex: number | null;
  /**
   * Time of the bar at `startIndex`. When set, the zone starts at the
   * chart's candle with this time instead of at `startIndex`, so data
   * computed on other candles than the chart's still lines up. A zone
   * whose time matches no candle is not drawn.
   */
  startTime?: number;
  /** Time of the bar at `endIndex`, used as `startTime` is. */
  endTime?: number | null;
  /** 0-100, affects alpha intensity */
  strength: number;
  mitigated: boolean;
};

export type SmcMarker = {
  type: "bullish" | "bearish";
  index: number;
  /** Time of the bar at `index`, used as `SmcZone.startTime` is. */
  time?: number;
  price: number;
  label: string;
  /** The level the sweep took (the swing high or low). */
  level?: number;
  /**
   * Bar index of the swing that set `level`. With both set, a dotted line
   * runs at `level` from this bar to the sweep bar, so the raided level
   * shows and not only the wick that raided it.
   */
  levelIndex?: number;
  /** Time of the bar at `levelIndex`, used as `SmcZone.startTime` is. */
  levelTime?: number;
};

export type SmcLevel = {
  type: "bullish" | "bearish";
  price: number;
  startIndex: number;
  /** null = extends to current visible end */
  endIndex: number | null;
  /** Time of the bar at `startIndex`, used as `SmcZone.startTime` is. */
  startTime?: number;
  /** Time of the bar at `endIndex`, used as `SmcZone.startTime` is. */
  endTime?: number | null;
  label: string;
};

export type SmcState = {
  orderBlocks: SmcZone[];
  fvgZones: SmcZone[];
  sweepMarkers: SmcMarker[];
  bosLevels: SmcLevel[];
};

/** Display options for the SMC layer. */
export type SmcLayerOptions = {
  /**
   * Draw a dashed line through the middle of each FVG, its 50% level
   * ("consequent encroachment"), which traders watch as the gap's fair
   * price (default: false).
   */
  showFvgMidline?: boolean;
  /**
   * Draw a dotted line at the level each liquidity sweep took, from the
   * swing bar that set it to the sweep bar (default: true). Needs sweeps
   * that carry the swing bar (`sweptLevelIndex`).
   */
  showSweepLevels?: boolean;
  /**
   * Which labels to draw (default: `"auto"`).
   *
   * - `"auto"` — the ones that fit without covering a candle, a BOS / CHoCH or
   *   swept-level line, a sweep marker or another label. A label moves to
   *   another corner or along its edge to fit. When there is no room for all,
   *   unused order blocks come first, then BOS / CHoCH, sweeps, open FVGs, used
   *   order blocks and filled FVGs. Zooming in brings back the ones left out.
   *   Candles count with the open, high, low and close given to the chart, also
   *   where it draws them as a line or as Heikin-Ashi bars.
   * - `"all"` — every label, at its usual place, overlapping or not.
   * - `"none"` — no labels.
   *
   * The zones, lines and markers draw either way.
   */
  labels?: "auto" | "all" | "none";
};

// ---- Render helpers ----

/** Color of an item by direction, as `r,g,b`. Gaps have their own pair. */
export function smcRgb(theme: ThemeColors, type: "bullish" | "bearish", gap = false): string {
  if (gap) return type === "bullish" ? "33,150,243" : "255,152,0";
  return directionRgb(theme, type === "bullish");
}

/** Left and right end of a level's line, in pixels. */
export function levelSpan(
  level: SmcLevel,
  timeScale: PrimitiveRenderContext["timeScale"],
): [startX: number, endX: number] {
  const end = level.endIndex ?? Math.min(level.startIndex + 50, timeScale.endIndex);
  return [timeScale.indexToX(level.startIndex), timeScale.indexToX(end)];
}

/** First bar and price of the line at the level a sweep took, if it has one. */
export function sweptLine({ index, level, levelIndex }: SmcMarker): [number, number] | null {
  return level !== undefined && levelIndex !== undefined && levelIndex < index
    ? [levelIndex, level]
    : null;
}

/** Half the width and height of a sweep marker, in pixels. */
export const SWEEP_SIZE = 5;

function renderZones(
  { ctx, timeScale, priceScale, theme }: PrimitiveRenderContext,
  zones: readonly SmcZone[],
  gaps: boolean,
  midline = false,
): void {
  ctx.save();
  ctx.lineWidth = 1;
  for (const zone of zones) {
    const startX = timeScale.indexToX(zone.startIndex);
    const endX = timeScale.indexToX(zone.endIndex ?? timeScale.endIndex);
    const topY = priceScale.priceToY(zone.high);
    const bottomY = priceScale.priceToY(zone.low);
    const w = endX - startX;
    const h = bottomY - topY;

    if (w <= 0 || h <= 0) continue;

    const { mitigated } = zone;
    const rgb = smcRgb(theme, zone.type, gaps);
    const base = gaps ? 0.1 : 0.08 + (zone.strength / 100) * 0.1;
    const used = gaps ? 0.04 : 0.05;

    ctx.fillStyle = `rgba(${rgb},${(mitigated ? used : base).toFixed(3)})`;
    ctx.fillRect(startX, topY, w, h);

    // Order blocks have a solid border, gaps a dashed one.
    ctx.setLineDash(gaps ? [4, 3] : []);
    ctx.strokeStyle = `rgba(${rgb},${mitigated ? 0.15 : gaps ? 0.35 : 0.4})`;
    ctx.strokeRect(startX, topY, w, h);
    if (midline) {
      ctx.setLineDash([2, 3]);
      horizontalLine(ctx, startX, endX, (topY + bottomY) / 2);
    }
  }
  ctx.restore();
}

function horizontalLine(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
}

function renderSweepMarkers(
  { ctx, timeScale, priceScale, theme }: PrimitiveRenderContext,
  markers: readonly SmcMarker[],
  levels: boolean,
): void {
  for (const marker of markers) {
    const x = timeScale.indexToX(marker.index);
    const y = priceScale.priceToY(marker.price);
    const rgb = smcRgb(theme, marker.type);

    // Dotted line at the swept level, from the swing bar that set it to the sweep.
    const line = levels && sweptLine(marker);
    if (line) {
      ctx.save();
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = `rgba(${rgb},0.7)`;
      ctx.lineWidth = 1;
      horizontalLine(ctx, timeScale.indexToX(line[0]), x, priceScale.priceToY(line[1]));
      ctx.restore();
    }

    // Up triangle for a swept low (bullish), down triangle for a swept high.
    const tip = marker.type === "bullish" ? -SWEEP_SIZE : SWEEP_SIZE;
    ctx.fillStyle = `rgba(${rgb},0.8)`;
    ctx.beginPath();
    ctx.moveTo(x, y + tip);
    ctx.lineTo(x - SWEEP_SIZE, y - tip);
    ctx.lineTo(x + SWEEP_SIZE, y - tip);
    ctx.closePath();
    ctx.fill();
  }
}

function renderBosLevels(
  { ctx, timeScale, priceScale, theme }: PrimitiveRenderContext,
  levels: readonly SmcLevel[],
): void {
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1;
  for (const level of levels) {
    ctx.strokeStyle = `rgba(${smcRgb(theme, level.type)},0.6)`;
    horizontalLine(ctx, ...levelSpan(level, timeScale), priceScale.priceToY(level.price));
  }
  ctx.restore();
}

// ---- Factory ----

/**
 * Create a PrimitivePlugin that renders SMC visual layer.
 *
 * @param state - Pre-built SmcState (use buildSmcState from smc-adapter)
 * @param options - Display options
 * @returns PrimitivePlugin to register via chart.registerPrimitive()
 */
export function createSmcLayer(
  state: SmcState,
  options: SmcLayerOptions = {},
): PrimitivePlugin<SmcState> {
  return smcLayer(state, options, { spots: new Map() });
}

/** The label spots of the last frame, which the labels keep while they can. */
type LabelMemory = { spots: Map<string, number> };

function smcLayer(
  state: SmcState,
  options: SmcLayerOptions,
  memory: LabelMemory,
): PrimitivePlugin<SmcState> {
  return definePrimitive<SmcState>({
    name: "smcLayer",
    pane: "main",
    zOrder: "below",
    defaultState: state,
    // Order block and FVG fills: under the candles, as a background.
    render: (context, s) => {
      const placed = placeSmcState(s, context.dataLayer);
      withPaneClip(context.ctx, context.pane, () => {
        renderZones(context, placed.orderBlocks, false);
        renderZones(context, placed.fvgZones, true, options.showFvgMidline);
      });
    },
    // Levels, sweep markers and labels: over the candles, which would
    // otherwise hide them where they sit on a bar.
    renderAbove: (context, s) => {
      const placed = placeSmcState(s, context.dataLayer);
      withPaneClip(context.ctx, context.pane, () => {
        renderBosLevels(context, placed.bosLevels);
        renderSweepMarkers(context, placed.sweepMarkers, options.showSweepLevels !== false);
        if (options.labels !== "none") {
          memory.spots = drawSmcLabels(context, placed, options, memory.spots);
        }
      });
    },
  });
}

// ---- Convenience connector ----

type SmcLayerSources = {
  orderBlocks?: readonly DataPoint<unknown>[];
  fvgs?: readonly DataPoint<unknown>[];
  sweeps?: readonly DataPoint<unknown>[];
  bos?: readonly DataPoint<unknown>[];
  /** Change of Character — same shape as `bos` but rendered with a "CHoCH" label. */
  choch?: readonly DataPoint<unknown>[];
};

type SmcLayerHandle = {
  /** Update with new indicator data */
  update(sources: SmcLayerSources): void;
  /** Remove the SMC layer from the chart */
  remove(): void;
};

/**
 * Connect SMC visual layer to a chart instance.
 * Accepts raw indicator outputs and handles conversion internally.
 *
 * @param chart - ChartInstance to attach to
 * @param sources - Raw indicator Series data
 * @param options - Display options, kept across `update()`
 * @returns Handle for updating or removing the layer
 */
export function connectSmcLayer(
  chart: ChartInstance,
  sources: SmcLayerSources,
  options: SmcLayerOptions = {},
): SmcLayerHandle {
  // Shared by every update, so labels stay put when a live bar comes in.
  const memory: LabelMemory = { spots: new Map() };
  const update = (newSources: SmcLayerSources) =>
    chart.registerPrimitive(smcLayer(buildSmcState(newSources), options, memory));
  update(sources);

  return {
    update,
    remove() {
      chart.removePrimitive("smcLayer");
    },
  };
}
