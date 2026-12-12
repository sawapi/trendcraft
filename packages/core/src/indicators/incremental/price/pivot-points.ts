/**
 * Incremental Pivot Points
 *
 * Computes classic pivot point levels from the previous period's OHLC.
 * Supports Standard, Fibonacci, Woodie, Camarilla, and DeMark methods.
 *
 * State category: **Windowed** (`prev` is the previous period's raw OHLC,
 * `current` the period in progress). `method` is a **resume-invariant
 * param**: it only selects the level formula applied to the raw OHLC,
 * never touches the stored state — so changing it on resume is
 * mathematically safe. Changing `period` on resume is refused: the saved
 * OHLC belongs to periods of the old length.
 *
 * Migrated to the 0.4.0 State Contract.
 */

import { assertFiniteCandle } from "../../../core/normalize";
import { getPeriodStart } from "../../../core/resample";
import type { NormalizedCandle, Timeframe } from "../../../types";
import { assertOneOf, keywordError, keywords } from "../../../utils/validate-keyword";
import { type IndicatorSnapshot, makeSnapshot, resolveResume } from "../state-contract";
import type { IncrementalIndicator } from "../types";

export type PivotMethod = "standard" | "fibonacci" | "woodie" | "camarilla" | "demark";

/** Every value `PivotMethod` allows. */
export const PIVOT_METHODS = keywords<PivotMethod>()([
  "standard",
  "fibonacci",
  "woodie",
  "camarilla",
  "demark",
]);

/**
 * The period whose high, low and close set the levels.
 *
 * - `"bar"`: every bar is its own period, so each bar's levels come from
 *   the bar before it.
 * - `"day"` / `"week"` / `"month"`: the levels hold for a whole UTC day,
 *   Monday-start UTC week or UTC calendar month, computed from the period
 *   before it.
 * - `"auto"`: picked from the median gap between bars — `"day"` for bars
 *   up to 15 minutes apart, `"week"` for wider intraday bars, `"month"`
 *   for daily and longer bars.
 */
export type PivotPeriod = "auto" | "day" | "week" | "month" | "bar";

/** Every value `PivotPeriod` allows. */
export const PIVOT_PERIODS = keywords<PivotPeriod>()(["auto", "day", "week", "month", "bar"]);

/** A period `"auto"` resolves to, or any period other than `"auto"`. */
export type ResolvedPivotPeriod = Exclude<PivotPeriod, "auto">;

export type PivotPointsValue = {
  pivot: number | null;
  r1: number | null;
  r2: number | null;
  r3: number | null;
  s1: number | null;
  s2: number | null;
  s3: number | null;
};

/** Open, high, low and close of one period. */
export type PivotPeriodOhlc = { open: number; high: number; low: number; close: number };

/**
 * Bare state shape for Pivot Points. The params (`method`, `period`) live
 * in `meta.params` on the wire.
 */
export type PivotPointsState = {
  /** OHLC of the last completed period; the levels are computed from it. */
  prev: PivotPeriodOhlc | null;
  /**
   * The period in progress: its start time, its OHLC so far and the time of
   * its last bar. While `"auto"` has seen only one bar, `start` is that
   * bar's time.
   *
   * Only the period the data begins in has a `lead`: how long after the
   * period's start its first bar came, and the longest gap between its
   * bars so far (`maxGap`). When the next period begins, the first period
   * counts as complete if it started no later, relative to its own start,
   * than the next one did by more than that gap. Every later period is
   * entered at the bar that crosses its boundary and has `lead: null`.
   */
  current:
    | (PivotPeriodOhlc & { start: number; last: number; lead: number | null; maxGap: number })
    | null;
  /** The period in use: `"auto"` resolved, or `null` until it has seen two bars. */
  period: ResolvedPivotPeriod | null;
  count: number;
};

/** Per-indicator schema version. Bumped on any breaking state change. */
export const PIVOT_POINTS_VERSION = 2;

type PivotPointsParams = {
  method: PivotMethod;
  period: PivotPeriod;
};

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const TIMEFRAMES: Record<"day" | "week" | "month", Timeframe> = {
  day: { value: 1, unit: "day" },
  week: { value: 1, unit: "week" },
  month: { value: 1, unit: "month" },
};

/**
 * The period `"auto"` picks for bars `spacingMs` apart: a day up to 15
 * minutes, a week above that and below a day, a month from a day up.
 */
export function pivotPeriodForSpacing(spacingMs: number): ResolvedPivotPeriod {
  if (spacingMs <= FIFTEEN_MINUTES_MS) return "day";
  if (spacingMs < DAY_MS) return "week";
  return "month";
}

/**
 * The period `"auto"` picks for `candles`, from the median gap between
 * them. With fewer than two candles there is no gap and it gives
 * `"month"`.
 */
export function pivotPeriodForCandles(candles: readonly NormalizedCandle[]): ResolvedPivotPeriod {
  if (candles.length < 2) return pivotPeriodForSpacing(Number.POSITIVE_INFINITY);
  const gaps: number[] = [];
  for (let i = 1; i < candles.length; i++) gaps.push(candles[i].time - candles[i - 1].time);
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  const median = gaps.length % 2 === 1 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  return pivotPeriodForSpacing(median);
}

