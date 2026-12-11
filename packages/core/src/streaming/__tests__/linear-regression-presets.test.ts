/**
 * The linear regression presets.
 *
 * - `linearRegression` ("Linear Regression Band") draws each bar's regression
 *   end point with bands `stdDev` residual standard deviations of that bar's
 *   own fit either side. The bands used to be one standard deviation of the
 *   closes about the earlier bars' end points, which is not the spread of any
 *   one fit, and the multiplier could not be set.
 * - `linearRegressionChannel` draws one straight line fitted over the last
 *   `period` bars with parallel lines either side, across those bars only.
 *
 * Expected values come from a least-squares fit computed outside this
 * library (see the linearRegression tests).
 */

import { describe, expect, it } from "vitest";
import { indicatorPresets, linearRegression } from "../../index";
import type { NormalizedCandle } from "../../types";

const CLOSES = [
  98.0, 101.4894, 104.9153, 103.8171, 106.9388, 109.8318, 108.0563, 110.3836, 112.3966, 109.6908,
  111.0744, 107.768, 108.6037, 109.224, 105.2799, 105.629, 105.933, 101.8557, 102.2598, 102.8051,
  99.1456, 100.1274, 96.9872, 98.5505, 100.4307, 98.2286, 100.7324, 103.5179, 102.1499, 105.3832,
];
const DAY = 86_400_000;
const candles: NormalizedCandle[] = CLOSES.map((close, i) => ({
  time: Date.UTC(2024, 0, 1) + i * DAY,
  open: close - 0.5,
  high: close + 1,
  low: close - 1,
  close,
  volume: 1000,
}));

type Band = { upper: number | null; middle: number | null; lower: number | null };

function run(id: string, params: Record<string, unknown>): { time: number; value: Band }[] {
  const compute = indicatorPresets[id]?.compute;
  if (!compute) throw new Error(`${id} has no compute`);
  return compute(candles, params) as { time: number; value: Band }[];
}

describe("linearRegression preset (band)", () => {
  it("is named a band and defaults to period 20, stdDev 2", () => {
    const preset = indicatorPresets.linearRegression;
    expect(preset.name).toBe("Linear Regression Band");
    expect(preset.defaultParams).toEqual({ period: 20, stdDev: 2 });
    const schema = Object.fromEntries((preset.paramSchema ?? []).map((p) => [p.key, p.default]));
    expect(schema).toEqual({ period: 20, stdDev: 2 });
  });

  it("puts the bands at 2 residual standard deviations of each bar's fit", () => {
    const band = run("linearRegression", { period: 10 });
    // Bar 16: line end 105.4837927273, residual sd 1.1590136786
    expect(band[16].value.middle).toBeCloseTo(105.4837927273, 8);
    expect(band[16].value.upper).toBeCloseTo(107.8018200845, 8);
    expect(band[16].value.lower).toBeCloseTo(103.1657653701, 8);
    // Bar 29: line end 103.4515127273, residual sd 1.5529494622
    expect(band[29].value.upper).toBeCloseTo(106.5574116516, 8);
    expect(band[29].value.lower).toBeCloseTo(100.3456138029, 8);
  });

  it("follows the stdDev parameter and matches linearRegression()", () => {
    const band = run("linearRegression", { period: 10, stdDev: 1 });
    const fit = linearRegression(candles, { period: 10, stdDev: 1 });
    expect(band[8].value).toEqual({ upper: null, middle: null, lower: null });
    for (let i = 9; i < candles.length; i++) {
      const v = fit[i].value!;
      expect(band[i].value).toEqual({ upper: v.upper, middle: v.value, lower: v.lower });
      expect(band[i].value.upper! - band[i].value.middle!).toBeCloseTo(v.residualStdDev, 10);
    }
  });
});

describe("linearRegressionChannel preset", () => {
  it("is named a channel and defaults to period 100, stdDev 2", () => {
    const preset = indicatorPresets.linearRegressionChannel;
    expect(preset.name).toBe("Linear Regression Channel");
    expect(preset.defaultParams).toEqual({ period: 100, stdDev: 2 });
    const schema = Object.fromEntries((preset.paramSchema ?? []).map((p) => [p.key, p.default]));
    expect(schema).toEqual({ period: 100, stdDev: 2 });
  });

  it("draws one straight line over the last period bars with parallel lines", () => {
    const ch = run("linearRegressionChannel", { period: 10 });
    expect(ch).toHaveLength(candles.length);
    for (let i = 0; i < 20; i++) {
      expect(ch[i].value).toEqual({ upper: null, middle: null, lower: null });
      expect(ch[i].time).toBe(candles[i].time);
    }
    // Fit over bars 20..29: intercept 97.5991672727 at bar 20, slope 0.6502606061,
    // residual sd 1.5529494622.
    const slope = 0.6502606061;
    const offset = 2 * 1.5529494622;
    for (let i = 20; i < 30; i++) {
      const middle = 97.5991672727 + slope * (i - 20);
      expect(ch[i].value.middle).toBeCloseTo(middle, 8);
      expect(ch[i].value.upper).toBeCloseTo(middle + offset, 8);
      expect(ch[i].value.lower).toBeCloseTo(middle - offset, 8);
    }
    // The last point is the last bar's band.
    expect(ch[29].value.middle).toBeCloseTo(103.4515127273, 8);
    expect(ch[29].value.upper).toBeCloseTo(106.5574116516, 8);
  });

  it("follows the stdDev parameter", () => {
    const ch = run("linearRegressionChannel", { period: 10, stdDev: 1 });
    expect(ch[25].value.upper! - ch[25].value.middle!).toBeCloseTo(1.5529494622, 8);
    expect(ch[25].value.middle! - ch[25].value.lower!).toBeCloseTo(1.5529494622, 8);
  });

  it("ends on the last bar of linearRegression() for every length of data", () => {
    for (let len = 10; len <= candles.length; len++) {
      const slice = candles.slice(0, len);
      const ch = indicatorPresets.linearRegressionChannel.compute!(slice, {
        period: 10,
        stdDev: 1.5,
      }) as { time: number; value: Band }[];
      const last = linearRegression(slice, { period: 10, stdDev: 1.5 })[len - 1].value!;
      expect(ch[len - 1].value.middle).toBeCloseTo(last.value, 10);
      expect(ch[len - 1].value.upper).toBeCloseTo(last.upper, 10);
      expect(ch[len - 1].value.lower).toBeCloseTo(last.lower, 10);
      expect(ch[len - 10].value.middle).toBeCloseTo(last.intercept, 10);
      expect(ch[len - 11]?.value.middle ?? null).toBeNull();
    }
  });

  it("rejects the options linearRegression() rejects", () => {
    expect(() => run("linearRegressionChannel", { period: 1 })).toThrow();
    expect(() => run("linearRegressionChannel", { period: 10, stdDev: 0 })).toThrow();
  });

  it("draws nothing with fewer bars than the period", () => {
    const ch = run("linearRegressionChannel", {});
    expect(ch).toHaveLength(candles.length);
    expect(ch.every((p) => p.value.middle === null)).toBe(true);
  });
});
