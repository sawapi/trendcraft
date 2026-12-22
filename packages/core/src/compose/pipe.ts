/**
 * Composable Indicator Algebra — pipe and compose functions
 *
 * Enables functional chaining and composition of indicator transforms.
 */

import { tagSeries } from "../core/tag-series";
import type { Candle, NormalizedCandle, Series } from "../types";
import type { TaggedSeries } from "../types/candle";
import { seriesToCandles } from "./adapters";

/** An output value of the same shape with nothing in it: fields `null`, lists empty. */
function emptyLike(value: unknown): unknown {
  if (Array.isArray(value)) return [];
  if (typeof value !== "object" || value === null) return null;
  // Only plain objects can be rebuilt field by field, not a Map or a Date
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, emptyLike(v)]));
}

/**
 * Apply an indicator function that expects candles to a Series.
 * Internally converts Series to pseudo-candles.
 *
 * Bars where the input is `null` (usually the previous indicator's warm-up)
 * are left out of the calculation: the indicator starts at the first value and
 * its own warm-up counts from there. Those bars stay in the output with no
 * value: `null`, or for an indicator with several fields an object whose
 * fields are `null` and whose lists are empty. This holds even where the
 * indicator's own type has no `null`. An indicator that reads only the time,
 * such as `killZones`, is better run on the candles.
 *
 * Positions in the output that count bars (such as `startIndex` of a fair value
 * gap) count the bars with a value. An indicator that does not return one entry
 * per bar has its output returned as is, without the bars left out.
 *
 * @param series - Input series (output from a previous indicator)
 * @param indicator - Indicator function that accepts candles
 * @param options - Options to pass to the indicator
 * @returns Output series from the indicator
 *
 * @example
 * ```ts
 * const rsiSeries = rsi(candles, { period: 14 });
 * const smoothed = applyIndicator(rsiSeries, ema, { period: 9 });
 * // RSI(14) starts at bar 14 and EMA(9) needs 9 values: smoothed starts at bar 22
 * ```
 */
export function applyIndicator<TOpts, TOut>(
  series: Series<number | null>,
  indicator: (candles: Candle[] | NormalizedCandle[], options: TOpts) => Series<TOut>,
  options: TOpts,
): Series<TOut>;
export function applyIndicator<TOut>(
  series: Series<number | null>,
  indicator: (candles: Candle[] | NormalizedCandle[]) => Series<TOut>,
): Series<TOut>;
export function applyIndicator<TOpts, TOut>(
  series: Series<number | null>,
  indicator: (candles: Candle[] | NormalizedCandle[], options?: TOpts) => Series<TOut>,
  options?: TOpts,
): Series<TOut> {
  const hasValue = (point: { value: number | null }) =>
    point.value !== null && point.value !== undefined;
  const known = series.filter(hasValue);
  if (known.length === series.length) return indicator(seriesToCandles(series), options);

  // With no value at all, run on the placeholder candles just for the output's shape.
  const source = known.length > 0 ? known : series;
  const output: TaggedSeries<TOut> = indicator(seriesToCandles(source), options);
  // Not one output per bar (e.g. a list of swings): there are no bars to fill in.
  if (output.length !== source.length) return known.length > 0 ? output : [];

  let next = 0;
  const result: Series<TOut> = series.map((point) =>
    hasValue(point)
      ? output[next++]
      : { time: point.time, value: emptyLike(output[0].value) as TOut },
  );
  return output.__meta ? tagSeries(result, output.__meta) : result;
}

/**
 * Pipe a value through a series of transform functions.
 * First argument is the source (candles or series), followed by transform steps.
 *
 * @example
 * ```ts
 * // EMA of RSI
 * const result = pipe(
 *   candles,
 *   c => rsi(c, { period: 14 }),
 *   s => applyIndicator(s, ema, { period: 9 }),
 * );
 *
 * // Bollinger Bands of MACD histogram
 * const result = pipe(
 *   candles,
 *   c => macd(c),
 *   s => extractField(s, "histogram"),
 *   s => applyIndicator(s, bollingerBands, { period: 20 }),
 * );
 * ```
 */
export function pipe<A, B>(source: A, fn1: (a: A) => B): B;
export function pipe<A, B, C>(source: A, fn1: (a: A) => B, fn2: (b: B) => C): C;
export function pipe<A, B, C, D>(
  source: A,
  fn1: (a: A) => B,
  fn2: (b: B) => C,
  fn3: (c: C) => D,
): D;
export function pipe<A, B, C, D, E>(
  source: A,
  fn1: (a: A) => B,
  fn2: (b: B) => C,
  fn3: (c: C) => D,
  fn4: (d: D) => E,
): E;
export function pipe<A, B, C, D, E, F>(
  source: A,
  fn1: (a: A) => B,
  fn2: (b: B) => C,
  fn3: (c: C) => D,
  fn4: (d: D) => E,
  fn5: (e: E) => F,
): F;
export function pipe(source: unknown, ...fns: Array<(x: unknown) => unknown>): unknown {
  return fns.reduce((acc, fn) => fn(acc), source);
}

/**
 * Compose multiple transforms into a single function.
 * Applied right-to-left (mathematical convention).
 *
 * @example
 * ```ts
 * const smoothedRsi = compose(
 *   (s: Series<number|null>) => applyIndicator(s, ema, { period: 9 }),
 *   (c: NormalizedCandle[]) => rsi(c, { period: 14 }),
 * );
 * const result = smoothedRsi(candles);
 * ```
 */
export function compose<A, B>(fn1: (a: A) => B): (a: A) => B;
export function compose<A, B, C>(fn2: (b: B) => C, fn1: (a: A) => B): (a: A) => C;
export function compose<A, B, C, D>(
  fn3: (c: C) => D,
  fn2: (b: B) => C,
  fn1: (a: A) => B,
): (a: A) => D;
export function compose<A, B, C, D, E>(
  fn4: (d: D) => E,
  fn3: (c: C) => D,
  fn2: (b: B) => C,
  fn1: (a: A) => B,
): (a: A) => E;
export function compose(...fns: Array<(x: unknown) => unknown>): (x: unknown) => unknown {
  return (x: unknown) => fns.reduceRight((acc, fn) => fn(acc), x);
}

/**
 * Create an indicator step for use in pipe() that converts Series to candles and applies an indicator.
 * This is a convenience wrapper around applyIndicator for cleaner pipe chains.
 *
 * @param indicator - Indicator function that accepts candles
 * @param options - Options to pass to the indicator
 * @returns A transform function that can be used in pipe()
 *
 * @example
 * ```ts
 * const result = pipe(
 *   candles,
 *   c => rsi(c, { period: 14 }),
 *   through(ema, { period: 9 }),
 *   through(sma, { period: 3 }),
 * );
 * ```
 */
export function through<TOpts, TOut>(
  indicator: (candles: Candle[] | NormalizedCandle[], options: TOpts) => Series<TOut>,
  options: TOpts,
): (series: Series<number | null>) => Series<TOut>;
export function through<TOut>(
  indicator: (candles: Candle[] | NormalizedCandle[]) => Series<TOut>,
): (series: Series<number | null>) => Series<TOut>;
export function through<TOpts, TOut>(
  indicator: (candles: Candle[] | NormalizedCandle[], options?: TOpts) => Series<TOut>,
  options?: TOpts,
): (series: Series<number | null>) => Series<TOut> {
  return (series) => applyIndicator(series, indicator, options);
}
