/**
 * Optimization Metrics
 *
 * Functions for calculating advanced performance metrics for backtest optimization.
 */

import { ensureInTimeOrder } from "../core/normalize";
import type { BacktestResult, NormalizedCandle, PositionDirection } from "../types";
import type {
  OptimizationConstraint,
  OptimizationMetric,
  ParetoObjective,
} from "../types/optimization";
import { assertOneOf, keywordError, keywords } from "../utils/validate-keyword";
import { assertPositive, assertRate } from "../utils/validate-number";

/**
 * Calculate Sharpe Ratio from returns series
 * @param returns Array of periodic returns (e.g., daily returns)
 * @param riskFreeRate Annual risk-free rate (default: 0)
 * @param periodsPerYear Number of periods per year (default: 252 for daily)
 * @returns Annualized Sharpe Ratio
 * @throws If `periodsPerYear` is not a finite positive number, or
 *   `riskFreeRate` is not a finite number greater than -1
 * @example
 * ```ts
 * import { calculateSharpeRatio } from "trendcraft";
 *
 * const dailyReturns = [0.01, -0.005, 0.008, 0.003, -0.002];
 * const sharpe = calculateSharpeRatio(dailyReturns, 0.02); // risk-free = 2%
 * console.log(sharpe); // e.g. 1.52
 * ```
 */
export function calculateSharpeRatio(
  returns: number[],
  riskFreeRate = 0,
  periodsPerYear = 252,
): number {
  assertPositive("calculateSharpeRatio periodsPerYear", periodsPerYear);
  assertRate("calculateSharpeRatio riskFreeRate", riskFreeRate);
  if (returns.length === 0) return 0;

  // Calculate mean return
  const meanReturn = returns.reduce((sum, r) => sum + r, 0) / returns.length;

  // Calculate standard deviation
  const variance = returns.reduce((sum, r) => sum + (r - meanReturn) ** 2, 0) / returns.length;
  const stdDev = Math.sqrt(variance);

  if (stdDev === 0) return 0;

  // Annualize
  const annualizedReturn = meanReturn * periodsPerYear;
  const annualizedStdDev = stdDev * Math.sqrt(periodsPerYear);

  // Calculate Sharpe Ratio
  return (annualizedReturn - riskFreeRate) / annualizedStdDev;
}

/**
 * Calculate Calmar Ratio (annualized return / max drawdown)
 *
 * Returns `NaN` when `maxDrawdownPercent <= 0` (i.e. there is no
 * meaningful denominator). Follows the empyrical / pyfolio convention
 * — a flat strategy with no observed drawdown does not have a defined
 * Calmar ratio. Downstream consumers (gridSearch, walkforward) filter
 * `Number.isFinite` to keep NaN strategies out of ranking.
 *
 * @param annualizedReturnPercent Annualized return in percent
 * @param maxDrawdownPercent Maximum drawdown in percent (positive number)
 * @returns Calmar Ratio, or `NaN` when undefined
 */
export function calculateCalmarRatio(
  annualizedReturnPercent: number,
  maxDrawdownPercent: number,
): number {
  if (!(maxDrawdownPercent > 0)) return Number.NaN;
  return annualizedReturnPercent / maxDrawdownPercent;
}

/**
 * Calculate Recovery Factor (net profit / max drawdown)
 *
 * Returns `NaN` when `maxDrawdown <= 0`. See `calculateCalmarRatio`
 * for rationale.
 *
 * @param netProfit Total net profit
 * @param maxDrawdown Maximum drawdown in absolute terms (positive number)
 * @returns Recovery Factor, or `NaN` when undefined
 */
export function calculateRecoveryFactor(netProfit: number, maxDrawdown: number): number {
  if (!(maxDrawdown > 0)) return Number.NaN;
  return netProfit / maxDrawdown;
}

/**
 * Calculate MAR Ratio (annualized return / max drawdown).
 *
 * This used to divide the arithmetic average *monthly* return by max
 * drawdown, which is roughly a twelfth of the ratio the name denotes — a
 * strategy screened against the usual "MAR above 0.5" kind of threshold was
 * being judged on a number an order of magnitude too small, and because the
 * monthly form is not a monotone rescaling of the annualized one, it could
 * also rank two strategies in the opposite order.
 *
 * Returns `NaN` when the ratio is undefined (no drawdown or no
 * trading days). See `calculateCalmarRatio` for rationale.
 *
 * @param totalReturnPercent Total return in percent
 * @param tradingDays Number of trading days
 * @param maxDrawdownPercent Maximum drawdown in percent (positive number)
 * @param tradingDaysPerYear Trading days per year (default: 252)
 * @returns MAR Ratio, or `NaN` when undefined
 */
