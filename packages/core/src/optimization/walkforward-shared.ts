/**
 * Pieces shared by rolling and anchored walk-forward: how a window is cut
 * from the series (with its warm-up history) and how per-period metrics are
 * aggregated.
 */

import type { TaxCarry } from "../backtest/engine";
import type { NormalizedCandle } from "../types";
import type { OptimizationMetric } from "../types/optimization";
import { isMinimizingMetric } from "./metrics";

/**
 * A walk-forward window together with the history in front of it.
 * `candles` is `warmupBars` bars of history followed by the window itself;
 * `window` is the window alone, the span metrics are scored on.
 */
export type WarmWindow = {
  candles: NormalizedCandle[];
  warmupBars: number;
  window: NormalizedCandle[];
};

/**
 * Shared input guard for the walk-forward `warmupBars` option.
 * `Infinity` (the default) means "all available history".
 */
export function validateWarmupBars(warmupBars: number): void {
  if (!(warmupBars >= 0) || (Number.isFinite(warmupBars) && !Number.isInteger(warmupBars))) {
    throw new Error(`warmupBars must be a non-negative integer or Infinity, got ${warmupBars}`);
  }
}

/**
 * Walk-forward sets each window's `warmupBars` itself; a value supplied
 * through the strategy's or search's backtest options would be overridden,
 * so it is rejected with a pointer to the walk-forward option instead.
 */
export function assertNoOwnWarmup(options: { warmupBars?: number } | undefined): void {
  if (options?.warmupBars !== undefined) {
    throw new Error(
      "Set warmupBars on the walk-forward options, not on the backtest options: " +
        "walk-forward sets each window's warm-up itself.",
    );
  }
}

/**
 * Cut the window `[start, end]` out of `candles` together with up to
 * `maxWarmupBars` bars of preceding history.
 *
 * Slicing a window bare restarts every indicator inside it, so a lookback-L
 * rule cannot signal for its first L - 1 bars — a 200-bar trend filter sits
 * out 200 of a 252-bar test year, and the shorter the window the larger the
 * share lost. The history in front is strictly earlier than the window, so
 * using it is causal; the backtest's `warmupBars` keeps it out of trades and
 * metrics.
 *
 * @example
 * ```ts
 * const { candles: withHistory, warmupBars, window } = warmWindow(candles, 252, 314, Infinity);
 * const result = runBacktest(withHistory, entry, exit, { capital: 100_000, warmupBars });
 * const metrics = calculateAllMetrics(result, window);
 * ```
 */
export function warmWindow(
  candles: NormalizedCandle[],
  start: number,
  end: number,
  maxWarmupBars: number,
): WarmWindow {
  const from = Math.max(0, start - maxWarmupBars);
  return {
    candles: candles.slice(from, end + 1),
    warmupBars: start - from,
    window: candles.slice(start, end + 1),
  };
}

/**
 * The tax ledger the test windows share, or `undefined` when each window
 * nets on its own.
 *
 * Test windows that do not overlap are consecutive periods of one strategy,
 * so their closes settle in time order through one ledger: a loss in one
 * window offsets gains in the next in the same tax year, and a year's net
 * loss is carried into later windows. Overlapping test windows trade the
 * same bars more than once and are not one account's history, so each one
 * then nets on its own.
 */
export function testWindowTaxCarry(
  boundaries: readonly { testStart: number; testEnd: number }[],
): TaxCarry | undefined {
  for (let k = 1; k < boundaries.length; k++) {
    if (boundaries[k].testStart <= boundaries[k - 1].testEnd) return undefined;
  }
  return {};
}

/** How the test periods of a walk-forward ended, see {@link countTestPeriods}. */
export type TestPeriodCount = {
  /** All periods, skipped ones included */
  total: number;
  /** Periods that were not tested, because training selected nothing */
  skipped: number;
  /** Periods with at least one trade */
  traded: number;
  /** Periods with a positive return */
  profitable: number;
  /** `profitable / traded` (0-1), or 0 when none traded */
  profitableRatio: number;
  /** Whether at least half of all periods traded */
  enoughTraded: boolean;
};

