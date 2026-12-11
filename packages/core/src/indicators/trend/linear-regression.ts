/**
 * Linear Regression indicators
 *
 * Fits a least-squares line to the price over a rolling window and reports,
 * for each bar, the line's value at that bar, its slope and intercept, the
 * goodness of fit, and a band of `stdDev` residual standard deviations
 * around the line.
 */

import { ensureNormalized, getPrice } from "../../core/normalize";
import { slopeOverIndex } from "../../core/statistics";
import { tagSeries, withLabelParams } from "../../core/tag-series";
import type { Candle, NormalizedCandle, PriceSource, Series } from "../../types";
import { assertPositive } from "../../utils/validate-number";
import { assertPeriod } from "../../utils/validate-period";
import { assertPriceSource } from "../../utils/validate-price-source";
import { LINEAR_REG_CHANNEL_META, LINEAR_REG_META } from "../indicator-meta";

/**
 * Linear Regression options
 */
export type LinearRegressionOptions = {
  /** Period for calculation (default: 14) */
  period?: number;
  /** Number of residual standard deviations between the line and each band (default: 2) */
  stdDev?: number;
  /** Price source (default: 'close') */
  source?: PriceSource;
};

/**
 * Linear Regression value
 */
export type LinearRegressionValue = {
  /** Regression line at the current bar (the end point of the line fitted over the window) */
  value: number;
  /** `value + stdDev · residualStdDev` */
  upper: number;
  /** `value − stdDev · residualStdDev` */
  lower: number;
  /** Slope of the regression line, in price per bar */
  slope: number;
  /** Line value at the first bar of the window (x = 0) */
  intercept: number;
  /** R-squared (coefficient of determination, 0-1) */
  rSquared: number;
  /**
   * Standard deviation of the prices about the line over the window:
   * `√(Σ residual² / period)`, dividing by the number of bars.
   */
  residualStdDev: number;
};

/**
 * Fit a least-squares line to one window of prices, x = 0..n-1.
 *
 * Shared by the batch and incremental indicators so the two agree by
 * construction. The slope is taken about the window mean: the uncentred
 * `n·Σx·y − Σx·Σy` form cancels once prices are large relative to their
 * spread (0.482 for a true slope of 0.5 at 1e15).
 *
 * @internal
 */
export function fitRegressionWindow(
  window: readonly number[],
  stdDevMultiplier: number,
): LinearRegressionValue {
  const n = window.length;
  let sumY = 0;
  for (let j = 0; j < n; j++) sumY += window[j];
  const sumX = (n * (n - 1)) / 2;

  const slope = slopeOverIndex(window);
  const intercept = (sumY - slope * sumX) / n;

  const meanY = sumY / n;
  let ssTot = 0;
  let ssRes = 0;
  for (let j = 0; j < n; j++) {
    const dy = window[j] - meanY;
    const res = window[j] - (intercept + slope * j);
    ssTot += dy * dy;
    ssRes += res * res;
  }
  const rSquared = ssTot > 0 ? 1 - ssRes / ssTot : 0;
  const residualStdDev = Math.sqrt(ssRes / n);

  // Value at the current bar (end of the regression line)
  const value = intercept + slope * (n - 1);
  const offset = stdDevMultiplier * residualStdDev;

  return {
    value,
    upper: value + offset,
    lower: value - offset,
    slope,
    intercept,
    rSquared,
    residualStdDev,
  };
}

