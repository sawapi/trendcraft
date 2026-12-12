/**
 * Indicators with variants of one formula must name the variant they are.
 * The three Stochastics read "Stoch(14, 3)" whatever their %K smoothing, and
 * CVD with a signal line read "CVD" like plain CVD, so a legend could not
 * tell them apart. Adaptive MA reads as KAMA, whose line it is, plus the
 * efficiency ratio it also returns, so it is not taken for plain KAMA.
 */

import { describe, expect, it } from "vitest";
import {
  adaptiveMa,
  cvd,
  cvdWithSignal,
  fastStochastics,
  indicatorPresets,
  kama,
  slowStochastics,
  stochastics,
} from "../../index";
import type { NormalizedCandle, Series } from "../../types";

const DAY = 86_400_000;
const candles: NormalizedCandle[] = Array.from({ length: 200 }, (_, i) => {
  const close = 100 + 10 * Math.sin(i / 7) + i * 0.05;
  return {
    time: Date.UTC(2024, 0, 1) + i * DAY,
    open: close + (i % 2 === 0 ? -0.5 : 0.5),
    high: close + 1,
    low: close - 1,
    close,
    volume: 1000 + i,
  };
});

const meta = (series: Series<unknown>) =>
  (series as { __meta?: { kind?: string; label?: string; yRange?: unknown } }).__meta;
const label = (series: Series<unknown>) => meta(series)?.label;

const presetLabel = (id: string, params?: Record<string, unknown>) => {
  const preset = indicatorPresets[id];
  if (!preset?.compute) throw new Error(`no compute for preset ${id}`);
  return label(preset.compute(candles, { ...preset.defaultParams, ...params }));
};

describe("Stochastics variants", () => {
  it("names all three periods of the configurable Stochastic", () => {
    expect(label(stochastics(candles))).toBe("Stoch(14, 3, 3)");
    expect(label(stochastics(candles, { kPeriod: 5, dPeriod: 3, slowing: 7 }))).toBe(
      "Stoch(5, 3, 7)",
    );
  });

  it("tells two settings apart that differ only in slowing", () => {
    expect(label(stochastics(candles, { slowing: 1 }))).not.toBe(
      label(stochastics(candles, { slowing: 3 })),
    );
  });

  it("names Fast and Slow Stochastics after themselves", () => {
    expect(label(fastStochastics(candles))).toBe("Fast Stoch(14, 3)");
    expect(label(slowStochastics(candles))).toBe("Slow Stoch(14, 3)");
    expect(label(fastStochastics(candles, { kPeriod: 9, dPeriod: 5 }))).toBe("Fast Stoch(9, 5)");
    expect(label(slowStochastics(candles, { kPeriod: 21 }))).toBe("Slow Stoch(21, 3)");
  });

  it("keeps the rest of the Stochastic's metadata on the variants", () => {
    const { label: _fast, ...fastRest } = meta(fastStochastics(candles)) ?? {};
    const { label: _base, ...baseRest } = meta(stochastics(candles)) ?? {};
    expect(fastRest).toEqual(baseRest);
    expect(fastRest.kind).toBe("stochastics");
  });

  it("gives the three presets three names", () => {
    const names = [
      presetLabel("stochastics"),
      presetLabel("fastStochastics"),
      presetLabel("slowStochastics"),
    ];
    expect(names).toEqual(["Stoch(14, 3, 3)", "Fast Stoch(14, 3)", "Slow Stoch(14, 3)"]);
    expect(presetLabel("stochastics", { slowing: 7 })).toBe("Stoch(14, 3, 7)");
  });
});

describe("CVD with a signal line", () => {
  it("names the signal line", () => {
    expect(label(cvdWithSignal(candles))).toBe("CVD + EMA(9)");
    expect(label(cvdWithSignal(candles, { signalPeriod: 21 }))).toBe("CVD + EMA(21)");
  });

  it("is not named like plain CVD", () => {
    expect(label(cvd(candles))).toBe("CVD");
    expect(label(cvdWithSignal(candles))).not.toBe(label(cvd(candles)));
  });

  it("keeps its name with an anchor or lower-timeframe candles", () => {
    expect(label(cvdWithSignal(candles, { anchor: "week" }))).toBe("CVD + EMA(9)");
    expect(label(cvdWithSignal(candles, { lowerTimeframeCandles: candles }))).toBe("CVD + EMA(9)");
  });

  it("names the preset the same way", () => {
    expect(presetLabel("cvdWithSignal")).toBe("CVD + EMA(9)");
    expect(presetLabel("cvdWithSignal", { signalPeriod: 14 })).toBe("CVD + EMA(14)");
    expect(indicatorPresets.cvdWithSignal?.meta.label).toBe("CVD + EMA");
  });
});

describe("Adaptive MA", () => {
  it("is named as KAMA, whose line it is, plus the efficiency ratio", () => {
    expect(label(adaptiveMa(candles))).toBe("KAMA + ER(10)");
    expect(presetLabel("adaptiveMa", { erPeriod: 20 })).toBe("KAMA + ER(20)");
    expect(indicatorPresets.adaptiveMa?.name).toBe("KAMA + ER");
    expect(indicatorPresets.adaptiveMa?.name).not.toBe(indicatorPresets.kama?.name);
    expect(label(adaptiveMa(candles))).not.toBe(label(kama(candles, { period: 10 })));

    const ama = adaptiveMa(candles, { erPeriod: 10 });
    const k = kama(candles, { period: 10 });
    for (let i = 0; i < ama.length; i++) {
      const a = ama[i].value.value;
      const b = k[i].value;
      if (a === null || b === null) expect(a).toBe(b);
      else expect(a).toBeCloseTo(b, 10);
    }
  });
});