/**
 * Count the test periods that traded and that made a profit.
 *
 * A period without a trade returns 0. That is no loss, only no evidence, so it
 * stays out of the profitable share. When fewer than half of the periods
 * traded, the share rests on too little to recommend anything by.
 *
 * A skipped period is no evidence either, so it counts toward the total: a
 * few good periods left over from many skipped ones are not enough.
 *
 * @param periods The periods that were tested
 * @param skipped How many periods were skipped
 */
export function countTestPeriods(
  periods: readonly { outOfSampleMetrics: Record<OptimizationMetric, number> }[],
  skipped = 0,
): TestPeriodCount {
  const total = periods.length + skipped;
  // Results built or stored without a trade count are taken as traded.
  const traded = periods.filter((p) => p.outOfSampleMetrics.tradeCount !== 0).length;
  const profitable = periods.filter((p) => p.outOfSampleMetrics.returns > 0).length;
  return {
    total,
    skipped,
    traded,
    profitable,
    profitableRatio: traded > 0 ? profitable / traded : 0,
    enoughTraded: traded > 0 && traded * 2 >= total,
  };
}

/** The profitable share in words, for a recommendation's reason */
export function describeProfitable({ profitableRatio, traded }: TestPeriodCount): string {
  return `${(profitableRatio * 100).toFixed(0)}% of the ${traded} ${traded === 1 ? "period" : "periods"} that traded were profitable`;
}

/** The reason given when `enoughTraded` is false */
export function describeTooFewTrades({ total, traded, skipped }: TestPeriodCount): string {
  if (skipped > 0) {
    return `Not enough trades to judge: only ${traded} of ${total} test periods traded, and ${skipped} ${skipped === 1 ? "was" : "were"} skipped because training selected nothing. Relax the constraints, widen the search, or use longer periods.`;
  }
  return `Not enough trades to judge: only ${traded} of ${total} test periods traded. Use longer test periods, or a strategy that trades more often.`;
}

// A Record keyed by the union makes the compiler reject a missing metric: a
// key omitted from the averaging is never set, so aggregate[key] reads back
// undefined and any run optimised on it (e.g. "mar") silently collapses
// stabilityRatio to 0 and the recommendation to the pessimistic branch.
const METRIC_KEYS: Record<OptimizationMetric, true> = {
  sharpe: true,
  calmar: true,
  mar: true,
  profitFactor: true,
  recoveryFactor: true,
  returns: true,
  winRate: true,
  tradeCount: true,
  maxDrawdown: true,
};

/** Every {@link OptimizationMetric}, in a stable order. */
export const OPTIMIZATION_METRICS = /* @__PURE__ */ Object.keys(
  METRIC_KEYS,
) as OptimizationMetric[];

/**
 * Mean across the defined (non-NaN) entries; returns 0 when every
 * value is NaN. NaN means "undefined for this period" (e.g. Calmar with
 * maxDD=0): treating it as 0 would silently bias the average, so dropping
 * the period from the denominator preserves "no data" semantics. Infinity
 * is a value, not missing data — a profit factor with no losing trade — so
 * it stays in, and one such period makes the average Infinity.
 */
