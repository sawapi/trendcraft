/**
 * Series utility functions for combining and transforming time-aligned indicator data.
 *
 * TrendCraft indicators return `Series<T>` (arrays of `{ time, value }`).
 * These utilities handle time-alignment and value transformation.
 */

import type { Series } from "../types";

// ---------------------------------------------------------------------------
// Warmup detection
//
// TrendCraft indicators emit a value for every input candle, using `null`
// during the warmup region before the indicator has seen enough data. These
// helpers report (or strip) that region by reading the actual output, rather
// than a hand-maintained per-indicator lookback formula that would duplicate
// the logic inside each indicator and drift from it.
//
// For scalar `number | null` series — the large majority of indicators (moving
// averages, RSI, ATR, ROC, …) — a warmup bar is unambiguously `null` (or a
// non-finite number), and that is the default test. For object-valued outputs
// there is NO reliable generic rule: a `null` field can mean "still warming up"
// (Bollinger Bands) OR a normal post-warmup state (`swingPoints` leaves
// `swingHighPrice` null between swings), and some indicators even use non-null
// sentinels while warming up (Supertrend emits `direction: 0`). Only the
// indicator's own semantics can resolve this, so the overloads below REQUIRE an
// explicit validity predicate for non-scalar series — the caller names the field
// that marks a real value (e.g. `(v) => v.macd !== null`).
//
// These read warmup from a computed series; they do not give an a-priori bar
// count without first running the indicator.
// ---------------------------------------------------------------------------

/** Default validity for scalar series: a finite, non-null number. */
const isFiniteNumber = (value: unknown): boolean =>
  typeof value === "number" && Number.isFinite(value);

/**
 * Index of the first valid (non-warmup) value in a series, or `-1` if every
 * value is a warmup placeholder. Read from the actual output, so it never
 * drifts from the indicator implementation.
 *
 * Scalar (`number | null`) series use the default test (a finite number).
 * Object-valued series must supply `isValid` naming what counts as a real value.
 *
 * @example
 * ```ts
 * import { sma, macd, firstValidIndex } from "trendcraft";
 *
 * firstValidIndex(sma(candles, { period: 20 })); // 19 — valid from period - 1
 * // Object output: name the field(s) that mark a real value.
 * firstValidIndex(macd(candles), (v) => v.macd !== null);
 * ```
 */
export function firstValidIndex(series: Series<number | null>): number;
export function firstValidIndex<T>(series: Series<T>, isValid: (value: T) => boolean): number;
export function firstValidIndex<T>(
  series: Series<T>,
  isValid: (value: T) => boolean = isFiniteNumber,
): number {
  for (let i = 0; i < series.length; i++) {
    if (isValid(series[i].value)) return i;
  }
  return -1;
}

/**
 * Number of leading warmup bars in a series — the count of placeholder values
 * before the first valid one. Equals {@link firstValidIndex} when a valid value
 * exists, or the full series length when the indicator never warms up on this
 * data (too few bars). See {@link firstValidIndex} for the scalar-vs-object rule.
 *
 * @example
 * ```ts
 * import { rsi, warmupBars } from "trendcraft";
 *
 * warmupBars(rsi(candles, { period: 14 })); // 14
 * ```
 */
export function warmupBars(series: Series<number | null>): number;
export function warmupBars<T>(series: Series<T>, isValid: (value: T) => boolean): number;
export function warmupBars<T>(
  series: Series<T>,
  isValid: (value: T) => boolean = isFiniteNumber,
): number {
  const idx = firstValidIndex(series, isValid);
  return idx === -1 ? series.length : idx;
}

/**
 * Drop the leading warmup region, returning the series from its first valid
 * value onward (empty if the indicator never warms up). Useful when feeding
 * indicator output into logic that should not see warmup placeholders, such as
 * per-bar screening. See {@link firstValidIndex} for the scalar-vs-object rule.
 */
