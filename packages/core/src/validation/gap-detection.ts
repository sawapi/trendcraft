/**
 * Gap detection for candle time series
 *
 * Identifies unexpected time gaps in candle data by comparing
 * intervals against the median expected interval.
 */

import type { NormalizedCandle } from "../types";
import type { GapDetectionOptions, ValidationFinding } from "./types";

/**
 * Detect time gaps in candle data
 *
 * Estimates the expected interval from the median of time differences,
 * then flags any gap that exceeds `expectedInterval * maxGapMultiplier`.
 *
 * @param candles - Sorted array of normalized candles
 * @param options - Gap detection options
 * @returns Array of validation findings for detected gaps
 *
 * @example
 * ```ts
 * const findings = detectGaps(candles, { maxGapMultiplier: 3, skipWeekends: true });
 * // findings: [{ severity: "warning", category: "gap", message: "..." }]
 *
 * // Intraday bars (e.g. 5-minute): overnight, weekend and holiday breaks are not gaps.
 * // isTradingDay receives 00:00 UTC of each date, so read it with getUTC*.
 * const holidays = new Set(["2025-01-01", "2025-01-20"]);
 * const nyse = {
 *   isTradingDay: (d: Date) =>
 *     d.getUTCDay() % 6 !== 0 && !holidays.has(d.toISOString().slice(0, 10)),
 * };
 * const intraday = detectGaps(candles, { calendar: nyse });
 * ```
 */
export function detectGaps(
  candles: NormalizedCandle[],
  options?: GapDetectionOptions,
): ValidationFinding[] {
  if (candles.length < 2) return [];

  const maxGapMultiplier = options?.maxGapMultiplier ?? 3;
  const calendar = options?.calendar;
  if (calendar !== undefined && typeof calendar?.isTradingDay !== "function") {
    throw new TypeError("gaps.calendar needs an isTradingDay(date) function");
  }
  const skipWeekends = calendar ? false : (options?.skipWeekends ?? true);

  // Calculate all time differences. A pair with a non-finite time has no
  // gap to measure: the OHLC check reports that row instead.
  const diffs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const diff = candles[i].time - candles[i - 1].time;
    if (Number.isFinite(diff)) diffs.push(diff);
  }
  if (diffs.length === 0) return [];

  // Estimate expected interval from median
  const sorted = [...diffs].sort((a, b) => a - b);
  const expectedInterval = sorted[Math.floor(sorted.length / 2)];

  if (expectedInterval <= 0) return [];

  const threshold = expectedInterval * maxGapMultiplier;
  const findings: ValidationFinding[] = [];

  if (calendar) {
    return detectGapsWithCalendar(candles, calendar, expectedInterval, threshold);
  }

  for (let i = 1; i < candles.length; i++) {
    const diff = candles[i].time - candles[i - 1].time;

    if (!Number.isFinite(diff) || diff <= threshold) continue;

    // Skip weekend gaps if enabled
    if (skipWeekends && isWeekendGap(candles[i - 1].time, candles[i].time)) {
      continue;
    }

    findings.push({
      severity: "warning",
      category: "gap",
      message: `Time gap of ${formatDuration(diff)} between index ${i - 1} and ${i} (expected ~${formatDuration(expectedInterval)})`,
      index: i,
      time: candles[i].time,
    });
  }

  return findings;
}

/** The longest a genuine weekend hole can be: Friday open to Monday close. */
const MAX_WEEKEND_MS = 4 * 24 * 60 * 60 * 1000;

/**
 * Check if a gap spans only weekend days (Friday close to Monday open).
 * Returns true if the gap starts on Friday/Saturday and ends on Sunday/Monday.
 *
 * The duration bound is what makes that "only": weekday endpoints alone
 * classified a three-month hole as a weekend as long as it happened to run
 * Friday to Monday, so months of missing data passed the quality check in
 * silence.
 */
function isWeekendGap(startTime: number, endTime: number): boolean {
  if (endTime - startTime > MAX_WEEKEND_MS) return false;

  const startDay = new Date(startTime).getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  const endDay = new Date(endTime).getUTCDay();

  // Friday -> Monday (or any combination spanning the weekend)
  return (startDay === 5 || startDay === 6) && (endDay === 0 || endDay === 1);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Fewer breaks between sessions than this, and none is assumed. */
const MIN_SESSION_BREAKS = 4;

/** Past this many days between two bars, no closed day is taken off. */
const MAX_DAYS_SCANNED = 366;

type TradingDayCalendar = NonNullable<GapDetectionOptions["calendar"]>;

/**
 * Gap detection that measures trading time. For each pair of bars, the
 * closed days (UTC dates whose `isTradingDay` is false) strictly between
 * them are taken off the elapsed time. For a pair on different dates the
 * usual break between sessions is taken off too: the lower quartile over
 * pairs that have no trading day between them (at least 4 of them). What remains is the time missing, judged
 * against `expectedInterval * maxGapMultiplier` like a pair within one day.
 */
function detectGapsWithCalendar(
  candles: NormalizedCandle[],
  calendar: TradingDayCalendar,
  expectedInterval: number,
  threshold: number,
): ValidationFinding[] {
  type Pair = {
    index: number;
    diff: number;
    open: number;
    crossesDate: boolean;
    adjacent: boolean;
  };
  const pairs: Pair[] = [];
  const sessionBreaks: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const start = candles[i - 1].time;
    const end = candles[i].time;
    const diff = end - start;
    if (!Number.isFinite(diff)) continue;
    const startDay = Math.floor(start / MS_PER_DAY);
    const endDay = Math.floor(end / MS_PER_DAY);
    let closedDays = 0;
    let tradingDays = 0;
    if (endDay - startDay - 1 <= MAX_DAYS_SCANNED) {
      for (let day = startDay + 1; day < endDay; day++) {
        if (calendar.isTradingDay(new Date(day * MS_PER_DAY))) tradingDays++;
        else closedDays++;
      }
    } else {
      tradingDays = endDay - startDay - 1;
    }
    const open = diff - closedDays * MS_PER_DAY;
    const crossesDate = endDay > startDay;
    const adjacent = crossesDate && tradingDays === 0;
    if (adjacent) sessionBreaks.push(open);
    pairs.push({ index: i, diff, open, crossesDate, adjacent });
  }

  // The usual break between sessions: overnight for intraday bars, one bar
  // for daily bars or markets that never close. The lower quartile, so that
  // holes running into some breaks do not set it; with too few breaks to
  // tell, none is assumed and every break counts as missing time.
  let sessionBreak = expectedInterval;
  if (sessionBreaks.length >= MIN_SESSION_BREAKS) {
    sessionBreaks.sort((a, b) => a - b);
    sessionBreak = Math.max(
      expectedInterval,
      sessionBreaks[Math.floor((sessionBreaks.length - 1) / 4)],
    );
  }

  const findings: ValidationFinding[] = [];
  for (const { index, diff, open, crossesDate } of pairs) {
    const missing = crossesDate ? open - sessionBreak + expectedInterval : diff;
    if (missing <= threshold) continue;
    findings.push({
      severity: "warning",
      category: "gap",
      message: `Time gap of ${formatDuration(diff)} between index ${index - 1} and ${index}, ${formatDuration(missing)} of it in trading time (expected ~${formatDuration(expectedInterval)})`,
      index,
      time: candles[index].time,
    });
  }
  return findings;
}

/** Format milliseconds as a human-readable duration */
function formatDuration(ms: number): string {
  const hours = ms / 3_600_000;
  if (hours < 24) return `${hours.toFixed(1)}h`;
  const days = hours / 24;
  return `${days.toFixed(1)}d`;
}
