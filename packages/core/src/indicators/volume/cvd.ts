/**
 * Cumulative Volume Delta (CVD)
 *
 * The running total of each bar's volume delta: buying (up) volume minus
 * selling (down) volume.
 *
 * With `lowerTimeframeCandles`, a bar's delta is built from the
 * lower-timeframe bars inside it. Each of those counts its whole volume as up
 * or down by its own direction (see {@link isUpVolume}), and the bar's delta is
 * up volume minus down volume. The finer the lower timeframe, the closer this
 * comes to how the volume actually traded. Both series must be stamped at the
 * open of each bar's period, and a lower-timeframe bar counts only inside its
 * chart bar's interval (see {@link CvdOptions.lowerTimeframeCandles}).
 *
 * Without them, each bar counts its whole volume by its own direction, so the
 * delta is `+volume` or `-volume`. That is a coarse estimate: a bar that closed
 * up may have traded mostly down. Neither form sees which side of the book
 * each trade hit; that needs tick data with the aggressor side.
 *
 * `anchor` sets when the running total starts again from zero.
 */

import { containingCandleIndices } from "../../core/mtf-context";
import { ensureNormalized, isNormalized } from "../../core/normalize";
import { tagSeries, withLabelParams } from "../../core/tag-series";
import type { Candle, NormalizedCandle, Series } from "../../types";
import { assertPeriod } from "../../utils/validate-period";
import { CVD_META, CVD_SIGNAL_META } from "../indicator-meta";
import type { SessionDefinition } from "../session/session-definition";
import { type CvdAnchor, cvdPeriodKey, isUpVolume, resolveCvdAnchor } from "./volume-delta";

/**
 * Options for cvd
 */
export type CvdOptions = {
  /**
   * Lower-timeframe candles covering the same period as `candles` (e.g.
   * 1-minute bars for a 1-hour chart, or 5-minute bars for a daily chart), in
   * ascending time order with no two at the same time.
   *
   * Both `candles` and these must be stamped at the open of their period
   * (an hourly bar for 10:00–11:00 at 10:00). A lower-timeframe bar counts
   * toward the bar whose interval contains its time; with bars stamped at
   * their close, each bar would pick up the lower-timeframe bars of the
   * period after it.
   *
   * A bar's interval runs from its time until the next bar starts, but no
   * longer than the bar spacing: the median gap between consecutive bars
   * (e.g. one hour for an hourly chart, one day for a daily chart with
   * weekend gaps). The last bar's interval is that spacing long. Bars four
   * weeks or more apart (months, quarters, years) run up to the next bar
   * unless the gap is more than 1.25 times the spacing, since months differ
   * in length, and the last of them ends where the next period's bar would
   * be when the bars are clearly calendar periods: stamped near month
   * starts (the 1st, a fixed day, the month's first trading day, or local
   * midnight) with gaps that vary as months do, or yearly. Bars a fixed
   * number of days apart keep the spacing. A lower-timeframe bar outside every
   * interval is ignored: one before the first bar, one after the last bar's
   * interval (data newer than the chart), or one in a gap between bars (e.g.
   * after-hours and pre-market data under regular-hours bars). With a single
   * bar there is no spacing to measure and every later lower-timeframe bar
   * counts toward it.
   *
   * The side of a lower-timeframe bar whose close equals its open is decided
   * against the previous lower-timeframe bar, also across bar boundaries and
   * across ignored ones.
   *
   * A bar with no lower-timeframe candle inside it (e.g. older than the
   * lower-timeframe history) falls back to its own direction, as when this
   * option is left out.
   */
  lowerTimeframeCandles?: Candle[] | NormalizedCandle[];
  /**
   * When the running total starts again from zero (default: `"session"` when
   * `session` is given, otherwise `"none"`). Calendar anchors use UTC. The
   * first bar of a new period starts at that bar's own delta.
   */
  anchor?: CvdAnchor;
  /**
   * Trading session for the `"session"` anchor. The total starts again at the
   * first bar of each session occurrence, in the session's own timezone. Bars
   * outside the session window keep adding to the current total. Cannot be
   * combined with another anchor.
   */
  session?: SessionDefinition;
};

/**
 * Options for cvdWithSignal
 */
export type CvdWithSignalOptions = CvdOptions & {
  /** EMA smoothing period for CVD (default: 1, no smoothing) */
  smoothing?: number;
  /** EMA period for the signal line (default: 9) */
  signalPeriod?: number;
};

