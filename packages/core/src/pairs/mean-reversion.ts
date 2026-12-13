/**
 * Mean reversion analysis: half-life and Hurst exponent
 *
 * @module pairs/mean-reversion
 */

import type { MeanReversionResult } from "../types/pairs";
import { olsRegression } from "./regression";

/**
 * Estimate the Hurst exponent of a series from how the size of its
 * changes grows with the horizon: `rms(x[t+τ] − x[t]) ∝ τ^H`, fitted over
 * τ = 2…20 (fewer for short series) on a log-log scale.
 *
 * The estimate works on the series level, so for a spread:
 * - H < 0.5: mean-reverting (H ≈ 0 for a spread that is white noise)
 * - H ≈ 0.5: random walk
 * - H > 0.5: trending
 *
 * Rescaled-range (R/S) analysis is not used here: it expects the
 * increments of a process, and applied to a stationary level it reports
 * H above 0.5 even for a strongly mean-reverting spread.
 */
function estimateHurst(series: number[]): number {
  const n = series.length;
  const maxLag = Math.min(20, Math.floor(n / 4));
  if (maxLag < 4) return 0.5;

  const logLags: number[] = [];
  const logStds: number[] = [];
  for (let lag = 2; lag <= maxLag; lag++) {
    // Mean square of the τ-differences, not demeaned: a spread has no drift
    // to remove, and demeaning shrinks the long-lag values on short samples,
    // which biases H low.
    let sumSq = 0;
    for (let i = lag; i < n; i++) {
      const d = series[i] - series[i - lag];
      sumSq += d * d;
    }
    const meanSquare = sumSq / (n - lag);
    if (meanSquare > 0) {
      logLags.push(Math.log(lag));
      logStds.push(0.5 * Math.log(meanSquare));
    }
  }

  if (logLags.length < 2) return 0.5;

  // Linear regression: log(std) = H * log(lag) + c
  const { beta: hurst } = olsRegression(logLags, logStds);
  return Math.max(0, Math.min(1, hurst));
}

/**
 * Analyze mean reversion properties of a spread series
 *
 * Uses AR(1) model: spread_t = lambda * spread_{t-1} + error
 * Half-life = -ln(2) / ln|lambda| for 0 < |lambda| < 1 (a negative lambda
 * flips the sign each bar while the size halves at that rate), 0 for
 * lambda = 0, and Infinity for |lambda| >= 1.
 * The Hurst exponent comes from the variance of lagged differences of the
 * spread: below 0.5 for a mean-reverting spread, about 0.5 for a random walk.
 *
 * @param spreads - Spread values
 * @param maxHalfLife - Maximum half-life to consider mean-reverting (default: 100)
 * @returns Mean reversion analysis including half-life, lambda, and Hurst exponent
 *
 * @example
 * ```ts
 * const result = analyzeMeanReversion(spreadValues, 100);
 * if (result.isMeanReverting) {
 *   console.log(`Half-life: ${result.halfLife} bars`);
 * }
 * ```
 */
export function analyzeMeanReversion(spreads: number[], maxHalfLife = 100): MeanReversionResult {
  if (spreads.length < 10) {
    return {
      halfLife: Number.POSITIVE_INFINITY,
      lambda: 1,
      isMeanReverting: false,
      hurstExponent: 0.5,
    };
  }

  // AR(1): spread_t = c + lambda * spread_{t-1} + error
  const y = spreads.slice(1);
  const x = spreads.slice(0, -1);
  const { beta: lambda } = olsRegression(x, y);

  // Half-life of the deviation's size. A negative lambda flips the sign each
  // bar while |lambda| still sets how fast the size shrinks; lambda = 0
  // reverts within one bar; |lambda| >= 1 never reverts.
  const halfLife =
    Math.abs(lambda) < 1
      ? lambda === 0
        ? 0
        : -Math.log(2) / Math.log(Math.abs(lambda))
      : Number.POSITIVE_INFINITY;

  // Hurst exponent (variance of lagged differences on the spread level)
  const hurstExponent = estimateHurst(spreads);

  // Primary criterion: AR(1) half-life within reasonable range.
  // The Hurst exponent is reported as supplementary evidence, not a gate.
  const isMeanReverting = lambda > -1 && lambda < 1 && halfLife < maxHalfLife;

  return { halfLife, lambda, isMeanReverting, hurstExponent };
}
