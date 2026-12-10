/**
 * Ichimoku Kinko Hyo (一目均衡表) indicator
 *
 * A comprehensive Japanese technical analysis indicator that defines
 * support/resistance, trend direction, momentum, and trading signals.
 */

import { ensureNormalized } from "../../core/normalize";
import { tagSeries, withLabelParams } from "../../core/tag-series";
import type { Candle, NormalizedCandle } from "../../types";
import type { TaggedSeries } from "../../types/candle";
import { assertPeriod } from "../../utils/validate-period";
import { ICHIMOKU_META } from "../indicator-meta";

/**
 * Ichimoku options
 */
export type IchimokuOptions = {
  /** Tenkan-sen (Conversion Line) period - default: 9 */
  tenkanPeriod?: number;
  /** Kijun-sen (Base Line) period - default: 26 */
  kijunPeriod?: number;
  /** Senkou Span B period - default: 52 */
  senkouBPeriod?: number;
  /** Displacement period (for Kumo and Chikou) - default: 26 */
  displacement?: number;
};

/**
 * Ichimoku value at a single point in time
 */
export type IchimokuValue = {
  /** Tenkan-sen (転換線) - Conversion Line: (highest high + lowest low) / 2 over tenkanPeriod */
  tenkan: number | null;
  /** Kijun-sen (基準線) - Base Line: (highest high + lowest low) / 2 over kijunPeriod */
  kijun: number | null;
  /** Senkou Span A (先行スパンA) - Leading Span A: (Tenkan + Kijun) / 2, displaced forward */
  senkouA: number | null;
  /** Senkou Span B (先行スパンB) - Leading Span B: (highest high + lowest low) / 2 over senkouBPeriod, displaced forward */
  senkouB: number | null;
  /** Chikou Span (遅行スパン) - Lagging Span: Close price displaced backward */
  chikou: number | null;
};

/**
 * Senkou spans of one bar after the last candle. The spans are plotted
 * `displacement` bars ahead, so the last candles already fix them for the
 * next `displacement` bars, before those bars exist.
 */
export type IchimokuFutureValue = {
  /** Senkou Span A (先行スパンA) for that future bar */
  senkouA: number | null;
  /** Senkou Span B (先行スパンB) for that future bar */
  senkouB: number | null;
};

/**
 * Result of {@link ichimoku}: one row per candle, plus `future`.
 */
export type IchimokuSeries = TaggedSeries<IchimokuValue> & {
  /**
   * The Kumo ahead of the last candle: `future[k]` holds the Senkou spans
   * of the bar `k + 1` bars after the last candle, for `displacement`
   * bars. These bars have no candle yet, so the entries carry no time.
   * Empty when there are no candles.
   *
   * Non-enumerable, like `__meta`: the rows compare and serialize as
   * before, and a copy of the array (`slice`, `map`, JSON) leaves it out.
   */
  readonly future: IchimokuFutureValue[];
};

/**
 * Calculate Ichimoku Kinko Hyo (一目均衡表)
 *
 * Components:
 * - Tenkan-sen (転換線): Short-term trend line
 * - Kijun-sen (基準線): Medium-term trend line
 * - Senkou Span A (先行スパンA): First cloud boundary (displaced forward)
 * - Senkou Span B (先行スパンB): Second cloud boundary (displaced forward)
 * - Chikou Span (遅行スパン): Lagging line (displaced backward)
 *
 * The area between Senkou Span A and B forms the "Kumo" (雲/cloud).
 *
 * Each row holds the spans plotted at that candle. The cloud the last
 * candles project past the end of the data is in `result.future`.
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - Ichimoku options
 * @returns Series of Ichimoku values, with the cloud ahead in `future`
 *
 * @example
 * ```ts
 * // Standard Ichimoku with default parameters (9, 26, 52)
 * const ichi = ichimoku(candles);
 *
 * // Custom parameters
 * const ichi = ichimoku(candles, {
 *   tenkanPeriod: 7,
 *   kijunPeriod: 22,
 *   senkouBPeriod: 44
 * });
 *
 * // Check if price is above the cloud (bullish)
 * const current = ichi[i].value;
 * const isAboveCloud =
 *   current.senkouA !== null &&
 *   current.senkouB !== null &&
 *   candles[i].close > Math.max(current.senkouA, current.senkouB);
 *
 * // The cloud for the next 26 bars, which have no candle yet
 * const next = ichi.future[0]; // { senkouA, senkouB } one bar ahead
 * ```
 */
