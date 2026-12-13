/**
 * Stock Screener Engine (Node.js-only)
 *
 * This module contains Node.js-specific screening functions that require
 * filesystem access. For browser-compatible functions, use screen-stock.ts.
 */

import type { Condition } from "../types";
import { err, ok, type Result, tcError } from "../types/result";
import { loadCsvDirectory } from "./csv-loader";
import { firstUncomputableField, screenStock } from "./screen-stock";
import type { ScreeningOptions, ScreeningResult, ScreeningSessionResult } from "./types";

/**
 * Run screening session across all CSV files in directory
 *
 * @param options - Screening options
 * @returns Complete screening session result
 *
 * @example
 * ```ts
 * import { runScreening } from "trendcraft/screening";
 * import { and, goldenCrossCondition, deadCrossCondition, volumeAnomalyCondition } from "trendcraft";
 *
 * const results = runScreening({
 *   dataPath: "./data",
 *   criteria: {
 *     name: "GC + Volume",
 *     entry: and(goldenCrossCondition(5, 25), volumeAnomalyCondition(2.0, 20)),
 *     exit: deadCrossCondition(5, 25),
 *   },
 *   minAvgAtrPercent: 2.3,
 * });
 *
 * console.log(`Found ${results.summary.entrySignals} entry signals`);
 * ```
 */
export function runScreening(options: ScreeningOptions): ScreeningSessionResult {
  const {
    dataPath,
    criteria,
    minDataPoints = 100,
    minAvgAtrPercent: minAvgAtrPercentOption,
    minAtrPercent: deprecatedMinAtrPercent,
    includeCandles = false,
    mtfTimeframes,
    onProgress,
  } = options;

  // The CLI rejects these; the library entry must too, or a negative bound
  // turns a filter off without saying so.
  if (!Number.isInteger(minDataPoints) || minDataPoints < 0) {
    throw new Error(`minDataPoints must be a non-negative integer, got ${minDataPoints}`);
  }
  const minAvgAtrPercent = minAvgAtrPercentOption ?? deprecatedMinAtrPercent;
  if (
    minAvgAtrPercent !== undefined &&
    (!Number.isFinite(minAvgAtrPercent) || minAvgAtrPercent < 0)
  ) {
    throw new Error(`minAvgAtrPercent must be a non-negative number, got ${minAvgAtrPercent}`);
  }

  const startTime = Date.now();

  // Load all CSV files
  const { results: loadedStocks, errors: loadErrors } = loadCsvDirectory(dataPath, {
    onProgress,
  });

  const screeningResults: ScreeningResult[] = [];
  const skipped: Array<{ ticker: string; reason: string }> = [];

  // Add load errors to skipped
  for (const err of loadErrors) {
    skipped.push({ ticker: err.ticker, reason: err.error });
  }

  // Screen each stock
  for (const stock of loadedStocks) {
    // Check minimum data points
    if (stock.candles.length < minDataPoints) {
      skipped.push({
        ticker: stock.ticker,
        reason: `Insufficient data (${stock.candles.length} < ${minDataPoints})`,
      });
      continue;
    }

    try {
      const result = screenStock(stock.ticker, stock.candles, criteria, {
        includeCandles,
        mtfTimeframes,
      });

      // A headline field that is not a real number means the symbol could
      // not be evaluated, not that it passed. Malformed OHLC rows reach here
      // in more than one shape: a mid-series one poisons every later ATR
      // value through Wilder smoothing, while one on the LAST row leaves
      // `avgAtrPercent` finite and takes out `currentPrice` instead.
      const uncomputable = firstUncomputableField(result);
      if (uncomputable !== null) {
        skipped.push({
          ticker: stock.ticker,
          reason: `${uncomputable} not computable — the source data has missing or malformed rows`,
        });
        continue;
      }

      // Check ATR% filter. Written in the positive form, matching
      // `passesAtrFilter`, so an unexpected non-finite value fails closed.
      if (minAvgAtrPercent !== undefined && !(result.avgAtrPercent >= minAvgAtrPercent)) {
        skipped.push({
          ticker: stock.ticker,
          reason: `Average ATR% too low (${result.avgAtrPercent.toFixed(2)}% < ${minAvgAtrPercent}%)`,
        });
        continue;
      }

      screeningResults.push(result);
    } catch (e) {
      skipped.push({ ticker: stock.ticker, reason: String(e) });
    }
  }

  // Sort results: entry signals first, then by average ATR% descending
  screeningResults.sort((a, b) => {
    if (a.entrySignal !== b.entrySignal) {
      return a.entrySignal ? -1 : 1;
    }
    if (a.exitSignal !== b.exitSignal) {
      return a.exitSignal ? -1 : 1;
    }
    return b.avgAtrPercent - a.avgAtrPercent;
  });

  const processingTimeMs = Date.now() - startTime;

  return {
    timestamp: startTime,
    criteria: {
      name: criteria.name,
      entryDescription: getConditionDescription(criteria.entry),
      exitDescription: criteria.exit ? getConditionDescription(criteria.exit) : undefined,
    },
    options: {
      dataPath,
      minDataPoints,
      minAvgAtrPercent,
      minAtrPercent: minAvgAtrPercent,
    },
    summary: {
      // `loadCsvDirectory` already partitions the directory into these two,
      // so the counters agree with the run instead of with a second scan
      // taken after it finished.
      totalFiles: loadedStocks.length + loadErrors.length,
      processedFiles: screeningResults.length,
      skippedFiles: skipped.length,
      entrySignals: screeningResults.filter((r) => r.entrySignal).length,
      exitSignals: screeningResults.filter((r) => r.exitSignal).length,
      processingTimeMs,
    },
    results: screeningResults,
    skipped,
  };
}

/**
 * Get human-readable description of a condition
 */
function getConditionDescription(condition: Condition): string {
  if (typeof condition === "function") {
    return "Custom function";
  }
  if (condition.type === "preset") {
    return condition.name;
  }
  if (condition.type === "mtf-preset") {
    return condition.name;
  }
  // Combined condition
  const combined = condition;
  const childDescs = combined.conditions.map((c) => getConditionDescription(c as Condition));
  if (combined.type === "not") {
    return `NOT(${childDescs[0]})`;
  }
  return `${combined.type.toUpperCase()}(${childDescs.join(", ")})`;
}

/**
 * Safe variant of runScreening that returns a Result instead of throwing.
 *
 * @example
 * ```ts
 * const result = runScreeningSafe(options);
 * if (result.ok) {
 *   console.log(result.value.summary);
 * } else {
 *   console.error(result.error.message);
 * }
 * ```
 */
export function runScreeningSafe(options: ScreeningOptions): Result<ScreeningSessionResult> {
  try {
    return ok(runScreening(options));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return err(
      tcError(
        "SCREENING_FAILED",
        message,
        { dataPath: options.dataPath },
        error instanceof Error ? error : undefined,
      ),
    );
  }
}
