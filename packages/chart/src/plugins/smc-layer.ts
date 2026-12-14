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

import { withPaneClip } from "../core/draw-helper";
import { canvasFont } from "../core/font";
import type { PrimitivePlugin, PrimitiveRenderContext } from "../core/plugin-types";
import { definePrimitive } from "../core/plugin-types";
import type { ChartInstance, DataPoint } from "../core/types";
import { buildSmcState, placeSmcState } from "./smc-adapter";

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
};

// ---- Colors ----

const BULLISH_RGB = "38,166,154";
const BEARISH_RGB = "239,83,80";
const BOS_BULLISH_RGB = "38,166,154";
const BOS_BEARISH_RGB = "239,83,80";
const FVG_BULLISH_RGB = "33,150,243";
const FVG_BEARISH_RGB = "255,152,0";
const SWEEP_BULLISH_RGB = "38,166,154";
const SWEEP_BEARISH_RGB = "239,83,80";

// ---- Render helpers ----

// Zones draw in two passes: `labels` false for the fill and border (under
// the candles), true for the label (over them).
function renderOrderBlocks(
  ctx: CanvasRenderingContext2D,
  zones: readonly SmcZone[],
  timeScale: PrimitiveRenderContext["timeScale"],
  priceScale: PrimitiveRenderContext["priceScale"],
  fontFamily: string,
  labels: boolean,
): void {
  ctx.font = canvasFont(9, fontFamily);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  for (const zone of zones) {
    const startX = timeScale.indexToX(zone.startIndex);
    const endX =
      zone.endIndex !== null
        ? timeScale.indexToX(zone.endIndex)
        : timeScale.indexToX(timeScale.endIndex);
    const topY = priceScale.priceToY(zone.high);
    const bottomY = priceScale.priceToY(zone.low);
    const w = endX - startX;
    const h = bottomY - topY;

    if (w <= 0 || h <= 0) continue;

    const rgb = zone.type === "bullish" ? BULLISH_RGB : BEARISH_RGB;

    if (!labels) {
      const alpha = zone.mitigated ? 0.05 : 0.08 + (zone.strength / 100) * 0.1;

      // Fill
      ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
      ctx.fillRect(startX, topY, w, h);

      // Border
      ctx.strokeStyle = `rgba(${rgb},${zone.mitigated ? 0.15 : 0.4})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(startX, topY, w, h);
      continue;
    }

    // Top-left label: "Bull OB" or "Bear OB", so the direction reads without
    // relying on color ("BB" alone is easily read as a breaker block). The
    // mitigation tag distinguishes used blocks at a glance without changing
    // the color palette.
    const label = zone.type === "bullish" ? "Bull OB" : "Bear OB";
    const text = zone.mitigated ? `${label} ✕` : label;
    ctx.fillStyle = `rgba(${rgb},${zone.mitigated ? 0.45 : 0.85})`;
    ctx.fillText(text, startX + 3, topY + 2);
  }
}

function renderFvgZones(
  ctx: CanvasRenderingContext2D,
  zones: readonly SmcZone[],
  timeScale: PrimitiveRenderContext["timeScale"],
  priceScale: PrimitiveRenderContext["priceScale"],
  fontFamily: string,
  labels: boolean,
  midline = false,
): void {
  ctx.font = canvasFont(9, fontFamily);
  ctx.textAlign = "right";
  ctx.textBaseline = "top";

  for (const zone of zones) {
    const startX = timeScale.indexToX(zone.startIndex);
    const endX =
      zone.endIndex !== null
        ? timeScale.indexToX(zone.endIndex)
        : timeScale.indexToX(timeScale.endIndex);
    const topY = priceScale.priceToY(zone.high);
    const bottomY = priceScale.priceToY(zone.low);
    const w = endX - startX;
    const h = bottomY - topY;

    if (w <= 0 || h <= 0) continue;

    const rgb = zone.type === "bullish" ? FVG_BULLISH_RGB : FVG_BEARISH_RGB;

    if (!labels) {
      // Fill
      ctx.fillStyle = `rgba(${rgb},${zone.mitigated ? 0.04 : 0.1})`;
      ctx.fillRect(startX, topY, w, h);

      // Dashed border
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = `rgba(${rgb},${zone.mitigated ? 0.15 : 0.35})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(startX, topY, w, h);
      if (midline) {
        ctx.setLineDash([2, 3]);
        horizontalLine(ctx, startX, endX, (topY + bottomY) / 2);
      }
      ctx.restore();
      continue;
    }

    // Top-right label "FVG" — placed opposite of OB labels (top-left) so
    // they don't collide when an OB and an FVG overlap on the same bar.
    const text = zone.mitigated ? "FVG ✕" : "FVG";
    ctx.fillStyle = `rgba(${rgb},${zone.mitigated ? 0.45 : 0.85})`;
    ctx.fillText(text, endX - 3, topY + 2);
  }
}

function horizontalLine(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
}

