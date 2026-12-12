/**
 * Incremental Linear Regression
 *
 * Rolling least-squares fit over the last `period` prices with x = 0..period-1
 * indexed within the window, with a band `stdDev` residual standard
 * deviations either side of the line. Each bar's fit is recomputed from the
 * window itself (O(period)) by the same function as the batch
 * `linearRegression()`, so the two agree by construction.
 *
 * Running sums (sumY, sumY², sumXY) would make this O(1) per bar, but the
 * uncentred r² term `period·sumY² − sumY²` cancels catastrophically once
 * prices are large relative to their spread: r² collapsed to 0 on 204 of 287
 * bars at price ~1e8, breaking parity with the batch indicator, and the drift
 * persisted into snapshots.
 *
 * State category: **Windowed** (a raw price buffer). Warmup is gated on
 * `buffer.isFull`, not a monotonic `count`, so resume with a different
 * `period` carries the buffer forward correctly; `source` change is refused.
 * `stdDev` only scales the band, so it can change on resume.
 *
 * Migrated to the 0.4.0 State Contract.
 */

import { assertFiniteCandle } from "../../../core/normalize";
import type { NormalizedCandle, PriceSource } from "../../../types";
import { assertPositive } from "../../../utils/validate-number";
import { assertPriceSource } from "../../../utils/validate-price-source";
import {
  type LinearRegressionValue as BatchLinearRegressionValue,
  fitRegressionWindow,
} from "../../trend/linear-regression";
import { CircularBuffer } from "../circular-buffer";
import {
  type IndicatorSnapshot,
  makeSnapshot,
  requirePeriod,
  resolveResume,
} from "../state-contract";
import type { IncrementalIndicator } from "../types";
import { getSourcePrice } from "../utils";

/** Same fields as the batch `linearRegression()` value */
export type LinearRegressionValue = BatchLinearRegressionValue;

/**
 * Bare state shape for Linear Regression. Params (`period`, `stdDev`,
 * `source`) live in `meta.params` on the wire.
 */
export type LinearRegressionState = {
  buffer: ReturnType<CircularBuffer<number>["snapshot"]>;
  count: number;
};

/**
 * Per-indicator schema version. Bumped on any breaking state change.
 *
 * v2 dropped the running `sumY`/`sumY2`/`sumXY`: the r² term derived from
 * them was numerically unsound and their drift survived snapshot/restore.
 */
export const LINEAR_REGRESSION_VERSION = 2;

type LinearRegressionParams = {
  period: number;
  stdDev: number;
  source: PriceSource;
};

/**
 * Create an incremental Linear Regression indicator.
 *
 * @example
 * ```ts
 * const lr = createLinearRegression({ period: 14, stdDev: 2 });
 * for (const candle of stream) {
 *   const { value } = lr.next(candle);
 *   if (value && value.rSquared > 0.8) console.log("strong trend, slope=", value.slope);
 *   if (value && candle.close > value.upper) console.log("above the band");
 * }
 * ```
 */
export function createLinearRegression(
  options: { period?: number; stdDev?: number; source?: PriceSource } = {},
  warmUpOptions?: {
    fromState?: IndicatorSnapshot<LinearRegressionState>;
    warmUp?: NormalizedCandle[];
  },
): IncrementalIndicator<LinearRegressionValue | null, IndicatorSnapshot<LinearRegressionState>> {
  const { params, state, reconfigured } = resolveResume<
    LinearRegressionParams,
    LinearRegressionState
  >({
    indicator: "linearRegression",
    version: LINEAR_REGRESSION_VERSION,
    category: "windowed",
    options,
    fromState: warmUpOptions?.fromState ?? null,
    defaults: { period: 14, stdDev: 2, source: "close" },
    resumeInvariantParams: ["stdDev"],
  });

  const period = requirePeriod("linearRegression", params, "period", 2);
  const stdDev = params.stdDev;
  assertPositive("Linear Regression standard deviation multiplier", stdDev);
  const source = params.source;
  assertPriceSource("Linear Regression source", source);

  let buffer: CircularBuffer<number>;
  let count: number;

  if (state !== null) {
    if (reconfigured) {
      // Period changed — carry the raw prices forward into the new window.
      const old = CircularBuffer.fromSnapshot(state.buffer);
      buffer = new CircularBuffer<number>(period);
      const carry = Math.min(old.length, period);
      for (let i = old.length - carry; i < old.length; i++) {
        buffer.push(old.get(i));
      }
    } else {
      buffer = CircularBuffer.fromSnapshot(state.buffer);
    }
    count = state.count;
  } else {
    buffer = new CircularBuffer<number>(period);
    count = 0;
  }

  /**
   * Least-squares fit over a full window, by the batch indicator's own
   * function. r² is clamped to [0, 1] against rounding.
   */
  function fitWindow(window: readonly number[]): LinearRegressionValue {
    const fit = fitRegressionWindow(window, stdDev);
    return { ...fit, rSquared: Math.min(1, Math.max(0, fit.rSquared)) };
  }

  function compute(): LinearRegressionValue | null {
    if (!buffer.isFull) return null;
    return fitWindow(buffer.toArray());
  }

  const indicator: IncrementalIndicator<
    LinearRegressionValue | null,
    IndicatorSnapshot<LinearRegressionState>
  > = {
    next(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      buffer.push(getSourcePrice(candle, source));
      count++;
      return { time: candle.time, value: compute() };
    },

    peek(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      const y = getSourcePrice(candle, source);
      if (!buffer.isFull && buffer.length + 1 < period) {
        return { time: candle.time, value: null };
      }

      // The window the buffer would hold after pushing `y`.
      const window = buffer.toArray().slice(buffer.isFull ? 1 : 0);
      window.push(y);

      return { time: candle.time, value: fitWindow(window) };
    },

    getState(): IndicatorSnapshot<LinearRegressionState> {
      return makeSnapshot(
        "linearRegression",
        LINEAR_REGRESSION_VERSION,
        { period, stdDev, source },
        { buffer: buffer.snapshot(), count },
      );
    },

    get count() {
      return count;
    },

    get isWarmedUp() {
      return buffer.isFull;
    },
  };

  if (warmUpOptions?.warmUp) {
    for (const candle of warmUpOptions.warmUp) {
      indicator.next(candle);
    }
  }

  return indicator;
}