function averageDefined(values: number[]): number {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    if (!Number.isNaN(v)) {
      sum += v;
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

/**
 * Average every metric across periods and derive the stability ratio of the
 * primary one. Shared by rolling and anchored walk-forward so the two cannot
 * drift apart again — the anchored copy had lost "mar" from its key list and
 * averaged NaN periods as 0.
 *
 * The ratio is 1 when out-of-sample is as good as in-sample or better, and
 * falls toward 0 as it gets worse. For `maxDrawdown` (smaller is better) it
 * is in-sample drawdown / out-of-sample drawdown, capped at 1, with each
 * drawdown floored at 1 percentage point.
 *
 * @example
 * ```ts
 * const inSample = {
 *   sharpe: 1.2, calmar: 0.8, mar: 0.7, profitFactor: 1.5, recoveryFactor: 2,
 *   returns: 12, winRate: 55, tradeCount: 40, maxDrawdown: 9,
 * };
 * const outOfSample = { ...inSample, sharpe: 0.6 };
 * const { stabilityRatio } = aggregateInOutMetrics([inSample], [outOfSample], "sharpe");
 * // stabilityRatio === 0.5
 * ```
 */
export function aggregateInOutMetrics(
  inSampleMetrics: Record<OptimizationMetric, number>[],
  outOfSampleMetrics: Record<OptimizationMetric, number>[],
  primaryMetric: OptimizationMetric,
): {
  avgInSample: Record<OptimizationMetric, number>;
  avgOutOfSample: Record<OptimizationMetric, number>;
  stabilityRatio: number;
} {
  // Calculate averages
  const avgInSample: Record<OptimizationMetric, number> = {} as Record<OptimizationMetric, number>;
  const avgOutOfSample: Record<OptimizationMetric, number> = {} as Record<
    OptimizationMetric,
    number
  >;

  // Average only across periods where the metric was actually
  // defined. Calmar / MAR / Recovery return NaN when a period had
  // maxDD <= 0; coercing those to 0 collapses the average toward 0
  // and makes `stabilityRatio` look perfect (avgIn === avgOut === 0
  // → branch returns 1), letting `generateRecommendation` endorse
  // params whose primary metric was never measurable. Excluding NaN
  // periods from the denominator preserves "no data" semantics.
  for (const key of OPTIMIZATION_METRICS) {
    avgInSample[key] = averageDefined(inSampleMetrics.map((m) => m[key]));
    avgOutOfSample[key] = averageDefined(outOfSampleMetrics.map((m) => m[key]));
  }

  // Calculate stability ratio for primary metric. If the primary
  // metric was undefined (NaN) on every in-sample or out-of-sample
  // period, `avgIn` / `avgOut` will be 0 (the "no data" sentinel
  // from `averageDefined`) — but that 0 has different meaning from a
  // measured 0. Distinguish by counting defined samples explicitly so
  // the absence-of-data case yields stabilityRatio = 0 (no claim of
  // stability) rather than the spurious 1 produced by the avgIn===0
  // branch below.
  const inDefinedCount = inSampleMetrics.filter((m) => !Number.isNaN(m[primaryMetric])).length;
  const outDefinedCount = outOfSampleMetrics.filter((m) => !Number.isNaN(m[primaryMetric])).length;
  const avgIn = avgInSample[primaryMetric];
  const avgOut = avgOutOfSample[primaryMetric];

  let stabilityRatio: number;
  if (inDefinedCount === 0 || outDefinedCount === 0) {
    // Primary metric never measurable on at least one side — cannot
    // make a stability claim either way.
    stabilityRatio = 0;
  } else if (avgIn === avgOut) {
    // Includes Infinity on both sides (no losing trade in or out of
    // sample), where the ratio below would be Infinity / Infinity = NaN.
    stabilityRatio = 1;
  } else if (isMinimizingMetric(primaryMetric)) {
    // Smaller is better (maxDrawdown, in percent, never negative): a deeper
    // drawdown out of sample than in sample lowers the ratio, a shallower one
    // caps at 1. Both sides are floored at 1 percentage point, so a
    // near-zero in-sample drawdown does not turn a tiny out-of-sample one
    // into zero stability (0% against 0.1% scores 1, 0% against 4% 0.25).
    stabilityRatio = Math.min(1, Math.max(avgIn, 1) / Math.max(avgOut, 1));
  } else if (avgIn === 0) {
    stabilityRatio = avgOut >= 0 ? 1 : 0;
  } else if (avgIn < 0 && avgOut < 0) {
    // Both negative: higher ratio is worse overfitting
    stabilityRatio = Math.min(avgOut / avgIn, 1);
  } else if (avgIn > 0 && avgOut > 0) {
    // Both positive: closer to 1 is better
    stabilityRatio = Math.min(avgOut / avgIn, 1);
  } else {
    // Mixed signs: low stability
    stabilityRatio = 0;
  }

  return {
    avgInSample,
    avgOutOfSample,
    stabilityRatio,
  };
}