export function ichimoku(
  candles: Candle[] | NormalizedCandle[],
  options: IchimokuOptions = {},
): IchimokuSeries {
  const { tenkanPeriod = 9, kijunPeriod = 26, senkouBPeriod = 52, displacement = 26 } = options;

  // Validate options
  assertPeriod("Ichimoku tenkanPeriod", tenkanPeriod);
  assertPeriod("Ichimoku kijunPeriod", kijunPeriod);
  assertPeriod("Ichimoku senkouBPeriod", senkouBPeriod);
  assertPeriod("Ichimoku displacement", displacement);

  // Normalize if needed
  const normalized = ensureNormalized(candles);

  const length = normalized.length;
  const result: TaggedSeries<IchimokuValue> = [];

  // Pre-calculate mid-prices for each period
  const tenkanValues: (number | null)[] = [];
  const kijunValues: (number | null)[] = [];
  const senkouBValues: (number | null)[] = [];

  for (let i = 0; i < length; i++) {
    // Calculate Tenkan-sen (Conversion Line)
    tenkanValues.push(calculateMidPrice(normalized, i, tenkanPeriod));

    // Calculate Kijun-sen (Base Line)
    kijunValues.push(calculateMidPrice(normalized, i, kijunPeriod));

    // Calculate Senkou Span B base value (before displacement)
    senkouBValues.push(calculateMidPrice(normalized, i, senkouBPeriod));
  }

  // Build result with proper displacement
  for (let i = 0; i < length; i++) {
    const tenkan = tenkanValues[i];
    const kijun = kijunValues[i];

    // Senkou Spans A and B: computed 'displacement' bars ago and plotted
    // here, so the current bar takes the values from that earlier bar
    const senkouASourceIdx = i - displacement;
    const { senkouA, senkouB } =
      senkouASourceIdx >= 0
        ? senkouAt(tenkanValues, kijunValues, senkouBValues, senkouASourceIdx)
        : { senkouA: null, senkouB: null };

    // Chikou Span: Close price plotted 'displacement' periods back
    // For current bar, we show the close from 'displacement' bars ahead
    const chikouSourceIdx = i + displacement;
    let chikou: number | null = null;
    if (chikouSourceIdx < length) {
      chikou = normalized[chikouSourceIdx].close;
    }

    result.push({
      time: normalized[i].time,
      value: {
        tenkan,
        kijun,
        senkouA,
        senkouB,
        chikou,
      },
    });
  }

  // The spans of the bars after the last candle come from the last
  // `displacement` candles, as each row's spans come from earlier ones.
  const future: IchimokuFutureValue[] = [];
  if (length > 0) {
    for (let k = 0; k < displacement; k++) {
      const src = length + k - displacement;
      future.push(
        src >= 0
          ? senkouAt(tenkanValues, kijunValues, senkouBValues, src)
          : { senkouA: null, senkouB: null },
      );
    }
  }

  // The label names the displacement only when it is not the usual 26
  const labelParams = [tenkanPeriod, kijunPeriod, senkouBPeriod];
  if (displacement !== 26) labelParams.push(displacement);
  const tagged = tagSeries(result, withLabelParams(ICHIMOKU_META, labelParams));
  Object.defineProperty(tagged, "future", {
    value: future,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  return tagged as IchimokuSeries;
}

/**
 * Senkou spans computed at bar `src`, plotted `displacement` bars later.
 * Span A is (Tenkan + Kijun) / 2, Span B the senkouBPeriod mid-price.
 */
function senkouAt(
  tenkanValues: readonly (number | null)[],
  kijunValues: readonly (number | null)[],
  senkouBValues: readonly (number | null)[],
  src: number,
): IchimokuFutureValue {
  const tenkan = tenkanValues[src];
  const kijun = kijunValues[src];
  return {
    senkouA: tenkan !== null && kijun !== null ? (tenkan + kijun) / 2 : null,
    senkouB: senkouBValues[src],
  };
}

/**
 * Calculate the mid-price (highest high + lowest low) / 2 over a period
 */
function calculateMidPrice(
  candles: NormalizedCandle[],
  endIndex: number,
  period: number,
): number | null {
  const startIndex = endIndex - period + 1;
  if (startIndex < 0) {
    return null;
  }

  let highestHigh = Number.NEGATIVE_INFINITY;
  let lowestLow = Number.POSITIVE_INFINITY;

  for (let i = startIndex; i <= endIndex; i++) {
    if (candles[i].high > highestHigh) {
      highestHigh = candles[i].high;
    }
    if (candles[i].low < lowestLow) {
      lowestLow = candles[i].low;
    }
  }

  return (highestHigh + lowestLow) / 2;
}
