/**
 * Portfolio / Multi-Asset Backtest type definitions
 */

import type { BacktestOptions, BacktestResult, ConditionFn, Trade } from "./backtest";
import type { NormalizedCandle } from "./candle";
import type { CostBreakdown } from "./costs";
import type { PositionSizingMethod } from "./volume-risk";

// ============================================
// Batch Backtest Types (Phase 1: Independent per-symbol)
// ============================================

/**
 * Input dataset for a single symbol in batch/portfolio backtests.
 *
 * A symbol may appear at most once in a dataset list — capital allocation and
 * the merged equity curve are keyed by it. `batchBacktest` and
 * `portfolioBacktest` throw on a repeated symbol.
 */
export type SymbolData = {
  /** Ticker symbol (e.g., "AAPL", "7203.T") — unique within a dataset list */
  symbol: string;
  /** Normalized candle data */
  candles: NormalizedCandle[];
};

/**
 * Per-symbol result in a batch backtest
 */
export type SymbolBacktestResult = {
  /** Ticker symbol */
  symbol: string;
  /** Individual backtest result */
  result: BacktestResult;
};

/**
 * Equity curve data point (time → portfolio equity)
 */
export type EquityPoint = {
  /** Timestamp (epoch ms) */
  time: number;
  /** Portfolio equity value */
  equity: number;
};

/**
 * Options for batch backtest. Tax options (`taxRate` and the rest of
 * `TaxOptions`) apply per symbol: each symbol's gains and losses are
 * netted only against its own.
 */
export type BatchBacktestOptions = Omit<BacktestOptions, "capital" | "warmupBars"> & {
  /** Total capital to distribute equally across symbols (default: equal split) */
  capital: number;
  /**
   * Capital allocation mode
   * - "equal": Split capital equally across all symbols (default)
   * - "custom": Use `allocations` map for per-symbol weights
   */
  allocation?: "equal" | "custom";
  /**
   * Per-symbol allocation weights (0-1, must sum to 1.0).
   * Only used when `allocation` is "custom".
   *
   * @example
   * ```ts
   * const options: BatchBacktestOptions = {
   *   capital: 3_000_000,
   *   allocation: "custom",
   *   allocations: { AAPL: 0.4, MSFT: 0.3, GOOG: 0.3 },
   * };
   * ```
   */
  allocations?: Record<string, number>;
};

/**
 * Aggregated portfolio metrics across all symbols
 */
export type PortfolioMetrics = {
  /** Total initial capital */
  initialCapital: number;
  /**
   * Total final capital: every symbol's final capital, plus any capital
   * `maxSymbolExposure` kept out of the market and held as portfolio cash.
   */
  finalCapital: number;
  /** Portfolio total return amount */
  totalReturn: number;
  /** Portfolio total return percentage */
  totalReturnPercent: number;
  /** Total number of trades across all symbols */
  tradeCount: number;
  /** Portfolio-level win rate */
  winRate: number;
  /** Portfolio-level maximum drawdown (from merged equity curve) */
  maxDrawdown: number;
  /** Portfolio-level Sharpe ratio */
  sharpeRatio: number;
  /** Portfolio-level profit factor (`Infinity` when no trade lost; see `BacktestResult.profitFactor`) */
  profitFactor: number;
  /** Average holding days across all trades */
  avgHoldingDays: number;
  /** What trading cost across all symbols (see `BacktestResult.costs`) */
  costs?: CostBreakdown;
};

/**
 * Result of a batch backtest (independent per-symbol backtests merged)
 */
export type BatchBacktestResult = {
  /** Per-symbol results */
  symbols: SymbolBacktestResult[];
  /** Aggregated portfolio metrics */
  portfolio: PortfolioMetrics;
  /** Merged equity curve (time-ordered) */
  equityCurve: EquityPoint[];
  /** All trades across all symbols, sorted by entry time */
  allTrades: (Trade & { symbol: string })[];
};

// ============================================
// Portfolio Backtest Types (Phase 2: Shared capital)
// ============================================

/**
 * Allocation strategy for portfolio-level backtesting
 */
export type AllocationStrategy =
  | { type: "equal" }
  | { type: "fixed"; weights: Record<string, number> }
  | { type: "riskParity"; riskBudget?: number };

/**
 * Scores an entry signal, for {@link PortfolioBacktestOptions.rank}. It gets
 * what a condition function gets, for the bar the signal is on. The highest
 * score is filled first; `null` and `NaN` come last.
 */
export type EntryRankFn = (...args: Parameters<ConditionFn>) => number | null;

/**
 * An entry signal that got no position because of the account's limits. One
 * that `sizing` or `volumeConstraint` turned down is not listed.
 */
