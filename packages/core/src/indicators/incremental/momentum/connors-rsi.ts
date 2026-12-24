/**
 * Incremental Connors RSI (CRSI)
 *
 * CRSI = (RSI(close, rsiPeriod) + RSI(streak, streakPeriod) + PercentRank(ROC(1), rocPeriod)) / 3
 *
 * State category: **Mixed** (two internal recursive RSI snapshots using
 * Wilder smoothing + a windowed ROC buffer + a streak tracker). The
 * recursive RSI components permanently encode past parameters, so
 * resume requires identical `rsiPeriod`, `streakPeriod`, `rocPeriod`,
 * and `source` — enforced by the mixed-category `resolveResume` policy.
 *
 * Migrated to the 0.4.0 State Contract: the previous hand-written
 * resume guard is replaced by `resolveResume`, so the refuse-on-resume
 * behavior is now uniform with the rest of the library (§4.1).
 */

import { assertFiniteCandle } from "../../../core/normalize";
import type { NormalizedCandle, PriceSource } from "../../../types";
import { priceMove } from "../../../utils/rounding-tie";
import { assertPriceSource } from "../../../utils/validate-price-source";
import { CircularBuffer } from "../circular-buffer";
import {
  type IndicatorSnapshot,
  makeSnapshot,
  requirePeriod,
  resolveResume,
} from "../state-contract";
import type { IncrementalIndicator } from "../types";
import { getSourcePrice, makeCandle } from "../utils";
import type { RsiState } from "./rsi";
import { createRsi } from "./rsi";

export type ConnorsRsiValue = {
  crsi: number | null;
  rsi: number | null;
  streakRsi: number | null;
  rocPercentile: number | null;
};

export type ConnorsRsiState = {
  priceRsiState: IndicatorSnapshot<RsiState>;
  streakRsiState: IndicatorSnapshot<RsiState>;
  rocBuffer: ReturnType<CircularBuffer<number>["snapshot"]>;
  prevClose: number | null;
  streak: number;
  count: number;
};

export const CONNORS_RSI_VERSION = 1;

type ConnorsRsiParams = {
  rsiPeriod: number;
  streakPeriod: number;
  rocPeriod: number;
  source: PriceSource;
};

/**
 * Create an incremental Connors RSI indicator
 *
 * @example
 * ```ts
 * const crsi = createConnorsRsi({ rsiPeriod: 3, streakPeriod: 2, rocPeriod: 100 });
 * for (const candle of stream) {
 *   const { value } = crsi.next(candle);
 *   if (value.crsi !== null) console.log(value.crsi);
 * }
 * ```
 */