function renderSweepMarkers(
  ctx: CanvasRenderingContext2D,
  markers: readonly SmcMarker[],
  timeScale: PrimitiveRenderContext["timeScale"],
  priceScale: PrimitiveRenderContext["priceScale"],
  fontFamily: string,
  levels: boolean,
): void {
  const size = 5;
  ctx.font = canvasFont(9, fontFamily);
  ctx.textAlign = "center";

  for (const marker of markers) {
    const x = timeScale.indexToX(marker.index);
    const y = priceScale.priceToY(marker.price);
    const rgb = marker.type === "bullish" ? SWEEP_BULLISH_RGB : SWEEP_BEARISH_RGB;

    // Dotted line at the swept level, from the swing bar that set it to the sweep.
    const { level, levelIndex } = marker;
    if (levels && level !== undefined && levelIndex !== undefined && levelIndex < marker.index) {
      ctx.save();
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = `rgba(${rgb},0.7)`;
      ctx.lineWidth = 1;
      horizontalLine(ctx, timeScale.indexToX(levelIndex), x, priceScale.priceToY(level));
      ctx.restore();
    }

    // Triangle marker
    ctx.fillStyle = `rgba(${rgb},0.8)`;
    ctx.beginPath();
    if (marker.type === "bullish") {
      // Up triangle (swept low → bullish signal). The bar swept *sell-side*
      // liquidity (stops below recent lows) and reversed up: a
      // Sell-Side Liquidity (SSL) sweep.
      ctx.moveTo(x, y - size);
      ctx.lineTo(x - size, y + size);
      ctx.lineTo(x + size, y + size);
    } else {
      // Down triangle (swept high → bearish signal). The bar swept
      // *buy-side* liquidity (stops above recent highs): a Buy-Side
      // Liquidity (BSL) sweep.
      ctx.moveTo(x, y + size);
      ctx.lineTo(x - size, y - size);
      ctx.lineTo(x + size, y - size);
    }
    ctx.closePath();
    ctx.fill();

    // Side label below the down triangle / above the up triangle.
    const label = marker.type === "bullish" ? "SSL" : "BSL";
    ctx.fillStyle = `rgba(${rgb},0.95)`;
    if (marker.type === "bullish") {
      // Up arrow points up; label sits below the triangle.
      ctx.textBaseline = "top";
      ctx.fillText(label, x, y + size + 2);
    } else {
      // Down arrow points down; label sits above the triangle.
      ctx.textBaseline = "bottom";
      ctx.fillText(label, x, y - size - 2);
    }
  }
}

function renderBosLevels(
  ctx: CanvasRenderingContext2D,
  levels: readonly SmcLevel[],
  timeScale: PrimitiveRenderContext["timeScale"],
  priceScale: PrimitiveRenderContext["priceScale"],
  _theme: PrimitiveRenderContext["theme"],
  fontFamily: string,
): void {
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1;

  for (const level of levels) {
    const startX = timeScale.indexToX(level.startIndex);
    const endX =
      level.endIndex !== null
        ? timeScale.indexToX(level.endIndex)
        : timeScale.indexToX(Math.min(level.startIndex + 50, timeScale.endIndex));
    const y = priceScale.priceToY(level.price);
    const rgb = level.type === "bullish" ? BOS_BULLISH_RGB : BOS_BEARISH_RGB;

    // Dashed line
    ctx.strokeStyle = `rgba(${rgb},0.6)`;
    ctx.beginPath();
    ctx.moveTo(startX, y);
    ctx.lineTo(endX, y);
    ctx.stroke();

    // Label
    ctx.fillStyle = `rgba(${rgb},0.8)`;
    ctx.font = canvasFont(9, fontFamily);
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(level.label, startX + 3, y - 2);
  }

  ctx.restore();
}

// ---- Main render ----

/** Order block and FVG fills: drawn under the candles, as a background. */
function renderSmcLayer(
  context: PrimitiveRenderContext,
  smcState: SmcState,
  options: SmcLayerOptions,
): void {
  const { ctx, pane, timeScale, priceScale, fontFamily } = context;
  const state = placeSmcState(smcState, context.dataLayer);

  withPaneClip(ctx, pane, () => {
    renderOrderBlocks(ctx, state.orderBlocks, timeScale, priceScale, fontFamily, false);
    renderFvgZones(
      ctx,
      state.fvgZones,
      timeScale,
      priceScale,
      fontFamily,
      false,
      options.showFvgMidline,
    );
  });
}

/**
 * Zone labels, BOS/CHoCH levels and sweep markers: drawn over the candles,
 * which would otherwise hide them where they sit on a bar.
 */
function renderSmcAnnotations(
  context: PrimitiveRenderContext,
  smcState: SmcState,
  options: SmcLayerOptions,
): void {
  const { ctx, pane, timeScale, priceScale, theme, fontFamily } = context;
  const state = placeSmcState(smcState, context.dataLayer);

  withPaneClip(ctx, pane, () => {
    renderOrderBlocks(ctx, state.orderBlocks, timeScale, priceScale, fontFamily, true);
    renderFvgZones(ctx, state.fvgZones, timeScale, priceScale, fontFamily, true);

    // BOS levels
    if (state.bosLevels.length > 0) {
      renderBosLevels(ctx, state.bosLevels, timeScale, priceScale, theme, fontFamily);
    }

    // Sweep markers (highest visual priority)
    if (state.sweepMarkers.length > 0) {
      renderSweepMarkers(
        ctx,
        state.sweepMarkers,
        timeScale,
        priceScale,
        fontFamily,
        options.showSweepLevels !== false,
      );
    }
  });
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
  return definePrimitive<SmcState>({
    name: "smcLayer",
    pane: "main",
    zOrder: "below",
    defaultState: state,
    render: (context, s) => renderSmcLayer(context, s, options),
    renderAbove: (context, s) => renderSmcAnnotations(context, s, options),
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
  const state = buildSmcState(sources);
  chart.registerPrimitive(createSmcLayer(state, options));

  return {
    update(newSources: SmcLayerSources) {
      const newState = buildSmcState(newSources);
      chart.registerPrimitive(createSmcLayer(newState, options));
    },
    remove() {
      chart.removePrimitive("smcLayer");
    },
  };
}
