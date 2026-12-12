/**
 * Incremental Fair Value Gap (FVG)
 *
 * Detects 3-candle imbalance patterns and tracks fill status.
 * Bullish FVG: prev2.high < current.low (gap between candle 1 high and candle 3 low)
 * Bearish FVG: prev2.low > current.high (gap between candle 3 high and candle 1 low)
 *
 * State category: **Mixed** — the `active*Fvgs` lists are not a frozen
 * append-only log: `minGapPercent` / `minGapAtr` / `atrPeriod` /
 * `maxActiveFvgs` / `partialFill` decide which gaps were recorded,
 * retained, or already considered filled, so they shape the persisted
 * state. Resume with any of those changed cannot match a fresh run and is
 * refused, except `atrPeriod` while `minGapAtr` is 0 (no ATR is tracked
 * then). With `minGapAtr` above 0 the state also carries an inner ATR
 * snapshot.
 *
 * Migrated to the 0.4.0 State Contract.
 */

import { assertFiniteCandle } from "../../../core/normalize";
import type { NormalizedCandle } from "../../../types";
import { assertNonNegative } from "../../../utils/validate-number";
import { assertPeriod } from "../../../utils/validate-period";
import { type IndicatorSnapshot, makeSnapshot, resolveResume } from "../state-contract";
import type { IncrementalIndicator } from "../types";
import { type AtrState, createAtr } from "../volatility/atr";

export type FvgGap = {
  type: "bullish" | "bearish";
  /** Upper boundary of the gap */
  high: number;
  /** Lower boundary of the gap */
  low: number;
  /** Bar index where the FVG was detected */
  startIndex: number;
  /** Timestamp of the middle candle (FVG origin) */
  startTime: number;
  /** Whether this gap has been filled */
  filled: boolean;
  /** Bar index where fill occurred */
  filledIndex: number | null;
  /** Timestamp where fill occurred */
  filledTime: number | null;
};

export type FvgValue = {
  /** Whether a new bullish FVG was detected on this bar */
  newBullishFvg: boolean;
  /** Whether a new bearish FVG was detected on this bar */
  newBearishFvg: boolean;
  /** The newly detected FVG, if any */
  newFvg: FvgGap | null;
  /** Currently active (unfilled) bullish FVGs */
  activeBullishFvgs: FvgGap[];
  /** Currently active (unfilled) bearish FVGs */
  activeBearishFvgs: FvgGap[];
  /** FVGs filled on this bar */
  filledFvgs: FvgGap[];
};

type StoredCandle = { high: number; low: number; time: number };

/**
 * Bare state shape for Fair Value Gap. Params (`minGapPercent`,
 * `minGapAtr`, `atrPeriod`, `maxActiveFvgs`, `partialFill`) live in
 * `meta.params` on the wire.
 */
export type FairValueGapState = {
  prev2: StoredCandle | null;
  prev1: StoredCandle | null;
  activeBullishFvgs: FvgGap[];
  activeBearishFvgs: FvgGap[];
  count: number;
  /** Inner ATR snapshot; present only while `minGapAtr` is above 0. */
  atrState?: IndicatorSnapshot<AtrState>;
};

/** Per-indicator schema version. Bumped on any breaking state change. */
export const FAIR_VALUE_GAP_VERSION = 1;

type FairValueGapParams = {
  minGapPercent: number;
  minGapAtr: number;
  atrPeriod: number;
  maxActiveFvgs: number;
  partialFill: boolean;
};

/**
 * Create an incremental Fair Value Gap detector
 *
 * Identifies 3-candle imbalance zones and tracks whether they get filled
 * by subsequent price action.
 *
 * @example
 * ```ts
 * const fvg = createFairValueGap({ minGapAtr: 0.5 }); // gaps ≥ half an ATR(14)
 * for (const candle of stream) {
 *   const { value } = fvg.next(candle);
 *   if (value.newFvg) {
 *     console.log(`New ${value.newFvg.type} FVG: ${value.newFvg.low}-${value.newFvg.high}`);
 *   }
 *   if (value.filledFvgs.length > 0) {
 *     console.log(`${value.filledFvgs.length} FVG(s) filled`);
 *   }
 * }
 * ```
 */
