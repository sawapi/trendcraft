/**
 * Connors RSI (CRSI) indicator
 *
 * A composite momentum oscillator combining three components:
 * 1. RSI of price
 * 2. RSI of up/down streak length
 * 3. Percent rank of ROC (Rate of Change)
 *
 * CRSI = (RSI(close, rsiPeriod) + RSI(streak, streakPeriod) + PercentRank(ROC(1), rocPeriod)) / 3
 */

import { ensureNormalized, getPrice } from "../../core/normalize";
import { tagSeries, withLabelParams } from "../../core/tag-series";
import type { Candle, NormalizedCandle, PriceSource, Series } from "../../types";
import { assertPeriod } from "../../utils/validate-period";
import { assertPriceSource } from "../../utils/validate-price-source";
import { CONNORS_RSI_META } from "../indicator-meta";
import { rsi } from "./rsi";

/**
 * Connors RSI options
 */
export type ConnorsRsiOptions = {
  /** RSI period for price (default: 3) */
  rsiPeriod?: number;
  /** RSI period for streak (default: 2) */
  streakPeriod?: number;
  /** Lookback period for ROC percent rank (default: 100) */
  rocPeriod?: number;
  /** Price source used for all three components (default: "close") */
  source?: PriceSource;
};

/**
 * Connors RSI value
 */
export type ConnorsRsiValue = {
  /** Composite Connors RSI (average of 3 components) */
  crsi: number | null;
  /** RSI of price */
  rsi: number | null;
  /** RSI of streak */
  streakRsi: number | null;
  /** Percent rank of 1-period ROC */
  rocPercentile: number | null;
};

/**
 * Calculate Connors RSI
 *
 * Larry Connors' composite oscillator (2013 ebook "An Introduction to
 * ConnorsRSI"). Combines three components:
 *
 * 1. RSI(close, rsiPeriod=3) — Wilder-smoothed RSI of the price series
 * 2. RSI(streak, streakPeriod=2) — RSI of the consecutive up/down
 *    streak: +N for N consecutive up closes, -N for N consecutive
 *    down closes, 0 for unchanged
 * 3. PercentRank(ROC(1), rocPeriod=100) — ranks the current 1-bar ROC
 *    against the prior `rocPeriod` ROCs as a percentage
 *
 *   CRSI = (Component1 + Component2 + Component3) / 3
 *
 * The result oscillates between 0 and 100. Connors' convention treats
 * readings above 90 as overbought and below 10 as oversold.
 *
 * Note on percent-rank semantics: this implementation counts ROCs
 * `<=` the current value (population-rank convention) and emits
 * best-effort values during warmup using whatever samples are
 * available. Pine Script's `ta.percentrank` uses strict `<` and waits
 * for a full lookback. Both forms are seen in published references;
 * pre-1.0 the library has not standardized one — tracked in the
 * State Contract Epic notes.
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - Connors RSI options
 * @returns Series of Connors RSI values
 *
 * @example
 * ```ts
 * const crsi = connorsRsi(candles); // Default (3, 2, 100)
 * const crsiCustom = connorsRsi(candles, { rsiPeriod: 3, streakPeriod: 2, rocPeriod: 100 });
 * ```
 */
export function connorsRsi(
  candles: Candle[] | NormalizedCandle[],
  options: ConnorsRsiOptions = {},
): Series<ConnorsRsiValue> {
  const { rsiPeriod = 3, streakPeriod = 2, rocPeriod = 100, source = "close" } = options;
  assertPriceSource("Connors RSI source", source);
  assertPeriod("Connors RSI rocPeriod", rocPeriod);
  assertPeriod("Connors RSI rsiPeriod", rsiPeriod);
  assertPeriod("Connors RSI streakPeriod", streakPeriod);

  const normalized = ensureNormalized(candles);

  if (normalized.length === 0) {
    return [];
  }

  const sourcePrices = normalized.map((c) => getPrice(c, source));

  // Component 1: RSI of price
  const priceRsi = rsi(normalized, { period: rsiPeriod, source });

  // Component 2: Calculate streak and RSI of streak
  // Streak: consecutive up days = positive count, consecutive down days = negative count
  // Compared as computed, without a rounding tolerance: reading one bar as unchanged
  // resets the streak, which would move CRSI by many points away from TA-Lib.
  const streaks: number[] = new Array(normalized.length).fill(0);
  for (let i = 1; i < normalized.length; i++) {
    if (sourcePrices[i] > sourcePrices[i - 1]) {
      streaks[i] = streaks[i - 1] > 0 ? streaks[i - 1] + 1 : 1;
    } else if (sourcePrices[i] < sourcePrices[i - 1]) {
      streaks[i] = streaks[i - 1] < 0 ? streaks[i - 1] - 1 : -1;
    } else {
      streaks[i] = 0;
    }
  }

  // Create synthetic candles from streaks to compute RSI
  const streakCandles: NormalizedCandle[] = normalized.map((c, i) => ({
    time: c.time,
    open: streaks[i],
    high: streaks[i],
    low: streaks[i],
    close: streaks[i],
    volume: 0,
  }));
  const streakRsiResult = rsi(streakCandles, { period: streakPeriod });

  // Component 3: Percent rank of 1-period ROC
  // ROC(1) = (price - prevPrice) / prevPrice * 100
  const roc1: (number | null)[] = new Array(normalized.length).fill(null);
  for (let i = 1; i < normalized.length; i++) {
    const prev = sourcePrices[i - 1];
    if (prev !== 0) {
      roc1[i] = ((sourcePrices[i] - prev) / prev) * 100;
    }
  }

  // Percent rank: what percentage of values in the lookback are <= current value
  const percentRank: (number | null)[] = new Array(normalized.length).fill(null);
  for (let i = 1; i < normalized.length; i++) {
    const currentRoc = roc1[i];
    if (currentRoc === null) continue;

    // Need rocPeriod previous ROC values
    const lookbackStart = Math.max(1, i - rocPeriod);
    let count = 0;
    let lessOrEqual = 0;
    for (let j = lookbackStart; j < i; j++) {
      const rocJ = roc1[j];
      if (rocJ !== null) {
        count++;
        if (rocJ <= currentRoc) {
          lessOrEqual++;
        }
      }
    }

    if (count > 0) {
      percentRank[i] = (lessOrEqual / count) * 100;
    }
  }

  // Combine all three components
  const result: Series<ConnorsRsiValue> = [];
  for (let i = 0; i < normalized.length; i++) {
    const priceRsiVal = priceRsi[i]?.value ?? null;
    const streakRsiVal = streakRsiResult[i]?.value ?? null;
    const rocPctVal = percentRank[i];

    let crsiVal: number | null = null;
    if (priceRsiVal !== null && streakRsiVal !== null && rocPctVal !== null) {
      crsiVal = (priceRsiVal + streakRsiVal + rocPctVal) / 3;
    }

    result.push({
      time: normalized[i].time,
      value: {
        crsi: crsiVal,
        rsi: priceRsiVal,
        streakRsi: streakRsiVal,
        rocPercentile: rocPctVal,
      },
    });
  }

  return tagSeries(result, withLabelParams(CONNORS_RSI_META, [rsiPeriod, streakPeriod, rocPeriod]));
}
