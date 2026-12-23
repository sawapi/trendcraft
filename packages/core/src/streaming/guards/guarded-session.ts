/**
 * GuardedSession — TradingSession with Risk and Time Guards
 *
 * Wraps a standard TradingSession with RiskGuard (circuit breaker) and
 * TimeGuard (session time management). Entry signals are checked against
 * guards before being emitted, and force-close events are injected when
 * trading windows are about to end.
 *
 * @example
 * ```ts
 * const session = createGuardedSession(
 *   {
 *     intervalMs: 60_000,
 *     pipeline: {
 *       indicators: [
 *         { name: 'rsi', create: (s) => createRsi({ period: 14 }, restoreState(s)) },
 *       ],
 *       entry: rsiBelow(30),
 *       exit: rsiAbove(70),
 *     },
 *   },
 *   {
 *     riskGuard: { maxDailyLoss: -50000, maxDailyTrades: 20 },
 *     timeGuard: {
 *       tradingWindows: [{ startMs: 9 * 3600_000, endMs: 15 * 3600_000 }],
 *       timezoneOffsetMs: 9 * 3600_000,
 *       forceCloseBeforeEndMs: 5 * 60_000,
 *     },
 *   },
 * );
 *
 * const events = session.onTrade({ time: Date.now(), price: 100, volume: 10 });
 * for (const e of events) {
 *   if (e.type === 'blocked') console.log('Blocked:', e.reason);
 *   if (e.type === 'force-close') closeAllPositions();
 * }
 *
 * // Report trade results for risk tracking
 * session.riskGuard?.reportTrade(-200, Date.now()); // in a replay, the candle's time
 * ```
 */

import type { NormalizedCandle } from "../../types";
import { createTradingSession } from "../session";
import type { SessionEvent, SessionOptions, Trade } from "../types";
import { createRiskGuard } from "./risk-guard";
import { createTimeGuard, forceCloseZoneBeginsBetween } from "./time-guard";
import type {
  GuardedSessionOptions,
  GuardedSessionState,
  GuardedTradingSession,
  RiskGuard,
  TimeGuard,
} from "./types";

/**
 * Create a guarded trading session with risk and time management.
 *
 * @param sessionOptions - Standard session configuration
 * @param guardOptions - Guard configuration (risk and/or time)
 * @param fromState - Optional saved state to restore from
 * @returns A GuardedTradingSession instance
 *
 * @example
 * ```ts
 * const session = createGuardedSession(
 *   {
 *     intervalMs: 60_000,
 *     pipeline: {
 *       indicators: [
 *         { name: 'rsi', create: (s) => createRsi({ period: 14 }, restoreState(s)) },
 *       ],
 *       entry: rsiBelow(30),
 *       exit: rsiAbove(70),
 *     },
 *   },
 *   {
 *     riskGuard: { maxDailyLoss: -50000 },
 *     timeGuard: {
 *       tradingWindows: [{ startMs: 9 * 3600_000, endMs: 15 * 3600_000 }],
 *       timezoneOffsetMs: 9 * 3600_000,
 *     },
 *   },
 * );
 * ```
 */
export function createGuardedSession(
  sessionOptions: SessionOptions,
  guardOptions: GuardedSessionOptions,
  fromState?: GuardedSessionState,
): GuardedTradingSession {
  return createGuardedSessionWithEvents(sessionOptions, guardOptions, fromState);
}

/**
 * {@link createGuardedSession}, also handing each event to `onEvent` before the
 * next one is judged. Internal: lets a wrapper report the trades an event closes
 * to the risk guard before the guard judges an entry of the same batch.
 *
 * @internal
 */