/**
 * Value type for cvdWithSignal
 */
export type CvdWithSignalValue = {
  /** CVD value (optionally smoothed) */
  cvd: number;
  /** Signal line value (EMA of CVD), null when not enough data */
  signal: number | null;
};

/**
 * Compute EMA on a raw number array
 */
function computeEma(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = [];
  const k = 2 / (period + 1);
  let emaValue: number | null = null;

  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      result.push(null);
    } else if (i === period - 1) {
      let sum = 0;
      for (let j = 0; j < period; j++) sum += values[j];
      emaValue = sum / period;
      result.push(emaValue);
    } else {
      emaValue = values[i] * k + (emaValue as number) * (1 - k);
      result.push(emaValue);
    }
  }

  return result;
}

/**
 * How long a chart bar lasts: the median gap between consecutive bars (the
 * smaller middle value for an even count, so a session gap that recurs as
 * often as the regular gap does not stretch every bar). With no gap to
 * measure (a single bar), a bar lasts indefinitely.
 */
function barSpacing(bars: NormalizedCandle[]): number {
  if (bars.length < 2) return Number.POSITIVE_INFINITY;
  const gaps: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const gap = bars[i].time - bars[i - 1].time;
    if (gap > 0) gaps.push(gap);
  }
  if (gaps.length === 0) return Number.POSITIVE_INFINITY;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor((gaps.length - 1) / 2)];
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Average length of a calendar month (365.2425 / 12 days). */
const AVERAGE_MONTH_MS = (365.2425 / 12) * DAY_MS;

/** The UTC month start nearest to `time`. */
function nearestMonthStart(time: number): number {
  const d = new Date(time);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return next - time < time - start ? next : start;
}

/** Months since year 0 of a UTC month start. */
function monthIndex(monthStart: number): number {
  const d = new Date(monthStart);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

/**
 * How the bars are stamped, if they are calendar months, quarters or years
 * `months` apart. Every bar must sit at a month start (on it, up to a week
 * after it on the month's first trading day, or less than a day before it
 * at local midnight east of UTC), in consecutive periods. Then:
 *
 * - "sameDay": every bar at the same offset from its month start (the 1st,
 *   a fixed day such as the 5th, or local midnight), with gaps that vary
 *   as months do, or yearly bars, whose gaps are equal in most years.
 * - "localMidnight": every bar within 14 hours of its month start, at
 *   offsets at most an hour apart as daylight saving time shifts local
 *   midnight, with gaps that vary.
 * - "monthStart": the offsets differ otherwise, as first trading days do,
 *   and the gaps vary (three bars or more).
 * - "none": anything else. Bars a fixed number of days apart have equal
 *   gaps, and ones shifted by a holiday drift through the month and leave
 *   the window, except in short runs that happen to match months.
 */
function calendarStamping(
  bars: NormalizedCandle[],
  months: number,
): "none" | "monthStart" | "sameDay" | "localMidnight" {
  const starts = bars.map((b) => nearestMonthStart(b.time));
  let gapsVary = false;
  for (let i = 0; i < bars.length; i++) {
    const offset = bars[i].time - starts[i];
    if (offset <= -DAY_MS || offset > 7 * DAY_MS) return "none";
    if (i === 0) continue;
    if (monthIndex(starts[i]) - monthIndex(starts[i - 1]) !== months) return "none";
    if (i >= 2 && bars[i].time - bars[i - 1].time !== bars[1].time - bars[0].time) gapsVary = true;
  }
  // Stamped at the same offset from each month start (the 1st, a fixed day
  // such as the 5th, or local midnight): the next bar would be at that
  // offset too. Equal gaps alone could also be bars a fixed number of days
  // apart, except for years, which are 365 days apart three times in four.
  const offset0 = bars[0].time - starts[0];
  const sameOffset = bars.every((b, i) => b.time - starts[i] === offset0);
  if (sameOffset && (gapsVary || months >= 12)) return "sameDay";
  if (!gapsVary) return "none";
  // Local midnight whose UTC offset changes with daylight saving time: every
  // offset within a time zone's reach of the month start (14 hours) and at
  // most an hour apart. First trading days at local midnight (the 1st and
  // the 2nd) are a day apart and are not.
  const offsets = bars.map((b, i) => b.time - starts[i]);
  const localMidnight =
    offsets.every((o) => Math.abs(o) <= 14 * HOUR_MS) &&
    Math.max(...offsets) - Math.min(...offsets) <= HOUR_MS;
  return localMidnight ? "localMidnight" : "monthStart";
}

/**
 * Where each bar's interval ends, for bars `spacing` apart (the median
 * gap). A bar's interval is cut where the next bar starts anyway, so the end
 * matters only before a gap and for the last bar.
 *
 * - Up to four weeks apart, each interval is `spacing` long, so a gap
 *   between bars (after-hours under regular-hours bars) is left out.
 * - Four weeks or more apart (months, quarters, years), a bar runs up to
 *   the next one unless the gap is more than 1.25 times the spacing (a
 *   missing month): months differ in length and their bars may be stamped
 *   on the first trading day, so the gaps vary by a few days. When the
 *   bars are calendar periods (`calendarStamping`), the last bar ends where
 *   the next period's bar would be: at its own offset from the next month
 *   start for bars at one offset or at local midnight, otherwise (first
 *   trading days) at the next UTC month start, or earlier at local
 *   midnight east of UTC. So it covers its whole period and no data newer
 *   than the chart. Otherwise it is `spacing` long.
 */
function intervalEnds(bars: NormalizedCandle[], spacing: number): number[] {
  const ends = bars.map((b) => b.time + spacing);
  if (!Number.isFinite(spacing) || spacing < 27 * DAY_MS) return ends;
  for (let i = 0; i < bars.length - 1; i++) {
    if (bars[i + 1].time - bars[i].time <= 1.25 * spacing) ends[i] = bars[i + 1].time;
  }
  const months = Math.max(1, Math.round(spacing / AVERAGE_MONTH_MS));
  const stamping = calendarStamping(bars, months);
  if (stamping !== "none") {
    const last = bars[bars.length - 1].time;
    const start = nearestMonthStart(last);
    const d = new Date(start);
    const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1);
    // At the same offset, or at local midnight, the next bar would be at
    // (about) the last bar's offset too; first trading days end at the month
    // start.
    const offset = last - start;
    ends[bars.length - 1] = end + (stamping === "monthStart" ? Math.min(offset, 0) : offset);
  }
  return ends;
}

