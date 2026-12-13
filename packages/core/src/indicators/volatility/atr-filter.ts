/**
 * ATR-based Stock Screening Filter
 *
 * Filters stocks based on ATR% (ATR as percentage of price).
 * Trend-following strategies work better on stocks with sufficient volatility.
 *
 * Research findings (2025-12-25), on the average ATR% over 252 bars:
 * - Success stocks: average ATR% >= 2.31% (avg 3.07%)
 * - Failed stocks: average ATR% avg 2.12%
 * - Threshold 2.3% achieves 100% precision in filtering out low-volatility failures
 */

import { ensureNormalized } from "../../core/normalize";
import { tagSeries, withLabelParams } from "../../core/tag-series";
import type { Candle, NormalizedCandle, Series } from "../../types";
import type { SeriesMeta } from "../../types/candle";
import { assertPeriod } from "../../utils/validate-period";
import { atr } from "./atr";

/**
 * ATR filter options
 */
export type AtrFilterOptions = {
  /** ATR calculation period (default: 14) */
  atrPeriod?: number;
  /** Lookback period for averaging ATR% (default: 252, ~1 year) */
  lookbackPeriod?: number;
  /** Minimum ATR% threshold (default: 2.3) */
  threshold?: number;
};

/**
 * ATR filter result
 */
export type AtrFilterResult = {
  /** Whether the stock passes the ATR filter */
  passes: boolean;
  /** Average ATR% over the lookback period (see {@link calculateAvgAtrPercent}) */
  avgAtrPercent: number;
  /** @deprecated Renamed to `avgAtrPercent`; the same value. Will be removed in a future release. */
  atrPercent: number;
  /** Threshold used for comparison */
  threshold: number;
};

/** One stock in {@link filterStocksByAtr} output. */
export type AtrFilteredStock = {
  ticker: string;
  /** Average ATR% over the lookback period */
  avgAtrPercent: number;
  /** @deprecated Renamed to `avgAtrPercent`; the same value. Will be removed in a future release. */
  atrPercent: number;
};

/** Default ATR% threshold based on research */
export const DEFAULT_ATR_THRESHOLD = 2.3;

/**
 * ATR% together with the evidence behind it.
 *
 * `sampleCount` is how many bars actually contributed. It is 0 when nothing
 * could be measured — fewer candles than the ATR period, or no bar with a
 * positive close — in which case `avgAtrPercent` is a placeholder `0` rather
 * than a reading. Callers that must not treat "no volatility measurable" as
 * "no volatility" check `sampleCount` first.
 */
export type AtrPercentDetail = {
  /** Average ATR% over the lookback period, or `0` when `sampleCount` is 0 */
  avgAtrPercent: number;
  /** @deprecated Renamed to `avgAtrPercent`; the same value. Will be removed in a future release. */
  atrPercent: number;
  /** Bars that contributed to the average */
  sampleCount: number;
};

/**
 * Calculate ATR% and report how many bars it could measure.
 *
 * Same computation as {@link calculateAvgAtrPercent}, which returns only the
 * number. Use this when a substituted `0` and a genuine zero-volatility
 * reading must be told apart.
 *
 * @param candles - Array of candles
 * @param options - Calculation options
 * @returns The average ATR% and the number of contributing bars
 *
 * @example
 * ```ts
 * const { avgAtrPercent, sampleCount } = calculateAvgAtrPercentDetail(candles);
 * if (sampleCount === 0) {
 *   console.log("ATR% is not measurable for this series");
 * } else {
 *   console.log(`Average ATR%: ${avgAtrPercent.toFixed(2)}%`);
 * }
 * ```
 */
export function calculateAvgAtrPercentDetail(
  candles: Candle[] | NormalizedCandle[],
  options: Omit<AtrFilterOptions, "threshold"> = {},
): AtrPercentDetail {
  const { atrPeriod = 14, lookbackPeriod = 252 } = options;
  assertPeriod("ATR filter lookbackPeriod", lookbackPeriod);
  assertPeriod("ATR filter atrPeriod", atrPeriod);

  const normalized = ensureNormalized(candles);

  if (normalized.length < atrPeriod) {
    return { avgAtrPercent: 0, atrPercent: 0, sampleCount: 0 };
  }

  // Calculate ATR series
  const atrValues = atr(normalized, { period: atrPeriod });

  // Create time-based lookup map for ATR values
  const atrMap = new Map<number, number | null>();
  for (const v of atrValues) {
    atrMap.set(v.time, v.value);
  }

  // Calculate ATR% for each candle in lookback period
  const startIdx = Math.max(0, normalized.length - lookbackPeriod);
  let sum = 0;
  let count = 0;

  for (let i = startIdx; i < normalized.length; i++) {
    const candle = normalized[i];
    const atrValue = atrMap.get(candle.time);

    if (atrValue !== null && atrValue !== undefined && candle.close > 0) {
      const atrPct = (atrValue / candle.close) * 100;
      sum += atrPct;
      count++;
    }
  }

  const avgAtrPercent = count > 0 ? sum / count : 0;
  return { avgAtrPercent, atrPercent: avgAtrPercent, sampleCount: count };
}

