/**
 * Guard module type definitions
 *
 * Types for risk management (circuit breaker) and session time management
 * in real-time day trading.
 */

import type { NormalizedCandle } from "../../types";
import type { IndicatorSnapshot, SessionEvent, SessionState, TradingSession } from "../types";

// ============================================
// RiskGuard Types (Circuit Breaker)
// ============================================

/**
 * Configuration for RiskGuard
 *
 * @example
 * ```ts
 * const options: RiskGuardOptions = {
 *   maxDailyLoss: -50000,
 *   maxDailyTrades: 20,
 *   maxConsecutiveLosses: 3,
 *   cooldownMs: 30 * 60_000,
 *   resetTimeOffsetMs: 0,
 * };
 * ```
 */
export type RiskGuardOptions = {
  /** Maximum daily loss (absolute value, e.g., -5000). Trading blocked when dailyPnl <= this value */
  maxDailyLoss?: number;
  /** Maximum number of trades per day */
  maxDailyTrades?: number;
  /**
   * Maximum consecutive losing trades before blocking. The streak ends with a
   * winning trade, and with the cooldown if `cooldownMs` is set, otherwise with
   * the day.
   */
  maxConsecutiveLosses?: number;
  /**
   * Cooldown period in ms after hitting consecutive loss limit. It starts with
   * the loss that reaches the limit, at the time the loss is reported with, and
   * carries over into the next day.
   */
  cooldownMs?: number;
  /** Daily reset time as offset from UTC midnight in ms (e.g., JST 9:00 AM = 0) */
  resetTimeOffsetMs?: number;
  /** Max drawdown % from peak equity. When exceeded, blocks all new trades */
  maxDrawdownPercent?: number;
  /** Max single position size as % of equity. A managed session blocks an entry above it */
  maxPositionPercent?: number;
};

/**
 * Serializable state for RiskGuard
 */
export type RiskGuardState = {
  dailyPnl: number;
  dailyTradeCount: number;
  consecutiveLosses: number;
  lastResetDay: number;
  cooldownUntil: number;
  peakEquity?: number;
  currentEquity?: number;
};

/**
 * Result of a RiskGuard check
 */
export type RiskGuardCheckResult = {
  allowed: boolean;
  reason?: string;
};

/**
 * Risk management guard that enforces daily loss limits, trade limits,
 * and consecutive loss cooldowns
 */
export type RiskGuard = {
  /**
   * Check if trading is currently allowed. For an entry signal, also pass the
   * start time of the candle that gave it: the daily limits then count the
   * candle's day, not the day of the trade that completed it. A day before the
   * latest one the guard has seen is not gone back to.
   */
  check(time: number, candleTime?: number): RiskGuardCheckResult;
  /**
   * Report a completed trade result. For a trade that a candle closed, also pass
   * the candle's start time: the daily limits then count that day, while a
   * cooldown starts at `time`. Do not pass the candle's start as `time`: a
   * cooldown no longer than the candle would be over before the candle is.
   * A trade of a day before the latest one the guard has seen does not count
   * toward the daily limits. Give the time of your data: when you replay old
   * candles, `Date.now()` is a later day that the guard then stays on, and a
   * cooldown from it outlasts the replay.
   */
  reportTrade(pnl: number, time: number, candleTime?: number): void;
  /** Report current equity for drawdown tracking */
  updateEquity(equity: number, time: number): void;
  /** Check if a position size (as % of equity) exceeds the limit */
  checkPositionSize(positionValue: number): RiskGuardCheckResult;
  /** Reset all counters */
  reset(): void;
  /** Serialize internal state */
  getState(): RiskGuardState;
};

// ============================================
// TimeGuard Types
// ============================================

/**
 * A trading time window (offset from local midnight in ms)
 *
 * @example
 * ```ts
 * // 9:00 AM - 11:30 AM
 * const morning: TradingWindow = {
 *   startMs: 9 * 3600_000,
 *   endMs: 11.5 * 3600_000,
 * };
 * ```
 */
export type TradingWindow = {
  /** Window start as offset from local midnight in ms */
  startMs: number;
  /** Window end as offset from local midnight in ms */
  endMs: number;
};

/**
 * A blackout period during which trading is not allowed (absolute timestamps)
 *
 * @example
 * ```ts
 * // Block trading during FOMC announcement
 * const fomc: BlackoutPeriod = {
 *   startTime: Date.parse('2024-01-31T19:00:00Z'),
 *   endTime: Date.parse('2024-01-31T19:30:00Z'),
 *   reason: 'FOMC announcement',
 * };
 * ```
 */
export type BlackoutPeriod = {
  /** Blackout start (epoch ms) */
  startTime: number;
  /** Blackout end (epoch ms) */
  endTime: number;
  /** Optional reason for the blackout */
  reason?: string;
};

/**
 * Configuration for TimeGuard
 *
 * @example
 * ```ts
 * const options: TimeGuardOptions = {
 *   tradingWindows: [
 *     { startMs: 9 * 3600_000, endMs: 11.5 * 3600_000 },
 *     { startMs: 12.5 * 3600_000, endMs: 15 * 3600_000 },
 *   ],
 *   timezoneOffsetMs: 9 * 3600_000, // JST
 *   forceCloseBeforeEndMs: 5 * 60_000,
 * };
 * ```
 */
export type TimeGuardOptions = {
  /**
   * Trading time windows (local time offsets from midnight). When windows
   * overlap, `check()` uses the first window that contains the time, while
   * the force-close a guarded session raises between trades looks at every
   * window's force-close zone, so the two can differ.
   */
  tradingWindows: TradingWindow[];
  /** Force-close positions N ms before each window ends */
  forceCloseBeforeEndMs?: number;
  /** Timezone offset from UTC in ms (e.g., JST = 9 * 3600_000) */
  timezoneOffsetMs?: number;
  /** Absolute blackout periods (e.g., economic announcements) */
  blackoutPeriods?: BlackoutPeriod[];
};