/** Start of the period `time` falls in (UTC boundaries). */
function periodStart(time: number, period: ResolvedPivotPeriod): number {
  return period === "bar" ? time : getPeriodStart(time, TIMEFRAMES[period]);
}

function nullLevels(): PivotPointsValue {
  return { pivot: null, r1: null, r2: null, r3: null, s1: null, s2: null, s3: null };
}

/**
 * Pivot levels from the previous period's OHLC. Woodie also takes the
 * open of the period the levels apply to.
 */
function computePivotLevels(
  method: PivotMethod,
  prev: PivotPeriodOhlc,
  currentOpen: number,
): PivotPointsValue {
  const { high, low, close, open } = prev;
  const range = high - low;

  switch (method) {
    case "standard": {
      const pivot = (high + low + close) / 3;
      return {
        pivot,
        r1: 2 * pivot - low,
        r2: pivot + range,
        r3: high + 2 * (pivot - low),
        s1: 2 * pivot - high,
        s2: pivot - range,
        s3: low - 2 * (high - pivot),
      };
    }
    case "fibonacci": {
      const pivot = (high + low + close) / 3;
      return {
        pivot,
        r1: pivot + 0.382 * range,
        r2: pivot + 0.618 * range,
        r3: pivot + 1.0 * range,
        s1: pivot - 0.382 * range,
        s2: pivot - 0.618 * range,
        s3: pivot - 1.0 * range,
      };
    }
    case "woodie": {
      // Woodie weights the open of the period the levels are for.
      const pivot = (high + low + 2 * currentOpen) / 4;
      return {
        pivot,
        r1: 2 * pivot - low,
        r2: pivot + range,
        r3: high + 2 * (pivot - low),
        s1: 2 * pivot - high,
        s2: pivot - range,
        s3: low - 2 * (high - pivot),
      };
    }
    case "camarilla": {
      return {
        pivot: (high + low + close) / 3,
        r1: close + range * (1.1 / 12),
        r2: close + range * (1.1 / 6),
        r3: close + range * (1.1 / 4),
        s1: close - range * (1.1 / 12),
        s2: close - range * (1.1 / 6),
        s3: close - range * (1.1 / 4),
      };
    }
    case "demark": {
      // The previous period's own direction: a down period weights its
      // low, an up period its high.
      let x: number;
      if (close < open) {
        x = high + 2 * low + close;
      } else if (close > open) {
        x = 2 * high + low + close;
      } else {
        x = high + low + 2 * close;
      }
      return {
        pivot: x / 4,
        r1: x / 2 - low,
        r2: null, // DeMark defines only R1 / S1
        r3: null,
        s1: x / 2 - high,
        s2: null,
        s3: null,
      };
    }
    default:
      // An unknown method used to return all-null levels silently.
      throw keywordError("pivotPoints method", method, PIVOT_METHODS);
  }
}

type Tracker = Omit<PivotPointsState, "count">;

/**
 * Whether the period the data begins in can be used for levels, judged at
 * the first bar of the next period.
 *
 * A first bar that is not at the period's UTC start is usual: a daily
 * series starts after a holiday, an intraday one at the session open. So
 * the period counts as complete when it began no later into its period
 * than the next period does into its own, give or take the longest gap
 * between its bars, which is how long the data itself shows the market
 * can be closed. Data that begins a week into a month, or mid-session,
 * starts later than that and is not used.
 */
function firstPeriodComplete(
  first: { lead: number; maxGap: number },
  nextStart: number,
  nextFirstBar: number,
): boolean {
  const nextLead = nextFirstBar - nextStart;
  return first.lead - nextLead <= first.maxGap;
}

/** The tracker after `candle`; `tracker` itself is left as it is. */
function advance(tracker: Tracker, candle: NormalizedCandle): Tracker {
  let { prev, current, period } = tracker;
  if (period === null && current !== null) {
    // "auto" fed bar by bar with no history to judge from: the gap to the
    // first bar decides on the second bar.
    period = pivotPeriodForSpacing(candle.time - current.start);
    const start = periodStart(current.start, period);
    current = { ...current, start, lead: current.start - start };
  }
  const start = period === null ? candle.time : periodStart(candle.time, period);
  if (current === null || period === "bar" || start !== current.start) {
    if (current !== null) {
      const complete =
        current.lead === null ||
        firstPeriodComplete({ lead: current.lead, maxGap: current.maxGap }, start, candle.time);
      if (complete) {
        prev = { open: current.open, high: current.high, low: current.low, close: current.close };
      }
    }
    current = {
      start,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      last: candle.time,
      // Only the period the data begins in gets a lead: every later one is
      // entered at the bar that crosses its boundary.
      lead: current === null ? candle.time - start : null,
      maxGap: 0,
    };
  } else {
    current = {
      start: current.start,
      lead: current.lead,
      maxGap: current.lead === null ? 0 : Math.max(current.maxGap, candle.time - current.last),
      last: candle.time,
      open: current.open,
      high: Math.max(current.high, candle.high),
      low: Math.min(current.low, candle.low),
      close: candle.close,
    };
  }
  return { prev, current, period };
}