export function createGuardedSessionWithEvents(
  sessionOptions: SessionOptions,
  guardOptions: GuardedSessionOptions,
  fromState?: GuardedSessionState,
  onEvent?: (event: SessionEvent) => void,
): GuardedTradingSession {
  const inner = createTradingSession(sessionOptions, fromState?.sessionState);

  const riskGuard: RiskGuard | null = guardOptions.riskGuard
    ? createRiskGuard(guardOptions.riskGuard, fromState?.riskGuardState)
    : null;

  const timeGuard: TimeGuard | null = guardOptions.timeGuard
    ? createTimeGuard(guardOptions.timeGuard, fromState?.timeGuardState)
    : null;

  // Time of the latest trade, to notice a force-close zone that began
  // between two trades.
  let lastTradeTime: number | null = fromState?.lastTradeTime ?? null;

  /** The inner session's forming candle, or null before its first trade. */
  function formingCandle(): NormalizedCandle | null {
    const agg = inner.getState().aggregatorState;
    if (agg.currentPeriodStart === null || agg.open === null) return null;
    return {
      time: agg.currentPeriodStart,
      open: agg.open,
      high: agg.high ?? agg.open,
      low: agg.low ?? agg.open,
      close: agg.close ?? agg.open,
      volume: agg.volume,
    };
  }

  /**
   * The force-close event for a trade at `time`, or null.
   *
   * It is due on every candle that completes in a force-close zone (or a
   * blackout), and on the first trade after one begins even when no candle
   * completes: a candle longer than the zone (an hourly candle and a 5-minute
   * zone) may never complete inside it, and the trades may skip a zone or a
   * blackout entirely. Without a completed candle, the event carries the
   * forming one.
   */
  function forceCloseEvent(events: SessionEvent[], time: number): SessionEvent | null {
    if (!timeGuard || !guardOptions.timeGuard) return null;
    const timeCheck = timeGuard.check(time);
    const last = lastTradeTime;
    const zoneCrossed =
      last !== null && forceCloseZoneBeginsBetween(guardOptions.timeGuard, last, time);
    const blackoutCrossed =
      last === null
        ? undefined
        : timeGuard
            .getState()
            .blackoutPeriods.find((b) => b.startTime > last && b.startTime <= time);
    const began =
      last === null
        ? timeCheck.shouldForceClose
        : (timeCheck.shouldForceClose && !timeGuard.check(last).shouldForceClose) ||
          zoneCrossed ||
          blackoutCrossed !== undefined;

    const candleEvent = events.find(
      (e) => e.type === "candle" || e.type === "entry" || e.type === "exit" || e.type === "partial",
    );
    if (candleEvent && timeCheck.shouldForceClose) {
      return {
        type: "force-close",
        reason: timeCheck.reason ?? "Trading window ending soon",
        candle: candleEvent.candle,
        snapshot: "snapshot" in candleEvent ? candleEvent.snapshot : {},
      };
    }
    if (!began) return null;
    const candle = candleEvent?.candle ?? formingCandle();
    if (!candle) return null;
    return {
      type: "force-close",
      reason: timeCheck.shouldForceClose
        ? (timeCheck.reason ?? "Trading window ending soon")
        : zoneCrossed || !blackoutCrossed
          ? "Trading window ended"
          : blackoutCrossed.reason
            ? `Blackout passed: ${blackoutCrossed.reason}`
            : "Blackout period passed",
      candle,
      snapshot: candleEvent && "snapshot" in candleEvent ? candleEvent.snapshot : {},
    };
  }

  /**
   * Filter and transform events from the inner session:
   * - Block entry events when guards deny trading
   * - Inject a force-close event when the time guard calls for one, after the
   *   candle that completed with it: that candle traded before the close
   * - Pass through all other events unchanged
   */
  function applyGuards(events: SessionEvent[], time: number): SessionEvent[] {
    const result: SessionEvent[] = [];
    const emit = (event: SessionEvent) => {
      result.push(event);
      onEvent?.(event);
    };

    // A cooldown that has run out ends before `onEvent` reports this batch's
    // trades. They carry the candle's start, which can lie inside the cooldown,
    // and ending it at the entry's check would clear their losses as well.
    const forceClose = forceCloseEvent(events, time);
    const tested = events.find((e) => e.type === "candle")?.candle ?? forceClose?.candle;
    if (onEvent && riskGuard && tested) {
      const { cooldownUntil } = riskGuard.getState();
      if (cooldownUntil > 0 && time >= cooldownUntil) riskGuard.check(time, tested.time);
    }

    const afterCandle = events.some((e) => e.type === "candle");
    if (forceClose && !afterCandle) emit(forceClose);

    for (const event of events) {
      if (event.type === "entry") {
        // Check time guard
        if (timeGuard) {
          const timeCheck = timeGuard.check(time);
          if (!timeCheck.allowed) {
            emit({
              type: "blocked",
              reason: timeCheck.reason ?? "Outside trading window",
              candle: event.candle,
            });
            continue;
          }
        }

        // Check risk guard, on the day of the candle that gave the signal: the
        // trades that candle closed count toward that day too
        if (riskGuard) {
          const riskCheck = riskGuard.check(time, event.candle.time);
          if (!riskCheck.allowed) {
            emit({
              type: "blocked",
              reason: riskCheck.reason ?? "Risk limit reached",
              candle: event.candle,
            });
            continue;
          }
        }

        // Entry allowed
        emit(event);
      } else {
        // Non-entry events pass through
        emit(event);
        if (forceClose && event.type === "candle") emit(forceClose);
      }
    }

    return result;
  }

  return {
    onTrade(trade: Trade): SessionEvent[] {
      const events = inner.onTrade(trade);
      // A late trade is judged at the latest trade time: the guards have
      // already been applied up to then, and a time from the past would
      // reopen a zone that has ended (or one already acted on).
      const time = Math.max(trade.time, lastTradeTime ?? trade.time);
      try {
        return applyGuards(events, time);
      } finally {
        lastTradeTime = time;
      }
    },

    close(): SessionEvent[] {
      const events = inner.close();
      const candleEvent = events.find((e) => e.type === "candle");
      if (!candleEvent) return events;
      // The flushed candle goes through the guards as one completed by a
      // trade would, judged at the candle's end: the earliest time a trade
      // completing it could have come.
      return applyGuards(events, candleEvent.candle.time + sessionOptions.intervalMs);
    },

    riskGuard,
    timeGuard,

    getState(): GuardedSessionState {
      return {
        sessionState: inner.getState(),
        riskGuardState: riskGuard?.getState(),
        timeGuardState: timeGuard?.getState(),
        lastTradeTime,
      };
    },
  };
}
