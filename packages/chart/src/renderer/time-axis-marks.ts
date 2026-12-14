/**
 * Time-axis marks: which bar slots get a label and a vertical grid line,
 * and the times of the slots after the last bar.
 */

import { estimateBarIntervalMs } from "../core/format";
import type { TimeScale } from "../core/scale";
import { fromWallClock, wallClock } from "../core/time-zone";
import type { CandleData } from "../core/types";

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Minimum horizontal distance, in px, between two time-axis marks. */
const MIN_MARK_SPACING = 80;

type MarksEntry = {
  key: string;
  barIntervalMs: number;
  byWeight: number[][];
  marks: Map<number, number[]>;
};

/**
 * Calendar marks per candles array, so charts on one page keep their own.
 * `key` changes when bars are appended or trimmed from the front
 * (maxCandles), which shifts every index; an in-place update of the last
 * bar keeps it.
 */
const marksCache = new WeakMap<readonly CandleData[], MarksEntry>();

/**
 * Bar indexes that get a time-axis label and a vertical grid line.
 *
 * Daily and coarser bars are marked on calendar boundaries: each bar is
 * weighted by the largest boundary it starts (year > month > day) against
 * the bar before it, and marks are kept from the heaviest weight down while
 * they stay at least MIN_MARK_SPACING from every mark already kept. A
 * lighter mark is not added in a gap where a heavier one was left out. The
 * marks are picked over all the data and then cut to the visible bars, so
 * they stay put while panning. Labels at a fixed bar interval put "2017" on
 * whichever bar of 2017 the interval reached first, months into the year.
 *
 * Intraday bars keep marks at a fixed bar interval.
 */
export function timeAxisMarks(
  candles: readonly CandleData[],
  timeScale: TimeScale,
  future: readonly number[] = [],
): number[] {
  const interval = Math.max(1, Math.ceil(MIN_MARK_SPACING / timeScale.barSpacing));
  const start = Math.max(0, timeScale.startIndex);
  const n = candles.length;
  // The slots after the last bar are marked as far as their times reach
  const end =
    future.length > 0
      ? Math.min(timeScale.slotEndIndex, n + future.length)
      : Math.min(timeScale.endIndex, n);
  const tz = timeScale.timeZone;
  const key = `${n}:${candles[0]?.time}:${candles[n - 1]?.time}:${tz}:${future.length}:${future[future.length - 1]}`;
  let cache = marksCache.get(candles);
  if (cache?.key !== key) {
    cache = { key, barIntervalMs: estimateBarIntervalMs(candles), byWeight: [], marks: new Map() };
    marksCache.set(candles, cache);
  }
  if (cache.barIntervalMs < DAY_MS) {
    const marks: number[] = [];
    for (let i = Math.ceil(start / interval) * interval; i < end; i += interval) marks.push(i);
    return marks;
  }

  if (cache.byWeight.length === 0) {
    // byWeight[w] lists the bars of weight w: 3 year, 2 month, 1 day. The
    // first bar has no bar before it and counts as a day.
    cache.byWeight = [[], [], [], []];
    let prev: Date | null = null;
    for (let i = 0; i < n + future.length; i++) {
      const d = wallClock(i < n ? candles[i].time : future[i - n], tz);
      const weight = !prev
        ? 1
        : d.getUTCFullYear() !== prev.getUTCFullYear()
          ? 3
          : d.getUTCMonth() !== prev.getUTCMonth()
            ? 2
            : d.getUTCDate() !== prev.getUTCDate()
              ? 1
              : 0;
      cache.byWeight[weight].push(i);
      prev = d;
    }
  }

  let all = cache.marks.get(interval);
  if (!all) {
    all = [];
    // Heavier candidates left out for lack of room, sorted. A lighter mark
    // may not fill a gap that one of them falls in: with Jul and Aug left
    // out between "Jun" and "2023", a day mark there ("Jun · Sep 15 · 2023")
    // reads as a stray date among months.
    let dropped: number[] = [];
    for (let weight = 3; weight >= 1; weight--) {
      // One pass per weight, left to right: a candidate must clear the kept
      // marks on both sides and the last one this pass kept.
      const kept: number[] = [];
      const droppedNow: number[] = [];
      let p = 0;
      let q = 0;
      let last = Number.NEGATIVE_INFINITY;
      for (const i of cache.byWeight[weight]) {
        while (p < all.length && all[p] < i) p++;
        const leftKept = p > 0 ? all[p - 1] : Number.NEGATIVE_INFINITY;
        const left = Math.max(leftKept, last);
        const right = p < all.length ? all[p] : Number.POSITIVE_INFINITY;
        while (q < dropped.length && dropped[q] <= leftKept) q++;
        const gapHasDropped = q < dropped.length && dropped[q] < right;
        if (!gapHasDropped && i - left >= interval && right - i >= interval) {
          kept.push(i);
          last = i;
        } else {
          droppedNow.push(i);
        }
      }
      all = [...all, ...kept].sort((a, b) => a - b);
      dropped = [...dropped, ...droppedNow].sort((a, b) => a - b);
    }
    // One entry per zoom level seen; a long zoom session must not grow it forever.
    if (cache.marks.size >= 32) cache.marks.clear();
    cache.marks.set(interval, all);
  }
  return all.filter((i) => i >= start && i < end);
}

/** Span of gapless intraday data that shows the market never closes */
const CLOSED_HOURS_SPAN = 7 * DAY_MS;