/**
 * Each bar's volume delta, from the lower-timeframe candles inside it where
 * there are any and from the bar's own direction otherwise.
 */
function barDeltas(
  bars: NormalizedCandle[],
  lowerTimeframeCandles: Candle[] | NormalizedCandle[] | undefined,
): number[] {
  const deltas = new Array<number>(bars.length).fill(0);
  const covered = new Array<boolean>(bars.length).fill(false);

  if (lowerTimeframeCandles && lowerTimeframeCandles.length > 0) {
    const intrabars = ensureNormalized(lowerTimeframeCandles);
    // Epoch-millisecond input is checked as given: ensureNormalized would
    // sort it, and lower-timeframe candles out of order are refused here.
    const given = isNormalized(lowerTimeframeCandles) ? lowerTimeframeCandles : intrabars;
    for (let j = 1; j < given.length; j++) {
      if (given[j].time < given[j - 1].time) {
        throw new Error(
          `cvd: lowerTimeframeCandles must be in ascending time order (candle ${j} is earlier than candle ${j - 1})`,
        );
      }
      if (given[j].time === given[j - 1].time) {
        throw new Error(
          `cvd: lowerTimeframeCandles must not repeat a time (candles ${j - 1} and ${j} have the same time)`,
        );
      }
    }

    const containing = containingCandleIndices(intrabars, bars);
    const spacing = barSpacing(bars);
    const ends = intervalEnds(bars, spacing);
    let prevClose: number | null = null;
    let lastUp = true;
    for (let j = 0; j < intrabars.length; j++) {
      const { open, close, volume } = intrabars[j];
      // Every intrabar moves the side state, including ones outside the bars,
      // so a flat intrabar is always judged against the one just before it.
      lastUp = isUpVolume(open, close, prevClose, lastUp);
      prevClose = close;
      const barIdx = containing[j];
      // Outside every bar's interval: before the first bar, or past the end
      // of the bar it follows (a gap between bars, or after the last bar).
      if (barIdx < 0 || intrabars[j].time >= ends[barIdx]) continue;
      deltas[barIdx] += lastUp ? volume : -volume;
      covered[barIdx] = true;
    }
  }

  let prevClose: number | null = null;
  let lastUp = true;
  for (let i = 0; i < bars.length; i++) {
    const { open, close, volume } = bars[i];
    lastUp = isUpVolume(open, close, prevClose, lastUp);
    prevClose = close;
    if (!covered[i]) deltas[i] = lastUp ? volume : -volume;
  }

  return deltas;
}

