/**
 * Candle Aggregator
 *
 * Converts a stream of trades (ticks) into OHLCV candles
 * by grouping trades within fixed time intervals.
 *
 * @example
 * ```ts
 * const agg = createCandleAggregator({ intervalMs: 60_000 }); // 1-minute candles
 * for (const trade of tickStream) {
 *   const candle = agg.addTrade(trade);
 *   if (candle) {
 *     // A candle was completed
 *     console.log(candle);
 *   }
 * }
 * // At session end, flush the last partial candle
 * const last = agg.flush();
 * ```
 */

import { utcPeriodStart } from "../core/period";
import type { NormalizedCandle } from "../types";
import type {
  CandleAggregator,
  CandleAggregatorOptions,
  CandleAggregatorState,
  Trade,
} from "./types";

/**
 * Compute the period start for a given timestamp and interval, in UTC as in
 * `resample()`.
 */
function getIntervalStart(time: number, intervalMs: number): number {
  return utcPeriodStart(time, intervalMs);
}

/**
 * Create a stateful candle aggregator that converts trades into OHLCV candles.
 *
 * @param options - Aggregator configuration
 * @param fromState - Optional saved state to restore from
 * @returns A CandleAggregator instance
 *
 * @example
 * ```ts
 * const agg = createCandleAggregator({ intervalMs: 60_000 });
 * const completed = agg.addTrade({ time: Date.now(), price: 100, volume: 10 });
 * if (completed) processCandle(completed);
 * ```
 */
export function createCandleAggregator(
  options: CandleAggregatorOptions,
  fromState?: CandleAggregatorState,
): CandleAggregator {
  const { intervalMs } = options;

  if (intervalMs <= 0) {
    throw new Error("intervalMs must be positive");
  }

  let currentPeriodStart = fromState?.currentPeriodStart ?? null;
  let open = fromState?.open ?? null;
  let high = fromState?.high ?? null;
  let low = fromState?.low ?? null;
  let close = fromState?.close ?? null;
  let volume = fromState?.volume ?? 0;
  // The latest trade time taken, kept across flush(). A state saved before
  // it was recorded falls back to the current period's start.
  let lastTradeTime = fromState?.lastTradeTime ?? currentPeriodStart;
  let ignoredInputs = fromState?.ignoredInputs ?? 0;

  function buildCandle(): NormalizedCandle {
    return {
      time: currentPeriodStart ?? 0,
      open: open ?? 0,
      high: high ?? 0,
      low: low ?? 0,
      close: close ?? 0,
      volume,
    };
  }

  function resetCandle(periodStart: number, trade: Trade): void {
    currentPeriodStart = periodStart;
    open = trade.price;
    high = trade.price;
    low = trade.price;
    close = trade.price;
    volume = trade.volume;
  }

  function updateCandle(trade: Trade): void {
    if (high === null || trade.price > high) high = trade.price;
    if (low === null || trade.price < low) low = trade.price;
    // A trade that arrives after a later one of the same period still counts
    // toward the high, low and volume, but the close stays the latest price.
    if (lastTradeTime === null || trade.time >= lastTradeTime) close = trade.price;
    volume += trade.volume;
  }

  return {
    addTrade(trade: Trade): NormalizedCandle | null {
      // A non-finite trade would become a non-finite candle.
      if (
        !Number.isFinite(trade.time) ||
        !Number.isFinite(trade.price) ||
        !Number.isFinite(trade.volume)
      ) {
        throw new Error(
          `trade has a non-finite time, price or volume (time ${trade.time}, price ${trade.price}, volume ${trade.volume})`,
        );
      }
      const periodStart = getIntervalStart(trade.time, intervalMs);

      // A late trade from a period that has already been completed (by a
      // later trade, or by flush()) is ignored: that candle has been returned
      // once, and reopening it would return the period again and advance
      // whatever consumes it twice.
      const lastPeriod =
        lastTradeTime === null ? null : getIntervalStart(lastTradeTime, intervalMs);
      if (lastPeriod !== null) {
        const flushed = currentPeriodStart === null;
        if (periodStart < lastPeriod || (flushed && periodStart === lastPeriod)) {
          ignoredInputs++;
          return null;
        }
      }

      // First trade ever
      if (currentPeriodStart === null) {
        resetCandle(periodStart, trade);
        lastTradeTime = trade.time;
        return null;
      }

      // Same period → update current candle. Told by the last trade: the candle
      // of a state saved by an older version can start at another time.
      if (periodStart === lastPeriod) {
        updateCandle(trade);
        lastTradeTime = Math.max(lastTradeTime ?? trade.time, trade.time);
        return null;
      }

      // New period → complete the old candle and start a new one
      const completed = buildCandle();
      resetCandle(periodStart, trade);
      lastTradeTime = trade.time;
      return completed;
    },

    getCurrentCandle(): NormalizedCandle | null {
      if (currentPeriodStart === null || open === null) {
        return null;
      }
      return buildCandle();
    },

    flush(): NormalizedCandle | null {
      if (currentPeriodStart === null || open === null) {
        return null;
      }
      const candle = buildCandle();
      currentPeriodStart = null;
      open = null;
      high = null;
      low = null;
      close = null;
      volume = 0;
      return candle;
    },

    getState(): CandleAggregatorState {
      return {
        intervalMs,
        currentPeriodStart,
        open,
        high,
        low,
        close,
        volume,
        lastTradeTime,
        ignoredInputs,
      };
    },
  };
}
