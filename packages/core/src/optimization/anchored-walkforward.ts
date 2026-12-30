/**
 * Anchored Walk-Forward Analysis
 *
 * Fixed-origin expanding window optimization to validate strategy robustness
 * while preventing overfitting.
 *
 * Unlike rolling walk-forward which uses a sliding window of fixed size,
 * AWF keeps the start point fixed and progressively expands the training period.
 */

import { runBacktestCarryingTax } from "../backtest/engine";
import { ensureInTimeOrder } from "../core/normalize";
import type { BacktestOptions, Condition, NormalizedCandle } from "../types";
import type {
  AnchoredWalkForwardOptions,
  AWFPeriod,
  AWFResult,
  AWFSkippedPeriod,
  OptimizationConstraint,
  OptimizationMetric,
} from "../types/optimization";
import { err, ok, type Result, tcError } from "../types/result";
import {
  analyzeConditionStability,
  calculateAggregateAWFMetrics,
  generateAWFRecommendation,
} from "./anchored-walkforward-utils";
import {
  buildCombinationCondition,
  type CombinationSearchOptions,
  type ConditionDefinition,
  combinationSearch,
} from "./combination-search";
import { DEFAULT_BACKTEST_CAPITAL } from "./constants";
import { assertOptimizerKeywords, calculateAllMetrics } from "./metrics";
import { validatePurgeBars } from "./walkforward";
import {
  assertNoOwnWarmup,
  testWindowTaxCarry,
  validateWarmupBars,
  warmWindow,
} from "./walkforward-shared";

// Re-export public utility functions
export {
  formatAWFResult,
  getAWFEquityCurve,
  summarizeAWFResult,
} from "./anchored-walkforward-utils";

/**
 * Default AWF options
 */
const DEFAULT_OPTIONS = {
  initialTrainSize: 504, // ~2 years
  expansionStep: 252, // ~1 year
  testSize: 252, // ~1 year
  metric: "sharpe" as OptimizationMetric,
} as const;

/**
 * Period boundary indices
 */
type PeriodBoundary = {
  trainStart: number;
  trainEnd: number;
  testStart: number;
  testEnd: number;
};

/**
 * Generate AWF period boundaries
 */
export function generateAWFBoundaries(
  candles: NormalizedCandle[],
  options: AnchoredWalkForwardOptions,
): PeriodBoundary[] {
  candles = ensureInTimeOrder(candles);
  const initialTrainSize = options.initialTrainSize ?? DEFAULT_OPTIONS.initialTrainSize;
  const expansionStep = options.expansionStep ?? DEFAULT_OPTIONS.expansionStep;
  const testSize = options.testSize ?? DEFAULT_OPTIONS.testSize;
  const purgeBars = options.purgeBars ?? 0;
  validatePurgeBars(purgeBars);
  const { anchorDate } = options;

  // Find anchor index
  let anchorIndex = candles.findIndex((c) => c.time >= anchorDate);
  if (anchorIndex === -1) anchorIndex = 0;

  const boundaries: PeriodBoundary[] = [];

  let trainEnd = anchorIndex + initialTrainSize - 1;

  while (trainEnd + purgeBars + testSize < candles.length) {
    // The purge gap stays out of both windows — see WalkForwardOptions.purgeBars
    const testStart = trainEnd + 1 + purgeBars;
    const testEnd = Math.min(testStart + testSize - 1, candles.length - 1);

    boundaries.push({
      trainStart: anchorIndex,
      trainEnd,
      testStart,
      testEnd,
    });

    trainEnd += expansionStep;
  }

  return boundaries;
}

/**
 * Calculate number of possible AWF periods
 */
export function calculateAWFPeriodCount(
  totalCandles: number,
  anchorIndex: number,
  initialTrainSize: number,
  expansionStep: number,
  testSize: number,
  purgeBars = 0,
): number {
  const availableCandles = totalCandles - anchorIndex;
  const minRequired = initialTrainSize + purgeBars + testSize;

  if (availableCandles < minRequired) return 0;

  return Math.floor((availableCandles - minRequired) / expansionStep) + 1;
}

/**
 * Turn a selected combination's names back into its condition, splitting
 * them into required and searched the same way `combinationSearch` did.
 */