/** What a chart with no values ahead gets, the same array every frame */
const EMPTY: readonly number[] = [];
/** Projected times per candles array, so charts on one page keep their own */
const futureCache = new WeakMap<readonly CandleData[], { key: string; times: number[] }>();

/**
 * Times of the `count` bar slots after the last candle, for the time axis
 * under values drawn ahead of the data (the Ichimoku cloud). Slot `k`
 * (1-based) is the `k`-th bar after the last one:
 *
 * The bar type is read from the typical (median) gap of the last 32 bars,
 * so a holiday week or a weekend does not change it:
 *
 * - Daily bars step one calendar day and skip the weekdays with fewer than
 *   half the bars of the most common weekday in the last 250 bars
 *   (weekends for a stock, even with a rare weekend session), so a slot falls on the next
 *   trading day; holidays are not known, so a slot past one reads a day
 *   early.
 * - Weekly and multi-week bars step that many weeks of calendar days and
 *   land on the weekday most of the recent bars fall on, so one week dated
 *   a day off by a holiday does not move every slot. They step from the
 *   bar before the last, as the last may be a week still in progress. Bars a month or more
 *   apart count as weeks only when every gap is the same (4-week bars).
 * - Monthly and coarser bars step calendar months.
 * - Intraday bars step their interval only when the data shows the market
 *   never closes: the last 7 days or more of bars with no bar missing.
 *   Otherwise when it opens again is not known, and they get no times; so
 *   do bars at any other interval.
 *
 * Steps are taken in `timeZone` (UTC when omitted) at the last bar's
 * wall-clock time, as the axis labels are read. The result is cached per
 * candles array.
 */
export function futureBarTimes(
  candles: readonly CandleData[],
  count: number,
  timeZone?: string,
): readonly number[] {
  const n = candles.length;
  if (count <= 0 || n < 2) return EMPTY;
  const key = `${n}:${candles[0].time}:${candles[n - 1].time}:${count}:${timeZone}`;
  let cached = futureCache.get(candles);
  if (cached?.key !== key) {
    cached = { key, times: projectTimes(candles, count, timeZone) };
    futureCache.set(candles, cached);
  }
  return cached.times;
}

function projectTimes(candles: readonly CandleData[], count: number, tz?: string): number[] {
  const n = candles.length;
  const last = candles[n - 1].time;
  const times: number[] = [];
  // The typical gap of the recent bars: weekly bars with a holiday week,
  // or daily bars with a weekend, still read as weekly or daily
  const gaps: number[] = [];
  for (let i = Math.max(1, n - 32); i < n; i++) gaps.push(candles[i].time - candles[i - 1].time);
  gaps.sort((a, b) => a - b);
  const gap = gaps[gaps.length >> 1];
  const days = gap / DAY_MS;
  if (days < 0.95) {
    // Intraday: only data that shows the market never closes, a week or
    // more of bars with no bar missing
    let i = n - 1;
    for (; last - candles[i].time < CLOSED_HOURS_SPAN; i--) {
      if (!i || candles[i].time - candles[i - 1].time > 1.5 * gap) return times;
    }
    for (let k = 1; k <= count; k++) times.push(last + gap * k);
    return times;
  }
  const weeks = Math.round(days / 7);
  const months = Math.round(days / 30.44);
  // Calendar days per step: daily, or whole weeks (bars a month or more
  // apart only when every gap is the same, as 4-week bars); else months
  const step =
    Math.abs(days - 1) < 0.05
      ? 1
      : Math.abs(days - 7 * weeks) < 0.05 && (days < 27.5 || gaps[gaps.length - 1] - gaps[0] < 1e7)
        ? 7 * weeks
        : 0;
  if (!step && Math.abs(days - 30.44 * months) > 2.5 * months) return times;
  const prev = candles[n - 2].time;
  // Weekly bars step from the period of the bar before the last, as the
  // last one may be a week still in progress
  const wall = wallClock(step > 1 ? prev : last, tz);
  const y = wall.getUTCFullYear();
  const m = wall.getUTCMonth();
  let day = wall.getUTCDate();
  // Bars per weekday in the last 250 bars: daily bars skip a weekday with
  // under half the bars of the most common one, and weekly bars land on it
  const seen = [0, 0, 0, 0, 0, 0, 0];
  for (let i = Math.max(0, n - 250); i < n; i++) seen[wallClock(candles[i].time, tz).getUTCDay()]++;
  const most = Math.max(...seen);
  // The last bar's period: whole steps after the bar before it, at least
  // one (a week still in progress, or one that opened late, is one), moved
  // to the usual weekday nearest the bar before it
  if (step > 1)
    day +=
      step * (((last - prev) / gap + 0.1) | 0 || 1) +
      ((seen.indexOf(most) - wall.getUTCDay() + 10) % 7) -
      3;
  for (let k = 1; times.length < count; k++) {
    // A month shorter than the start day ends on its last day
    const at = new Date(wall);
    if (step) at.setUTCDate(day + step * k);
    else
      at.setUTCFullYear(
        y,
        m + months * k,
        Math.min(day, new Date(Date.UTC(y, m + months * k + 1, 0)).getUTCDate()),
      );
    if (step !== 1 || seen[at.getUTCDay()] * 2 >= most) times.push(fromWallClock(at.getTime(), tz));
  }
  return times;
}
