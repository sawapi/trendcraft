/**
 * Candle Resampler
 *
 * Incrementally resamples lower-timeframe candles into higher-timeframe candles.
 * For example, converts 1-minute candles into 5-minute candles in real time.
 *
 * @example
 * ```ts
 * const resampler = createCandleResampler({ targetIntervalMs: 300_000 }); // 5-min
 * for (const candle1m of stream) {
 *   const candle5m = resampler.addCandle(candle1m);
 *   if (candle5m) {
 *     // A 5-minute candle was completed
 *     console.log(candle5m);
 *   }
 * }
 * ```
 */

import { assertFiniteCandle } from "../core/normalize";
import { type SessionPeriod, sessionPeriod, utcPeriodStart } from "../core/period";
import type { NormalizedCandle } from "../types";
import type { CandleResampler, CandleResamplerOptions, CandleResamplerState } from "./types";

/** The period of a time, or null when it is outside the session. */
export function periodAt(
  time: number,
  { targetIntervalMs, session }: CandleResamplerOptions,
): SessionPeriod | null {
  if (session) return sessionPeriod(time, targetIntervalMs, session);
  const start = utcPeriodStart(time, targetIntervalMs);
  return { key: start, start };
}

/**
 * Create a stateful candle resampler that aggregates lower-TF candles into higher-TF.
 *
 * @param options - Resampler configuration
 * @param fromState - Optional saved state to restore from
 * @returns A CandleResampler instance
 *
 * @example
 * ```ts
 * // Resample 1-minute to 15-minute candles
 * const resampler = createCandleResampler({ targetIntervalMs: 15 * 60_000 });
 * const completed = resampler.addCandle(oneMinCandle);
 * ```
 */
export function createCandleResampler(
  options: CandleResamplerOptions,
  fromState?: CandleResamplerState,
): CandleResampler {
  const { targetIntervalMs } = options;

  if (targetIntervalMs <= 0) {
    throw new Error("targetIntervalMs must be positive");
  }

  let currentPeriodStart = fromState?.currentPeriodStart ?? null;
  let open = fromState?.open ?? null;
  let high = fromState?.high ?? null;
  let low = fromState?.low ?? null;
  let close = fromState?.close ?? null;
  let volume = fromState?.volume ?? 0;
  // The latest candle time taken, kept across flush(). A state saved before
  // it was recorded falls back to the current period's start.
  let lastCandleTime = fromState?.lastCandleTime ?? currentPeriodStart;
  let ignoredInputs = fromState?.ignoredInputs ?? 0;
  let lastKey = lastCandleTime === null ? undefined : periodAt(lastCandleTime, options)?.key;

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

  function resetFromCandle(periodStart: number, candle: NormalizedCandle): void {
    currentPeriodStart = periodStart;
    open = candle.open;
    high = candle.high;
    low = candle.low;
    close = candle.close;
    volume = candle.volume;
  }

  function mergeCandle(candle: NormalizedCandle): void {
    if (high === null || candle.high > high) high = candle.high;
    if (low === null || candle.low < low) low = candle.low;
    close = candle.close;
    volume += candle.volume;
  }

  return {
    addCandle(candle: NormalizedCandle): NormalizedCandle | null {
      assertFiniteCandle(candle);
      const period = periodAt(candle.time, options);
      if (!period) return null;
      const samePeriod = period.key === lastKey;

      // A candle that is not later than the last one taken is ignored: a
      // resent candle would count its volume twice, and an earlier one could
      // reopen a period that has already been returned. So is a candle of
      // the period flush() returned.
      if (
        lastCandleTime !== null &&
        (candle.time <= lastCandleTime || (currentPeriodStart === null && samePeriod))
      ) {
        ignoredInputs++;
        return null;
      }
      lastCandleTime = candle.time;
      lastKey = period.key;

      // First candle ever
      if (currentPeriodStart === null) {
        resetFromCandle(period.start, candle);
        return null;
      }

      // Same period → merge into current
      if (samePeriod) {
        mergeCandle(candle);
        return null;
      }

      // New period → complete the old candle and start a new one
      const completed = buildCandle();
      resetFromCandle(period.start, candle);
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

    getState(): CandleResamplerState {
      return {
        targetIntervalMs,
        currentPeriodStart,
        open,
        high,
        low,
        close,
        volume,
        lastCandleTime,
        ignoredInputs,
      };
    },
  };
}
