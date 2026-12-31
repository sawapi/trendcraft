/**
 * Andrew's Pitchfork Plugin — Renders three parallel trend lines from a
 * median pivot (P0) through the midpoint of two subsequent swings (P1, P2).
 *
 * Unlike the drawing-level `trendline` type, the pitchfork uses three swing
 * anchors directly and extends forward indefinitely, so a dedicated primitive
 * plugin is the natural fit rather than a static drawing.
 *
 * Each anchor sits at the chart's candle with its `time` when it has one,
 * so swings found on other candles than the chart's (a longer history)
 * still line up; the pitchfork is not drawn when an anchor's time matches
 * no candle. Without a time, `index` is the candle index on the chart.
 *
 * @example
 * ```typescript
 * import { createChart, connectAndrewsPitchfork } from '@trendcraft/chart';
 * import { getAlternatingSwingPoints } from 'trendcraft';
 *
 * const chart = createChart(el);
 * chart.setCandles(candles);
 *
 * // Each swing carries its `index`, `time` and `price`.
 * const last3 = getAlternatingSwingPoints(candles, 3, { leftBars: 10, rightBars: 10 });
 * if (last3.length === 3) {
 *   const [p0, p1, p2] = last3;
 *   connectAndrewsPitchfork(chart, { p0, p1, p2 });
 * }
 * ```
 */

import { indexedOnChart } from "../core/align-to-candles";
import { withPaneClip } from "../core/draw-helper";
import { canvasFont } from "../core/font";
import type { PrimitivePlugin, PrimitiveRenderContext } from "../core/plugin-types";
import { definePrimitive } from "../core/plugin-types";
import type { ChartInstance } from "../core/types";

// ---- Public types ----

export type PitchforkAnchor = {
  /** Candle index (0-based) along the chart's x-axis, used when `time` is not set. */
  index: number;
  /** Time of the anchor's bar; places it at the chart's candle with this time. */
  time?: number;
  /** Price value along the y-axis. */
  price: number;
};

export type PitchforkAnchors = {
  p0: PitchforkAnchor;
  p1: PitchforkAnchor;
  p2: PitchforkAnchor;
};

export type AndrewsPitchforkState = {
  anchors: PitchforkAnchors;
  /** Stroke color for the three parallel lines (rgba or named). */
  color?: string;
  /** Fill color for the area between upper and lower handles. */
  fillColor?: string;
  /**
   * Whether to draw "ML" / "UML" / "LML" labels at the right edge of each
   * line. Default `true`. Helpful for distinguishing the three parallel
   * lines, especially on screenshots and shallow slopes where the colors
   * alone aren't enough.
   */
  showLabels?: boolean;
  /**
   * Whether to draw the 0.25 / 0.75 half-lines (parallel intermediate lines
   * sitting halfway between the median and each handle). Default `false`
   * — opt-in because on tight ranges they can clutter the view. Heavy
   * pitchfork users use these as finer support / resistance levels.
   */
  showHalfLines?: boolean;
  /** Override the label text color. Defaults to `color`. */
  labelColor?: string;
  /** Override the half-line stroke color. Defaults to `color`. */
  halfLineColor?: string;
};

// ---- Render ----