export type SkippedEntry = {
  /** Ticker symbol */
  symbol: string;
  /** Time of the bar the entry would have filled on */
  time: number;
  /** Time of the bar the entry was signalled on */
  signalTime: number;
  /**
   * - "drawdown": `maxPortfolioDrawdown` had halted entries
   * - "noSlot": `maxPositions` positions were open
   * - "insufficientCash": too little cash was left, or the entry's amount did
   *   not cover its commission
   */
  reason: "drawdown" | "noSlot" | "insufficientCash";
};

/**
 * Options for portfolio-level backtest
 */
export type PortfolioBacktestOptions = {
  /** Total portfolio capital */
  capital: number;
  /**
   * Allocation strategy. Without `maxPositions` it splits the capital between
   * the symbols once, at the start. With it, it sets the share of the account's
   * current equity an entry gets: `1 / maxPositions` for "equal" and
   * "riskParity", the symbol's weight for "fixed".
   */
  allocation: AllocationStrategy;
  /**
   * Maximum number of positions open at once, a positive integer. Setting it
   * makes the portfolio one account: all symbols trade from the same cash, and
   * tax is netted across them. Unset, each symbol trades its own share of the
   * capital and nothing limits how many are open.
   *
   * An entry gets a share of the account's equity (see `allocation`), or the
   * cash that is left if that is less. The live `PortfolioGuardOptions` calls
   * the same limit `maxOpenPositions`.
   */
  maxPositions?: number;
  /**
   * Which entries to fill first when more signal at once than there are free
   * slots or cash. Only with `maxPositions`. Without it the order of the
   * datasets decides, and reordering them can change the result a lot.
   *
   * @example
   * ```ts
   * // Prefer the symbol that fell most over the last 20 bars
   * const rank: EntryRankFn = (_indicators, candle, index, candles) =>
   *   index >= 20 ? -(candle.close / candles[index - 20].close) : null;
   * ```
   */
  rank?: EntryRankFn;
  /**
   * Maximum per-symbol exposure in percent of total capital (default: 100,
   * i.e. no cap). When this binds, the symbol is started with less capital
   * than its allocation weight asks for and the difference is held as
   * portfolio cash — it stays in the equity curve and in `finalCapital`.
   * With `maxPositions` it caps each entry, in percent of the account's
   * current equity.
   */
  maxSymbolExposure?: number;
  /**
   * Make no new entries while the account's equity is this many percent or
   * more below its peak (above 0). Only with `maxPositions`. Entries resume once
   * the drawdown is below the limit again, as with the same-named option of the
   * live `PortfolioGuardOptions`.
   *
   * Open positions are kept and exit by their own rules, so the drawdown can
   * grow past the limit. Once they are all closed the equity no longer moves:
   * the halt then lasts to the end of the run, see
   * {@link PortfolioBacktestResult.haltedSince}.
   */
  maxPortfolioDrawdown?: number;
  /**
   * Per-trade backtest options (SL, TP, trailing, commissions, sizing, etc.).
   * Tax options apply per symbol, each symbol's gains and losses netted only
   * against its own, unless `maxPositions` makes the portfolio one account.
   * `margin` and limit or stop orders cannot be combined with `maxPositions`.
   */
  tradeOptions?: Omit<BacktestOptions, "capital" | "warmupBars">;
  /**
   * @deprecated Was never wired into the engine. Use `tradeOptions.sizing`
   * (a `BacktestSizingConfig`), which flows into every per-symbol backtest.
   */
  positionSizing?: PositionSizingMethod;
};

/**
 * Result of a portfolio-level backtest
 */
export type PortfolioBacktestResult = {
  /**
   * Per-symbol results. With `maxPositions` a symbol has no capital of its
   * own, so its result starts from the account's capital and adds the
   * symbol's P&L from the shared account. The `totalReturn` of all symbols
   * then adds up to the portfolio's.
   */
  symbols: SymbolBacktestResult[];
  /** Aggregated portfolio metrics */
  portfolio: PortfolioMetrics;
  /** Merged equity curve (time-ordered) */
  equityCurve: EquityPoint[];
  /** All trades across all symbols, sorted by entry time */
  allTrades: (Trade & { symbol: string })[];
  /**
   * Most positions held at once across all symbols. Fills on the same bar
   * are ordered by when in the bar they happen (open, during the bar, close).
   * Where two fill during the bar, the entry counts first, so the figure errs
   * high. A partially closed position still counts once.
   */
  peakConcurrentPositions: number;
  /**
   * Entries the account had no slot or cash for, or that came during a halt by
   * `maxPortfolioDrawdown`. Only with `maxPositions`.
   */
  skippedEntries?: SkippedEntry[];
  /** Number of entries made smaller because cash was short. Only with `maxPositions`. */
  resizedEntryCount?: number;
  /**
   * Set when `maxPortfolioDrawdown` was still halting entries at the end of the
   * run: the time that last halt began.
   */
  haltedSince?: number;
};
