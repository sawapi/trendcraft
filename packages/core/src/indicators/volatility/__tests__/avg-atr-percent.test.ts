import { describe, expect, it } from "vitest";
import { atrPercentAbove, atrPercentBelow } from "../../../streaming/conditions/volatility";
import type { NormalizedCandle } from "../../../types";
import {
  calculateAtrPercent,
  calculateAtrPercentDetail,
  calculateAvgAtrPercent,
  calculateAvgAtrPercentDetail,
  filterStocksByAtr,
  passesAtrFilter,
} from "../atr-filter";

function bars(count: number): NormalizedCandle[] {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + Math.sin(i / 6) * 8;
    return {
      time: Date.UTC(2024, 0, 1) + i * 86_400_000,
      open: close,
      high: close + 1 + (i % 5) * 0.4,
      low: close - 1 - (i % 3) * 0.3,
      close,
      volume: 1_000,
    };
  });
}

describe("the average ATR% under its new names", () => {
  const candles = bars(300);

  it("keeps the old names as aliases giving the same value", () => {
    const avg = calculateAvgAtrPercent(candles);
    expect(avg).toBeGreaterThan(0);
    expect(calculateAtrPercent(candles)).toBe(avg);
    const detail = calculateAvgAtrPercentDetail(candles);
    expect(detail.avgAtrPercent).toBe(avg);
    expect(detail.atrPercent).toBe(avg);
    expect(calculateAtrPercentDetail(candles)).toEqual(detail);
  });

  it("reports the average in passesAtrFilter and filterStocksByAtr", () => {
    const avg = calculateAvgAtrPercent(candles);
    const result = passesAtrFilter(candles, { threshold: 0 });
    expect(result.avgAtrPercent).toBe(avg);
    expect(result.atrPercent).toBe(avg);
    const { passing } = filterStocksByAtr({ AAA: candles }, { threshold: 0 });
    expect(passing).toEqual([{ ticker: "AAA", avgAtrPercent: avg, atrPercent: avg }]);
  });
});

describe("streaming atrPercentAbove / atrPercentBelow include the threshold", () => {
  // ATR 2 on a close of 100 is exactly 2%.
  const candle = { time: 0, open: 100, high: 101, low: 99, close: 100, volume: 1 };
  const snapshot = { atr: 2 };

  it("counts an ATR% equal to the threshold as above it, as the backtest condition does", () => {
    expect(atrPercentAbove(2).evaluate(snapshot, candle, {} as never)).toBe(true);
  });

  it("counts an ATR% equal to the threshold as below it, as the backtest condition does", () => {
    expect(atrPercentBelow(2).evaluate(snapshot, candle, {} as never)).toBe(true);
  });
});
