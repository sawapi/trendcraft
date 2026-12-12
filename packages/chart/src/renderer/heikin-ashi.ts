/**
 * Heikin-Ashi bars for the `"heikinAshi"` chart type.
 *
 * Kept with the renderer rather than in `DataLayer`, so the headless entry,
 * which ships `DataLayer`, does not carry it. Only the render pipeline and the
 * chart (for the readout) read the bars.
 */

import type { CandleData } from "../core/types";
import { isFiniteOHLC } from "../core/validation";

/**
 * One Heikin-Ashi bar from its candle and the Heikin-Ashi bar before it:
 * close = (O + H + L + C) / 4, open = (previous open + previous close) / 2
 * ((O + C) / 2 with no previous bar), high = max(H, open, close),
 * low = min(L, open, close). A candle with a non-finite price gives a
 * non-finite bar, which the renderer skips; the next bar continues from the
 * last finite one instead of carrying NaN forward.
 */
export function heikinAshiBar(c: CandleData, prev: CandleData | undefined): CandleData {
  const close = (c.open + c.high + c.low + c.close) / 4;
  const open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
  return {
    time: c.time,
    open,
    high: Math.max(c.high, open, close),
    low: Math.min(c.low, open, close),
    close,
    volume: c.volume,
  };
}

type Entry = { first: CandleData; length: number; bars: CandleData[] };

/** Keyed on the chart's candle array, so each chart keeps its own bars. */
const cache = new WeakMap<readonly CandleData[], Entry>();

/**
 * Heikin-Ashi bars for `candles`, one per candle with the same time and
 * volume.
 *
 * The bars are always those of the candles held now, the first held candle
 * seeding the series: the same values whenever the chart type was switched
 * on. The chart only replaces the last candle or appends after it, so a read
 * recomputes the last known bar and any new ones; when `maxCandles` drops the
 * oldest candles the first bar changes and every bar is recomputed.
 */
export function heikinAshiBars(candles: readonly CandleData[]): readonly CandleData[] {
  if (candles.length === 0) return [];
  let entry = cache.get(candles);
  let from = 0;
  if (entry && entry.first === candles[0] && entry.length <= candles.length) {
    // The last known candle may have been replaced or edited in place.
    from = entry.length - 1;
  } else {
    entry = { first: candles[0], length: 0, bars: [] };
    cache.set(candles, entry);
  }
  const bars = entry.bars;
  bars.length = from;
  let prev = lastFinite(bars, from - 1);
  for (let i = from; i < candles.length; i++) {
    const bar = heikinAshiBar(candles[i], prev);
    bars.push(bar);
    if (isFiniteOHLC(bar)) prev = bar;
  }
  entry.length = candles.length;
  return bars;
}

function lastFinite(bars: readonly CandleData[], from: number): CandleData | undefined {
  for (let i = from; i >= 0; i--) if (isFiniteOHLC(bars[i])) return bars[i];
  return undefined;
}