function levelsOf(method: PivotMethod, tracker: Tracker): PivotPointsValue {
  if (tracker.prev === null || tracker.current === null) return nullLevels();
  return computePivotLevels(method, tracker.prev, tracker.current.open);
}

/**
 * Create an incremental Pivot Points indicator
 *
 * Each bar gets the levels computed from the previous period's high, low
 * and close (and open, for Woodie and DeMark). With the default
 * `period: "bar"` that period is the previous bar; with `"day"`, `"week"`
 * or `"month"` the levels stay the same for a whole UTC period. The first
 * period has no levels. The period the data begins in is used for the
 * second period's levels unless the data begins clearly inside it: later
 * into its period than the next period's first bar, by more than the
 * longest gap between its bars (data from the 15th of a month, or from
 * mid-session). A holiday or a session open after 00:00 UTC does not
 * count against it, and neither does data that starts up to about one bar
 * gap late (a weekend for daily bars), which the rule cannot tell from a
 * holiday.
 *
 * `"auto"` is settled before any bar is fed, from the median gap of
 * `warmUpOptions.periodFrom` (or of `warmUp`), the same way `pivotPoints()`
 * settles it, and the snapshot keeps the period it picked. Pass the
 * candles you are about to feed bar by bar as `periodFrom`. Without either,
 * it falls back to the gap between the first two bars, which a session
 * break can widen.
 *
 * @example
 * ```ts
 * const pivots = createPivotPoints({ method: 'fibonacci', period: 'day' });
 * for (const candle of stream) {
 *   const { value } = pivots.next(candle);
 *   if (value.pivot !== null) {
 *     console.log(`PP: ${value.pivot}, R1: ${value.r1}, S1: ${value.s1}`);
 *   }
 * }
 * ```
 */
export function createPivotPoints(
  options: { method?: PivotMethod; period?: PivotPeriod } = {},
  warmUpOptions?: {
    fromState?: IndicatorSnapshot<PivotPointsState>;
    warmUp?: NormalizedCandle[];
    /**
     * Candles to settle `period: "auto"` from, by their median gap; they
     * are not fed. Ignored when resuming from a snapshot or when the
     * period is set.
     */
    periodFrom?: readonly NormalizedCandle[];
  },
): IncrementalIndicator<PivotPointsValue, IndicatorSnapshot<PivotPointsState>> {
  const { params, state, reconfigured } = resolveResume<PivotPointsParams, PivotPointsState>({
    indicator: "pivotPoints",
    version: PIVOT_POINTS_VERSION,
    category: "windowed",
    options,
    fromState: warmUpOptions?.fromState ?? null,
    defaults: { method: "standard", period: "bar" },
    resumeInvariantParams: ["method"],
  });

  const method: PivotMethod = params.method;
  const period: PivotPeriod = params.period;
  assertOneOf("pivotPoints method", method, PIVOT_METHODS);
  assertOneOf("pivotPoints period", period, PIVOT_PERIODS);
  if (reconfigured) {
    // `method` is resume-invariant, so only `period` gets here.
    throw new Error(
      "pivotPoints: incompatible snapshot, re-warm required (period changed — the saved OHLC belongs to periods of the old length)",
    );
  }

  let tracker: Tracker;
  let count: number;

  if (state !== null) {
    tracker = {
      prev: state.prev ? { ...state.prev } : null,
      current: state.current ? { ...state.current } : null,
      period: state.period,
    };
    count = state.count;
  } else {
    const sample = warmUpOptions?.periodFrom ?? warmUpOptions?.warmUp;
    let resolved: ResolvedPivotPeriod | null;
    if (period !== "auto") resolved = period;
    else resolved = sample && sample.length >= 2 ? pivotPeriodForCandles(sample) : null;
    tracker = { prev: null, current: null, period: resolved };
    count = 0;
  }

  const indicator: IncrementalIndicator<PivotPointsValue, IndicatorSnapshot<PivotPointsState>> = {
    next(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      count++;
      tracker = advance(tracker, candle);
      return { time: candle.time, value: levelsOf(method, tracker) };
    },

    peek(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      return { time: candle.time, value: levelsOf(method, advance(tracker, candle)) };
    },

    getState(): IndicatorSnapshot<PivotPointsState> {
      return makeSnapshot(
        "pivotPoints",
        PIVOT_POINTS_VERSION,
        { method, period },
        {
          prev: tracker.prev ? { ...tracker.prev } : null,
          current: tracker.current ? { ...tracker.current } : null,
          period: tracker.period,
          count,
        },
      );
    },

    get count() {
      return count;
    },

    get isWarmedUp() {
      return tracker.prev !== null;
    },
  };

  // Warm up with historical data
  if (warmUpOptions?.warmUp) {
    for (const candle of warmUpOptions.warmUp) {
      indicator.next(candle);
    }
  }

  return indicator;
}
