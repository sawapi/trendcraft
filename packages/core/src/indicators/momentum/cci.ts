/**
 * Commodity Channel Index (CCI) indicator
 *
 * CCI measures the current price level relative to an average price level
 * over a given period. Used to identify overbought/oversold conditions.
 */

import { ensureNormalized, getPriceSeries } from "../../core/normalize";
import { tagSeries, withLabelParams } from "../../core/tag-series";
import type { Candle, NormalizedCandle, PriceSource, Series } from "../../types";
import { isRoundingTie } from "../../utils/rounding-tie";
import { assertPositive } from "../../utils/validate-number";
import { assertPeriod } from "../../utils/validate-period";
import { assertPriceSource } from "../../utils/validate-price-source";
import { CCI_META } from "../indicator-meta";

/**
 * CCI options
 */
export type CciOptions = {
  /** Period for CCI calculation (default: 20) */
  period?: number;
  /** Constant multiplier (default: 0.015) */
  constant?: number;
  /** Price source (default: 'hlc3' — typical price) */
  source?: PriceSource;
};

/**
 * Calculate Commodity Channel Index
 *
 * CCI = (Typical Price - SMA of Typical Price) / (constant × Mean Deviation)
 * Typical Price = (High + Low + Close) / 3
 *
 * A window whose prices are all equal (floating-point rounding aside) reads 0.
 *
 * Interpretation:
 * - Above +100: Overbought
 * - Below -100: Oversold
 * - Crossing above/below these levels can signal trend changes
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - CCI options
 * @returns Series of CCI values
 *
 * @example
 * ```ts
 * const cciData = cci(candles); // Default 20-period CCI
 * const cciCustom = cci(candles, { period: 14 });
 *
 * // Check for overbought/oversold
 * const isOverbought = cciData[i].value > 100;
 * const isOversold = cciData[i].value < -100;
 * ```
 */
export function cci(
  candles: Candle[] | NormalizedCandle[],
  options: CciOptions = {},
): Series<number | null> {
  const { period = 20, constant = 0.015, source = "hlc3" } = options;
  assertPriceSource("CCI source", source);
  assertPositive("CCI constant", constant);

  assertPeriod("CCI period", period);

  // Normalize if needed
  const normalized = ensureNormalized(candles);

  const result: Series<number | null> = [];

  // Calculate source prices (default: typical price hlc3)
  const typicalPrices: number[] = getPriceSeries(normalized, source);

  for (let i = 0; i < normalized.length; i++) {
    if (i < period - 1) {
      result.push({ time: normalized[i].time, value: null });
      continue;
    }

    // Calculate SMA of typical prices
    let sum = 0;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (let j = i - period + 1; j <= i; j++) {
      sum += typicalPrices[j];
      min = Math.min(min, typicalPrices[j]);
      max = Math.max(max, typicalPrices[j]);
    }
    const smaTP = sum / period;

    // Calculate mean deviation
    let meanDeviation = 0;
    for (let j = i - period + 1; j <= i; j++) {
      meanDeviation += Math.abs(typicalPrices[j] - smaTP);
    }
    meanDeviation /= period;

    // Calculate CCI. A flat window is found from its range, not from a zero
    // mean deviation: sum / period can miss the common price by a rounding
    // step, and dividing that step by itself reads ±1 / constant.
    const cciValue =
      meanDeviation === 0 || isRoundingTie(max, min)
        ? 0
        : (typicalPrices[i] - smaTP) / (constant * meanDeviation);

    result.push({ time: normalized[i].time, value: cciValue });
  }

  return tagSeries(result, withLabelParams(CCI_META, [period]));
}