export function createConnorsRsi(
  options: {
    rsiPeriod?: number;
    streakPeriod?: number;
    rocPeriod?: number;
    source?: PriceSource;
  } = {},
  warmUpOptions?: {
    fromState?: IndicatorSnapshot<ConnorsRsiState>;
    warmUp?: NormalizedCandle[];
  },
): IncrementalIndicator<ConnorsRsiValue, IndicatorSnapshot<ConnorsRsiState>> {
  const { params, state } = resolveResume<ConnorsRsiParams, ConnorsRsiState>({
    indicator: "connorsRsi",
    version: CONNORS_RSI_VERSION,
    category: "mixed",
    options,
    fromState: warmUpOptions?.fromState ?? null,
    defaults: { rsiPeriod: 3, streakPeriod: 2, rocPeriod: 100, source: "close" },
  });

  const rsiPeriod = requirePeriod("connorsRsi", params, "rsiPeriod");
  const streakPeriod = requirePeriod("connorsRsi", params, "streakPeriod");
  const rocPeriod = requirePeriod("connorsRsi", params, "rocPeriod");
  const source = params.source;
  assertPriceSource("Connors RSI source", source);

  let priceRsi: ReturnType<typeof createRsi>;
  let streakRsi: ReturnType<typeof createRsi>;
  let rocBuffer: CircularBuffer<number>;
  let prevClose: number | null;
  let streak: number;
  let count: number;

  if (state !== null) {
    priceRsi = createRsi({ period: rsiPeriod, source }, { fromState: state.priceRsiState });
    streakRsi = createRsi({ period: streakPeriod }, { fromState: state.streakRsiState });
    rocBuffer = CircularBuffer.fromSnapshot(state.rocBuffer);
    prevClose = state.prevClose;
    streak = state.streak;
    count = state.count;
  } else {
    priceRsi = createRsi({ period: rsiPeriod, source });
    streakRsi = createRsi({ period: streakPeriod });
    rocBuffer = new CircularBuffer<number>(rocPeriod);
    prevClose = null;
    streak = 0;
    count = 0;
  }

  const indicator: IncrementalIndicator<ConnorsRsiValue, IndicatorSnapshot<ConnorsRsiState>> = {
    next(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      count++;
      const price = getSourcePrice(candle, source);

      // Component 1: RSI of price
      const priceRsiResult = priceRsi.next(candle);
      const rsiVal = priceRsiResult.value;

      // Component 2: Streak + RSI of streak
      if (prevClose !== null) {
        const move = priceMove(price, prevClose);
        if (move > 0) {
          streak = streak > 0 ? streak + 1 : 1;
        } else if (move < 0) {
          streak = streak < 0 ? streak - 1 : -1;
        } else {
          streak = 0;
        }
      }

      const streakRsiResult = streakRsi.next(makeCandle(candle.time, streak));
      const streakRsiVal = streakRsiResult.value;

      // Component 3: Percent rank of 1-period ROC
      let rocPercentile: number | null = null;
      if (prevClose !== null && prevClose !== 0) {
        const roc1 = (priceMove(price, prevClose) / prevClose) * 100;

        // Calculate percent rank from buffer
        if (rocBuffer.length > 0) {
          let lessOrEqual = 0;
          for (let i = 0; i < rocBuffer.length; i++) {
            if (rocBuffer.get(i) <= roc1) {
              lessOrEqual++;
            }
          }
          rocPercentile = (lessOrEqual / rocBuffer.length) * 100;
        }

        rocBuffer.push(roc1);
      }

      prevClose = price;

      // Combine
      let crsi: number | null = null;
      if (rsiVal !== null && streakRsiVal !== null && rocPercentile !== null) {
        crsi = (rsiVal + streakRsiVal + rocPercentile) / 3;
      }

      return {
        time: candle.time,
        value: { crsi, rsi: rsiVal, streakRsi: streakRsiVal, rocPercentile },
      };
    },

    peek(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      const price = getSourcePrice(candle, source);
      const rsiVal = priceRsi.peek(candle).value;

      // Peek streak
      let peekStreak = streak;
      if (prevClose !== null) {
        const move = priceMove(price, prevClose);
        if (move > 0) {
          peekStreak = streak > 0 ? streak + 1 : 1;
        } else if (move < 0) {
          peekStreak = streak < 0 ? streak - 1 : -1;
        } else {
          peekStreak = 0;
        }
      }
      const streakRsiVal = streakRsi.peek(makeCandle(candle.time, peekStreak)).value;

      let rocPercentile: number | null = null;
      if (prevClose !== null && prevClose !== 0) {
        const roc1 = (priceMove(price, prevClose) / prevClose) * 100;
        if (rocBuffer.length > 0) {
          let lessOrEqual = 0;
          for (let i = 0; i < rocBuffer.length; i++) {
            if (rocBuffer.get(i) <= roc1) lessOrEqual++;
          }
          rocPercentile = (lessOrEqual / rocBuffer.length) * 100;
        }
      }

      let crsi: number | null = null;
      if (rsiVal !== null && streakRsiVal !== null && rocPercentile !== null) {
        crsi = (rsiVal + streakRsiVal + rocPercentile) / 3;
      }

      return {
        time: candle.time,
        value: { crsi, rsi: rsiVal, streakRsi: streakRsiVal, rocPercentile },
      };
    },

    getState(): IndicatorSnapshot<ConnorsRsiState> {
      return makeSnapshot(
        "connorsRsi",
        CONNORS_RSI_VERSION,
        { rsiPeriod, streakPeriod, rocPeriod, source },
        {
          priceRsiState: priceRsi.getState(),
          streakRsiState: streakRsi.getState(),
          rocBuffer: rocBuffer.snapshot(),
          prevClose,
          streak,
          count,
        },
      );
    },

    get count() {
      return count;
    },

    get isWarmedUp() {
      return priceRsi.isWarmedUp && streakRsi.isWarmedUp;
    },
  };

  if (warmUpOptions?.warmUp) {
    for (const candle of warmUpOptions.warmUp) {
      indicator.next(candle);
    }
  }

  return indicator;
}
