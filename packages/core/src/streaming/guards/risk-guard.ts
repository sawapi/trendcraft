/**
 * RiskGuard — Circuit Breaker for Day Trading
 *
 * Enforces daily loss limits, trade count limits, and consecutive loss
 * cooldowns to protect against runaway losses in automated trading.
 *
 * @example
 * ```ts
 * const guard = createRiskGuard({
 *   maxDailyLoss: -50000,
 *   maxDailyTrades: 20,
 *   maxConsecutiveLosses: 3,
 *   cooldownMs: 30 * 60_000,
 * });
 *
 * const { allowed, reason } = guard.check(Date.now());
 * if (!allowed) console.log('Blocked:', reason);
 *
 * // After closing a trade:
 * guard.reportTrade(-200, Date.now());
 * ```
 */

import { depthPercent } from "../../backtest/drawdown-tracker";
import type { RiskGuard, RiskGuardOptions, RiskGuardState } from "./types";

const MS_PER_DAY = 86_400_000;

/**
 * Compute the day number for a given timestamp, adjusted by resetTimeOffsetMs.
 * This ensures the day boundary aligns with the trading session reset time.
 */
function getDayNumber(time: number, resetTimeOffsetMs: number): number {
  return Math.floor((time - resetTimeOffsetMs) / MS_PER_DAY);
}

/**
 * Create a RiskGuard instance (circuit breaker).
 *
 * @param options - Risk guard configuration
 * @param fromState - Optional saved state to restore from
 * @returns A RiskGuard instance
 *
 * @example
 * ```ts
 * const guard = createRiskGuard({
 *   maxDailyLoss: -5000,
 *   maxDailyTrades: 10,
 *   maxConsecutiveLosses: 3,
 *   cooldownMs: 30 * 60_000,
 *   resetTimeOffsetMs: 0,
 * });
 *
 * // Check before entering a trade
 * const result = guard.check(Date.now());
 * if (result.allowed) {
 *   // Place order...
 * }
 *
 * // Report trade result
 * guard.reportTrade(-200, Date.now());
 *
 * // Persist state
 * const state = guard.getState();
 * const restored = createRiskGuard(options, state);
 * ```
 */
