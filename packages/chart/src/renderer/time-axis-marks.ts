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

/**
 * Boundaries within a day, largest first: 12, 6, 3 and 1 hours, then 30, 15,
 * 5 and 1 minutes, then the same in seconds.
 */
const TIME_STEPS_MS = [
  43_200_000, 21_600_000, 10_800_000, 3_600_000, 1_800_000, 900_000, 300_000, 60_000, 30_000,
  15_000, 5_000, 1_000,
];

/** Ranks of the boundaries a bar can start; {@link TIME_STEPS_MS} follow the day. */
const YEAR = 0;
const MONTH = 1;
const DAY = 2;
const HOUR = DAY + 4;
/** A bar that starts none of them (under a second apart, or an hour repeated by DST) */
const NONE = DAY + TIME_STEPS_MS.length + 1;

type MarksEntry = {
  key: string;
  barIntervalMs: number;
  /** Bar indexes by the rank of the largest boundary each bar starts */
  byRank: number[][];
  marks: Map<number, number[]>;
  /** Bars ranked so far, and the times of the first and last of them */
  count: number;
  first: number;
  last: number;
  timeZone: string | undefined;
};

/**
 * Calendar marks per candles array, so charts on one page keep their own.
 * `key` changes when bars are appended or trimmed from the front
 * (maxCandles), which shifts every index; an in-place update of the last
 * bar keeps it.
 */
const marksCache = new WeakMap<readonly CandleData[], MarksEntry>();

/** Rank of the largest boundary between two wall-clock readings. */
function boundaryRank(prev: Date, d: Date): number {
  if (d.getUTCFullYear() !== prev.getUTCFullYear()) return YEAR;
  if (d.getUTCMonth() !== prev.getUTCMonth()) return MONTH;
  if (d.getUTCDate() !== prev.getUTCDate()) return DAY;
  const a = prev.getTime();
  const b = d.getTime();
  const step = TIME_STEPS_MS.findIndex((ms) => Math.floor(a / ms) !== Math.floor(b / ms));
  return step < 0 ? NONE : DAY + 1 + step;
}

/** Rank the bars, or only the ones appended since the last call. */
function rankBars(
  candles: readonly CandleData[],
  future: readonly number[],
  key: string,
  timeZone: string | undefined,
  cached: MarksEntry | undefined,
): MarksEntry {
  const n = candles.length;
  const total = n + future.length;
  const appended =
    cached !== undefined &&
    future.length === 0 &&
    cached.count > 1 &&
    cached.count <= n &&
    cached.timeZone === timeZone &&
    cached.first === candles[0].time &&
    cached.last === candles[cached.count - 1].time;
  const barIntervalMs = estimateBarIntervalMs(candles);
  const keep = appended && cached.barIntervalMs === barIntervalMs;
  const byRank = keep ? cached.byRank : Array.from({ length: NONE + 1 }, (): number[] => []);
  const from = keep ? cached.count : 0;
  const timeAt = (i: number) => (i < n ? candles[i].time : future[i - n]);
  let prev = from > 0 ? wallClock(timeAt(from - 1), timeZone) : null;
  for (let i = from; i < total; i++) {
    const d = wallClock(timeAt(i), timeZone);
    // The first bar has no bar before it. A daily one counts as a day; an
    // intraday one counts as the boundary it sits on, if any.
    const rank = prev
      ? boundaryRank(prev, d)
      : barIntervalMs >= DAY_MS
        ? DAY
        : Math.max(DAY, boundaryRank(new Date(d.getTime() - 1), d));
    byRank[rank].push(i);
    prev = d;
  }
  return {
    key,
    barIntervalMs,
    byRank,
    marks: new Map(),
    // Slots after the last bar move with it, so they are never carried over
    count: future.length > 0 ? 0 : n,
    first: candles[0]?.time,
    last: candles[n - 1]?.time,
    timeZone,
  };
}

