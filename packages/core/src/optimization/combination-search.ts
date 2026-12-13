/**
 * Combination Search
 *
 * Exhaustive search for optimal condition combinations.
 * Tests all possible AND combinations of entry/exit conditions.
 */

import { runBacktest } from "../backtest";
import { and, or } from "../backtest/conditions";
import { IndicatorCache } from "../core/indicator-cache";
import { ensureInTimeOrder } from "../core/normalize";
import type { BacktestOptions, Condition, NormalizedCandle } from "../types";
import type { OptimizationConstraint, OptimizationMetric } from "../types/optimization";
import { DEFAULT_BACKTEST_CAPITAL } from "./constants";
import {
  assertOptimizerKeywords,
  calculateAllMetrics,
  checkConstraint,
  compareMetricBestFirst,
  getMetricValue,
  isMinimizingMetric,
} from "./metrics";

/**
 * Condition definition for combination search
 */
export type ConditionDefinition = {
  /** Unique identifier */
  name: string;
  /** Human-readable display name */
  displayName: string;
  /** Factory function to create the condition */
  create: () => Condition;
  /** Category for grouping (optional) */
  category?: "trend" | "momentum" | "volume" | "volatility" | "pattern";
  /** Whether this is a filter (should not be used alone) */
  isFilter?: boolean;
};

/**
 * Build the condition one combination stands for: the searched conditions
 * joined with AND (or OR when `useOr`), ANDed with the required conditions,
 * which are always ANDed.
 *
 * This is the single owner of that structure. Anything that re-runs a
 * selected combination — the walk-forward out-of-sample step — must build it
 * here, or it tests a different rule from the one the search scored.
 *
 * @example
 * ```ts
 * const trend: ConditionDefinition = { name: "trend", displayName: "Trend", create: () => rsiAbove(50) };
 * const dip: ConditionDefinition = { name: "dip", displayName: "Dip", create: () => rsiBelow(30) };
 * const breakout: ConditionDefinition = { name: "vol", displayName: "Volume", create: () => volumeAboveAvg(1.5) };
 * // trend AND (dip OR breakout)
 * const entry = buildCombinationCondition([trend], [dip, breakout], true);
 * ```
 */
export function buildCombinationCondition(
  required: ConditionDefinition[],
  searched: ConditionDefinition[],
  useOr: boolean,
): Condition {
  const requiredConditions = required.map((c) => c.create());
  const searchedConditions = searched.map((c) => c.create());

  const searchedCondition =
    searchedConditions.length === 0
      ? null
      : searchedConditions.length === 1
        ? searchedConditions[0]
        : (useOr ? or : and)(...searchedConditions);

  if (searchedCondition === null) return and(...requiredConditions);
  return requiredConditions.length > 0
    ? and(...requiredConditions, searchedCondition)
    : searchedCondition;
}

/**
 * Combination search result entry
 */
export type CombinationResultEntry = {
  /** Entry condition names */
  entryConditions: string[];
  /** Exit condition names */
  exitConditions: string[];
  /** Combined entry condition display */
  entryDisplay: string;
  /** Combined exit condition display */
  exitDisplay: string;
  /** Score based on selected metric */
  score: number;
  /** All calculated metrics */
  metrics: Record<OptimizationMetric, number>;
  /** Full backtest result */
  backtest: import("../types").BacktestResult;
  /** Whether all constraints were satisfied */
  passedConstraints: boolean;
};

/**
 * Combination search result
 */
export type CombinationSearchResult = {
  /**
   * The winning combination, or `null` if nothing was selected.
   *
   * This is the one unambiguous "did the search find anything" signal, and
   * `bestEntry` / `bestExit` / `bestScore` are projections of it. Prefer it
   * over inspecting those: `bestEntry` is empty both when nothing was
   * selected AND when an empty entry combination legitimately won, which
   * `minEntryConditions: 0` (or required conditions covering the minimum)
   * makes reachable.
   *
   * `bestResult === null` is equivalent to `validCombinations === 0` and to
   * `bestScore === null`.
   */
  bestResult: CombinationResultEntry | null;
  /** Best combination's entry conditions — `bestResult.entryConditions`, or `[]` */
  bestEntry: string[];
  /** Best combination's exit conditions — `bestResult.exitConditions`, or `[]` */
  bestExit: string[];
  /**
   * Best score achieved, or `null` if no combination satisfied the
   * configured constraints with a finite score. Previously fell back to
   * `0`, which callers mistook as "the optimum is zero". Use
   * `result.bestScore ?? 0` to preserve the prior behavior.
   */
  bestScore: number | null;
  /** Metric used for optimization */
  metric: OptimizationMetric;
  /** Total combinations tested */
  totalCombinations: number;
  /** Valid combinations (passed constraints and scored, i.e. not NaN) */
  validCombinations: number;
  /**
   * All results sorted by score, best first. `Infinity` (a profit factor with
   * no losing trade) sorts first; `NaN` scores are excluded unless
   * `keepAllResults` is set, in which case they sort to the end.
   */
  results: CombinationResultEntry[];
};