function rebuildCombination(
  pool: ConditionDefinition[],
  selected: string[],
  requiredNames: string[],
  useOr: boolean,
): Condition {
  const defs = pool.filter((c) => selected.includes(c.name));
  return buildCombinationCondition(
    defs.filter((c) => requiredNames.includes(c.name)),
    defs.filter((c) => !requiredNames.includes(c.name)),
    useOr,
  );
}

/**
 * Run Anchored Walk-Forward analysis with combination search
 *
 * Each period optimizes a condition combination on its expanding training
 * window, then backtests that combination on the following test window.
 *
 * A training window can fail to select anything — every combination violated
 * a constraint, produced no trades, or scored non-finitely. Such a period is
 * recorded in {@link AWFResult.skippedPeriods} and is NOT backtested out of
 * sample: an unselected combination is an empty condition list, and an empty
 * AND is vacuously true, so testing it would report an always-in-the-market
 * strategy as the optimizer's out-of-sample performance. It still counts as a
 * period when `recommendation` asks whether at least half of them traded.
 *
 * Each window is a separate backtest. With a `taxRate` in
 * `combinationOptions.backtestOptions`, the test windows settle tax through
 * one ledger in time order, as consecutive periods of one account: a loss in
 * one test window offsets gains in the next within the same tax year, and a
 * year's net loss is carried into later windows (a skipped period adds
 * nothing). When test windows overlap (`expansionStep < testSize`) each one
 * nets on its own. Training runs always net on their own.
 *
 * @throws If no period selects a combination, or if there is not enough data
 *   for a single period.
 */
