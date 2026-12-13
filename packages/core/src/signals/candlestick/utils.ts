/**
 * Utility functions for candlestick pattern analysis
 */

import type { NormalizedCandle } from "../../types";

/**
 * Body size (absolute difference between open and close)
 */
export function bodySize(c: NormalizedCandle): number {
  return Math.abs(c.close - c.open);
}

/**
 * Full candle range (high - low)
 */
export function candleRange(c: NormalizedCandle): number {
  return c.high - c.low;
}

/**
 * Body ratio: body size / candle range (0-1)
 * Returns 0 if range is 0 (flat candle)
 */
export function bodyRatio(c: NormalizedCandle): number {
  const range = candleRange(c);
  return range === 0 ? 0 : bodySize(c) / range;
}

/**
 * Upper shadow size
 */
export function upperShadow(c: NormalizedCandle): number {
  return c.high - Math.max(c.open, c.close);
}

/**
 * Lower shadow size
 */
export function lowerShadow(c: NormalizedCandle): number {
  return Math.min(c.open, c.close) - c.low;
}

/**
 * Whether the candle is bullish (close >= open)
 */
export function isBullish(c: NormalizedCandle): boolean {
  return c.close >= c.open;
}

/**
 * Whether the candle is bearish (close < open)
 */
export function isBearish(c: NormalizedCandle): boolean {
  return c.close < c.open;
}

/**
 * Determine prior trend direction by comparing current close to lookback close
 * Returns 1 for uptrend, -1 for downtrend, 0 for flat
 */
export function priorTrend(
  candles: NormalizedCandle[],
  index: number,
  lookback: number,
): 1 | -1 | 0 {
  if (index < lookback) return 0;
  const current = candles[index].close;
  const past = candles[index - lookback].close;
  if (current > past) return 1;
  if (current < past) return -1;
  return 0;
}

/**
 * Candle midpoint of body
 */
export function bodyMidpoint(c: NormalizedCandle): number {
  return (c.open + c.close) / 2;
}

/**
 * Body top (higher of open and close)
 */
export function bodyTop(c: NormalizedCandle): number {
  return Math.max(c.open, c.close);
}

/**
 * Body bottom (lower of open and close)
 */
export function bodyBottom(c: NormalizedCandle): number {
  return Math.min(c.open, c.close);
}

/**
 * Whether the current candle's real body engulfs the previous candle's
 *
 * The two candles must have opposite colours. One end of the current body may
 * equal the matching end of the previous body (an open at the previous close,
 * common on markets that trade around the clock); the other end must lie
 * strictly outside. Shadows are not considered.
 *
 * @returns The direction and whether both ends lie strictly outside (`full`),
 *   or `null` when there is no engulfing
 *
 * @example
 * ```ts
 * const prev = { time: 0, open: 100, high: 101, low: 98, close: 99, volume: 1 };
 * const curr = { time: 1, open: 99, high: 103, low: 98, close: 102, volume: 1 };
 * engulfing(prev, curr); // { direction: "bullish", full: false }
 * ```
 */
export function engulfing(
  prev: NormalizedCandle,
  curr: NormalizedCandle,
): { direction: "bullish" | "bearish"; full: boolean } | null {
  let direction: "bullish" | "bearish";
  if (isBearish(prev) && isBullish(curr)) direction = "bullish";
  else if (isBullish(prev) && isBearish(curr)) direction = "bearish";
  else return null;

  const prevTop = bodyTop(prev);
  const prevBottom = bodyBottom(prev);
  const currTop = bodyTop(curr);
  const currBottom = bodyBottom(curr);

  const engulfs =
    (currTop >= prevTop && currBottom < prevBottom) ||
    (currTop > prevTop && currBottom <= prevBottom);
  if (!engulfs) return null;

  return { direction, full: currTop > prevTop && currBottom < prevBottom };
}
