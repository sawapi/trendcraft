/**
 * Incremental CVD (Cumulative Volume Delta)
 *
 * State category: **Recursive** (`cumDelta` is a cumulative
 * buy/sell volume accumulator; no raw-price window). The total encodes which
 * anchor period it belongs to, so resuming under a different `anchor` or
 * `session` throws rather than carrying a total whose meaning has changed.
 *
 * Each bar's whole volume counts as buying when it closed above its open and
 * as selling when it closed below; a bar whose close equals its open is
 * compared with the previous close, then takes the previous bar's side (see
 * `isUpVolume`). CVD is the running total of those signed volumes, started
 * again from zero at each `anchor` period.
 *
 * To build each bar's delta from lower-timeframe bars, as the batch `cvd()`
 * does with `lowerTimeframeCandles`, feed the lower-timeframe bars to this
 * indicator instead of the chart bars. The value after the last
 * lower-timeframe bar of a chart bar equals the batch value for that chart bar
 * whenever every chart bar is covered by lower-timeframe bars, none lies
 * outside the chart bars' intervals (the batch form ignores those), and each
 * anchor period starts on a chart bar boundary.
 */

import { assertFiniteCandle } from "../../../core/normalize";
import type { NormalizedCandle } from "../../../types";
import type { SessionDefinition } from "../../session/session-definition";
import {
  type CvdAnchor,
  cvdPeriodKey,
  isUpVolume,
  resolveCvdAnchor,
} from "../../volume/volume-delta";
import { type IndicatorSnapshot, makeSnapshot, resolveResume } from "../state-contract";
import type { IncrementalIndicator } from "../types";

/**
 * Bare state shape for CVD. `anchor` and `session` live in `meta.params` on
 * the wire — they are not part of the bare state.
 */
export type CvdState = {
  cumDelta: number;
  count: number;
  /** Close of the last bar, or `null` before the first bar. */
  prevClose: number | null;
  /** Whether the last bar's volume counted as buying (`true` before the first bar). */
  lastUp: boolean;
  /** Anchor period the running total belongs to, or `null` before the first one. */
  currentPeriod: number | null;
};

/**
 * Options for the incremental CVD.
 */
export type CvdOptions = {
  /**
   * When the running total starts again from zero (default: `"session"` when
   * `session` is given, otherwise `"none"`). Calendar anchors use UTC.
   */
  anchor?: CvdAnchor;
  /**
   * Trading session for the `"session"` anchor. Bars outside the session
   * window keep adding to the current total.
   */
  session?: SessionDefinition;
};

/**
 * Per-indicator schema version. Bumped on any breaking state change.
 *
 * v2 signs each bar's whole volume by the bar's direction instead of
 * splitting it by where the close sits in the range, and adds the tie-rule
 * and anchor fields. A v1 total was built by the old rule, so v1 snapshots
 * need a re-warm.
 */
export const CVD_VERSION = 2;

type CvdParams = {
  anchor?: CvdAnchor;
  session?: SessionDefinition;
};

/**
 * Create an incremental CVD indicator
 *
 * @param options - Anchor options
 * @param warmUpOptions - Resume from a snapshot, or warm up on past candles
 * @throws If `anchor` is not a `CvdAnchor`, `"session"` is given without a
 *   `session`, or a `session` is combined with another anchor
 *
 * @example
 * ```ts
 * const cvd = createCvd({ anchor: "day" });
 * for (const candle of stream) {
 *   const { value } = cvd.next(candle);
 *   console.log(value);
 * }
 * ```
 */
export function createCvd(
  options: CvdOptions = {},
  warmUpOptions?: {
    fromState?: IndicatorSnapshot<CvdState>;
    warmUp?: NormalizedCandle[];
  },
): IncrementalIndicator<number, IndicatorSnapshot<CvdState>> {
  const { params, state } = resolveResume<CvdParams, CvdState>({
    indicator: "cvd",
    version: CVD_VERSION,
    category: "recursive",
    options,
    fromState: warmUpOptions?.fromState ?? null,
    defaults: {},
  });

  const session = params.session;
  const anchor = resolveCvdAnchor(params.anchor, session);

  let cumDelta: number;
  let count: number;
  let prevClose: number | null;
  let lastUp: boolean;
  let currentPeriod: number | null;

  if (state !== null) {
    cumDelta = state.cumDelta;
    count = state.count;
    prevClose = state.prevClose;
    lastUp = state.lastUp;
    currentPeriod = state.currentPeriod;
  } else {
    cumDelta = 0;
    count = 0;
    prevClose = null;
    lastUp = true;
    currentPeriod = null;
  }

  function processCandle(candle: NormalizedCandle, advance: boolean): number {
    const up = isUpVolume(candle.open, candle.close, prevClose, lastUp);
    const period = cvdPeriodKey(candle.time, anchor, session);
    const startsPeriod = period !== null && period !== currentPeriod;
    const total = (startsPeriod ? 0 : cumDelta) + (up ? candle.volume : -candle.volume);

    if (advance) {
      cumDelta = total;
      prevClose = candle.close;
      lastUp = up;
      if (startsPeriod) currentPeriod = period;
    }
    return total;
  }

  const indicator: IncrementalIndicator<number, IndicatorSnapshot<CvdState>> = {
    next(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      count++;
      return { time: candle.time, value: processCandle(candle, true) };
    },

    peek(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      return { time: candle.time, value: processCandle(candle, false) };
    },

    getState(): IndicatorSnapshot<CvdState> {
      // The effective anchor is recorded even when it came from the default,
      // so a resume that spells the default out is not taken for a change.
      const metaParams: CvdParams = session ? { anchor, session } : { anchor };
      return makeSnapshot("cvd", CVD_VERSION, metaParams, {
        cumDelta,
        count,
        prevClose,
        lastUp,
        currentPeriod,
      });
    },

    get count() {
      return count;
    },

    get isWarmedUp() {
      return count >= 1;
    },
  };

  if (warmUpOptions?.warmUp) {
    for (const candle of warmUpOptions.warmUp) {
      indicator.next(candle);
    }
  }

  return indicator;
}