export function anchoredWalkForwardAnalysis(
  candles: NormalizedCandle[],
  entryConditions: ConditionDefinition[],
  exitConditions: ConditionDefinition[],
  options: AnchoredWalkForwardOptions,
  combinationOptions: Omit<CombinationSearchOptions, "progressCallback"> = {},
): AWFResult {
  candles = ensureInTimeOrder(candles);
  const metric = options.metric ?? DEFAULT_OPTIONS.metric;
  const constraints = options.constraints ?? ([] as OptimizationConstraint[]);
  const warmupBars = options.warmupBars ?? Number.POSITIVE_INFINITY;
  const { progressCallback } = options;
  assertOptimizerKeywords("anchoredWalkForwardAnalysis", { metric, constraints });
  validateWarmupBars(warmupBars);

  // Generate period boundaries
  const boundaries = generateAWFBoundaries(candles, options);

  if (boundaries.length === 0) {
    const initialTrainSize = options.initialTrainSize ?? DEFAULT_OPTIONS.initialTrainSize;
    const testSize = options.testSize ?? DEFAULT_OPTIONS.testSize;
    throw new Error(
      `Insufficient data for AWF analysis. Need at least ${initialTrainSize + testSize} candles after anchor date.`,
    );
  }

  const periods: AWFPeriod[] = [];
  // One tax ledger across the test windows, in order (see testWindowTaxCarry).
  const testTaxCarry = testWindowTaxCarry(boundaries);
  const skippedPeriods: AWFSkippedPeriod[] = [];
  const conditionOccurrences: Record<string, number> = {};

  // Backtest options
  const backtestOpts: BacktestOptions = combinationOptions.backtestOptions ?? {
    capital: DEFAULT_BACKTEST_CAPITAL,
  };
  assertNoOwnWarmup(backtestOpts);

  // Process each period
  for (let i = 0; i < boundaries.length; i++) {
    const boundary = boundaries[i];

    if (progressCallback) {
      progressCallback(i + 1, boundaries.length, "train");
    }

    // Cut each window with the history in front of it, so indicators open
    // warm instead of going dark for their first lookback bars.
    const train = warmWindow(candles, boundary.trainStart, boundary.trainEnd, warmupBars);
    const test = warmWindow(candles, boundary.testStart, boundary.testEnd, warmupBars);

    // Run combination search on training data
    const searchResult = combinationSearch(train.candles, entryConditions, exitConditions, {
      ...combinationOptions,
      metric,
      constraints,
      backtestOptions: { ...backtestOpts, warmupBars: train.warmupBars },
    });

    // The window this period covers, shared by the tested and the skipped
    // shape so the two cannot describe the same boundary differently.
    const periodWindow = {
      periodNumber: i + 1,
      trainStart: candles[boundary.trainStart].time,
      trainEnd: candles[boundary.trainEnd].time,
      trainCandleCount: train.window.length,
      testStart: candles[boundary.testStart].time,
      testEnd: candles[boundary.testEnd].time,
      testCandleCount: test.window.length,
    };

    // Get best combination. `bestResult` is the single "was anything
    // selected" signal — `bestEntry.length === 0` is not, because an empty
    // entry combination can legitimately win when the caller allows it
    // (minEntryConditions: 0, or required conditions covering the minimum).
    const best = searchResult.bestResult;
    if (best === null) {
      skippedPeriods.push({
        ...periodWindow,
        combinationsTested: searchResult.totalCombinations,
        reason:
          "No combination satisfied the constraints with a finite score and at least one trade.",
      });
      continue;
    }

    const bestEntry = best.entryConditions;
    const bestExit = best.exitConditions;

    // Track condition frequency
    for (const cond of bestEntry) {
      conditionOccurrences[`entry:${cond}`] = (conditionOccurrences[`entry:${cond}`] || 0) + 1;
    }
    for (const cond of bestExit) {
      conditionOccurrences[`exit:${cond}`] = (conditionOccurrences[`exit:${cond}`] || 0) + 1;
    }

    if (progressCallback) {
      progressCallback(i + 1, boundaries.length, "test");
    }

    // Rebuild the selected combination exactly as the search scored it:
    // required conditions ANDed, searched ones joined per `useOr`.
    const entryCondition = rebuildCombination(
      entryConditions,
      bestEntry,
      combinationOptions.requiredEntryConditions ?? [],
      combinationOptions.useOr ?? false,
    );
    const exitCondition = rebuildCombination(
      exitConditions,
      bestExit,
      combinationOptions.requiredExitConditions ?? [],
      combinationOptions.useOr ?? false,
    );

    // In-sample metrics come from the winning entry itself, not from a
    // name-based lookup back into `results`.
    const inSampleMetrics = best.metrics;

    // Run out-of-sample test
    const testBacktest = runBacktestCarryingTax(
      test.candles,
      entryCondition,
      exitCondition,
      { ...backtestOpts, warmupBars: test.warmupBars },
      undefined,
      testTaxCarry,
    );
    const outOfSampleMetrics = calculateAllMetrics(testBacktest, test.window, {
      initialCapital: backtestOpts.capital ?? DEFAULT_BACKTEST_CAPITAL,
    });

    periods.push({
      ...periodWindow,
      bestEntryConditions: bestEntry,
      bestExitConditions: bestExit,
      inSampleMetrics,
      outOfSampleMetrics,
      testBacktest,
    });
  }

  if (periods.length === 0) {
    throw new Error(
      `No AWF period selected a condition combination (${boundaries.length} period(s) evaluated). ` +
        "Relax the constraints, widen the condition pools, or lengthen the training window.",
    );
  }

  // Calculate aggregate metrics
  const aggregateMetrics = calculateAggregateAWFMetrics(periods, metric);

  // Analyze condition stability
  const stabilityAnalysis = analyzeConditionStability(periods, conditionOccurrences);

  // Generate recommendation
  const recommendation = generateAWFRecommendation(
    periods,
    aggregateMetrics,
    stabilityAnalysis,
    skippedPeriods.length,
  );

  return {
    periods,
    skippedPeriods,
    aggregateMetrics,
    stabilityAnalysis,
    recommendation,
  };
}

/**
 * Safe variant of anchoredWalkForwardAnalysis that returns a Result instead of throwing.
 *
 * @example
 * ```ts
 * const result = anchoredWalkForwardAnalysisSafe(candles, entryConditions, exitConditions, options);
 * if (result.ok) {
 *   console.log(result.value.recommendation);
 * } else {
 *   console.error(result.error.message);
 * }
 * ```
 */
export function anchoredWalkForwardAnalysisSafe(
  candles: NormalizedCandle[],
  entryConditions: ConditionDefinition[],
  exitConditions: ConditionDefinition[],
  options: AnchoredWalkForwardOptions,
  combinationOptions: Omit<CombinationSearchOptions, "progressCallback"> = {},
): Result<AWFResult> {
  candles = ensureInTimeOrder(candles);
  try {
    return ok(
      anchoredWalkForwardAnalysis(
        candles,
        entryConditions,
        exitConditions,
        options,
        combinationOptions,
      ),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = message.includes("Insufficient data")
      ? ("INSUFFICIENT_DATA" as const)
      : ("OPTIMIZATION_FAILED" as const);
    return err(tcError(code, message, {}, error instanceof Error ? error : undefined));
  }
}