/**
 * Result of a TimeGuard check
 */
export type TimeGuardCheckResult = {
  allowed: boolean;
  shouldForceClose: boolean;
  reason?: string;
};

/**
 * Serializable state for TimeGuard
 */
export type TimeGuardState = {
  blackoutPeriods: BlackoutPeriod[];
};

/**
 * Time-based trading guard that enforces trading windows and blackout periods
 */
export type TimeGuard = {
  /** Check if trading is allowed at the given time */
  check(time: number): TimeGuardCheckResult;
  /** Add a blackout period dynamically (e.g., before economic data releases) */
  addBlackout(period: BlackoutPeriod): void;
  /** Serialize internal state */
  getState(): TimeGuardState;
};

// ============================================
// GuardedSession Types
// ============================================

/**
 * Configuration for guard options in a GuardedSession
 */
export type GuardedSessionOptions = {
  /** RiskGuard configuration (omit to disable) */
  riskGuard?: RiskGuardOptions;
  /** TimeGuard configuration (omit to disable) */
  timeGuard?: TimeGuardOptions;
};

/**
 * Serializable state for GuardedSession
 */
export type GuardedSessionState = {
  sessionState: SessionState;
  riskGuardState?: RiskGuardState;
  timeGuardState?: TimeGuardState;
  /**
   * Time of the latest trade, to notice a force-close zone that began
   * between two trades. Absent in a state saved by an older version.
   */
  lastTradeTime?: number | null;
};

/**
 * Blocked event — emitted when an entry signal is blocked by a guard
 */
export type BlockedEvent = {
  type: "blocked";
  reason: string;
  candle: NormalizedCandle;
};

/**
 * Force-close event — emitted when positions should be closed (e.g., near window end).
 * Comes with each candle completed in a force-close zone or blackout, and on
 * the first trade after a zone or blackout begins even when no candle
 * completes there; `candle` is then the forming candle. With a completed
 * candle, it follows that candle's `candle` event.
 */
export type ForceCloseEvent = {
  type: "force-close";
  reason: string;
  candle: NormalizedCandle;
  snapshot: IndicatorSnapshot;
};

// ============================================
// PortfolioGuard Types (Cross-Symbol Risk)
// ============================================

/**
 * Configuration for PortfolioGuard
 *
 * @example
 * ```ts
 * const options: PortfolioGuardOptions = {
 *   maxTotalExposure: 200,      // max 200% of equity (2x leverage)
 *   maxSymbolExposure: 25,      // max 25% per symbol
 *   maxOpenPositions: 10,
 *   maxPortfolioDrawdown: 15,   // halt at 15% drawdown from peak
 *   maxCorrelatedExposure: 50,
 *   correlationGroups: [["AAPL", "MSFT", "GOOGL"]],
 * };
 * ```
 */
export type PortfolioGuardOptions = {
  /** Maximum total exposure as % of equity (e.g., 200 = 2x leverage) */
  maxTotalExposure?: number;
  /** Maximum exposure per symbol as % of equity */
  maxSymbolExposure?: number;
  /** Maximum combined exposure for correlated assets as % of equity */
  maxCorrelatedExposure?: number;
  /** Groups of correlated symbols */
  correlationGroups?: string[][];
  /** Maximum number of concurrent open positions */
  maxOpenPositions?: number;
  /** Maximum portfolio drawdown as % from peak equity */
  maxPortfolioDrawdown?: number;
};

/**
 * Serializable state for PortfolioGuard
 */
export type PortfolioGuardState = {
  symbolExposure: Record<string, number>;
  totalEquity: number;
  peakEquity: number;
  openPositionCount: number;
};

/**
 * Result of a PortfolioGuard check
 */
export type PortfolioGuardCheckResult = {
  allowed: boolean;
  reason?: string;
};

/**
 * Portfolio exposure summary
 */
export type PortfolioExposure = {
  /** Total exposure as % of equity */
  totalPercent: number;
  /** Per-symbol exposure as % of equity */
  bySymbol: Record<string, number>;
  /** Number of open positions */
  openPositions: number;
};

/**
 * Cross-symbol portfolio risk management guard
 */
export type PortfolioGuard = {
  /** Check if a new position can be opened */
  canOpenPosition(symbol: string, notional: number): PortfolioGuardCheckResult;
  /** Report that a position was opened */
  reportPositionOpen(symbol: string, notional: number): void;
  /** Report that a position was closed */
  reportPositionClose(symbol: string, notional: number, pnl: number): void;
  /** Update total equity */
  updateEquity(totalEquity: number): void;
  /** Get current exposure summary */
  getExposure(): PortfolioExposure;
  /** Reset all state */
  reset(): void;
  /** Serialize internal state */
  getState(): PortfolioGuardState;
};

// ============================================
// GuardedSession Types
// ============================================

/**
 * A TradingSession wrapped with risk and time guards
 */
export type GuardedTradingSession = Omit<TradingSession, "getState"> & {
  /** RiskGuard instance (null if not configured) */
  riskGuard: RiskGuard | null;
  /** TimeGuard instance (null if not configured) */
  timeGuard: TimeGuard | null;
  /**
   * Close the session: flush the forming candle and pass its events through
   * the guards, judged at the candle's end: `candle.time + intervalMs`, or
   * the next UTC midnight if that comes first.
   */
  close(): SessionEvent[];
  /** Serialize full guarded session state */
  getState(): GuardedSessionState;
};