function renderAndrewsPitchfork(
  { ctx, pane, timeScale, priceScale, dataLayer, fontFamily }: PrimitiveRenderContext,
  state: AndrewsPitchforkState,
): void {
  const anchors = indexedOnChart([state.anchors.p0, state.anchors.p1, state.anchors.p2], dataLayer);
  if (!anchors) return;
  const [p0, p1, p2] = anchors;

  const x0 = timeScale.indexToX(p0.index);
  const x1 = timeScale.indexToX(p1.index);
  const x2 = timeScale.indexToX(p2.index);

  const y0 = priceScale.priceToY(p0.price);
  const y1 = priceScale.priceToY(p1.price);
  const y2 = priceScale.priceToY(p2.price);

  // Midpoint of P1-P2 in pixel space
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;

  // Median line: P0 → midpoint, extended to the right edge
  const rightEdgeX = pane.x + pane.width;
  const dxMed = midX - x0;
  const dyMed = midY - y0;
  if (dxMed === 0) return; // Degenerate: anchors too close vertically

  const extendRatio = (rightEdgeX - x0) / dxMed;
  const medianEndX = x0 + dxMed * extendRatio;
  const medianEndY = y0 + dyMed * extendRatio;

  // Upper handle: parallel to median, passing through whichever of P1/P2 is higher
  // (lower Y value in pixel space since Y grows downward).
  const upperAnchorX = y1 < y2 ? x1 : x2;
  const upperAnchorY = y1 < y2 ? y1 : y2;
  const lowerAnchorX = y1 < y2 ? x2 : x1;
  const lowerAnchorY = y1 < y2 ? y2 : y1;

  // Parallel line through (ax, ay) with same direction as median: end at rightEdgeX.
  const upperEndX = rightEdgeX;
  const upperEndY = upperAnchorY + (dyMed / dxMed) * (rightEdgeX - upperAnchorX);
  const lowerEndX = rightEdgeX;
  const lowerEndY = lowerAnchorY + (dyMed / dxMed) * (rightEdgeX - lowerAnchorX);

  withPaneClip(ctx, pane, () => {
    const stroke = state.color ?? "rgba(100,149,237,0.9)";
    const fill = state.fillColor ?? "rgba(100,149,237,0.08)";

    // Fill the region between upper and lower handles (from their anchor points forward).
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(upperAnchorX, upperAnchorY);
    ctx.lineTo(upperEndX, upperEndY);
    ctx.lineTo(lowerEndX, lowerEndY);
    ctx.lineTo(lowerAnchorX, lowerAnchorY);
    ctx.closePath();
    ctx.fill();

    // Handle connector (P1 ↔ P2 short dashed segment)
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Median line (solid)
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(medianEndX, medianEndY);
    ctx.stroke();

    // Upper + lower handle lines (solid, thinner)
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(upperAnchorX, upperAnchorY);
    ctx.lineTo(upperEndX, upperEndY);
    ctx.moveTo(lowerAnchorX, lowerAnchorY);
    ctx.lineTo(lowerEndX, lowerEndY);
    ctx.stroke();

    // Optional 0.25 / 0.75 half-lines. Geometric trick: a parallel line
    // through the midpoint of (P0, upperAnchor) is exactly halfway between
    // the median and the upper handle (and similarly for the lower side).
    if (state.showHalfLines) {
      const halfUpperX = (x0 + upperAnchorX) / 2;
      const halfUpperY = (y0 + upperAnchorY) / 2;
      const halfLowerX = (x0 + lowerAnchorX) / 2;
      const halfLowerY = (y0 + lowerAnchorY) / 2;
      const slope = dyMed / dxMed;
      const halfUpperEndY = halfUpperY + slope * (rightEdgeX - halfUpperX);
      const halfLowerEndY = halfLowerY + slope * (rightEdgeX - halfLowerX);

      ctx.strokeStyle = state.halfLineColor ?? stroke;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(halfUpperX, halfUpperY);
      ctx.lineTo(rightEdgeX, halfUpperEndY);
      ctx.moveTo(halfLowerX, halfLowerY);
      ctx.lineTo(rightEdgeX, halfLowerEndY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Right-edge labels for the three parallel lines.
    if (state.showLabels !== false) {
      ctx.fillStyle = state.labelColor ?? stroke;
      ctx.font = canvasFont(10, fontFamily);
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText("UML", rightEdgeX - 4, upperEndY);
      ctx.fillText("ML", rightEdgeX - 4, medianEndY);
      ctx.fillText("LML", rightEdgeX - 4, lowerEndY);
    }

    // Small anchor dots
    ctx.fillStyle = stroke;
    for (const [ax, ay] of [
      [x0, y0],
      [x1, y1],
      [x2, y2],
    ]) {
      ctx.beginPath();
      ctx.arc(ax, ay, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

// ---- Factory ----

/** Visual options accepted by `createAndrewsPitchfork` / `connectAndrewsPitchfork`. */
export type AndrewsPitchforkOptions = Omit<AndrewsPitchforkState, "anchors">;

/**
 * Create the primitive that draws Andrew's Pitchfork: a median line from the
 * first swing through the midpoint of the next two, and its two parallels.
 * Register the result with `chart.registerPrimitive()`, or use
 * {@link connectAndrewsPitchfork}, which does it for you.
 *
 * @param anchors - The three swings, oldest first
 * @param options - Colors and other display options
 */
export function createAndrewsPitchfork(
  anchors: PitchforkAnchors,
  options: AndrewsPitchforkOptions = {},
): PrimitivePlugin<AndrewsPitchforkState> {
  return definePrimitive<AndrewsPitchforkState>({
    name: "andrewsPitchfork",
    pane: "main",
    // Lines and labels: drawn over the candles, which would hide them.
    zOrder: "above",
    defaultState: { anchors, ...options },
    render: renderAndrewsPitchfork,
  });
}

// ---- Convenience connector ----

type AndrewsPitchforkHandle = {
  update(anchors: PitchforkAnchors, options?: AndrewsPitchforkOptions): void;
  remove(): void;
};

/**
 * Draw Andrew's Pitchfork on a chart: a median line from the first swing
 * through the midpoint of the next two, and its two parallels.
 *
 * @param chart - Chart to draw on
 * @param anchors - The three swings, oldest first
 * @param options - Colors and other display options; also used by an `update()` that passes none
 * @returns Handle with `update()` to replace the anchors and `remove()` to take the pitchfork off the chart
 *
 * @example
 * ```typescript
 * import { getAlternatingSwingPoints } from 'trendcraft';
 *
 * const [p0, p1, p2] = getAlternatingSwingPoints(candles, 3, { leftBars: 10, rightBars: 10 });
 * if (p2) connectAndrewsPitchfork(chart, { p0, p1, p2 });
 * ```
 */
export function connectAndrewsPitchfork(
  chart: ChartInstance,
  anchors: PitchforkAnchors,
  options: AndrewsPitchforkOptions = {},
): AndrewsPitchforkHandle {
  chart.registerPrimitive(createAndrewsPitchfork(anchors, options));

  return {
    update(newAnchors, newOptions) {
      chart.registerPrimitive(createAndrewsPitchfork(newAnchors, newOptions ?? options));
    },
    remove() {
      chart.removePrimitive("andrewsPitchfork");
    },
  };
}