/**
 * Options for combination search
 */
export type CombinationSearchOptions = {
  /** Metric to optimize (default: "sharpe") */
  metric?: OptimizationMetric;
  /** Constraints to filter results */
  constraints?: OptimizationConstraint[];
  /** Minimum conditions per entry (default: 1) */
  minEntryConditions?: number;
  /** Maximum conditions per entry (default: 4) */
  maxEntryConditions?: number;
  /** Minimum conditions per exit (default: 1) */
  minExitConditions?: number;
  /** Maximum conditions per exit (default: 3) */
  maxExitConditions?: number;
  /** Backtest options */
  backtestOptions?: BacktestOptions;
  /** Progress callback */
  progressCallback?: (current: number, total: number, currentCombo: string) => void;
  /** Maximum combinations to test (default: 50000) */
  maxCombinations?: number;
  /** Keep all results or only valid ones (default: false) */
  keepAllResults?: boolean;
  /** Use OR instead of AND for combining conditions */
  useOr?: boolean;
  /** Required exit condition names (always AND-combined with other exits) */
  requiredExitConditions?: string[];
  /** Required entry condition names (always AND-combined with other entries) */
  requiredEntryConditions?: string[];
};

/**
 * Generate all combinations of items with size between min and max
 */
export function generateCombinations<T>(items: T[], minSize: number, maxSize: number): T[][] {
  const result: T[][] = [];

  function combine(start: number, current: T[]): void {
    if (current.length >= minSize) {
      result.push([...current]);
    }
    if (current.length >= maxSize) return;

    for (let i = start; i < items.length; i++) {
      current.push(items[i]);
      combine(i + 1, current);
      current.pop();
    }
  }

  combine(0, []);
  return result;
}

/**
 * Count total combinations
 */
export function countTotalCombinations(
  entryCount: number,
  exitCount: number,
  minEntry: number,
  maxEntry: number,
  minExit: number,
  maxExit: number,
): number {
  // C(n, k) = n! / (k! * (n-k)!)
  function combination(n: number, k: number): number {
    if (k > n) return 0;
    if (k === 0 || k === n) return 1;
    let result = 1;
    for (let i = 0; i < k; i++) {
      result = (result * (n - i)) / (i + 1);
    }
    return Math.round(result);
  }

  let entryTotal = 0;
  for (let k = minEntry; k <= maxEntry; k++) {
    entryTotal += combination(entryCount, k);
  }

  let exitTotal = 0;
  for (let k = minExit; k <= maxExit; k++) {
    exitTotal += combination(exitCount, k);
  }

  return entryTotal * exitTotal;
}

/**
 * Run combination search
 */