export function trimWarmup<V extends number | null>(series: Series<V>): Series<V>;
export function trimWarmup<T>(series: Series<T>, isValid: (value: T) => boolean): Series<T>;
export function trimWarmup<T>(
  series: Series<T>,
  isValid: (value: T) => boolean = isFiniteNumber,
): Series<T> {
  const idx = firstValidIndex(series, isValid);
  return idx === -1 ? [] : series.slice(idx);
}

/**
 * Combine two series by aligning on timestamp and applying a merge function.
 * Only produces output for timestamps that exist in both series.
 *
 * @param a - First series
 * @param b - Second series
 * @param fn - Merge function receiving values from both series
 * @returns New series with merged values
 *
 * @example
 * ```ts
 * import { sma, rsi, zipSeries } from "trendcraft";
 *
 * const sma20 = sma(candles, { period: 20 });
 * const rsi14 = rsi(candles);
 *
 * // Combine: buy score = inverse RSI normalized + distance from SMA
 * const combined = zipSeries(sma20, rsi14, (smaVal, rsiVal) => ({
 *   sma: smaVal,
 *   rsi: rsiVal,
 *   spread: smaVal - rsiVal,
 * }));
 * ```
 */
export function zipSeries<A, B, R>(
  a: Series<A>,
  b: Series<B>,
  fn: (aVal: A, bVal: B) => R,
): Series<R> {
  // Build a time→value map from the shorter series for O(n+m) lookup
  const isASmaller = a.length <= b.length;
  const smaller = isASmaller ? a : b;
  const larger = isASmaller ? b : a;

  const timeMap = new Map<number, number>();
  for (let i = 0; i < smaller.length; i++) {
    timeMap.set(smaller[i].time, i);
  }

  const result: Series<R> = [];
  for (let i = 0; i < larger.length; i++) {
    const matchIdx = timeMap.get(larger[i].time);
    if (matchIdx !== undefined) {
      const aVal = isASmaller ? (smaller[matchIdx].value as A) : (larger[i].value as A);
      const bVal = isASmaller ? (larger[i].value as B) : (smaller[matchIdx].value as B);
      result.push({ time: larger[i].time, value: fn(aVal, bVal) });
    }
  }

  return result;
}

/**
 * Transform each value in a series while preserving timestamps.
 *
 * @param series - Input series
 * @param fn - Transform function applied to each value
 * @returns New series with transformed values
 *
 * @example
 * ```ts
 * import { rsi, mapSeries } from "trendcraft";
 *
 * const rsi14 = rsi(candles);
 *
 * // Normalize RSI to 0-1 range
 * const normalized = mapSeries(rsi14, (val) => val / 100);
 *
 * // Boolean signal series
 * const oversold = mapSeries(rsi14, (val) => val < 30);
 * ```
 */
export function mapSeries<T, R>(series: Series<T>, fn: (value: T, index: number) => R): Series<R> {
  return series.map((item, i) => ({
    time: item.time,
    value: fn(item.value, i),
  }));
}

/**
 * Filter a series by a predicate on its values, preserving timestamps.
 *
 * @param series - Input series
 * @param predicate - Filter function
 * @returns Filtered series
 *
 * @example
 * ```ts
 * import { rsi, filterSeries } from "trendcraft";
 *
 * const rsi14 = rsi(candles);
 * const oversoldPoints = filterSeries(rsi14, (val) => val < 30);
 * ```
 */
export function filterSeries<T>(
  series: Series<T>,
  predicate: (value: T, index: number) => boolean,
): Series<T> {
  return series.filter((item, i) => predicate(item.value, i));
}

