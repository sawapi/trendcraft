/**
 * DrawHelper — Lightweight drawing helper for plugin renderers.
 *
 * Wraps coordinate conversion, null-gap handling, and common canvas
 * patterns. The raw `ctx` is always available for advanced use.
 *
 * @example
 * ```typescript
 * render: ({ draw }) => {
 *   draw.line(values, { color: '#2196F3', lineWidth: 1.5 });
 *   draw.hline(100, { color: '#FF9800', dash: [4, 2] });
 *   draw.circle(42, 150.5, 3, { color: '#26a69a' });
 * }
 * ```
 */

import type { PriceScale, TimeScale } from "./scale";

/** Style options for stroke-based drawing methods */
export type StrokeStyle = {
  color: string;
  lineWidth?: number;
  dash?: number[];
};

/** Style options for fill-based drawing methods */
export type FillStyle = {
  color: string;
};

export class DrawHelper {
  public ctx: CanvasRenderingContext2D;
  public timeScale: TimeScale;
  public priceScale: PriceScale;

  constructor(ctx: CanvasRenderingContext2D, timeScale: TimeScale, priceScale: PriceScale) {
    this.ctx = ctx;
    this.timeScale = timeScale;
    this.priceScale = priceScale;
  }

  /** Update references for reuse across frames (avoids re-allocation) */
  reset(ctx: CanvasRenderingContext2D, timeScale: TimeScale, priceScale: PriceScale): void {
    this.ctx = ctx;
    this.timeScale = timeScale;
    this.priceScale = priceScale;
  }

  // ---- Coordinate conversion ----

  /** Convert bar index to x pixel */
  x(index: number): number {
    return this.timeScale.indexToX(index);
  }

  /** Convert price to y pixel */
  y(price: number): number {
    return this.priceScale.priceToY(price);
  }

  // ---- Visible range shorthand ----

  get startIndex(): number {
    return this.timeScale.startIndex;
  }
  get endIndex(): number {
    return this.timeScale.endIndex;
  }
  get barSpacing(): number {
    return this.timeScale.barSpacing;
  }

  // ---- Drawing methods ----

  /**
   * Draw a line with automatic null-gap handling.
   * Values are indexed by candle index (values[startIndex..endIndex]).
   */
  line(values: readonly (number | null)[], style: StrokeStyle): void {
    strokeNullableLine(this.ctx, values, this.timeScale, this.priceScale, style);
  }

  /**
   * Draw a filled rectangle in index/price space.
   * Covers from (index, priceTop) to (index + widthBars, priceBottom).
   */
  rect(
    index: number,
    priceTop: number,
    widthBars: number,
    priceBottom: number,
    fill: FillStyle,
    stroke?: StrokeStyle,
  ): void {
    const { ctx, timeScale, priceScale } = this;
    const x1 = timeScale.indexToX(index);
    const x2 = timeScale.indexToX(index + widthBars);
    const y1 = priceScale.priceToY(priceTop);
    const y2 = priceScale.priceToY(priceBottom);
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const w = Math.abs(x2 - x1);
    const h = Math.abs(y2 - y1);

    ctx.fillStyle = fill.color;
    ctx.fillRect(left, top, w, h);

    if (stroke) {
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.lineWidth ?? 1;
      ctx.setLineDash(stroke.dash ?? []);
      ctx.strokeRect(left, top, w, h);
      ctx.setLineDash([]);
    }
  }

  /**
   * Fill area between two value arrays (upper/lower bands).
   * Handles null gaps by segmenting.
   */
  fillBetween(
    upper: readonly (number | null)[],
    lower: readonly (number | null)[],
    fill: FillStyle,
  ): void {
    const { ctx, timeScale, priceScale } = this;
    const start = timeScale.startIndex;
    const end = timeScale.endIndex;
    const limit = Math.min(end, upper.length, lower.length);

    const segment: { x: number; uy: number; ly: number }[] = [];

    const flushSegment = () => {
      if (segment.length < 2) {
        segment.length = 0;
        return;
      }
      ctx.fillStyle = fill.color;
      ctx.beginPath();
      ctx.moveTo(segment[0].x, segment[0].uy);
      for (let j = 1; j < segment.length; j++) {
        ctx.lineTo(segment[j].x, segment[j].uy);
      }
      for (let j = segment.length - 1; j >= 0; j--) {
        ctx.lineTo(segment[j].x, segment[j].ly);
      }
      ctx.closePath();
      ctx.fill();
      segment.length = 0;
    };

    for (let i = start; i < limit; i++) {
      const u = upper[i];
      const l = lower[i];
      if (u === null || u === undefined || l === null || l === undefined) {
        flushSegment();
        continue;
      }
      segment.push({
        x: timeScale.indexToX(i),
        uy: priceScale.priceToY(u),
        ly: priceScale.priceToY(l),
      });
    }
    flushSegment();
  }