export function calculateMAR(
  totalReturnPercent: number,
  tradingDays: number,
  maxDrawdownPercent: number,
  tradingDaysPerYear = 252,
): number {
  if (!(maxDrawdownPercent > 0)) return Number.NaN;
  if (tradingDays <= 0) return Number.NaN;

  return calculateCalmarRatio(
    annualizeReturn(totalReturnPercent, tradingDays, tradingDaysPerYear),
    maxDrawdownPercent,
  );
}

/**
 * Calculate annualized return from total return and time period
 * @param totalReturnPercent Total return in percent
 * @param tradingDays Number of trading days
 * @param tradingDaysPerYear Trading days per year (default: 252)
 * @returns Annualized return in percent
 */
export function annualizeReturn(
  totalReturnPercent: number,
  tradingDays: number,
  tradingDaysPerYear = 252,
): number {
  if (tradingDays <= 0) return 0;

  // Convert percent to decimal, compound, then convert back
  const totalReturn = totalReturnPercent / 100;
  const years = tradingDays / tradingDaysPerYear;

  // Handle negative returns (need to use different formula)
  if (totalReturn < -1) {
    // Total loss greater than 100% is not possible in most contexts
    return -100;
  }

  const annualizedDecimal = (1 + totalReturn) ** (1 / years) - 1;
  return annualizedDecimal * 100;
}

/**
 * Calculate trade-by-trade returns from backtest result
 * @param result Backtest result
 * @returns Array of trade returns as decimals
 */
export function extractTradeReturns(result: BacktestResult): number[] {
  return result.trades.map((trade) => trade.returnPercent / 100);
}

/**
 * Calculate daily equity returns from trades and candles
 * @param result Backtest result
 * @param candles Candle data
 * @param initialCapital Initial capital
 * @returns Array of daily returns as decimals
 */
export function calculateDailyReturns(
  result: BacktestResult,
  candles: NormalizedCandle[],
  initialCapital: number,
): number[] {
  if (candles.length < 2) return [];

  // Prefer the engine's faithful mark-to-market equity curve when present: it
  // already accounts for trade direction, partial exits and margin, none of
  // which the from-trades reconstruction below can recover. Fall back to that
  // reconstruction only for hand-built results that omit the curve.
  const curve = result.equityCurve;
  if (curve && curve.length !== candles.length) {
    // A curve that does not line up with the candles is a caller error —
    // typically a `warmupBars` run scored against the full array instead of
    // `candles.slice(warmupBars)`. Falling back to the trade reconstruction
    // would hide it behind a quietly different Sharpe.
    throw new Error(
      `equityCurve has ${curve.length} points but ${candles.length} candles were given; ` +
        "pass the candles the backtest was evaluated on (after any warmupBars).",
    );
  }
  if (curve) {
    const dailyReturns: number[] = [];
    for (let i = 1; i < curve.length; i++) {
      dailyReturns.push(curve[i - 1] > 0 ? (curve[i] - curve[i - 1]) / curve[i - 1] : 0);
    }
    return dailyReturns;
  }

  if (result.trades.length === 0) return [];

  // Build equity curve
  const equity: number[] = new Array(candles.length).fill(initialCapital);
  let currentEquity = initialCapital;
  let positionValue = 0;
  let entryPrice = 0;
  let positionDirection: PositionDirection = "long";
  let inPosition = false;
  let tradeIndex = 0;

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];
    const time = candle.time;

    // Check for entry
    while (
      tradeIndex < result.trades.length &&
      result.trades[tradeIndex].entryTime === time &&
      !inPosition
    ) {
      const trade = result.trades[tradeIndex];
      entryPrice = trade.entryPrice;
      positionValue = currentEquity;
      positionDirection = trade.direction ?? "long";
      inPosition = true;
      break;
    }

    // Check for exit
    if (inPosition) {
      while (tradeIndex < result.trades.length && result.trades[tradeIndex].exitTime === time) {
        const trade = result.trades[tradeIndex];
        currentEquity += trade.return;
        positionValue = 0;
        inPosition = false;
        tradeIndex++;
        break;
      }

      // Mark-to-market if still in position. A short position gains as price
      // falls, so the unrealized return is the price move signed by direction.
      if (inPosition && entryPrice > 0) {
        const priceReturn = (candle.close - entryPrice) / entryPrice;
        const unrealizedReturn = positionDirection === "short" ? -priceReturn : priceReturn;
        equity[i] = positionValue * (1 + unrealizedReturn);
      } else {
        equity[i] = currentEquity;
      }
    } else {
      equity[i] = currentEquity;
    }
  }

  // Calculate daily returns
  const dailyReturns: number[] = [];
  for (let i = 1; i < equity.length; i++) {
    if (equity[i - 1] > 0) {
      dailyReturns.push((equity[i] - equity[i - 1]) / equity[i - 1]);
    } else {
      dailyReturns.push(0);
    }
  }

  return dailyReturns;
}

