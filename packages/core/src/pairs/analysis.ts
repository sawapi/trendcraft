/**
 * Full pairs trading analysis
 *
 * Combines cointegration testing, spread calculation, mean reversion analysis,
 * and signal generation into a single comprehensive analysis.
 *
 * @module pairs/analysis
 */

import type {
  PairsAnalysisOptions,
  PairsAnalysisResult,
  PairsSignal,
  SpreadPoint,
} from "../types/pairs";
import { joinOnTime } from "../utils/align";
import { adfTest } from "./adf";
import { engleGrangerCriticalValues, engleGrangerPValue } from "./cointegration";
import { analyzeMeanReversion } from "./mean-reversion";
import { olsRegression } from "./regression";
import {
  assertHedgeRatioWindow,
  assertRollingWindow,
  calculateRollingHedgeSpread,
  calculateSpread,
} from "./spread";

/**
 * Generate pairs trading signals based on z-score thresholds
 */
function generatePairsSignals(
  spread: SpreadPoint[],
  entryThreshold: number,
  exitThreshold: number,
): PairsSignal[] {
  const signals: PairsSignal[] = [];
  let position: "long" | "short" | "none" = "none";

  for (const point of spread) {
    const { time, zScore, spread: spreadValue } = point;
    if (zScore === null || spreadValue === null) continue;

    if (position === "none") {
      if (zScore < -entryThreshold) {
        signals.push({
          time,
          type: "open_long",
          zScore,
          spread: spreadValue,
        });
        position = "long";
      } else if (zScore > entryThreshold) {
        signals.push({
          time,
          type: "open_short",
          zScore,
          spread: spreadValue,
        });
        position = "short";
      }
    } else if (position === "long") {
      if (zScore > -exitThreshold) {
        signals.push({ time, type: "close", zScore, spread: spreadValue });
        position = "none";
      }
    } else if (position === "short") {
      if (zScore < exitThreshold) {
        signals.push({ time, type: "close", zScore, spread: spreadValue });
        position = "none";
      }
    }
  }

  return signals;
}

/**
 * Full pairs trading analysis between two instruments
 *
 * Performs Engle-Granger cointegration test, calculates the spread and z-scores,
 * analyzes mean reversion properties (half-life, Hurst exponent), and, when
 * `hedgeRatioWindow` is set, generates trading signals based on z-score
 * thresholds.
 *
 * By default the spread and z-scores come from one fit over the whole sample,
 * so each value also depends on bars after it: they describe the sample, and
 * `signals` is empty, because a signal from that fit would not have been
 * available on its bar. Set `hedgeRatioWindow` (and optionally
 * `rollingWindow`) for a spread series and signals that use only the data up
 * to each bar; values are `null` (and no signal is given) until their windows
 * are full.
 *
 * The residual ADF statistic is judged against the two-variable Engle-Granger
 * critical values for the sample size, and `cointegration.pValue` comes from
 * the same distribution (not the one-variable ADF values `adfTest` reports).
 *
 * @param seriesA - Price series for instrument A (dependent variable)
 * @param seriesB - Price series for instrument B (independent variable).
 *   The two series are joined on `time`; only timestamps present in both are used.
 * @param options - Analysis options
 * @returns Complete pairs analysis result
 *
 * @example
 * ```ts
 * const goog = candlesGOOG.map(c => ({ time: c.time, value: c.close }));
 * const msft = candlesMSFT.map(c => ({ time: c.time, value: c.close }));
 * const result = analyzePair(goog, msft);
 *
 * if (result.cointegration.isCointegrated) {
 *   console.log(`Hedge ratio: ${result.cointegration.hedgeRatio}`);
 *   console.log(`Half-life: ${result.meanReversion.halfLife} bars`);
 * }
 *
 * // Signals need a rolling hedge ratio; without it `signals` is empty
 * const { signals } = analyzePair(goog, msft, { hedgeRatioWindow: 60, rollingWindow: 20 });
 * ```
 */
