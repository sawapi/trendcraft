/**
 * Scaled Entry Backtest - Utility Functions
 *
 * Helper functions for the scaled entry backtest engine:
 * statistics calculation, slippage, and standard backtest delegation.
 */

import type { BacktestResult, Condition, NormalizedCandle } from "../types";
import type { ExtendedCondition } from "./conditions";
import type { MtfBacktestOptions } from "./engine";
import { runBacktest } from "./engine";
import { type BacktestSpanInfo, MS_PER_DAY as ENGINE_MS_PER_DAY } from "./engine-utils";

/**
 * Re-export of `engine-utils`'s `MS_PER_DAY` so existing consumers
 * importing from this module still resolve the same constant.
 */
export const MS_PER_DAY = ENGINE_MS_PER_DAY;

/**
 * Standard (non-scaled) backtest - delegates to main engine.
 *
 * Takes the full `MtfBacktestOptions` surface: this is the path a
 * single-tranche `runBacktestScaled` call takes, and everything the main
 * engine implements — MTF timeframes, fundamentals, data validation — reaches
 * it through here.
 */
export function runStandardBacktest(
  candles: NormalizedCandle[],
  entryCondition: Condition | ExtendedCondition,
  exitCondition: Condition | ExtendedCondition,
  options: MtfBacktestOptions,
): BacktestResult {
  return runBacktest(candles, entryCondition, exitCondition, options);
}

/**
 * Apply slippage to price
 */
export function applySlippage(price: number, slippage: number, direction: "buy" | "sell"): number {
  const slippageMultiplier = slippage / 100;
  if (direction === "buy") {
    return price * (1 + slippageMultiplier);
  }
  return price * (1 - slippageMultiplier);
}

/**
 * Calculate backtest statistics.
 *
 * The scaled-entry path used to carry a copy of this function that had drifted
 * only in its comments; it now shares the engine's implementation so the two
 * paths cannot report differently defined statistics. The same goes for
 * `emptyResult`, the result of a run without trades.
 */
export { calculateStats, emptyResult } from "./engine-utils";
/**
 * Re-export of `BacktestSpanInfo` from `engine-utils`. Some host code
 * imported it from this module before the helper was consolidated;
 * keeping the re-export avoids a breaking import-path change.
 */
export type { BacktestSpanInfo };