/**
 * Calculate Linear Regression
 *
 * Fits a straight line by least squares to the last `period` prices at every
 * bar. `value` is that line's value at the bar, and `upper` / `lower` sit
 * `stdDev` residual standard deviations above and below it. Joining each
 * bar's `value` gives the rolling regression line (the same value as TA-Lib's
 * LINEARREG); joining `upper` and `lower` gives a band that follows it.
 *
 * Interpretation:
 * - Slope > 0: Uptrend
 * - Slope < 0: Downtrend
 * - High R-squared: Strong trend consistency
 * - Low R-squared: Choppy/noisy price action
 * - Price outside the band: an unusually large move away from the fitted trend
 *
 * The bar-by-bar band is not a regression channel. A channel is one straight
 * line fitted over the last `period` bars, with parallel lines on either
 * side; take it from the last bar: the line at bar `t` of the window
 * (t = 0..period-1) is `intercept + slope · t`, and the channel lines sit
 * `stdDev · residualStdDev` above and below it. The `linearRegressionChannel`
 * entry of `indicatorPresets` draws that.
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - Linear Regression options
 * @returns Series of Linear Regression values (null for insufficient data)
 *
 * @example
 * ```ts
 * const lr = linearRegression(candles, { period: 20, stdDev: 2 });
 * const last = lr[lr.length - 1].value;
 * if (last) {
 *   console.log(last.slope > 0 ? "uptrend" : "downtrend", last.rSquared);
 *   console.log("band", last.lower, last.upper);
 * }
 * ```
 */
export function linearRegression(
  candles: Candle[] | NormalizedCandle[],
  options: LinearRegressionOptions = {},
): Series<LinearRegressionValue | null> {
  const { period = 14, stdDev = 2, source = "close" } = options;
  assertPriceSource("Linear Regression source", source);
  assertPeriod("Linear Regression period", period, 2);
  assertPositive("Linear Regression standard deviation multiplier", stdDev);

  const normalized = ensureNormalized(candles);
  const result: Series<LinearRegressionValue | null> = [];
  const prices = normalized.map((c) => getPrice(c, source));

  for (let i = 0; i < normalized.length; i++) {
    if (i < period - 1) {
      result.push({ time: normalized[i].time, value: null });
      continue;
    }
    const window = prices.slice(i - period + 1, i + 1);
    result.push({ time: normalized[i].time, value: fitRegressionWindow(window, stdDev) });
  }

  return tagSeries(result, withLabelParams(LINEAR_REG_META, [period, stdDev]));
}

/** One bar of a regression channel */
export type LinearRegressionChannelValue = {
  upper: number | null;
  middle: number | null;
  lower: number | null;
};

/**
 * The regression channel of the last bar: the line fitted over the last
 * `period` bars, and parallel lines `stdDev` residual standard deviations
 * above and below it, given only on those bars. Every earlier bar is null,
 * and so is every bar when there are fewer than `period` bars.
 *
 * Only the last window is fitted, with the same fit as {@link linearRegression},
 * so the line's last point is that function's last `value`, `upper` and
 * `lower`. A live chart recomputes the channel on every completed bar, so
 * the cost is one fit of `period` bars rather than one per bar.
 *
 * @internal Used by the `linearRegressionChannel` preset.
 */
export function linearRegressionChannelSeries(
  candles: Candle[] | NormalizedCandle[],
  options: LinearRegressionOptions = {},
): Series<LinearRegressionChannelValue> {
  const { period = 100, stdDev = 2, source = "close" } = options;
  assertPriceSource("Linear Regression source", source);
  assertPeriod("Linear Regression period", period, 2);
  assertPositive("Linear Regression standard deviation multiplier", stdDev);

  const normalized = ensureNormalized(candles);
  const n = normalized.length;
  const start = n - period;
  const last =
    start >= 0
      ? fitRegressionWindow(
          normalized.slice(start).map((c) => getPrice(c, source)),
          stdDev,
        )
      : null;
  const offset = last ? stdDev * last.residualStdDev : 0;

  const result: Series<LinearRegressionChannelValue> = normalized.map((candle, i) => {
    if (last === null || i < start) {
      return { time: candle.time, value: { upper: null, middle: null, lower: null } };
    }
    const middle = last.intercept + last.slope * (i - start);
    return { time: candle.time, value: { upper: middle + offset, middle, lower: middle - offset } };
  });

  return tagSeries(result, withLabelParams(LINEAR_REG_CHANNEL_META, [period, stdDev]));
}