export function analyzePair(
  seriesA: Array<{ time: number; value: number }>,
  seriesB: Array<{ time: number; value: number }>,
  options: PairsAnalysisOptions = {},
): PairsAnalysisResult {
  const sigLevel = options.significanceLevel ?? 0.05;
  const entryThreshold = options.entryThreshold ?? 2.0;
  const exitThreshold = options.exitThreshold ?? 0.5;
  const maxHalfLife = options.maxHalfLife ?? 100;

  // Pair prices observed at the same time, not at the same array index.
  const { times, a: pricesA, b: pricesB } = joinOnTime(seriesA, seriesB);
  const hedgeRatioWindow = options.hedgeRatioWindow ?? 0;
  const rollingWindow = options.rollingWindow ?? 0;
  assertRollingWindow("analyzePair", rollingWindow);
  if (hedgeRatioWindow !== 0) assertHedgeRatioWindow("analyzePair", hedgeRatioWindow, times.length);

  // 1. OLS regression: A = beta * B + intercept + residuals
  const { beta: hedgeRatio, intercept, rSquared, residuals } = olsRegression(pricesB, pricesA);

  // 2. ADF test on residuals (Engle-Granger method). The residuals come from
  // an estimated hedge ratio, so the statistic is compared against the
  // two-variable cointegration critical values, not the one-variable ADF ones.
  const adfStatistic = adfTest(residuals).adfStatistic;
  const criticalValues = engleGrangerCriticalValues(residuals.length);
  const pValue = engleGrangerPValue(adfStatistic);
  const adf = { adfStatistic, criticalValues, pValue };

  const critValue =
    sigLevel <= 0.01
      ? adf.criticalValues["1%"]
      : sigLevel <= 0.05
        ? adf.criticalValues["5%"]
        : adf.criticalValues["10%"];
  const isCointegrated = adf.adfStatistic < critValue;

  // 3. Spread series. With hedgeRatioWindow each
  // bar's spread uses only that bar and the ones before it.
  const spreadSeries =
    hedgeRatioWindow > 0
      ? calculateRollingHedgeSpread(
          pricesA,
          pricesB,
          times,
          hedgeRatioWindow,
          rollingWindow > 0 ? rollingWindow : hedgeRatioWindow,
        )
      : calculateSpread(pricesA, pricesB, hedgeRatio, intercept, times, options);

  // 4. Mean reversion analysis of the full-sample spread (the OLS residuals)
  const meanReversion = analyzeMeanReversion(residuals, maxHalfLife);

  // 5. Generate signals, only from the rolling spread: a full-sample spread
  // uses later bars, so signals from it could not have been acted on.
  const signals =
    hedgeRatioWindow > 0 ? generatePairsSignals(spreadSeries, entryThreshold, exitThreshold) : [];

  // 6. Assessment
  const isViable = isCointegrated && meanReversion.isMeanReverting;
  let reason: string;
  let confidenceFactor: number;

  if (!isCointegrated) {
    reason = `Pair is not cointegrated (ADF=${adf.adfStatistic.toFixed(2)}, p=${adf.pValue.toFixed(3)}). Spread may not be stationary.`;
    confidenceFactor = 0.1;
  } else if (!meanReversion.isMeanReverting) {
    reason = `Pair is cointegrated but mean reversion is too slow (half-life=${meanReversion.halfLife.toFixed(0)} bars).`;
    confidenceFactor = 0.3;
  } else {
    reason = `Viable pair: cointegrated (p=${adf.pValue.toFixed(3)}), half-life=${meanReversion.halfLife.toFixed(1)} bars, Hurst=${meanReversion.hurstExponent.toFixed(3)}.`;
    confidenceFactor = Math.max(
      0,
      Math.min(1, (1 - adf.pValue) * (1 - meanReversion.hurstExponent * 2)),
    );
  }

  return {
    cointegration: {
      isCointegrated,
      adfStatistic: adf.adfStatistic,
      criticalValues: adf.criticalValues,
      pValue: adf.pValue,
      hedgeRatio,
      intercept,
      rSquared,
      significanceLevel: sigLevel,
    },
    meanReversion,
    spreadSeries,
    signals,
    assessment: { isViable, reason, confidenceFactor },
  };
}