/**
 * Bar indexes that get a time-axis label and a vertical grid line.
 *
 * Bars are marked on calendar and clock boundaries: each bar is ranked by
 * the largest boundary it starts against the bar before it (year, month,
 * day, and for intraday bars the {@link TIME_STEPS_MS}), and marks are kept
 * from the largest boundary down while they stay at least MIN_MARK_SPACING
 * from every mark already kept. A day is not marked in a gap where a month
 * was left out, nor a time among days left out, nor a minute where an hour was. The marks are picked over all the data and then cut to the visible
 * bars, so they stay put while panning. Labels at a fixed bar interval put
 * "2017" on whichever bar of 2017 the interval reached first, months into
 * the year, and hourly labels on another hour every day.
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
    cache = rankBars(candles, future, key, tz, cache);
    marksCache.set(candles, cache);
  }

  let all = cache.marks.get(interval);
  if (!all) {
    const { byRank, barIntervalMs } = cache;
    // Bars from `i` to the next boundary larger than its own, by the clock
    const barsToNext = (i: number, rank: number) => {
      const wall = wallClock(i < n ? candles[i].time : future[i - n], tz).getTime();
      const step = rank === DAY + 1 ? DAY_MS : TIME_STEPS_MS[rank - DAY - 2];
      return (step - (wall % step)) / barIntervalMs;
    };
    all = pickMarks(byRank, interval, barIntervalMs < DAY_MS ? NONE : DAY, barsToNext);
    // One entry per zoom level seen; a long zoom session must not grow it forever.
    if (cache.marks.size >= 32) cache.marks.clear();
    cache.marks.set(interval, all);
  }
  return all.filter((i) => i >= start && i < end);
}

/** The marks at least `interval` bars apart, from the largest boundary down to `lastRank`. */
function pickMarks(
  byRank: readonly number[][],
  interval: number,
  lastRank: number,
  barsToNext: (i: number, rank: number) => number,
): number[] {
  let all: number[] = [];
  // Larger boundaries left out for lack of room, sorted. A smaller one may
  // not fill a gap that one of them falls in: with Jul and Aug left out
  // between "Jun" and "2023", a day mark there ("Jun · Sep 15 · 2023") reads
  // as a stray date among months. Hours do not hold back each other:
  // where 15:00 is too close to the next day, 14:00 is as good a mark.
  let dropped: number[] = [];
  let droppedHours: number[] = [];
  for (let rank = YEAR; rank <= lastRank; rank++) {
    // One pass per rank, left to right: a candidate must clear the kept
    // marks on both sides and the last one this pass kept.
    const kept: number[] = [];
    const droppedNow: number[] = [];
    let p = 0;
    let q = 0;
    let last = Number.NEGATIVE_INFINITY;
    for (const i of byRank[rank]) {
      while (p < all.length && all[p] < i) p++;
      const leftKept = p > 0 ? all[p - 1] : Number.NEGATIVE_INFINITY;
      const left = Math.max(leftKept, last);
      // After the last kept mark, a time leaves room for the larger boundary
      // still to come: it would go again when that bar arrives.
      const right =
        p < all.length ? all[p] : rank > DAY ? i + barsToNext(i, rank) : Number.POSITIVE_INFINITY;
      while (q < dropped.length && dropped[q] <= leftKept) q++;
      const gapHasDropped = q < dropped.length && dropped[q] < right;
      if (!gapHasDropped && i - left >= interval && right - i >= interval) {
        kept.push(i);
        last = i;
      } else {
        droppedNow.push(i);
      }
    }
    if (kept.length > 0) all = [...all, ...kept].sort((a, b) => a - b);
    if (rank === DAY) {
      // Days hold back times only among days too short to be marked one by
      // one. Next to a day with room, times stay: a Sunday evening's few bars
      // may leave Monday's start no room, and Monday would have no mark at all.
      const starts = byRank
        .slice(YEAR, DAY + 1)
        .flat()
        .sort((a, b) => a - b);
      const marked = new Set(all);
      dropped = starts.filter(
        (s, k) =>
          !marked.has(s) &&
          s - (starts[k - 1] ?? 0) < interval &&
          (starts[k + 1] ?? Number.POSITIVE_INFINITY) - s < interval,
      );
    } else if (rank > DAY && rank < HOUR) {
      droppedHours = droppedHours.concat(droppedNow);
    } else {
      dropped = [...dropped, ...droppedHours, ...droppedNow].sort((a, b) => a - b);
      droppedHours = [];
    }
  }
  return all;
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
