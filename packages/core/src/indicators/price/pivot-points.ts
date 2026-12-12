/**
 * Pivot Points indicator
 *
 * Pivot Points are used to determine potential support and resistance levels.
 * They are calculated based on the high, low, and close of the previous period.
 */

import { ensureNormalized } from "../../core/normalize";
import { tagSeries, withLabelParams } from "../../core/tag-series";
import type { Candle, NormalizedCandle, Series } from "../../types";
import { assertOneOf } from "../../utils/validate-keyword";
import {
  createPivotPoints,
  PIVOT_METHODS,
  PIVOT_PERIODS,
  type PivotPeriod,
  pivotPeriodForCandles,
  type ResolvedPivotPeriod,
} from "../incremental/price/pivot-points";

export type { PivotPeriod } from "../incremental/price/pivot-points";

/**
 * Pivot Points options
 */
export type PivotPointsOptions = {
  /** Calculation method (default: 'standard') */
  method?: "standard" | "fibonacci" | "woodie" | "camarilla" | "demark";
  /**
   * The period whose high, low and close set the levels (default: 'bar').
   *
   * - `'bar'`: each bar's levels come from the bar before it.
   * - `'day'` / `'week'` / `'month'`: each bar gets the levels of the
   *   previous completed UTC day, Monday-start UTC week or UTC calendar
   *   month, so they stay the same for the whole period. The first period
   *   has no levels. It still sets the second period's levels unless the
   *   data begins clearly inside it: later into its period than the next
   *   period's first bar, by more than the longest gap between its bars
   *   (data from the 15th with `'month'`, or from mid-session with
   *   `'day'`). A holiday at the start, or a session that opens after
   *   00:00 UTC, does not count against it. The rule cannot tell a few
   *   missing bars from a holiday: data that starts up to about one bar
   *   gap late (a weekend for daily bars) counts as a full period. If the
   *   data may start partway into a period, drop the bars before the
   *   first full one.
   * - `'auto'`: `'day'` for bars up to 15 minutes apart, `'week'` for
   *   wider intraday bars, `'month'` for daily and longer bars, judged
   *   from the median gap between bars.
   */
  period?: PivotPeriod;
};

/**
 * Pivot Points value
 */
export type PivotPointsValue = {
  /** Pivot Point (central level) */
  pivot: number | null;
  /** Resistance level 1 */
  r1: number | null;
  /** Resistance level 2 */
  r2: number | null;
  /** Resistance level 3 */
  r3: number | null;
  /** Support level 1 */
  s1: number | null;
  /** Support level 2 */
  s2: number | null;
  /** Support level 3 */
  s3: number | null;
};

/** How each period reads in the series label. */
const PERIOD_LABELS: Record<Exclude<ResolvedPivotPeriod, "bar">, string> = {
  day: "daily",
  week: "weekly",
  month: "monthly",
};

/**
 * Calculate Pivot Points
 *
 * Standard method:
 * - Pivot = (High + Low + Close) / 3
 * - R1 = 2 × Pivot - Low
 * - R2 = Pivot + (High - Low)
 * - R3 = High + 2 × (Pivot - Low)
 * - S1 = 2 × Pivot - High
 * - S2 = Pivot - (High - Low)
 * - S3 = Low - 2 × (High - Pivot)
 *
 * High, Low and Close are those of the previous period. Woodie replaces the
 * close with the open of the current period: Pivot = (High + Low + 2 × Open) / 4.
 * DeMark weights the previous period's high or low by whether that period
 * closed above or below its own open, and gives only R1 and S1.
 *
 * Period boundaries are in UTC, as in `resample()`: a day starts at 00:00
 * UTC, a week on Monday 00:00 UTC, a month on the 1st at 00:00 UTC. Bars
 * stamped at local midnight east of UTC (00:00 JST is 15:00 UTC the day
 * before) fall in the previous UTC day, so the boundaries shift by a bar.
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - Pivot Points options
 * @returns Series of Pivot Points values
 *
 * @example
 * ```ts
 * const pivots = pivotPoints(candles);
 * const fibPivots = pivotPoints(candles, { method: 'fibonacci' });
 * // Daily levels on intraday bars, flat for each UTC day
 * const daily = pivotPoints(intradayCandles, { period: 'day' });
 *
 * // Use pivot levels for trading decisions
 * const { pivot, r1, s1 } = pivots[i].value;
 * ```
 */
export function pivotPoints(
  candles: Candle[] | NormalizedCandle[],
  options: PivotPointsOptions = {},
): Series<PivotPointsValue> {
  const { method = "standard", period = "bar" } = options;
  assertOneOf("pivotPoints method", method, PIVOT_METHODS);
  assertOneOf("pivotPoints period", period, PIVOT_PERIODS);

  // Normalize if needed
  const normalized = ensureNormalized(candles);

  if (normalized.length === 0) {
    return [];
  }

  const resolved = period === "auto" ? pivotPeriodForCandles(normalized) : period;
  const indicator = createPivotPoints({ method, period: resolved });
  const result: Series<PivotPointsValue> = normalized.map((candle) => indicator.next(candle));

  return tagSeries(
    result,
    withLabelParams({ kind: "pivotPoints", overlay: true, label: "Pivot" }, [
      method === "standard" ? undefined : method,
      resolved === "bar" ? undefined : PERIOD_LABELS[resolved],
    ]),
  );
}
