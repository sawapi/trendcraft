/**
 * Stochastic Oscillator
 * Compares closing price to price range over a period
 */

import { ensureNormalized } from "../../core/normalize";
import { tagSeries, withLabelParams } from "../../core/tag-series";
import type { Candle, NormalizedCandle, Series } from "../../types";
import { assertPeriod } from "../../utils/validate-period";
import { FAST_STOCH_META, SLOW_STOCH_META, STOCHASTICS_META } from "../indicator-meta";

/**
 * Stochastic oscillator result
 */
export type StochasticsValue = {
  /** %K line (fast stochastic) */
  k: number | null;
  /** %D line (slow stochastic, SMA of %K) */
  d: number | null;
};

/**
 * Options for Stochastic calculation
 */
export type StochasticsOptions = {
  /** %K period (default: 14) */
  kPeriod?: number;
  /** %D smoothing period (default: 3) */
  dPeriod?: number;
  /** Additional smoothing for slow stochastic (default: 3, set to 1 for fast) */
  slowing?: number;
};

/**
 * Calculate Stochastic Oscillator
 *
 * Fast Stochastic: slowing = 1
 * Slow Stochastic: slowing = 3 (default)
 *
 * The series label names all three periods, `Stoch(kPeriod, dPeriod, slowing)`
 * (e.g. `Stoch(14, 3, 3)`), so two settings that differ only in `slowing` do
 * not share a name.
 *
 * Formula:
 * Raw %K = 100 × (Close - Lowest Low) / (Highest High - Lowest Low)
 * %K = SMA(Raw %K, slowing)
 * %D = SMA(%K, dPeriod)
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - Stochastic options
 * @returns Series of stochastic values
 *
 * @example
 * ```ts
 * // Slow Stochastic (default)
 * const slow = stochastics(candles);
 *
 * // Fast Stochastic
 * const fast = stochastics(candles, { slowing: 1 });
 *
 * // Custom periods
 * const custom = stochastics(candles, { kPeriod: 9, dPeriod: 3, slowing: 3 });
 * ```
 */
export function stochastics(
  candles: Candle[] | NormalizedCandle[],
  options: StochasticsOptions = {},
): Series<StochasticsValue> {
  const { kPeriod = 14, dPeriod = 3, slowing = 3 } = options;

  assertPeriod("kPeriod", kPeriod);
  assertPeriod("dPeriod", dPeriod);
  assertPeriod("slowing", slowing);

  const normalized = ensureNormalized(candles);

  if (normalized.length === 0) {
    return [];
  }

  // Step 1: Calculate Raw %K using optimized O(n) monotonic deques
  const rawK: (number | null)[] = [];

  // Monotonic decreasing deque for max (front = index of max in window)
  const maxDeque: number[] = [];
  // Monotonic increasing deque for min (front = index of min in window)
  const minDeque: number[] = [];

  for (let i = 0; i < normalized.length; i++) {
    const high = normalized[i].high;
    const low = normalized[i].low;

    // Remove elements outside the window from front
    while (maxDeque.length > 0 && maxDeque[0] <= i - kPeriod) {
      maxDeque.shift();
    }
    while (minDeque.length > 0 && minDeque[0] <= i - kPeriod) {
      minDeque.shift();
    }

    // For max deque: remove smaller elements from back
    while (maxDeque.length > 0 && normalized[maxDeque[maxDeque.length - 1]].high <= high) {
      maxDeque.pop();
    }
    maxDeque.push(i);

    // For min deque: remove larger elements from back
    while (minDeque.length > 0 && normalized[minDeque[minDeque.length - 1]].low >= low) {
      minDeque.pop();
    }
    minDeque.push(i);

    if (i < kPeriod - 1) {
      rawK.push(null);
    } else {
      const highestHigh = normalized[maxDeque[0]].high;
      const lowestLow = normalized[minDeque[0]].low;

      const range = highestHigh - lowestLow;
      if (range === 0) {
        rawK.push(50); // If no range, return middle value
      } else {
        rawK.push((100 * (normalized[i].close - lowestLow)) / range);
      }
    }
  }

  // Step 2: Apply slowing (SMA of Raw %K) to get %K
  const kValues = applySma(rawK, slowing);

  // Step 3: Calculate %D (SMA of %K)
  const dValues = applySma(kValues, dPeriod);

  // Build result
  const result: Series<StochasticsValue> = [];
  for (let i = 0; i < normalized.length; i++) {
    result.push({
      time: normalized[i].time,
      value: {
        k: kValues[i],
        d: dValues[i],
      },
    });
  }

  return tagSeries(result, withLabelParams(STOCHASTICS_META, [kPeriod, dPeriod, slowing]));
}

/**
 * Calculate Fast Stochastic (convenience function)
 *
 * `stochastics` with `slowing` fixed to 1, labelled `Fast Stoch(kPeriod, dPeriod)`.
 *
 * @example
 * ```ts
 * const fast = fastStochastics(candles, { kPeriod: 14, dPeriod: 3 });
 * // label: "Fast Stoch(14, 3)"
 * ```
 */
export function fastStochastics(
  candles: Candle[] | NormalizedCandle[],
  options: Omit<StochasticsOptions, "slowing"> = {},
): Series<StochasticsValue> {
  return withVariantLabel(
    stochastics(candles, { ...options, slowing: 1 }),
    FAST_STOCH_META,
    options,
  );
}

/**
 * Calculate Slow Stochastic (convenience function)
 *
 * `stochastics` with `slowing` fixed to 3, labelled `Slow Stoch(kPeriod, dPeriod)`.
 *
 * @example
 * ```ts
 * const slow = slowStochastics(candles, { kPeriod: 14, dPeriod: 3 });
 * // label: "Slow Stoch(14, 3)"
 * ```
 */
export function slowStochastics(
  candles: Candle[] | NormalizedCandle[],
  options: Omit<StochasticsOptions, "slowing"> = {},
): Series<StochasticsValue> {
  return withVariantLabel(
    stochastics(candles, { ...options, slowing: 3 }),
    SLOW_STOCH_META,
    options,
  );
}

/**
 * Name a fixed-slowing variant after itself. The variant's name already says
 * how %K is smoothed, so the label carries the two periods left to set. The
 * rest of the metadata stays that of `stochastics`.
 */
function withVariantLabel(
  series: Series<StochasticsValue>,
  variant: { label: string },
  options: Omit<StochasticsOptions, "slowing">,
): Series<StochasticsValue> {
  const { kPeriod = 14, dPeriod = 3 } = options;
  return tagSeries(
    series,
    withLabelParams({ ...STOCHASTICS_META, label: variant.label }, [kPeriod, dPeriod]),
  );
}

/**
 * Apply Simple Moving Average to a series (optimized O(n) sliding window)
 */
function applySma(values: (number | null)[], period: number): (number | null)[] {
  const result: (number | null)[] = [];

  // Find the first index where we have `period` consecutive non-null values
  let sum = 0;
  let validCount = 0;
  let windowStart = 0;

  for (let i = 0; i < values.length; i++) {
    const val = values[i];

    if (val === null) {
      // Reset window when encountering null
      sum = 0;
      validCount = 0;
      windowStart = i + 1;
      result.push(null);
      continue;
    }

    // Add current value to sum
    sum += val;
    validCount++;

    // If window is too large, remove oldest value
    if (validCount > period) {
      const oldVal = values[windowStart];
      if (oldVal !== null) {
        sum -= oldVal;
      }
      windowStart++;
      validCount--;
    }

    // Check if we have a complete window
    if (validCount === period) {
      result.push(sum / period);
    } else {
      result.push(null);
    }
  }

  return result;
}