/**
 * Calculate all optimization metrics from backtest result
 * @param result Backtest result
 * @param candles Candle data
 * @param options Calculation options
 * @returns Record of all metrics
 * @throws If `riskFreeRate` is not a finite number greater than -1
 * @example
 * ```ts
 * import { runBacktest, calculateAllMetrics, goldenCrossCondition, deadCrossCondition } from "trendcraft";
 *
 * const result = runBacktest(candles, goldenCrossCondition(), deadCrossCondition(), {
 *   capital: 1_000_000,
 * });
 * const metrics = calculateAllMetrics(result, candles, { initialCapital: 1_000_000 });
 * console.log(metrics.sharpe, metrics.calmar, metrics.profitFactor);
 * ```
 */
export function calculateAllMetrics(
  result: BacktestResult,
  candles: NormalizedCandle[],
  options: {
    initialCapital?: number;
    riskFreeRate?: number;
  } = {},
): Record<OptimizationMetric, number> {
  candles = ensureInTimeOrder(candles);
  const { initialCapital = 100000, riskFreeRate = 0 } = options;
  assertRate("calculateAllMetrics riskFreeRate", riskFreeRate);

  // Basic metrics from result
  const winRate = result.winRate;
  const returns = result.totalReturnPercent;
  const profitFactor = result.profitFactor;

  // Calculate trading days
  const tradingDays = candles.length;
  const annualizedReturn = annualizeReturn(returns, tradingDays);

  // Calculate Sharpe from daily returns
  const dailyReturns = calculateDailyReturns(result, candles, initialCapital);
  const sharpe = calculateSharpeRatio(dailyReturns, riskFreeRate);

  // Calculate Calmar (annualized return / max DD)
  const calmar = calculateCalmarRatio(annualizedReturn, result.maxDrawdown);

  // Calculate MAR (annualized return / max DD — same ratio as calmar when,
  // as here, both are taken over the full result window)
  const mar = calculateMAR(returns, tradingDays, result.maxDrawdown);

  // Calculate Recovery Factor (total return / max DD)
  const recoveryFactor = calculateRecoveryFactor(result.totalReturn, result.maxDrawdown);

  return {
    sharpe,
    calmar,
    mar,
    profitFactor,
    recoveryFactor,
    returns,
    winRate,
    tradeCount: result.tradeCount,
    maxDrawdown: result.maxDrawdown,
  };
}

/**
 * Get a specific metric value
 * @param metrics All calculated metrics
 * @param metric Metric to retrieve
 * @returns Metric value
 */
export function getMetricValue(
  metrics: Record<OptimizationMetric, number>,
  metric: OptimizationMetric,
): number {
  return metrics[metric];
}

/**
 * Metrics where smaller is better. A drawdown of 5% beats one of 20%;
 * every other {@link OptimizationMetric} is better when larger.
 * @internal
 */
const MINIMIZING_METRICS: ReadonlySet<OptimizationMetric> = new Set(["maxDrawdown"]);

/**
 * Whether an optimizer should rank smaller values of `metric` first.
 *
 * @param metric - Optimization metric
 * @returns `true` for metrics where smaller is better (`maxDrawdown`)
 * @internal
 *
 * @example
 * ```ts
 * isMinimizingMetric("maxDrawdown"); // true
 * isMinimizingMetric("sharpe"); // false
 * ```
 */
export function isMinimizingMetric(metric: OptimizationMetric): boolean {
  return MINIMIZING_METRICS.has(metric);
}