/**
 * Calculate the average ATR% (ATR as percentage of price) over the lookback
 * period.
 *
 * Each bar's ATR% = (ATR / Close) * 100, averaged over the last
 * `lookbackPeriod` bars (default 252, about a year). This is a long-run
 * volatility level for screening, not the current bar's ATR%: for that, use
 * {@link atrPercentSeries} or the `atrPercentAbove` / `atrPercentBelow`
 * conditions, whose values swing well above and below this average.
 *
 * Returns `0` both for a genuinely flat series and for one where nothing
 * could be measured. {@link calculateAvgAtrPercentDetail} distinguishes the two.
 *
 * @param candles - Array of candles
 * @param options - Calculation options
 * @returns Average ATR% over the lookback period
 *
 * @example
 * ```ts
 * const avgAtrPct = calculateAvgAtrPercent(candles);
 * console.log(`Average ATR%: ${avgAtrPct.toFixed(2)}%`);
 * ```
 */
export function calculateAvgAtrPercent(
  candles: Candle[] | NormalizedCandle[],
  options: Omit<AtrFilterOptions, "threshold"> = {},
): number {
  return calculateAvgAtrPercentDetail(candles, options).avgAtrPercent;
}

/**
 * @deprecated Renamed to {@link calculateAvgAtrPercent}: it returns the
 * average ATR% over the lookback period, not the current bar's. Will be
 * removed in a future release.
 */
export const calculateAtrPercent = calculateAvgAtrPercent;

/**
 * @deprecated Renamed to {@link calculateAvgAtrPercentDetail}. Will be
 * removed in a future release.
 */
export const calculateAtrPercentDetail = calculateAvgAtrPercentDetail;

/** Series metadata for `atrPercentSeries`; the label gains the ATR period. */
export const ATR_PERCENT_META: SeriesMeta = { kind: "atrPercent", overlay: false, label: "ATR%" };

/**
 * Calculate ATR% series (ATR% for each candle)
 *
 * @param candles - Array of candles
 * @param atrPeriod - ATR calculation period (default: 14)
 * @returns Series of ATR% values
 *
 * @example
 * ```ts
 * const atrPctSeries = atrPercentSeries(candles);
 * ```
 */
export function atrPercentSeries(
  candles: Candle[] | NormalizedCandle[],
  atrPeriod = 14,
): Series<number | null> {
  assertPeriod("ATR filter atrPeriod", atrPeriod);
  const normalized = ensureNormalized(candles);
  const meta = withLabelParams(ATR_PERCENT_META, [atrPeriod]);

  if (normalized.length === 0) {
    return tagSeries([], meta);
  }

  const atrValues = atr(normalized, { period: atrPeriod });

  const result: Series<number | null> = atrValues.map((atrVal, i) => {
    const close = normalized[i].close;
    if (atrVal.value === null || close <= 0) {
      return { time: atrVal.time, value: null };
    }
    return {
      time: atrVal.time,
      value: (atrVal.value / close) * 100,
    };
  });
  return tagSeries(result, meta);
}

/**
 * Check if a stock passes the ATR filter
 *
 * Stocks with low ATR% (low relative volatility) are filtered out because
 * trend-following strategies like GC + Volume signals don't work well
 * when price movements are too small.
 *
 * @param candles - Array of candles
 * @param options - Filter options
 * @returns Filter result with pass/fail and the average ATR%
 *
 * @example
 * ```ts
 * const result = passesAtrFilter(candles);
 * if (result.passes) {
 *   console.log(`Stock suitable for trend-following (avg ATR%: ${result.avgAtrPercent.toFixed(2)}%)`);
 * } else {
 *   console.log(`Stock too low volatility (avg ATR%: ${result.avgAtrPercent.toFixed(2)}%)`);
 * }
 * ```
 */
export function passesAtrFilter(
  candles: Candle[] | NormalizedCandle[],
  options: AtrFilterOptions = {},
): AtrFilterResult {
  const { threshold = DEFAULT_ATR_THRESHOLD, ...calcOptions } = options;

  const { avgAtrPercent, sampleCount } = calculateAvgAtrPercentDetail(candles, calcOptions);

  return {
    // A volatility that could not be measured must not clear a volatility
    // minimum. `>=` alone rejects NaN but ACCEPTS +Infinity (which an
    // overflowing price column produces) and the substituted `0` that a
    // too-short series yields (which clears `threshold: 0`).
    passes: sampleCount > 0 && Number.isFinite(avgAtrPercent) && avgAtrPercent >= threshold,
    avgAtrPercent,
    atrPercent: avgAtrPercent,
    threshold,
  };
}

/**
 * Filter multiple stocks based on ATR%
 *
 * @param stocksData - Map of ticker to candles
 * @param options - Filter options
 * @returns Object with passing and failing stocks
 *
 * @example
 * ```ts
 * const stocks = {
 *   '6758.T': sonyCandles,
 *   '7203.T': toyotaCandles,
 * };
 *
 * const { passing, failing } = filterStocksByAtr(stocks);
 * console.log('Suitable stocks:', passing.map(s => s.ticker));
 * ```
 */
export function filterStocksByAtr(
  stocksData: Record<string, Candle[] | NormalizedCandle[]>,
  options: AtrFilterOptions = {},
): {
  passing: AtrFilteredStock[];
  failing: AtrFilteredStock[];
} {
  const passing: AtrFilteredStock[] = [];
  const failing: AtrFilteredStock[] = [];

  for (const [ticker, candles] of Object.entries(stocksData)) {
    const result = passesAtrFilter(candles, options);
    const entry = {
      ticker,
      avgAtrPercent: result.avgAtrPercent,
      atrPercent: result.avgAtrPercent,
    };
    (result.passes ? passing : failing).push(entry);
  }

  // Sort by average ATR% descending
  passing.sort((a, b) => b.avgAtrPercent - a.avgAtrPercent);
  failing.sort((a, b) => b.avgAtrPercent - a.avgAtrPercent);

  return { passing, failing };
}
