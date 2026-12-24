/**
 * Timeframe resampling utilities
 * Converts candles from one timeframe to another (e.g., daily to weekly)
 */

import type { SessionDefinition } from "../indicators/session/session-definition";
import type { NormalizedCandle, Timeframe, TimeframeShorthand, TimeframeUnit } from "../types";
import { assertOneOf, keywordError, keywords } from "../utils/validate-keyword";
import { ensureInTimeOrder } from "./normalize";
import { DAY, sessionPeriod, utcPeriodStart } from "./period";

/** Every value `TimeframeUnit` allows. */
const TIMEFRAME_UNITS = keywords<TimeframeUnit>()(["minute", "hour", "day", "week", "month"]);

/** Every value `TimeframeShorthand` allows, in the order the error lists them. */
const TIMEFRAME_SHORTHANDS = keywords<TimeframeShorthand>()([
  "1m",
  "5m",
  "15m",
  "30m",
  "1h",
  "4h",
  "1d",
  "1w",
  "1M",
  "daily",
  "weekly",
  "monthly",
]);

const UNIT_MS = { minute: 60_000, hour: 3_600_000, day: DAY, week: 7 * DAY };

/** Options for `resample()` */
export type ResampleOptions = {
  /**
   * Trading session to cut the periods by, in its own timezone. Periods under a
   * day count from its open, longer ones group trading days, and bars outside it or
   * in its breaks are left out, daily bars stamped at midnight included.
   * Without it, periods are cut in UTC.
   */
  session?: SessionDefinition;
};

/**
 * Parse shorthand timeframe string to Timeframe object
 */
export function parseTimeframe(input: TimeframeShorthand | Timeframe): Timeframe {
  if (typeof input === "object") {
    // An unknown unit used to leave every candle in its own period, so the
    // "resampled" series came back unchanged.
    assertOneOf("timeframe unit", input.unit, TIMEFRAME_UNITS);
    return input;
  }

  const shorthandMap: Record<TimeframeShorthand, Timeframe> = {
    "1m": { value: 1, unit: "minute" },
    "5m": { value: 5, unit: "minute" },
    "15m": { value: 15, unit: "minute" },
    "30m": { value: 30, unit: "minute" },
    "1h": { value: 1, unit: "hour" },
    "4h": { value: 4, unit: "hour" },
    "1d": { value: 1, unit: "day" },
    "1w": { value: 1, unit: "week" },
    "1M": { value: 1, unit: "month" },
    daily: { value: 1, unit: "day" },
    weekly: { value: 1, unit: "week" },
    monthly: { value: 1, unit: "month" },
  };

  // Own keys only: an inherited name such as "toString" used to return a
  // function as the timeframe.
  if (!(typeof input === "string" && Object.hasOwn(shorthandMap, input))) {
    throw keywordError("timeframe", input, TIMEFRAME_SHORTHANDS);
  }
  return shorthandMap[input];
}

/**
 * Get the start of the period for grouping candles
 *
 * @param time - Epoch milliseconds timestamp
 * @param timeframe - Target timeframe for period alignment
 * @returns Period start timestamp in epoch milliseconds
 */
export function getPeriodStart(time: number, timeframe: Timeframe): number {
  const step = periodLength(timeframe);
  if (step !== null) return utcPeriodStart(time, step);
  const date = new Date(time);
  const month = Math.floor(date.getUTCMonth() / timeframe.value) * timeframe.value;
  return Date.UTC(date.getUTCFullYear(), month);
}

/** Length of a timeframe in ms, or null for months, which vary. */
function periodLength({ value, unit }: Timeframe): number | null {
  assertOneOf("timeframe unit", unit, TIMEFRAME_UNITS);
  return unit === "month" ? null : value * UNIT_MS[unit];
}

/**
 * Aggregate multiple candles into a single candle
 */
function aggregateCandles(candles: NormalizedCandle[]): NormalizedCandle {
  if (candles.length === 0) {
    throw new Error("Cannot aggregate empty candle array");
  }

  const first = candles[0];
  const last = candles[candles.length - 1];

  return {
    time: first.time,
    open: first.open,
    high: Math.max(...candles.map((c) => c.high)),
    low: Math.min(...candles.map((c) => c.low)),
    close: last.close,
    volume: candles.reduce((sum, c) => sum + c.volume, 0),
  };
}

/**
 * Resample candles to a different timeframe
 *
 * @param candles - Source candles (must be normalized and sorted)
 * @param timeframe - Target timeframe
 * @param options - A `session` to cut the periods by, instead of UTC
 * @returns Resampled candles
 *
 * @example
 * ```ts
 * // Convert daily candles to weekly
 * const weekly = resample(dailyCandles, 'weekly');
 *
 * // Convert 1-hour candles to 4-hour
 * const fourHour = resample(hourlyCandles, '4h');
 *
 * // 4-hour candles from the 9:30 open of US stocks
 * const nyse = { ...defineSession('NYSE', 9, 30, 16, 0), timezone: 'America/New_York' };
 * const fromOpen = resample(halfHourCandles, '4h', { session: nyse });
 * ```
 */
export function resample(
  candles: NormalizedCandle[],
  timeframe: TimeframeShorthand | Timeframe,
  { session }: ResampleOptions = {},
): NormalizedCandle[] {
  candles = ensureInTimeOrder(candles);
  // Parsed first so an unknown timeframe is rejected even with no candles.
  const tf = parseTimeframe(timeframe);
  if (candles.length === 0) {
    return [];
  }

  // A period is a run of bars with one key. When the clocks go back, a session
  // open in the repeated hour gets the same keys twice: joining those would put
  // later bars into a candle that already closed.
  const groups: NormalizedCandle[][] = [];
  let lastKey: number | undefined;
  for (const candle of candles) {
    const key = session
      ? sessionPeriod(candle.time, periodLength(tf) ?? DAY, session, (day) =>
          getPeriodStart(day, tf),
        )?.key
      : getPeriodStart(candle.time, tf);
    if (key === undefined) continue;

    if (key !== lastKey) groups.push([]);
    lastKey = key;
    groups[groups.length - 1].push(candle);
  }

  return groups.map(aggregateCandles);
}