/**
 * Align a series to a target series by timestamp.
 * For each timestamp in the target, finds the matching or most recent prior value in the source.
 * Useful for aligning higher-timeframe indicators to lower-timeframe data.
 *
 * It matches by time only. A bar from `resample` is stamped at the start of
 * its period but is only complete at its end, so aligning it as it is shows
 * a week's close on every day of that week, before it happened. Stamp each
 * higher-timeframe value at the start of the next period first, as below,
 * so a lower-timeframe bar sees only periods that have closed.
 *
 * @param source - Source series to align
 * @param target - Target series providing the timestamps
 * @returns Aligned series matching target timestamps
 *
 * @example
 * ```ts
 * import { sma, resample, alignSeries } from "trendcraft";
 *
 * const weeklyCandles = resample(dailyCandles, { value: 1, unit: "week" });
 * const weeklySma = sma(weeklyCandles, { period: 20 });
 * const dailySma = sma(dailyCandles, { period: 20 });
 *
 * // Each weekly value becomes known when the week closes: stamp it at the
 * // start of the next week, then align to daily timestamps
 * const closedWeeklySma = weeklySma.slice(0, -1).map((point, i) => ({
 *   time: weeklySma[i + 1].time,
 *   value: point.value,
 * }));
 * const dailyAlignedWeeklySma = alignSeries(closedWeeklySma, dailySma);
 * ```
 */
export function alignSeries<T>(source: Series<T>, target: Series<unknown>): Series<T | null> {
  if (source.length === 0) {
    return target.map((t) => ({ time: t.time, value: null }));
  }

  const result: Series<T | null> = [];
  let srcIdx = 0;

  for (const t of target) {
    // Advance source index to the most recent value at or before target time
    while (srcIdx < source.length - 1 && source[srcIdx + 1].time <= t.time) {
      srcIdx++;
    }

    if (source[srcIdx].time <= t.time) {
      result.push({ time: t.time, value: source[srcIdx].value });
    } else {
      result.push({ time: t.time, value: null });
    }
  }

  return result;
}

/**
 * Convert a numeric series to percent change from a base value.
 * Null values are passed through unchanged.
 *
 * @param series - Input series with numeric or null values
 * @param baseIndex - Index of the base value (default: first non-null value)
 * @returns Series of percent change values
 *
 * @example
 * ```ts
 * import { sma, normalizeToPercent } from "trendcraft";
 *
 * const sma20 = sma(candles, { period: 20 });
 * const pctChange = normalizeToPercent(sma20);
 * // First non-null value → 0%, subsequent values → % change from base
 * ```
 */
export function normalizeToPercent(
  series: Series<number | null>,
  baseIndex?: number,
): Series<number | null> {
  // Find base value
  let base: number | null = null;
  if (baseIndex !== undefined) {
    const val = series[baseIndex]?.value;
    if (val !== null && val !== undefined) {
      base = val;
    }
  } else {
    for (const item of series) {
      if (item.value !== null) {
        base = item.value;
        break;
      }
    }
  }

  if (base === null || base === 0) {
    return series.map((item) => ({ time: item.time, value: item.value === null ? null : 0 }));
  }

  return series.map((item) => ({
    time: item.time,
    value: item.value === null ? null : ((item.value - base) / base) * 100,
  }));
}

/**
 * Align two candle arrays by timestamp and normalize both to percent change.
 * Useful for comparison charts where two instruments need to be overlaid.
 *
 * @param mainCandles - Primary candle array
 * @param comparisonCandles - Candle array to compare against
 * @returns Object with aligned and normalized close-price series
 *
 * @example
 * ```ts
 * import { alignAndNormalize } from "trendcraft";
 *
 * const { main, comparison } = alignAndNormalize(appleCandles, googleCandles);
 * // Both series start at 0% and show relative performance
 * ```
 */
export function alignAndNormalize(
  mainCandles: { time: number; close: number }[],
  comparisonCandles: { time: number; close: number }[],
): { main: Series<number | null>; comparison: Series<number | null> } {
  // Build time→close map for comparison
  const compMap = new Map<number, number>();
  for (const c of comparisonCandles) {
    compMap.set(c.time, c.close);
  }

  // Align: keep only timestamps present in both
  const alignedMain: Series<number | null> = [];
  const alignedComp: Series<number | null> = [];

  for (const c of mainCandles) {
    const compClose = compMap.get(c.time);
    if (compClose !== undefined) {
      alignedMain.push({ time: c.time, value: c.close });
      alignedComp.push({ time: c.time, value: compClose });
    }
  }

  return {
    main: normalizeToPercent(alignedMain),
    comparison: normalizeToPercent(alignedComp),
  };
}
