/**
 * Runtime Performance Metrics
 *
 * Calculates comprehensive performance metrics from trade history,
 * including Sharpe, Sortino, Calmar ratios, drawdown analysis,
 * and equity curve statistics. Suitable for both backtest results
 * and live trading performance monitoring.
 *
 * @example
 * ```ts
 * import { calculateRuntimeMetrics } from "trendcraft";
 *
 * const metrics = calculateRuntimeMetrics(trades, {
 *   initialCapital: 1_000_000,
 *   riskFreeRate: 0.02,
 *   annualizationFactor: 252,
 * });
 * console.log(metrics.sharpeRatio, metrics.sortinoRatio, metrics.maxDrawdownPercent);
 * ```
 */

import { depthPercent } from "../backtest/drawdown-tracker";
import type { Trade } from "../types";
import { assertPositive, assertRate } from "../utils/validate-number";
import { calculateTradeStats } from "./edge-analysis";
import type { TradeStats } from "./edge-analysis-types";
import { periodsPerYearFromSpan, sharpeFromReturns, sortinoFromReturns } from "./return-metrics";

/**
 * Comprehensive runtime performance metrics
 */
export type RuntimeMetrics = TradeStats & {
  /** Annualized Sharpe ratio (excess return / volatility) */
  sharpeRatio: number;
  /** Annualized Sortino ratio (excess return / downside volatility) */
  sortinoRatio: number;
  /** Calmar ratio (annualized return / max drawdown) */
  calmarRatio: number;
  /** Maximum drawdown in absolute value */
  maxDrawdown: number;
  /**
   * Deepest fall from a peak, in percent of that peak. Tracked apart from
   * `maxDrawdown`: the largest fall in money can be a smaller percentage.
   */
  maxDrawdownPercent: number;
  /** Total return in absolute value */
  totalReturn: number;
  /** Total return as percentage */
  totalReturnPercent: number;
  /** Average holding period in days */
  avgHoldingDays: number;
  /** Annualized return percentage */
  annualizedReturnPercent: number;
  /** Recovery factor (total return / max drawdown) */
  recoveryFactor: number;
};

/**
 * Options for runtime metrics calculation
 */
export type RuntimeMetricsOptions = {
  /** Initial capital for equity curve calculation */
  initialCapital?: number;
  /** Annual risk-free rate (default: 0) */
  riskFreeRate?: number;
  /** Number of trading periods per year (default: 252 for daily) */
  annualizationFactor?: number;
  /** Calendar preset supplying tradingDaysPerYear. Overrides annualizationFactor when provided. */
  calendar?: import("../calendar").TradingCalendar;
};

/**
 * Calculate comprehensive runtime performance metrics from trade history.
 *
 * Combines basic TradeStats with advanced risk-adjusted metrics
 * (Sharpe, Sortino, Calmar) and equity curve analysis (drawdown, returns).
 *
 * @param trades - Array of closed trades
 * @param options - Calculation options
 * @returns Complete runtime metrics
 * @throws If `annualizationFactor` (or the calendar's `tradingDaysPerYear`)
 *   is not a finite positive number, or `riskFreeRate` is not a finite number
 *   greater than -1
 *
 * @example
 * ```ts
 * import { calculateRuntimeMetrics } from "trendcraft";
 *
 * const metrics = calculateRuntimeMetrics(result.trades, {
 *   initialCapital: 1_000_000,
 * });
 * console.log(`Sharpe: ${metrics.sharpeRatio.toFixed(2)}`);
 * console.log(`Sortino: ${metrics.sortinoRatio.toFixed(2)}`);
 * console.log(`Max DD: ${metrics.maxDrawdownPercent.toFixed(1)}%`);
 * ```
 */