export function combinationSearch(
  candles: NormalizedCandle[],
  entryConditions: ConditionDefinition[],
  exitConditions: ConditionDefinition[],
  options: CombinationSearchOptions = {},
): CombinationSearchResult {
  candles = ensureInTimeOrder(candles);
  const {
    metric = "sharpe",
    constraints = [],
    minEntryConditions = 1,
    maxEntryConditions = 4,
    minExitConditions = 1,
    maxExitConditions = 3,
    backtestOptions = { capital: DEFAULT_BACKTEST_CAPITAL },
    progressCallback,
    maxCombinations = 50000,
    keepAllResults = false,
    useOr = false,
    requiredExitConditions = [],
    requiredEntryConditions = [],
  } = options;
  assertOptimizerKeywords("combinationSearch", { metric, constraints });
  // maxDrawdown is better when smaller.
  const minimize = isMinimizingMetric(metric);

  // Find required conditions in the pools
  const requiredEntryDefs = entryConditions.filter((c) => requiredEntryConditions.includes(c.name));
  const requiredExitDefs = exitConditions.filter((c) => requiredExitConditions.includes(c.name));

  // Remove required conditions from the search pool (they'll be added to every combo)
  const searchableEntryConditions = entryConditions.filter(
    (c) => !requiredEntryConditions.includes(c.name),
  );
  const searchableExitConditions = exitConditions.filter(
    (c) => !requiredExitConditions.includes(c.name),
  );

  // Adjust min conditions based on required conditions
  const adjustedMinEntry = Math.max(0, minEntryConditions - requiredEntryDefs.length);
  const adjustedMaxEntry = Math.max(0, maxEntryConditions - requiredEntryDefs.length);
  const adjustedMinExit = Math.max(0, minExitConditions - requiredExitDefs.length);
  const adjustedMaxExit = Math.max(0, maxExitConditions - requiredExitDefs.length);

  // Check total combinations (using searchable conditions)
  const totalCombinations = countTotalCombinations(
    searchableEntryConditions.length,
    searchableExitConditions.length,
    adjustedMinEntry,
    adjustedMaxEntry,
    adjustedMinExit,
    adjustedMaxExit,
  );

  if (totalCombinations > maxCombinations) {
    throw new Error(
      `Too many combinations (${totalCombinations}). Maximum allowed is ${maxCombinations}. Consider reducing condition pool or max conditions per combo.`,
    );
  }

  // Generate combinations from searchable conditions
  const entryCombos = generateCombinations(
    searchableEntryConditions,
    adjustedMinEntry,
    adjustedMaxEntry,
  );
  const exitCombos = generateCombinations(
    searchableExitConditions,
    adjustedMinExit,
    adjustedMaxExit,
  );

  // If no searchable entry/exit, create single empty combo to allow required-only
  if (entryCombos.length === 0 && requiredEntryDefs.length > 0) {
    entryCombos.push([]);
  }
  if (exitCombos.length === 0 && requiredExitDefs.length > 0) {
    exitCombos.push([]);
  }

  // Shared indicator cache across all backtest runs on same candle data
  const cache = new IndicatorCache();

  // A warm-up prefix (`backtestOptions.warmupBars`) is history, not part of
  // the scored run, so metrics are taken over the evaluated window only.
  const evaluatedCandles = candles.slice(backtestOptions.warmupBars ?? 0);

  const results: CombinationResultEntry[] = [];
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestResult: CombinationResultEntry | null = null;
  let validCombinations = 0;
  let current = 0;

  // Test all combinations
  for (const entryCombo of entryCombos) {
    for (const exitCombo of exitCombos) {
      current++;

      // Combine with required conditions
      const fullEntryCombo = [...requiredEntryDefs, ...entryCombo];
      const fullExitCombo = [...requiredExitDefs, ...exitCombo];

      const entryNames = fullEntryCombo.map((c) => c.name);
      const exitNames = fullExitCombo.map((c) => c.name);
      const entryDisplay = fullEntryCombo.map((c) => c.displayName).join(" + ");
      const exitDisplay = fullExitCombo.map((c) => c.displayName).join(" + ");

      // Report progress
      if (progressCallback) {
        progressCallback(current, totalCombinations, `${entryDisplay} → ${exitDisplay}`);
      }

      try {
        const entryCondition = buildCombinationCondition(requiredEntryDefs, entryCombo, useOr);
        const exitCondition = buildCombinationCondition(requiredExitDefs, exitCombo, useOr);

        // Run backtest with shared cache
        const backtest = runBacktest(
          candles,
          entryCondition,
          exitCondition,
          backtestOptions,
          cache,
        );

        // Skip if no trades
        if (backtest.tradeCount === 0) continue;

        // Calculate metrics
        const metrics = calculateAllMetrics(backtest, evaluatedCandles, {
          initialCapital: backtestOptions.capital,
        });

        // Check constraints
        const passedConstraints = constraints.every((c) =>
          checkConstraint(getMetricValue(metrics, c.metric), c.operator, c.value),
        );

        // Get target metric score
        const score = getMetricValue(metrics, metric);

        const entry: CombinationResultEntry = {
          entryConditions: entryNames,
          exitConditions: exitNames,
          entryDisplay,
          exitDisplay,
          score,
          metrics,
          backtest,
          passedConstraints,
        };

        // Only keep valid, scored results unless keepAllResults is true.
        // Calmar / MAR / Recovery return NaN when maxDD <= 0, so a training
        // window with no drawdown scores every combination NaN. Letting
        // those through would leave `validCombinations` counting
        // combinations that can never be selected — `score > bestScore` is
        // false for NaN, so the search would report `bestScore: null`
        // alongside a non-zero `validCombinations`. Infinity is a score: a
        // profit factor with no losing trade, ranked above every finite one.
        const scored = !Number.isNaN(score);
        if (keepAllResults || (passedConstraints && scored)) {
          results.push(entry);
        }

        // Update best if passes constraints AND has a score.
        if (passedConstraints && scored) {
          validCombinations++;
          if (bestResult === null || compareMetricBestFirst(score, bestScore, minimize) < 0) {
            bestScore = score;
            bestResult = entry;
          }
        }
      } catch (error) {
        // Skip failed combinations
        console.warn(`Skipping ${entryDisplay} → ${exitDisplay}: ${error}`);
      }
    }
  }

  // Sort results by score, best first: Infinity (a profit factor with no
  // losing trade) on top, NaN (an undefined ratio) at the end.
  results.sort((a, b) => compareMetricBestFirst(a.score, b.score, minimize));

  return {
    bestResult,
    bestEntry: bestResult?.entryConditions ?? [],
    bestExit: bestResult?.exitConditions ?? [],
    bestScore: bestResult === null ? null : bestScore,
    metric,
    totalCombinations,
    validCombinations,
    results,
  };
}