/**
 * Whether a run is left out of the ranking for `metric`: a run without
 * trades has no drawdown, so on a metric where smaller is better it would
 * beat every strategy that actually traded.
 *
 * @param tradeCount - Trades the run made
 * @param metric - Optimization metric
 * @returns `true` for a run without trades when `metric` is minimized
 * @internal
 *
 * @example
 * ```ts
 * isUnrankedRun(0, "maxDrawdown"); // true
 * isUnrankedRun(0, "sharpe"); // false
 * ```
 */
export function isUnrankedRun(tradeCount: number, metric: OptimizationMetric): boolean {
  return tradeCount === 0 && isMinimizingMetric(metric);
}

/**
 * Order metric values best-first: larger before smaller, `Infinity` (a
 * profit factor with no losing trade) above every finite value, and `NaN`
 * (an undefined ratio) last. Plain `b - a` returns `NaN` for two equal
 * infinities (sorted as a tie, so harmless) and for `NaN` against any value,
 * which leaves a `NaN` wherever the sort happens to put it.
 *
 * @param a - First metric value
 * @param b - Second metric value
 * @param minimize - Rank smaller values first instead (e.g. `maxDrawdown`)
 * @returns Negative when `a` ranks first, positive when `b` does, 0 when tied
 * @internal
 */
export function compareMetricBestFirst(a: number, b: number, minimize = false): number {
  const aNaN = Number.isNaN(a);
  const bNaN = Number.isNaN(b);
  if (aNaN || bNaN) return aNaN === bNaN ? 0 : aNaN ? 1 : -1;
  if (a === b) return 0;
  return (minimize ? a < b : a > b) ? -1 : 1;
}

/**
 * Compare metric value against constraint
 * @param value Metric value
 * @param operator Comparison operator
 * @param threshold Threshold value
 * @returns Whether constraint is satisfied
 */
export function checkConstraint(
  value: number,
  operator: ">" | ">=" | "<" | "<=" | "==",
  threshold: number,
): boolean {
  switch (operator) {
    case ">":
      return value > threshold;
    case ">=":
      return value >= threshold;
    case "<":
      return value < threshold;
    case "<=":
      return value <= threshold;
    case "==":
      return Math.abs(value - threshold) < 0.0001;
    default:
      // An unknown operator used to fail every combination silently.
      throw keywordError("constraint operator", operator, CONSTRAINT_OPERATORS);
  }
}

/** Every comparison operator a metric constraint accepts. */
export const CONSTRAINT_OPERATORS = keywords<OptimizationConstraint["operator"]>()([
  ">",
  ">=",
  "<",
  "<=",
  "==",
]);

/** Every metric an optimizer can rank or constrain on. */
export const OPTIMIZATION_METRICS = keywords<OptimizationMetric>()([
  "sharpe",
  "calmar",
  "mar",
  "profitFactor",
  "recoveryFactor",
  "returns",
  "winRate",
  "tradeCount",
  "maxDrawdown",
]);

const OBJECTIVE_DIRECTIONS = keywords<ParetoObjective["direction"]>()(["maximize", "minimize"]);

/**
 * Check an optimizer's keyword options before it runs, so a bad one is
 * rejected whatever the parameter space.
 *
 * An unknown `metric` read `undefined` from the metrics record for every
 * combination; an unknown constraint operator failed every combination; an
 * unknown objective direction (e.g. "minimise") maximized.
 *
 * @param label - Optimizer name, for the error message
 * @param options - The optimizer's metric, constraints and objectives
 * @throws Error naming the first option outside its keywords
 */
export function assertOptimizerKeywords(
  label: string,
  options: {
    metric?: unknown;
    constraints?: readonly { metric?: unknown; operator?: unknown }[];
    objectives?: readonly { metric?: unknown; direction?: unknown }[];
  },
): void {
  const { metric, constraints = [], objectives = [] } = options;
  if (metric !== undefined) assertOneOf(`${label} metric`, metric, OPTIMIZATION_METRICS);
  constraints.forEach((c, i) => {
    assertOneOf(`${label} constraints[${i}].metric`, c.metric, OPTIMIZATION_METRICS);
    assertOneOf(`${label} constraints[${i}].operator`, c.operator, CONSTRAINT_OPERATORS);
  });
  objectives.forEach((o, i) => {
    assertOneOf(`${label} objectives[${i}].metric`, o.metric, OPTIMIZATION_METRICS);
    assertOneOf(`${label} objectives[${i}].direction`, o.direction, OBJECTIVE_DIRECTIONS);
  });
}
