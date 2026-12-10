/**
 * Incremental Ichimoku Kinko Hyo (一目均衡表)
 *
 * Components:
 * - Tenkan-sen: (Highest High + Lowest Low) / 2 over tenkanPeriod
 * - Kijun-sen: (Highest High + Lowest Low) / 2 over kijunPeriod
 * - Senkou Span A: (Tenkan + Kijun) / 2, displaced forward by `displacement`
 * - Senkou Span B: Mid-price over senkouBPeriod, displaced forward by `displacement`
 * - Chikou Span: Close displaced backward (requires future data, always null in incremental mode)
 *
 * Note: senkouA/B at bar i use values from `displacement` bars ago.
 * Chikou requires future data and cannot be computed incrementally.
 * `future()` returns the spans the bars seen so far fix for the next
 * `displacement` bars, as the batch `ichimoku(candles).future` does;
 * `future(candle)` does the same with a bar still forming.
 *
 * State category: **Mixed** — although every field is a buffer, the
 * `delayBuffer` holds period-dependent *derived* values (tenkan / kijun
 * mid-prices), so a windowed carry-forward across a period change is
 * not mathematically well-defined. Resume with any param change is
 * refused.
 *
 * Migrated to the 0.4.0 State Contract.
 */

import { assertFiniteCandle } from "../../../core/normalize";
import type { NormalizedCandle } from "../../../types";
import type { IchimokuFutureValue } from "../../trend/ichimoku";
import { CircularBuffer } from "../circular-buffer";
import {
  type IndicatorSnapshot,
  makeSnapshot,
  requirePeriod,
  resolveResume,
} from "../state-contract";
import type { IncrementalIndicator } from "../types";

/**
 * Ichimoku output value
 */
export type IchimokuValue = {
  tenkan: number | null;
  kijun: number | null;
  senkouA: number | null;
  senkouB: number | null;
  chikou: number | null;
};

/**
 * Mid-price pair for delay buffer
 */
type MidPricePair = { tenkan: number | null; kijun: number | null; senkouBBase: number | null };

/**
 * Bare state shape for Ichimoku. Params (`tenkanPeriod`, `kijunPeriod`,
 * `senkouBPeriod`, `displacement`) live in `meta.params` on the wire.
 */
export type IchimokuState = {
  tenkanHighBuf: ReturnType<CircularBuffer<number>["snapshot"]>;
  tenkanLowBuf: ReturnType<CircularBuffer<number>["snapshot"]>;
  kijunHighBuf: ReturnType<CircularBuffer<number>["snapshot"]>;
  kijunLowBuf: ReturnType<CircularBuffer<number>["snapshot"]>;
  senkouBHighBuf: ReturnType<CircularBuffer<number>["snapshot"]>;
  senkouBLowBuf: ReturnType<CircularBuffer<number>["snapshot"]>;
  delayBuffer: MidPricePair[];
  count: number;
};

/**
 * Incremental Ichimoku: an {@link IncrementalIndicator} that also gives the
 * cloud ahead of the last candle.
 */
export type IncrementalIchimoku = IncrementalIndicator<
  IchimokuValue,
  IndicatorSnapshot<IchimokuState>
> & {
  /**
   * The Senkou spans of the `displacement` bars after the last candle
   * passed to `next()`: entry `k` is `k + 1` bars ahead. Empty before the
   * first candle. Matches the batch `ichimoku(candles).future`.
   *
   * With `candle`, the spans ahead of that candle as if it came next (a
   * bar still forming), without changing the state, as `peek()` does:
   * matches `ichimoku([...candles, candle]).future`.
   */
  future(candle?: NormalizedCandle): IchimokuFutureValue[];
};

/** Per-indicator schema version. Bumped on any breaking state change. */
export const ICHIMOKU_VERSION = 1;

type IchimokuParams = {
  tenkanPeriod: number;
  kijunPeriod: number;
  senkouBPeriod: number;
  displacement: number;
};

function bufferMinMax(buf: CircularBuffer<number>): { min: number; max: number } {
  let min = buf.get(0);
  let max = buf.get(0);
  for (let i = 1; i < buf.length; i++) {
    const v = buf.get(i);
    if (v > max) max = v;
    if (v < min) min = v;
  }
  return { min, max };
}