  /**
   * Draw a horizontal line across the full pane width at a given price.
   */
  hline(price: number, style: StrokeStyle): void {
    const { ctx, timeScale, priceScale } = this;
    const py = priceScale.priceToY(price);

    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.lineWidth ?? 1;
    ctx.setLineDash(style.dash ?? []);
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(timeScale.width, py);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /**
   * Draw a circle marker at (index, price). Radius is in pixels.
   */
  circle(index: number, price: number, radius: number, fill: FillStyle): void {
    const { ctx, timeScale, priceScale } = this;
    const px = timeScale.indexToX(index);
    const py = priceScale.priceToY(price);

    ctx.fillStyle = fill.color;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * Draw a text label at (index, price).
   */
  text(
    label: string,
    index: number,
    price: number,
    options?: {
      color?: string;
      font?: string;
      align?: CanvasTextAlign;
      baseline?: CanvasTextBaseline;
    },
  ): void {
    const { ctx, timeScale, priceScale } = this;
    const px = timeScale.indexToX(index);
    const py = priceScale.priceToY(price);

    if (options?.font) ctx.font = options.font;
    ctx.fillStyle = options?.color ?? "#d1d4dc";
    ctx.textAlign = options?.align ?? "center";
    ctx.textBaseline = options?.baseline ?? "bottom";
    ctx.fillText(label, px, py);
  }

  /**
   * Scoped block with automatic save/restore.
   * Ensures all canvas state changes (lineDash, transforms, etc.) are cleaned
   * up even if `fn` throws.
   */
  scope(fn: (ctx: CanvasRenderingContext2D) => void): void {
    this.ctx.save();
    try {
      fn(this.ctx);
    } finally {
      this.ctx.restore();
    }
  }
}

/**
 * Stroke a polyline over the currently-visible bar range, breaking the path
 * at any null/undefined sample (so indicators with warm-up gaps render as
 * disconnected segments rather than a line back to the origin).
 *
 * Shared by {@link DrawHelper.line} and the series renderers (band, line,
 * cloud) so the null-gap rule lives in exactly one place.
 */
export function strokeNullableLine(
  ctx: CanvasRenderingContext2D,
  values: readonly (number | null | undefined)[],
  timeScale: { startIndex: number; endIndex: number; indexToX: (i: number) => number },
  priceScale: { priceToY: (p: number) => number },
  style: StrokeStyle,
): void {
  const start = timeScale.startIndex;
  const end = Math.min(timeScale.endIndex, values.length);

  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.lineWidth ?? 1.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash(style.dash ?? []);

  let drawing = false;
  ctx.beginPath();
  for (let i = start; i < end; i++) {
    const val = values[i];
    if (val === null || val === undefined) {
      drawing = false;
      continue;
    }
    const px = timeScale.indexToX(i);
    const py = priceScale.priceToY(val);
    if (!drawing) {
      ctx.moveTo(px, py);
      drawing = true;
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

/**
 * Stroke a series of levels that hold for a run of bars, such as the pivot
 * levels of one day or week: each run of equal values is one flat segment
 * across the slots of its bars, and a change of value or a null starts a
 * new segment without a line joining the two levels.
 */
export function strokeLevelSegments(
  ctx: CanvasRenderingContext2D,
  values: readonly (number | null | undefined)[],
  timeScale: {
    startIndex: number;
    endIndex: number;
    barSpacing: number;
    indexToX: (i: number) => number;
  },
  priceScale: { priceToY: (p: number) => number },
  style: StrokeStyle,
): void {
  const start = Math.max(0, timeScale.startIndex);
  const end = Math.min(timeScale.endIndex, values.length);
  const half = timeScale.barSpacing / 2;

  ctx.strokeStyle = style.color;
  ctx.lineWidth = crispLineWidth(style.lineWidth ?? 1.5);
  ctx.lineCap = "butt";
  ctx.setLineDash(style.dash ?? []);

  ctx.beginPath();
  let i = start;
  while (i < end) {
    const val = values[i];
    if (val === null || val === undefined || !Number.isFinite(val)) {
      i++;
      continue;
    }
    let last = i;
    while (last + 1 < end && values[last + 1] === val) last++;
    // Whole pixels plus a half, so a 1px level stays one pixel wide.
    const y = snapLine(priceScale.priceToY(val));
    ctx.moveTo(timeScale.indexToX(i) - half, y);
    ctx.lineTo(timeScale.indexToX(last) + half, y);
    i = last + 1;
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

/** A `miterLimit` no drawing code would set; marks a level of the state stack */
const STATE_MARK = 1234.5;
const MAX_OPEN_SAVES = 4096;

/**
 * Run `fn`, then put the canvas state back as it was, even when `fn` throws or
 * leaves its own `save()` calls open. The canvas does not tell how deep its
 * state stack is, so the state under `fn` is marked, and restored down to.
 */
export function isolateCanvasState(ctx: CanvasRenderingContext2D, fn: () => void): void {
  const { miterLimit } = ctx;
  ctx.save();
  ctx.miterLimit = STATE_MARK;
  ctx.save();
  ctx.miterLimit = miterLimit;
  try {
    fn();
  } finally {
    // Bounded, for a `fn` that restored past the mark; high enough for one that
    // forgets a restore() on every visible bar
    for (let i = 0; i < MAX_OPEN_SAVES && ctx.miterLimit !== STATE_MARK; i++) ctx.restore();
    ctx.restore();
  }
}

/**
 * Clip the given canvas to a pane rect for the duration of `fn`.
 * Always pairs save/restore, even if `fn` throws.
 */
export function withPaneClip(
  ctx: CanvasRenderingContext2D,
  pane: { x: number; y: number; width: number; height: number },
  fn: () => void,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(pane.x, pane.y, pane.width, pane.height);
  ctx.clip();
  try {
    fn();
  } finally {
    ctx.restore();
  }
}

/**
 * Trace a rounded-rectangle path (`beginPath` → `closePath`) with corner
 * radius `r`. Leaves filling/stroking to the caller, so a caller can fill the
 * pill and then start a fresh path for an attached tail. Uses `quadraticCurveTo`
 * corners rather than the native `ctx.roundRect` for broad canvas-mock support.
 */
export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Horizontal extent of per-bar background fills (heatmaps, zone shading)
 * that never stack. Call the returned function once per bar, left to right,
 * with the bar's center x: it returns the fill's `[left, width]`, or `null`
 * to skip the bar.
 *
 * Bars wider than a pixel get their own span. Below a pixel per bar, a fill
 * drawn a full pixel wide would overlap its neighbours, and translucent fills
 * compound: at 0.3 px per bar each pixel was painted about three times, so a
 * 0.4 alpha shade came out nearly opaque. There, only the first bar in each
 * pixel column is drawn.
 */
export function barFillSpans(barSpacing: number): (x: number) => [number, number] | null {
  if (barSpacing >= 1) return (x) => [x - barSpacing / 2, barSpacing];
  let lastColumn = Number.NEGATIVE_INFINITY;
  return (x) => {
    const column = Math.floor(x);
    if (column === lastColumn) return null;
    lastColumn = column;
    return [column, 1];
  };
}

/**
 * Device pixels per unit of the pixel grid that bars and thin lines are
 * aligned to. At a whole pixel ratio a CSS pixel has whole device pixels, and
 * the grid is the CSS pixel (1). At a fractional one (1.25 and 1.5 are common
 * on Windows) its edges fall inside a device pixel, which is then drawn half
 * in the bar's colour: there the grid is the device pixel.
 */
export let gridRatio = 1;

/** Set the pixel ratio of the canvas about to be drawn. */
export function setPixelGrid(pixelRatio: number): void {
  gridRatio = Number.isInteger(pixelRatio) ? 1 : pixelRatio;
}

/** `v` moved to the nearest pixel edge; as it is at a whole pixel ratio. */
export function snapEdge(v: number): number {
  return gridRatio === 1 ? v : Math.round(v * gridRatio) / gridRatio;
}

/**
 * Centre of a thin line at `v`: the middle of a pixel, so a line of an odd
 * number of pixels ({@link crispLineWidth}) has sharp edges.
 */
export function snapLine(v: number): number {
  return (Math.round(v * gridRatio) + 0.5) / gridRatio;
}

/**
 * Width to draw a horizontal or vertical line of `width` CSS pixels with. At
 * a fractional pixel ratio, the nearest odd number of device pixels.
 */
export function crispLineWidth(width = 1): number {
  if (gridRatio === 1) return width;
  return (2 * Math.floor((width * gridRatio) / 2) + 1) / gridRatio;
}

/**
 * A bar width in whole pixels, odd so the bar has a middle pixel column.
 * The crosshair and the candle wick are thin lines at {@link snapLine}, i.e.
 * pixel column round(x); an odd-width bar starting at {@link barLeft} puts
 * that column exactly in its middle. An even width steps down by one (at
 * least 1). The result is in CSS pixels, so it can be below 1 at a fractional
 * pixel ratio.
 */
export function oddPixelWidth(width: number): number {
  const w = Math.max(1, Math.round(width * gridRatio));
  return (w % 2 === 0 ? w - 1 : w) / gridRatio;
}

/** Left edge of a bar of odd pixel width `w` centred on the column of `x`. */
export function barLeft(x: number, w: number): number {
  return (Math.round(x * gridRatio) - (Math.round(w * gridRatio) - 1) / 2) / gridRatio;
}