/**
 * Calculate Cumulative Volume Delta (CVD)
 *
 * Accumulates each bar's buying volume minus selling volume. Pass
 * `lowerTimeframeCandles` to build each bar's delta from the lower-timeframe
 * bars inside it; without them, each bar's whole volume counts as buying when
 * it closed above its open and as selling when it closed below.
 *
 * Interpretation:
 * - Rising CVD: Net buying pressure (accumulation)
 * - Falling CVD: Net selling pressure (distribution)
 * - CVD diverging from price signals potential reversal
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - Lower-timeframe candles and anchor options
 * @returns Series of CVD values
 * @throws If `anchor` is not a `CvdAnchor`, `"session"` is given without a
 *   `session`, a `session` is combined with another anchor, or
 *   `lowerTimeframeCandles` is not in ascending time order or repeats a time
 *
 * @example
 * ```ts
 * // Hourly chart, each bar's delta built from its 1-minute bars,
 * // starting again from zero every UTC day
 * const cvdData = cvd(hourlyCandles, {
 *   lowerTimeframeCandles: intradayCandles,
 *   anchor: "day",
 * });
 *
 * // CVD increasing = net buying pressure
 * const i = cvdData.length - 1;
 * if (cvdData[i].value > cvdData[i - 1].value) {
 *   // Buying pressure dominant
 * }
 * ```
 */
export function cvd(
  candles: Candle[] | NormalizedCandle[],
  options: CvdOptions = {},
): Series<number> {
  const { lowerTimeframeCandles, session } = options;
  const anchor = resolveCvdAnchor(options.anchor, session);
  const normalized = ensureNormalized(candles);
  const deltas = barDeltas(normalized, lowerTimeframeCandles);

  const result: Series<number> = [];
  let cumulative = 0;
  let currentPeriod: number | null = null;

  for (let i = 0; i < normalized.length; i++) {
    const period = cvdPeriodKey(normalized[i].time, anchor, session);
    if (period !== null && period !== currentPeriod) {
      cumulative = 0;
      currentPeriod = period;
    }
    cumulative += deltas[i];
    result.push({ time: normalized[i].time, value: cumulative });
  }

  return tagSeries(result, CVD_META);
}

/**
 * Calculate CVD with an optional smoothing EMA and a signal line
 *
 * The series label names the signal line, `CVD + EMA(signalPeriod)` (e.g.
 * `CVD + EMA(9)`), so it is not taken for a plain `cvd()` series.
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - Smoothing and signal period options
 * @returns Series of CVD + signal values
 *
 * @example
 * ```ts
 * const data = cvdWithSignal(candles, { smoothing: 5, signalPeriod: 9 });
 * const last = data[data.length - 1].value;
 *
 * // CVD crossing above signal = bullish
 * if (last.cvd > last.signal!) {
 *   // Bullish momentum
 * }
 * ```
 */
export function cvdWithSignal(
  candles: Candle[] | NormalizedCandle[],
  options: CvdWithSignalOptions = {},
): Series<CvdWithSignalValue> {
  const { smoothing = 1, signalPeriod = 9, ...cvdOptions } = options;
  assertPeriod("CVD smoothing", smoothing);
  assertPeriod("CVD signalPeriod", signalPeriod);

  const cvdData = cvd(candles, cvdOptions);
  if (cvdData.length === 0) return [];

  // Apply smoothing to CVD if requested
  let cvdValues = cvdData.map((d) => d.value);
  if (smoothing > 1) {
    const smoothed = computeEma(cvdValues, smoothing);
    // Replace with smoothed values where available, keep raw otherwise
    cvdValues = cvdValues.map((raw, i) => smoothed[i] ?? raw);
  }

  // Compute signal line (EMA of CVD values)
  const signalValues = computeEma(cvdValues, signalPeriod);

  const result = cvdData.map((d, i) => ({
    time: d.time,
    value: {
      cvd: cvdValues[i],
      signal: signalValues[i],
    },
  }));
  return tagSeries(result, withLabelParams(CVD_SIGNAL_META, [signalPeriod]));
}
