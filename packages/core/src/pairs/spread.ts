/**
 * Spread and z-score calculation for pairs trading
 *
 * @module pairs/spread
 */

import type { PairsAnalysisOptions, SpreadPoint } from "../types/pairs";
import { assertSameLength } from "../utils/align";
import { olsRegression } from "./regression";

/**
 * Calculate spread between two price series given a hedge ratio
 *
 * spread_t = Y_t - hedgeRatio * X_t - intercept
 *
 * Z-scores can be computed using the full sample or a rolling window.
 * The full-sample z-score uses the mean and standard deviation of every
 * bar, later ones included, so it describes the sample as a whole; for
 * values known at each bar, set `rollingWindow`. A rolling z-score is
 * `null` (with `mean` and `stdDev`) until the window is full.
 *
 * @param seriesY - Dependent variable prices
 * @param seriesX - Independent variable prices
 * @param hedgeRatio - Hedge ratio (beta from OLS regression)
 * @param intercept - Regression intercept
 * @param times - Timestamps for each data point
 * @param options - Analysis options (rollingWindow)
 * @returns Array of SpreadPoint with spread (never null here), z-score, mean, and stdDev
 *
 * @example
 * ```ts
 * const spread = calculateSpread(pricesA, pricesB, 1.5, 0.2, times, { rollingWindow: 20 });
 * const latestZScore = spread[spread.length - 1].zScore;
 * ```
 */
export function calculateSpread(
  seriesY: number[],
  seriesX: number[],
  hedgeRatio: number,
  intercept: number,
  times: number[],
  options: PairsAnalysisOptions = {},
): Array<SpreadPoint & { spread: number }> {
  assertSameLength("calculateSpread", { seriesY, seriesX, times });
  const n = seriesY.length;
  const window = options.rollingWindow ?? 0;
  assertRollingWindow("calculateSpread", window);

  // Calculate raw spread
  const spreads: number[] = [];
  for (let i = 0; i < n; i++) {
    spreads.push(seriesY[i] - hedgeRatio * seriesX[i] - intercept);
  }

  if (window === 0) {
    // Full-sample z-score
    const result: Array<SpreadPoint & { spread: number }> = [];
    const mean = spreads.reduce((a, b) => a + b, 0) / n;
    const stdDev = Math.sqrt(spreads.reduce((a, v) => a + (v - mean) ** 2, 0) / n);

    for (let i = 0; i < n; i++) {
      result.push({
        time: times[i],
        spread: spreads[i],
        zScore: stdDev > 0 ? (spreads[i] - mean) / stdDev : 0,
        mean,
        stdDev,
      });
    }
    return result;
  }

  return rollingZScores(spreads, times, window) as Array<SpreadPoint & { spread: number }>;
}

/**
 * Spread with a hedge ratio and intercept re-estimated on every bar from the
 * `hedgeWindow` bars ending at it, and z-scores over the `zWindow` spreads
 * ending at it. Every value uses only that bar and the ones before it, so it
 * is what a live strategy could have computed. Values are `null` until their
 * windows are full.
 *
 * @internal Used by `analyzePair` when `hedgeRatioWindow` is set.
 */
export function calculateRollingHedgeSpread(
  seriesY: number[],
  seriesX: number[],
  times: number[],
  hedgeWindow: number,
  zWindow: number,
): SpreadPoint[] {
  assertSameLength("calculateRollingHedgeSpread", { seriesY, seriesX, times });
  const n = seriesY.length;
  assertHedgeRatioWindow("calculateRollingHedgeSpread", hedgeWindow, n);
  assertRollingWindow("calculateRollingHedgeSpread", zWindow);
  const spreads: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    if (i < hedgeWindow - 1) {
      spreads.push(null);
      continue;
    }
    const start = i - hedgeWindow + 1;
    const { beta, intercept } = olsRegression(
      seriesX.slice(start, i + 1),
      seriesY.slice(start, i + 1),
    );
    spreads.push(seriesY[i] - beta * seriesX[i] - intercept);
  }
  return rollingZScores(spreads, times, zWindow);
}

/**
 * `rollingWindow` must be a non-negative integer (0 = full sample).
 *
 * @internal
 */
export function assertRollingWindow(fn: string, window: number): void {
  if (!Number.isInteger(window) || window < 0) {
    throw new RangeError(
      `${fn}: rollingWindow must be a non-negative integer (0 = full sample), got ${window}`,
    );
  }
}

/**
 * `hedgeRatioWindow` must be an integer of at least 3 (a regression on one
 * or two bars fits them exactly, so every spread would be 0) and no longer
 * than the series.
 *
 * @internal
 */
export function assertHedgeRatioWindow(fn: string, window: number, length: number): void {
  if (!Number.isInteger(window) || window < 3) {
    throw new RangeError(`${fn}: hedgeRatioWindow must be an integer >= 3, got ${window}`);
  }
  if (window > length) {
    throw new RangeError(
      `${fn}: hedgeRatioWindow (${window}) is longer than the series (${length} bars)`,
    );
  }
}

/**
 * Rolling z-score over the `window` spreads ending at each bar; `null`
 * until the window holds `window` known spreads.
 */
function rollingZScores(
  spreads: (number | null)[],
  times: number[],
  window: number,
): SpreadPoint[] {
  const result: SpreadPoint[] = [];
  for (let i = 0; i < spreads.length; i++) {
    const spread = spreads[i];
    const start = i - window + 1;
    let full = start >= 0;
    if (full) {
      for (let j = start; j <= i; j++) {
        if (spreads[j] === null) {
          full = false;
          break;
        }
      }
    }
    if (!full || spread === null) {
      result.push({ time: times[i], spread, zScore: null, mean: null, stdDev: null });
      continue;
    }
    const windowData = spreads.slice(start, i + 1) as number[];
    const mean = windowData.reduce((a, b) => a + b, 0) / window;
    const stdDev = Math.sqrt(windowData.reduce((a, v) => a + (v - mean) ** 2, 0) / window);
    result.push({
      time: times[i],
      spread,
      zScore: stdDev > 0 ? (spread - mean) / stdDev : 0,
      mean,
      stdDev,
    });
  }
  return result;
}
