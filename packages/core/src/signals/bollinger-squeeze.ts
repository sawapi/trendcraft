/**
 * Bollinger Band Squeeze Detection
 * Detects periods of low volatility (squeeze) that often precede large price movements
 */

import { ensureNormalized } from "../core/normalize";
import { bollingerBands } from "../indicators/volatility/bollinger-bands";
import type { Candle, NormalizedCandle } from "../types";

/**
 * Squeeze signal type
 */
export type SqueezeSignal = {
  /**
   * Timestamp of the first bar ranked in the squeeze: where it started, or
   * the first bar that could be ranked when the data opens in a squeeze
   */
  time: number;
  /** Signal type */
  type: "squeeze";
  /** Bandwidth at detection (upper - lower) / middle */
  bandwidth: number;
  /** Percentile rank of bandwidth in lookback period (0-100, lower = tighter squeeze) */
  percentile: number;
};

/**
 * Options for squeeze detection
 */
export type SqueezeOptions = {
  /** Bollinger Bands period (default: 20) */
  period?: number;
  /** Standard deviation multiplier (default: 2) */
  stdDev?: number;
  /** Lookback period for percentile calculation (default: 120) */
  lookback?: number;
  /** Percentile threshold for squeeze detection (default: 5, meaning bottom 5%) */
  threshold?: number;
};

/**
 * Detect Bollinger Band squeeze signals
 *
 * A squeeze occurs when bandwidth (volatility) contracts to historically low levels.
 * This often precedes a significant price breakout in either direction.
 *
 * One signal per squeeze, on the bar it starts: the first bar whose bandwidth
 * ranks at or below `threshold` after a bar that did not (or that could not
 * be ranked yet). A squeeze that lifts for even one bar and then resumes is
 * signalled again. A bar is ranked against the `lookback` bars before it once
 * at least half of them have a bandwidth, so a signal never depends on bars
 * after it. For the squeeze state on every bar, compare the bands yourself
 * (e.g. Bollinger Bands inside the Keltner Channel).
 *
 * @param candles - Array of candles
 * @param options - Detection options
 * @returns One signal per squeeze, on the bar it starts
 *
 * @example
 * ```ts
 * const signals = bollingerSqueeze(candles);
 * // Signals indicate periods of low volatility
 * // Watch for breakout direction after squeeze
 * ```
 */
export function bollingerSqueeze(
  candles: Candle[] | NormalizedCandle[],
  options: SqueezeOptions = {},
): SqueezeSignal[] {
  const { period = 20, stdDev = 2, lookback = 120, threshold = 5 } = options;

  const normalized = ensureNormalized(candles);

  const bbData = bollingerBands(normalized, { period, stdDev });
  const results: SqueezeSignal[] = [];

  // Calculate bandwidth for each point
  const bandwidths: (number | null)[] = bbData.map((d) => {
    const { upper, lower, middle } = d.value;
    if (upper === null || lower === null || middle === null || middle === 0) {
      return null;
    }
    return (upper - lower) / middle;
  });

  // Whether the bar before was in a squeeze; a bar that cannot be ranked
  // counts as not in one, so the next ranked squeeze bar starts a squeeze.
  let wasInSqueeze = false;

  for (let i = lookback; i < bandwidths.length; i++) {
    const currentBw = bandwidths[i];
    if (currentBw === null) {
      wasInSqueeze = false;
      continue;
    }

    // Get valid bandwidths in lookback period
    const lookbackBws: number[] = [];
    for (let j = i - lookback; j < i; j++) {
      const bw = bandwidths[j];
      if (bw !== null) {
        lookbackBws.push(bw);
      }
    }

    // Need at least 50% valid data
    if (lookbackBws.length < lookback * 0.5) {
      wasInSqueeze = false;
      continue;
    }

    // Calculate percentile rank
    const sorted = [...lookbackBws].sort((a, b) => a - b);
    const rank = sorted.filter((bw) => bw < currentBw).length;
    const percentile = (rank / sorted.length) * 100;

    // In a squeeze when the bandwidth ranks at or below the threshold;
    // signal only on the bar the squeeze starts.
    const inSqueeze = percentile <= threshold;
    if (inSqueeze && !wasInSqueeze) {
      results.push({
        time: normalized[i].time,
        type: "squeeze",
        bandwidth: currentBw,
        percentile,
      });
    }
    wasInSqueeze = inSqueeze;
  }

  return results;
}