export function createFairValueGap(
  options: {
    minGapPercent?: number;
    /** Minimum gap size as a multiple of ATR (default: 0 = off); see the batch `fairValueGap`. */
    minGapAtr?: number;
    /** ATR period for `minGapAtr` (default: 14) */
    atrPeriod?: number;
    maxActiveFvgs?: number;
    partialFill?: boolean;
  } = {},
  warmUpOptions?: {
    fromState?: IndicatorSnapshot<FairValueGapState>;
    warmUp?: NormalizedCandle[];
  },
): IncrementalIndicator<FvgValue, IndicatorSnapshot<FairValueGapState>> {
  const fromState = warmUpOptions?.fromState ?? null;
  // With the ATR filter off no ATR is tracked, so `atrPeriod` shapes no state
  // and a resume that only changes it is safe.
  const resumedMinGapAtr = fromState?.meta?.params?.minGapAtr;
  const atrFilterOn =
    (options.minGapAtr ?? (typeof resumedMinGapAtr === "number" ? resumedMinGapAtr : 0)) > 0;
  const { params, state } = resolveResume<FairValueGapParams, FairValueGapState>({
    indicator: "fairValueGap",
    version: FAIR_VALUE_GAP_VERSION,
    category: "mixed",
    options,
    fromState,
    defaults: {
      minGapPercent: 0,
      minGapAtr: 0,
      atrPeriod: 14,
      maxActiveFvgs: 10,
      partialFill: true,
    },
    resumeInvariantParams: atrFilterOn ? [] : ["atrPeriod"],
  });

  const minGapPercent = params.minGapPercent;
  assertNonNegative("minGapPercent", minGapPercent);
  const minGapAtr = params.minGapAtr;
  assertNonNegative("minGapAtr", minGapAtr);
  const atrPeriod = params.atrPeriod;
  assertPeriod("atrPeriod", atrPeriod);
  const maxActiveFvgs = params.maxActiveFvgs;
  const partialFill = params.partialFill;

  let prev2: StoredCandle | null;
  let prev1: StoredCandle | null;
  let activeBullishFvgs: FvgGap[];
  let activeBearishFvgs: FvgGap[];
  let count: number;
  // Only tracked while the ATR filter is on, so the default state stays as
  // it was.
  let atrIndicator: ReturnType<typeof createAtr> | null;

  if (state !== null) {
    atrIndicator =
      minGapAtr > 0
        ? createAtr(
            { period: atrPeriod },
            state.atrState ? { fromState: state.atrState } : undefined,
          )
        : null;
    prev2 = state.prev2 ? { ...state.prev2 } : null;
    prev1 = state.prev1 ? { ...state.prev1 } : null;
    activeBullishFvgs = state.activeBullishFvgs.map((g) => ({ ...g }));
    activeBearishFvgs = state.activeBearishFvgs.map((g) => ({ ...g }));
    count = state.count;
  } else {
    atrIndicator = minGapAtr > 0 ? createAtr({ period: atrPeriod }) : null;
    prev2 = null;
    prev1 = null;
    activeBullishFvgs = [];
    activeBearishFvgs = [];
    count = 0;
  }

  function checkFills(candle: NormalizedCandle, barIndex: number): FvgGap[] {
    const filled: FvgGap[] = [];

    // Iterate oldest-first and rebuild the survivor lists so that when
    // several gaps fill on one bar, `filledFvgs` lists them in insertion
    // order within each direction (bullish scanned first) — the same
    // order the batch implementation produces.

    // Bullish FVG filled when price drops into the gap zone
    const remainingBullish: FvgGap[] = [];
    for (const g of activeBullishFvgs) {
      const isFilled = partialFill ? candle.low <= g.high : candle.low <= g.low;
      if (isFilled) {
        // A new object: the gap was handed out in earlier bars' values,
        // which must not change after the fact (see the batch version).
        filled.push({ ...g, filled: true, filledIndex: barIndex, filledTime: candle.time });
      } else {
        remainingBullish.push(g);
      }
    }
    activeBullishFvgs = remainingBullish;

    // Bearish FVG filled when price rises into the gap zone
    const remainingBearish: FvgGap[] = [];
    for (const g of activeBearishFvgs) {
      const isFilled = partialFill ? candle.high >= g.low : candle.high >= g.high;
      if (isFilled) {
        // A new object: the gap was handed out in earlier bars' values,
        // which must not change after the fact (see the batch version).
        filled.push({ ...g, filled: true, filledIndex: barIndex, filledTime: candle.time });
      } else {
        remainingBearish.push(g);
      }
    }
    activeBearishFvgs = remainingBearish;

    return filled;
  }

  const indicator: IncrementalIndicator<FvgValue, IndicatorSnapshot<FairValueGapState>> = {
    next(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      count++;
      const barIndex = count - 1;

      // Check fills on active FVGs
      const filledFvgs = checkFills(candle, barIndex);
      const atrValue = atrIndicator === null ? null : atrIndicator.next(candle).value;
      const largeEnough = (gapSize: number): boolean =>
        atrIndicator === null || (atrValue !== null && gapSize >= minGapAtr * atrValue);

      let newBullishFvg = false;
      let newBearishFvg = false;
      let newFvg: FvgGap | null = null;

      // Need at least 3 candles to detect FVG
      if (prev2 !== null && prev1 !== null) {
        // Bullish FVG: gap between candle 1's high and candle 3's low
        if (candle.low > prev2.high) {
          const gapSize = candle.low - prev2.high;
          const gapPct = prev2.high > 0 ? (gapSize / prev2.high) * 100 : 0;

          if (gapPct >= minGapPercent && largeEnough(gapSize)) {
            newBullishFvg = true;
            newFvg = {
              type: "bullish",
              high: candle.low,
              low: prev2.high,
              startIndex: barIndex,
              startTime: candle.time,
              filled: false,
              filledIndex: null,
              filledTime: null,
            };
            activeBullishFvgs.push(newFvg);
            // Trim oldest if over limit
            if (activeBullishFvgs.length > maxActiveFvgs) {
              activeBullishFvgs.shift();
            }
          }
        }

        // Bearish FVG: gap between candle 3's high and candle 1's low
        if (candle.high < prev2.low) {
          const gapSize = prev2.low - candle.high;
          const gapPct = prev2.low > 0 ? (gapSize / prev2.low) * 100 : 0;

          if (gapPct >= minGapPercent && largeEnough(gapSize)) {
            newBearishFvg = true;
            newFvg = {
              type: "bearish",
              high: prev2.low,
              low: candle.high,
              startIndex: barIndex,
              startTime: candle.time,
              filled: false,
              filledIndex: null,
              filledTime: null,
            };
            activeBearishFvgs.push(newFvg);
            if (activeBearishFvgs.length > maxActiveFvgs) {
              activeBearishFvgs.shift();
            }
          }
        }
      }

      // Shift candles
      prev2 = prev1;
      prev1 = { high: candle.high, low: candle.low, time: candle.time };

      return {
        time: candle.time,
        value: {
          newBullishFvg,
          newBearishFvg,
          // Copies, so a caller holding (or editing) this value never sees
          // or disturbs the live state.
          newFvg: newFvg && { ...newFvg },
          activeBullishFvgs: activeBullishFvgs.map((g) => ({ ...g })),
          activeBearishFvgs: activeBearishFvgs.map((g) => ({ ...g })),
          filledFvgs,
        },
      };
    },

    peek(candle: NormalizedCandle) {
      assertFiniteCandle(candle);
      // Run the real `next()` against a deep copy of the state, then put
      // the original state back. A hand-maintained mirror of `next` is
      // where peek/next drift comes from (the previous mirror missed the
      // `maxActiveFvgs` cap); this keeps peek structurally identical to
      // next. The copy must be swapped in BEFORE `next` runs, because
      // `next` reassigns the active lists and counters; `next` itself no
      // longer mutates gap objects or hands out live ones, so this guards
      // the state, not previously returned values.
      const original = {
        prev2,
        prev1,
        activeBullishFvgs,
        activeBearishFvgs,
        count,
        atrIndicator,
      };
      const copy = indicator.getState().state;
      atrIndicator =
        atrIndicator === null || copy.atrState === undefined
          ? null
          : createAtr({ period: atrPeriod }, { fromState: copy.atrState });
      prev2 = copy.prev2;
      prev1 = copy.prev1;
      activeBullishFvgs = copy.activeBullishFvgs;
      activeBearishFvgs = copy.activeBearishFvgs;
      count = copy.count;
      const result = indicator.next(candle);
      prev2 = original.prev2;
      prev1 = original.prev1;
      activeBullishFvgs = original.activeBullishFvgs;
      activeBearishFvgs = original.activeBearishFvgs;
      count = original.count;
      atrIndicator = original.atrIndicator;
      return result;
    },

    getState(): IndicatorSnapshot<FairValueGapState> {
      return makeSnapshot(
        "fairValueGap",
        FAIR_VALUE_GAP_VERSION,
        { minGapPercent, minGapAtr, atrPeriod, maxActiveFvgs, partialFill },
        {
          prev2: prev2 ? { ...prev2 } : null,
          prev1: prev1 ? { ...prev1 } : null,
          activeBullishFvgs: activeBullishFvgs.map((g) => ({ ...g })),
          activeBearishFvgs: activeBearishFvgs.map((g) => ({ ...g })),
          count,
          ...(atrIndicator === null ? {} : { atrState: atrIndicator.getState() }),
        },
      );
    },

    get count() {
      return count;
    },

    get isWarmedUp() {
      return count >= 3;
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
