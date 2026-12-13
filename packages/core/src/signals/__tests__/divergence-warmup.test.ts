import { describe, expect, it } from "vitest";
import { mulberry32 } from "../../core/random";
import { macd } from "../../indicators/momentum/macd";
import { rsi } from "../../indicators/momentum/rsi";
import type { NormalizedCandle } from "../../types";
import { detectDivergence, macdDivergence, rsiDivergence } from "../divergence";

function walk(seed: number, count = 160): NormalizedCandle[] {
  const random = mulberry32(seed);
  let close = 100;
  return Array.from({ length: count }, (_, i) => {
    close *= 1 + (random() - 0.5) * 0.06;
    return {
      time: Date.UTC(2024, 0, 1) + i * 86_400_000,
      open: close,
      high: close * 1.01,
      low: close * 0.99,
      close,
      volume: 1_000,
    };
  });
}

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

describe("divergence pivots ignore an indicator's warm-up bars", () => {
  it("rsiDivergence finds no indicator pivot from a window with warm-up bars in it", () => {
    let filledDiffers = 0;
    for (const seed of SEEDS) {
      const candles = walk(seed);
      const closes = candles.map((c) => c.close);
      const values = rsi(candles, { period: 14 }).map((d) => d.value);
      const withGaps = detectDivergence(
        candles,
        closes,
        values.map((v) => v ?? Number.NaN),
      );
      expect(rsiDivergence(candles)).toEqual(withGaps);
      const filled = detectDivergence(
        candles,
        closes,
        values.map((v) => v ?? 50),
      );
      if (JSON.stringify(filled) !== JSON.stringify(withGaps)) filledDiffers++;
    }
    // The fixture does reach the case: filling the warm-up with 50 changes
    // the signals for some of these series.
    expect(filledDiffers).toBeGreaterThan(0);
  });

  it("macdDivergence does the same with its warm-up", () => {
    let filledDiffers = 0;
    for (const seed of SEEDS) {
      const candles = walk(seed);
      const closes = candles.map((c) => c.close);
      const values = macd(candles).map((d) => d.value.macd);
      const withGaps = detectDivergence(
        candles,
        closes,
        values.map((v) => v ?? Number.NaN),
      );
      expect(macdDivergence(candles)).toEqual(withGaps);
      const filled = detectDivergence(
        candles,
        closes,
        values.map((v) => v ?? 0),
      );
      if (JSON.stringify(filled) !== JSON.stringify(withGaps)) filledDiffers++;
    }
    expect(filledDiffers).toBeGreaterThan(0);
  });
});