/**
 * Create an incremental Ichimoku indicator
 *
 * @example
 * ```ts
 * const ichi = createIchimoku({ tenkanPeriod: 9, kijunPeriod: 26 });
 * for (const candle of stream) {
 *   const { value } = ichi.next(candle);
 *   if (ichi.isWarmedUp) console.log(value.tenkan, value.kijun, value.senkouA);
 * }
 * const ahead = ichi.future(); // the cloud for the next 26 bars
 * ```
 */
export function createIchimoku(
  options: {
    tenkanPeriod?: number;
    kijunPeriod?: number;
    senkouBPeriod?: number;
    displacement?: number;
  } = {},
  warmUpOptions?: {
    fromState?: IndicatorSnapshot<IchimokuState>;
    warmUp?: NormalizedCandle[];
  },
): IncrementalIchimoku {
  const { params, state } = resolveResume<IchimokuParams, IchimokuState>({
    indicator: "ichimoku",
    version: ICHIMOKU_VERSION,
    category: "mixed",
    options,
    fromState: warmUpOptions?.fromState ?? null,
    defaults: { tenkanPeriod: 9, kijunPeriod: 26, senkouBPeriod: 52, displacement: 26 },
  });

  const tenkanPeriod = requirePeriod("ichimoku", params, "tenkanPeriod");
  const kijunPeriod = requirePeriod("ichimoku", params, "kijunPeriod");
  const senkouBPeriod = requirePeriod("ichimoku", params, "senkouBPeriod");
  const displacement = requirePeriod("ichimoku", params, "displacement");

  let tenkanHighBuf: CircularBuffer<number>;
  let tenkanLowBuf: CircularBuffer<number>;
  let kijunHighBuf: CircularBuffer<number>;
  let kijunLowBuf: CircularBuffer<number>;
  let senkouBHighBuf: CircularBuffer<number>;
  let senkouBLowBuf: CircularBuffer<number>;
  let delayBuffer: MidPricePair[];
  let count: number;

  if (state !== null) {
    tenkanHighBuf = CircularBuffer.fromSnapshot(state.tenkanHighBuf);
    tenkanLowBuf = CircularBuffer.fromSnapshot(state.tenkanLowBuf);
    kijunHighBuf = CircularBuffer.fromSnapshot(state.kijunHighBuf);
    kijunLowBuf = CircularBuffer.fromSnapshot(state.kijunLowBuf);
    senkouBHighBuf = CircularBuffer.fromSnapshot(state.senkouBHighBuf);
    senkouBLowBuf = CircularBuffer.fromSnapshot(state.senkouBLowBuf);
    delayBuffer = [...state.delayBuffer];
    count = state.count;
  } else {
    tenkanHighBuf = new CircularBuffer<number>(tenkanPeriod);
    tenkanLowBuf = new CircularBuffer<number>(tenkanPeriod);
    kijunHighBuf = new CircularBuffer<number>(kijunPeriod);
    kijunLowBuf = new CircularBuffer<number>(kijunPeriod);
    senkouBHighBuf = new CircularBuffer<number>(senkouBPeriod);
    senkouBLowBuf = new CircularBuffer<number>(senkouBPeriod);
    delayBuffer = [];
    count = 0;
  }

  function computeMidPrice(
    highBuf: CircularBuffer<number>,
    lowBuf: CircularBuffer<number>,
    period: number,
  ): number | null {
    if (highBuf.length < period) return null;
    const { max } = bufferMinMax(highBuf);
    const { min } = bufferMinMax(lowBuf);
    return (max + min) / 2;
  }

  function processCandle(candle: NormalizedCandle): IchimokuValue {
    tenkanHighBuf.push(candle.high);
    tenkanLowBuf.push(candle.low);
    kijunHighBuf.push(candle.high);
    kijunLowBuf.push(candle.low);
    senkouBHighBuf.push(candle.high);
    senkouBLowBuf.push(candle.low);
    count++;

    const tenkan = computeMidPrice(tenkanHighBuf, tenkanLowBuf, tenkanPeriod);
    const kijun = computeMidPrice(kijunHighBuf, kijunLowBuf, kijunPeriod);
    const senkouBBase = computeMidPrice(senkouBHighBuf, senkouBLowBuf, senkouBPeriod);

    // Store current values for delayed emission
    delayBuffer.push({ tenkan, kijun, senkouBBase });

    // Senkou values come from `displacement` bars ago
    const { senkouA, senkouB } = spansAt(delayBuffer.length - 1 - displacement);

    // Chikou requires future data - not available in incremental mode
    return { tenkan, kijun, senkouA, senkouB, chikou: null };
  }

  /** Senkou spans computed at delay-buffer entry `src` (null before the first) */
  function spansAt(src: number): IchimokuFutureValue {
    const delayed = src >= 0 ? delayBuffer[src] : undefined;
    if (!delayed) return { senkouA: null, senkouB: null };
    return {
      senkouA:
        delayed.tenkan !== null && delayed.kijun !== null
          ? (delayed.tenkan + delayed.kijun) / 2
          : null,
      senkouB: delayed.senkouBBase,
    };
  }

  /** The spans of the `displacement` bars after the last candle processed */
  function spansAhead(): IchimokuFutureValue[] {
    const n = delayBuffer.length;
    if (n === 0) return [];
    const out: IchimokuFutureValue[] = [];
    for (let k = 0; k < displacement; k++) out.push(spansAt(n + k - displacement));
    return out;
  }

  /** Put back the state taken before a look at a candle (`peek`, `future`) */
  function restore(saved: IchimokuState): void {
    tenkanHighBuf = CircularBuffer.fromSnapshot(saved.tenkanHighBuf);
    tenkanLowBuf = CircularBuffer.fromSnapshot(saved.tenkanLowBuf);
    kijunHighBuf = CircularBuffer.fromSnapshot(saved.kijunHighBuf);
    kijunLowBuf = CircularBuffer.fromSnapshot(saved.kijunLowBuf);
    senkouBHighBuf = CircularBuffer.fromSnapshot(saved.senkouBHighBuf);
    senkouBLowBuf = CircularBuffer.fromSnapshot(saved.senkouBLowBuf);
    delayBuffer = [...saved.delayBuffer];
    count = saved.count;
  }

  const indicator: IncrementalIchimoku = {
    next(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      const value = processCandle(candle);
      return { time: candle.time, value };
    },

    peek(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      const saved = indicator.getState().state;
      const result = indicator.next(candle);
      restore(saved);
      return result;
    },

    getState(): IndicatorSnapshot<IchimokuState> {
      return makeSnapshot(
        "ichimoku",
        ICHIMOKU_VERSION,
        { tenkanPeriod, kijunPeriod, senkouBPeriod, displacement },
        {
          tenkanHighBuf: tenkanHighBuf.snapshot(),
          tenkanLowBuf: tenkanLowBuf.snapshot(),
          kijunHighBuf: kijunHighBuf.snapshot(),
          kijunLowBuf: kijunLowBuf.snapshot(),
          senkouBHighBuf: senkouBHighBuf.snapshot(),
          senkouBLowBuf: senkouBLowBuf.snapshot(),
          delayBuffer: delayBuffer.map((d) => ({ ...d })),
          count,
        },
      );
    },

    future(candle?: NormalizedCandle): IchimokuFutureValue[] {
      if (candle === undefined) return spansAhead();
      assertFiniteCandle(candle);
      const saved = indicator.getState().state;
      processCandle(candle);
      const out = spansAhead();
      restore(saved);
      return out;
    },

    get count() {
      return count;
    },

    get isWarmedUp() {
      // Two displaced channels gate readiness: `senkouA` depends on a
      // valid kijun from `displacement` bars ago (so it needs
      // `kijunPeriod + displacement`) and `senkouB` needs
      // `senkouBPeriod + displacement`. The slower of the two wins.
      return count >= Math.max(kijunPeriod, senkouBPeriod) + displacement;
    },
  };

  if (warmUpOptions?.warmUp) {
    for (const candle of warmUpOptions.warmUp) {
      indicator.next(candle);
    }
  }

  return indicator;
}
