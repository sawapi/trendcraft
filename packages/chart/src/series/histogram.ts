/**
 * Histogram Series Renderer
 * Renders vertical bars for volume, MACD histogram, etc.
 */

import { barLeft, gridRatio, oddPixelWidth } from "../core/draw-helper";
import type { PriceScale, TimeScale } from "../core/scale";
import type { CandleData, ThemeColors } from "../core/types";

export type HistogramRenderOptions = {
  /** Positive bar color */
  upColor: string;
  /** Negative bar color */
  downColor: string;
  /** Bar width as fraction of bar spacing (default: 0.6) */
  widthFraction?: number;
  /**
   * Whether the bar at `index` takes `downColor`. Default: the value is
   * below zero. A histogram whose bars are all positive but carry a
   * direction of their own (Weis Wave) passes its own test.
   */
  isDown?: (index: number, value: number) => boolean;
};

/**
 * Histogram bars of two colours, drawn with one `fillStyle` per colour. Bars
 * closer than a pixel overlap, so the bars of one colour that start in the
 * same pixel column fold into a single rect spanning them all: zoomed out to
 * 0.1px spacing, a frame draws one rect per column instead of one per bar.
 * Each bar touches the zero line, so the fold covers the pixels its bars did,
 * from the highest top to the lowest bottom. "Pixel" is one of the grid the
 * bars are aligned to: a device pixel at a fractional pixel ratio. There, bars
 * less than two pixels apart would leave a gap after every few bars, so each
 * one reaches to the next, as they touch on a whole ratio. Where a
 * column holds both colours, the taller rect is
 * drawn behind the shorter one, so both stay visible as they did when the
 * bars overlapped one by one.
 */
export class BarBatch {
  /**
   * Folded rects as x, width, top, bottom tuples, by layer and colour:
   * behind-up, behind-down, front-up, front-down.
   */
  private readonly _rects: number[][] = [[], [], [], []];
  private _col = Number.NaN;
  /** Per colour, the left edges of the first and the last bar in the column. */
  private readonly _first = [0, 0];
  private readonly _last = [0, 0];
  private readonly _top = [0, 0];
  private readonly _bottom = [0, 0];

  /** Whether a bar closes a gap of one pixel to the next one. */
  private readonly _dense: boolean;
  /** Colour of the last bar added. */
  private _k = 0;

  /** Bars of `_width`, `barSpacing` apart, both in CSS pixels. */
  constructor(
    private readonly _width: number,
    barSpacing: number,
  ) {
    this._dense = gridRatio !== 1 && barSpacing * gridRatio < 2;
    this._reset();
  }

  /** Add the bar at screen `x` (its left edge) from `top` to `bottom`. */
  add(x: number, top: number, bottom: number, down: boolean): void {
    const col = Math.round(x * gridRatio);
    if (col !== this._col) {
      // Two columns on with bars one pixel wide: one pixel would stay empty
      if (this._dense && col - this._col === 2) this._last[this._k] += 1 / gridRatio;
      this._flush();
      this._col = col;
    }
    const k = down ? 1 : 0;
    this._k = k;
    if (this._top[k] > this._bottom[k]) this._first[k] = x;
    this._last[k] = x;
    if (top < this._top[k]) this._top[k] = top;
    if (bottom > this._bottom[k]) this._bottom[k] = bottom;
  }

  /** Draw every bar added, at most four `fillStyle` changes in all. */
  fill(ctx: CanvasRenderingContext2D, upColor: string, downColor: string): void {
    this._flush();
    for (let g = 0; g < 4; g++) {
      const r = this._rects[g];
      if (!r.length) continue;
      ctx.fillStyle = g % 2 ? downColor : upColor;
      for (let j = 0; j < r.length; j += 4) {
        ctx.fillRect(r[j], r[j + 2], r[j + 1], r[j + 3] - r[j + 2]);
      }
    }
  }

  private _flush(): void {
    const [upTop, downTop] = this._top;
    const [upBottom, downBottom] = this._bottom;
    // The shorter colour goes in front; a colour alone goes behind.
    const front = upBottom - upTop < downBottom - downTop ? 0 : 1;
    for (let k = 0; k < 2; k++) {
      if (this._top[k] <= this._bottom[k]) {
        const both = this._top[1 - k] <= this._bottom[1 - k];
        this._rects[(both && k === front ? 2 : 0) + k].push(
          this._first[k],
          this._last[k] - this._first[k] + this._width,
          this._top[k],
          this._bottom[k],
        );
      }
    }
    this._reset();
  }

  private _reset(): void {
    this._top[0] = this._top[1] = Number.POSITIVE_INFINITY;
    this._bottom[0] = this._bottom[1] = Number.NEGATIVE_INFINITY;
  }
}

/**
 * Render volume bars colored by candle direction.
 */
export function renderVolume(
  ctx: CanvasRenderingContext2D,
  candles: readonly CandleData[],
  timeScale: TimeScale,
  priceScale: PriceScale,
  theme: ThemeColors,
): void {
  const start = timeScale.startIndex;
  const end = timeScale.endIndex;
  // Odd whole-pixel width, centred on the crosshair's pixel column
  const barWidth = oddPixelWidth(timeScale.barSpacing * 0.6);
  const zeroY = priceScale.priceToY(0);
  const bars = new BarBatch(barWidth, timeScale.barSpacing);

  for (let i = start; i < end && i < candles.length; i++) {
    const candle = candles[i];
    if (!candle) continue;

    const volY = priceScale.priceToY(candle.volume);
    bars.add(
      barLeft(timeScale.indexToX(i), barWidth),
      Math.min(volY, zeroY),
      Math.max(volY, zeroY),
      candle.close < candle.open,
    );
  }
  bars.fill(ctx, theme.volumeUp, theme.volumeDown);
}

/**
 * Render a generic histogram (e.g., MACD histogram).
 * Bars above zero use upColor, bars below use downColor.
 */
export function renderHistogram(
  ctx: CanvasRenderingContext2D,
  values: readonly (number | null)[],
  timeScale: TimeScale,
  priceScale: PriceScale,
  options: HistogramRenderOptions,
): void {
  const start = timeScale.startIndex;
  const end = timeScale.endIndex;
  const widthFraction = options.widthFraction ?? 0.6;
  const barWidth = oddPixelWidth(timeScale.barSpacing * widthFraction);
  const zeroY = priceScale.priceToY(0);
  const bars = new BarBatch(barWidth, timeScale.barSpacing);

  for (let i = start; i < end && i < values.length; i++) {
    const val = values[i];
    if (val === null || val === undefined) continue;

    const valY = priceScale.priceToY(val);
    const top = Math.min(valY, zeroY);
    bars.add(
      barLeft(timeScale.indexToX(i), barWidth),
      top,
      top + Math.max(1, Math.abs(valY - zeroY)),
      options.isDown ? options.isDown(i, val) : val < 0,
    );
  }
  bars.fill(ctx, options.upColor, options.downColor);
}

/** Compute volume range for visible candles */
export function volumeRange(
  candles: readonly CandleData[],
  startIndex: number,
  endIndex: number,
): [number, number] {
  let max = 0;
  for (let i = startIndex; i < endIndex && i < candles.length; i++) {
    const v = candles[i]?.volume;
    if (v !== undefined && Number.isFinite(v) && v > max) max = v;
  }
  return [0, max];
}