export function calculateRuntimeMetrics(
  trades: Trade[],
  options: RuntimeMetricsOptions = {},
): RuntimeMetrics {
  const { initialCapital = 100_000, riskFreeRate = 0 } = options;
  // Calendar takes precedence over the legacy annualizationFactor number
  const annualizationFactor =
    options.calendar?.tradingDaysPerYear ?? options.annualizationFactor ?? 252;
  // Checked up front, although it is only the fallback rate: an invalid value
  // throws whatever the trades, not only when they span no usable time.
  assertPositive(
    options.calendar
      ? "calculateRuntimeMetrics calendar tradingDaysPerYear"
      : "calculateRuntimeMetrics annualizationFactor",
    annualizationFactor,
  );
  assertRate("calculateRuntimeMetrics riskFreeRate", riskFreeRate);

  const stats = calculateTradeStats(trades);

  if (trades.length === 0) {
    return {
      ...stats,
      sharpeRatio: 0,
      sortinoRatio: 0,
      calmarRatio: 0,
      maxDrawdown: 0,
      maxDrawdownPercent: 0,
      totalReturn: 0,
      totalReturnPercent: 0,
      avgHoldingDays: 0,
      annualizedReturnPercent: 0,
      recoveryFactor: 0,
    };
  }

  // Build equity curve from trades
  const tradeReturns = trades.map((t) => t.returnPercent / 100);
  let equity = initialCapital;
  let peakEquity = initialCapital;
  let maxDrawdown = 0;
  let maxDrawdownPercent = 0;

  for (const t of trades) {
    equity += t.return;
    if (equity > peakEquity) {
      peakEquity = equity;
    }
    // The deepest fall in money and the deepest fall in percent are tracked
    // apart: after the account has grown, a larger dollar fall can be a
    // smaller percentage, so they need not happen at the same point.
    const dd = peakEquity - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
    const ddPercent = depthPercent(peakEquity, equity);
    if (ddPercent > maxDrawdownPercent) maxDrawdownPercent = ddPercent;
  }

  const totalReturn = equity - initialCapital;
  const totalReturnPercent = (totalReturn / initialCapital) * 100;

  // Average holding days
  const totalHoldingDays = trades.reduce((sum, t) => sum + t.holdingDays, 0);
  const avgHoldingDays = totalHoldingDays / trades.length;

  // Estimate trading periods for annualization
  const totalDays =
    trades.length > 1
      ? (trades[trades.length - 1].exitTime - trades[0].entryTime) / (1000 * 60 * 60 * 24)
      : avgHoldingDays * trades.length;
  const years = totalDays > 0 ? totalDays / 365 : 1;

  // Annualized return
  const annualizedReturnPercent =
    years > 0 && totalReturnPercent > -100
      ? ((1 + totalReturnPercent / 100) ** (1 / years) - 1) * 100
      : totalReturnPercent;

  // Sharpe / Sortino from trade returns. Observations here are trades, not
  // days: annualising them as if each were a daily bar inflated the ratio by
  // sqrt(avgHoldingDays), so the same equity path reported a four-times-higher
  // Sharpe when traded monthly than daily. `annualizationFactor` is now the
  // fallback for when the trades do not span a usable stretch of time.
  const firstEntry = trades[0]?.entryTime;
  const lastExit = trades[trades.length - 1]?.exitTime;
  const tradesPerYear =
    trades.length > 1 && lastExit !== undefined && firstEntry !== undefined && lastExit > firstEntry
      ? periodsPerYearFromSpan(trades.length, firstEntry, lastExit)
      : annualizationFactor;
  const sharpeRatio = finiteOrZero(
    sharpeFromReturns(tradeReturns, { riskFree: riskFreeRate, periodsPerYear: tradesPerYear }),
  );

  // Sortino ratio (from trade returns)
  const sortinoRatio = finiteOrZero(
    sortinoFromReturns(tradeReturns, { riskFree: riskFreeRate, periodsPerYear: tradesPerYear }),
  );

  // Calmar ratio
  const calmarRatio =
    maxDrawdownPercent > 0
      ? annualizedReturnPercent / maxDrawdownPercent
      : annualizedReturnPercent > 0
        ? Number.POSITIVE_INFINITY
        : 0;

  // Recovery factor
  const recoveryFactor =
    maxDrawdown > 0 ? totalReturn / maxDrawdown : totalReturn > 0 ? Number.POSITIVE_INFINITY : 0;

  return {
    ...stats,
    sharpeRatio,
    sortinoRatio,
    calmarRatio,
    maxDrawdown,
    maxDrawdownPercent,
    totalReturn,
    totalReturnPercent,
    avgHoldingDays,
    annualizedReturnPercent,
    recoveryFactor,
  };
}

/** Undefined ratios are reported as 0, the value this module has always used. */
function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}
