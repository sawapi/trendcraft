/**
 * MFI (Money Flow Index)
 * Volume-weighted RSI that measures buying and selling pressure
 */

import { ensureNormalized } from "../../core/normalize";
import { tagSeries, withLabelParams } from "../../core/tag-series";
import type { Candle, NormalizedCandle, Series } from "../../types";
import { isRoundingTie } from "../../utils/rounding-tie";
import { assertPeriod } from "../../utils/validate-period";
import { MFI_META } from "../indicator-meta";

/**
 * Options for MFI calculation
 */
export type MfiOptions = {
  /** Period for MFI calculation (default: 14) */
  period?: number;
};

/**
 * Calculate MFI (Money Flow Index)
 *
 * MFI is essentially a volume-weighted RSI. It uses both price and volume
 * to measure buying and selling pressure.
 *
 * Calculation:
 * 1. Typical Price = (High + Low + Close) / 3
 * 2. Raw Money Flow = Typical Price × Volume
 * 3. Positive Money Flow = sum of Raw Money Flow when TP > previous TP
 * 4. Negative Money Flow = sum of Raw Money Flow when TP < previous TP
 * 5. Money Flow Ratio = Positive Money Flow / Negative Money Flow
 * 6. MFI = 100 - (100 / (1 + Money Flow Ratio))
 *
 * Typical prices that differ only by floating-point rounding count as equal,
 * so they add to neither flow.
 *
 * A window with no money flow on either side (flat typical price, or zero
 * volume) reads 50 (neutral); only positive flow reads 100, only negative 0.
 *
 * Trading signals:
 * - MFI > 80: Overbought
 * - MFI < 20: Oversold
 * - Divergence from price may signal reversal
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - MFI options
 * @returns Series of MFI values (0-100)
 *
 * @example
 * ```ts
 * const mfiData = mfi(candles, { period: 14 });
 * if (mfiData[i].value < 20) {
 *   // Oversold - potential buy signal
 * }
 * ```
 */
export function mfi(
  candles: Candle[] | NormalizedCandle[],
  options: MfiOptions = {},
): Series<number | null> {
  const { period = 14 } = options;

  assertPeriod("MFI period", period);

  const normalized = ensureNormalized(candles);

  if (normalized.length === 0) {
    return [];
  }

  // Calculate Typical Price for each candle
  const typicalPrices: number[] = normalized.map((c) => (c.high + c.low + c.close) / 3);

  // Calculate Raw Money Flow for each candle
  const rawMoneyFlow: number[] = normalized.map((c, i) => typicalPrices[i] * c.volume);

  // Direction of each candle's flow against the previous candle: 1, -1, or 0
  // when the typical prices are equal (rounding aside)
  const direction: number[] = typicalPrices.map((tp, i) => {
    if (i === 0 || isRoundingTie(tp, typicalPrices[i - 1])) return 0;
    if (tp > typicalPrices[i - 1]) return 1;
    return tp < typicalPrices[i - 1] ? -1 : 0;
  });

  const result: Series<number | null> = [];

  for (let i = 0; i < normalized.length; i++) {
    // Need at least period + 1 candles to calculate MFI
    // (period for the sum, plus 1 for the comparison)
    if (i < period) {
      result.push({ time: normalized[i].time, value: null });
      continue;
    }

    let positiveFlow = 0;
    let negativeFlow = 0;

    // Sum positive and negative money flows over the period
    for (let j = i - period + 1; j <= i; j++) {
      if (direction[j] > 0) {
        positiveFlow += rawMoneyFlow[j];
      } else if (direction[j] < 0) {
        negativeFlow += rawMoneyFlow[j];
      }
    }

    let mfiValue: number;

    if (positiveFlow === 0 && negativeFlow === 0) {
      // No money flow either way (flat typical price or zero volume): the
      // window carries no information, so read neutral — the same rule this
      // library's RSI applies to a window without movement. Reading 0 instead
      // would flag a halted symbol as maximally oversold.
      mfiValue = 50;
    } else if (negativeFlow === 0) {
      // All positive flow
      mfiValue = 100;
    } else if (positiveFlow === 0) {
      // All negative flow
      mfiValue = 0;
    } else {
      const moneyFlowRatio = positiveFlow / negativeFlow;
      mfiValue = 100 - 100 / (1 + moneyFlowRatio);
    }

    result.push({ time: normalized[i].time, value: mfiValue });
  }

  return tagSeries(result, withLabelParams(MFI_META, [period]));
}