export function createRiskGuard(options: RiskGuardOptions, fromState?: RiskGuardState): RiskGuard {
  const resetTimeOffsetMs = options.resetTimeOffsetMs ?? 0;

  let dailyPnl = fromState?.dailyPnl ?? 0;
  let dailyTradeCount = fromState?.dailyTradeCount ?? 0;
  let consecutiveLosses = fromState?.consecutiveLosses ?? 0;
  let lastResetDay = fromState?.lastResetDay ?? -1;
  let cooldownUntil = fromState?.cooldownUntil ?? 0;
  let peakEquity = fromState?.peakEquity ?? 0;
  let currentEquity = fromState?.currentEquity ?? 0;

  function maybeResetDay(time: number): void {
    const currentDay = getDayNumber(time, resetTimeOffsetMs);
    if (currentDay !== lastResetDay) {
      dailyPnl = 0;
      dailyTradeCount = 0;
      // With a cooldown, a losing streak ends when the cooldown does, whatever
      // the day. Without one only a new day can end it: a blocked guard sees no
      // winning trade.
      if (options.cooldownMs === undefined) {
        consecutiveLosses = 0;
        cooldownUntil = 0;
      }
      lastResetDay = currentDay;
    }
  }

  /** End a cooldown that has run out, and the losing streak that started it. */
  function maybeEndCooldown(time: number): void {
    if (cooldownUntil > 0 && time >= cooldownUntil) {
      consecutiveLosses = 0;
      cooldownUntil = 0;
    }
  }

  /** Whether `time` is on a day before the one reached. -1: no day seen yet. */
  function isPastDay(time: number): boolean {
    return lastResetDay !== -1 && getDayNumber(time, resetTimeOffsetMs) < lastResetDay;
  }

  return {
    check(time: number, candleTime?: number) {
      // Auto-reset on day boundary
      if (candleTime === undefined) maybeResetDay(time);
      else if (!isPastDay(candleTime)) maybeResetDay(candleTime);

      // Check cooldown
      maybeEndCooldown(time);
      if (cooldownUntil > 0) {
        return {
          allowed: false,
          reason: `Cooldown active until ${new Date(cooldownUntil).toISOString()} (${consecutiveLosses} consecutive losses)`,
        };
      }

      // Check max drawdown from peak equity. A positive peak means equity has
      // been reported; from then on the current equity counts even at or
      // below zero, where the drawdown is 100% or more.
      if (options.maxDrawdownPercent !== undefined && peakEquity > 0) {
        const drawdownPercent = depthPercent(peakEquity, currentEquity);
        if (drawdownPercent >= options.maxDrawdownPercent) {
          return {
            allowed: false,
            reason: `Max drawdown reached: ${drawdownPercent.toFixed(1)}% >= ${options.maxDrawdownPercent}%`,
          };
        }
      }

      // Check daily loss limit
      if (options.maxDailyLoss !== undefined && dailyPnl <= options.maxDailyLoss) {
        return {
          allowed: false,
          reason: `Daily loss limit reached: ${dailyPnl} <= ${options.maxDailyLoss}`,
        };
      }

      // Check daily trade count
      if (options.maxDailyTrades !== undefined && dailyTradeCount >= options.maxDailyTrades) {
        return {
          allowed: false,
          reason: `Daily trade limit reached: ${dailyTradeCount} >= ${options.maxDailyTrades}`,
        };
      }

      // Check consecutive losses
      if (
        options.maxConsecutiveLosses !== undefined &&
        consecutiveLosses >= options.maxConsecutiveLosses
      ) {
        // reportTrade() starts the cooldown. This is for a streak it did not
        // see reach the limit, such as one from an older saved state.
        if (options.cooldownMs !== undefined && cooldownUntil === 0) {
          cooldownUntil = time + options.cooldownMs;
          return {
            allowed: false,
            reason: `${consecutiveLosses} consecutive losses, cooldown until ${new Date(cooldownUntil).toISOString()}`,
          };
        }
        return {
          allowed: false,
          reason: `Consecutive loss limit reached: ${consecutiveLosses} >= ${options.maxConsecutiveLosses}`,
        };
      }

      return { allowed: true };
    },

    reportTrade(pnl: number, time: number, candleTime = time) {
      // A trade of a day that is already over must not touch the current day's
      // counters. A losing streak that a cooldown ends is not one of them.
      if (!isPastDay(candleTime)) {
        maybeResetDay(candleTime);
        dailyPnl += pnl;
        dailyTradeCount++;
      } else if (options.cooldownMs === undefined) {
        return;
      }
      // Before counting: ended afterwards, it would clear this trade's loss too.
      maybeEndCooldown(time);
      if (pnl < 0) {
        consecutiveLosses++;
        if (
          options.cooldownMs !== undefined &&
          cooldownUntil === 0 &&
          options.maxConsecutiveLosses !== undefined &&
          consecutiveLosses >= options.maxConsecutiveLosses
        ) {
          cooldownUntil = time + options.cooldownMs;
        }
      } else {
        consecutiveLosses = 0;
        // Reset cooldown on a winning trade
        cooldownUntil = 0;
      }
    },

    updateEquity(equity: number, _time: number) {
      currentEquity = equity;
      if (equity > peakEquity) {
        peakEquity = equity;
      }
    },

    checkPositionSize(positionValue: number) {
      if (options.maxPositionPercent !== undefined && peakEquity > 0 && currentEquity <= 0) {
        // Equity was reported and is gone: there is nothing to size against.
        return {
          allowed: false,
          reason: `No equity to size against (equity ${currentEquity})`,
        };
      }
      if (options.maxPositionPercent !== undefined && currentEquity > 0) {
        const positionPercent = (Math.abs(positionValue) / currentEquity) * 100;
        // The margin keeps a position sized exactly at the limit within it.
        if (positionPercent > options.maxPositionPercent * (1 + 1e-9)) {
          return {
            allowed: false,
            reason: `Position size ${positionPercent.toFixed(1)}% exceeds limit ${options.maxPositionPercent}%`,
          };
        }
      }
      return { allowed: true };
    },

    reset() {
      dailyPnl = 0;
      dailyTradeCount = 0;
      consecutiveLosses = 0;
      cooldownUntil = 0;
      lastResetDay = -1;
      peakEquity = 0;
      currentEquity = 0;
    },

    getState(): RiskGuardState {
      return {
        dailyPnl,
        dailyTradeCount,
        consecutiveLosses,
        lastResetDay,
        cooldownUntil,
        peakEquity,
        currentEquity,
      };
    },
  };
}
