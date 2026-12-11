import { describe, expect, it } from "vitest";
import { linearRegression } from "../../indicators";

function makeCandles(closes: number[], time0 = 1_700_000_000_000, step = 86_400_000) {
  return closes.map((c, i) => ({
    time: time0 + i * step,
    open: c - 0.5,
    high: c + 1,
    low: c - 1,
    close: c,
    volume: 1000 + i * 100,
  }));
}

describe("linearRegression", () => {
  it("should return empty array for empty input", () => {
    expect(linearRegression([])).toEqual([]);
  });

  it("should throw on invalid period (< 2)", () => {
    const candles = makeCandles([10, 20, 30]);
    expect(() => linearRegression(candles, { period: 1 })).toThrow(
      "Linear Regression period must be at least 2",
    );
  });

  it("should return output length matching input length", () => {
    const candles = makeCandles(Array.from({ length: 20 }, (_, i) => 100 + i));
    const result = linearRegression(candles, { period: 5 });
    expect(result).toHaveLength(candles.length);
  });

  it("should have correct number of null values for warmup", () => {
    const candles = makeCandles(Array.from({ length: 20 }, (_, i) => 100 + i));
    const result = linearRegression(candles, { period: 5 });
    const nullCount = result.filter((r) => r.value === null).length;
    expect(nullCount).toBe(4); // period - 1
  });

  it("should work with default options (period=14)", () => {
    const candles = makeCandles(Array.from({ length: 20 }, (_, i) => 100 + i));
    const result = linearRegression(candles);
    expect(result).toHaveLength(20);
    expect(result[12].value).toBeNull();
    expect(result[13].value).not.toBeNull();
  });

  it("should return value, slope, intercept, rSquared", () => {
    const candles = makeCandles(Array.from({ length: 10 }, (_, i) => 100 + i));
    const result = linearRegression(candles, { period: 5 });
    const val = result[4].value;
    expect(val).not.toBeNull();
    expect(val).toHaveProperty("value");
    expect(val).toHaveProperty("slope");
    expect(val).toHaveProperty("intercept");
    expect(val).toHaveProperty("rSquared");
  });

  it("should have R-squared = 1 for perfectly linear data", () => {
    // y = 2x + 100 (perfectly linear)
    const closes = [100, 102, 104, 106, 108];
    const candles = makeCandles(closes);
    const result = linearRegression(candles, { period: 5 });
    const val = result[4].value!;
    expect(val.rSquared).toBeCloseTo(1, 6);
    expect(val.slope).toBeCloseTo(2, 6);
    expect(val.intercept).toBeCloseTo(100, 6);
    // value at end = intercept + slope * (period-1) = 100 + 2*4 = 108
    expect(val.value).toBeCloseTo(108, 6);
  });

  it("should have positive slope for uptrend", () => {
    const candles = makeCandles(Array.from({ length: 10 }, (_, i) => 100 + i * 3));
    const result = linearRegression(candles, { period: 5 });
    const val = result[9].value!;
    expect(val.slope).toBeGreaterThan(0);
  });

  it("should have negative slope for downtrend", () => {
    const candles = makeCandles(Array.from({ length: 10 }, (_, i) => 200 - i * 3));
    const result = linearRegression(candles, { period: 5 });
    const val = result[9].value!;
    expect(val.slope).toBeLessThan(0);
  });

  it("should have low R-squared for noisy data", () => {
    const closes = [100, 130, 90, 140, 85, 150, 80, 145, 75, 160];
    const candles = makeCandles(closes);
    const result = linearRegression(candles, { period: 5 });
    const val = result[4].value!;
    // Very noisy data should have low R-squared
    expect(val.rSquared).toBeLessThan(0.8);
  });

  it("should preserve time values", () => {
    const candles = makeCandles([10, 20, 30, 40, 50]);
    const result = linearRegression(candles, { period: 3 });
    for (let i = 0; i < candles.length; i++) {
      expect(result[i].time).toBe(candles[i].time);
    }
  });
});

/**
 * Fixture: least-squares fits computed outside this library (a QR solve of
 * [x 1]·[slope intercept]ᵀ = y for x = 0..9), with the residual standard
 * deviation taken over the window's bars, `√(Σ residual² / n)`.
 */
const FIT_CLOSES = [
  98.0, 101.4894, 104.9153, 103.8171, 106.9388, 109.8318, 108.0563, 110.3836, 112.3966, 109.6908,
  111.0744, 107.768, 108.6037, 109.224, 105.2799, 105.629, 105.933, 101.8557, 102.2598, 102.8051,
  99.1456, 100.1274, 96.9872, 98.5505, 100.4307, 98.2286, 100.7324, 103.5179, 102.1499, 105.3832,
];
const FIT_EXPECTED = [
  {
    i: 9,
    value: 112.6752345455,
    slope: 1.3607254545,
    intercept: 100.4287054545,
    sd: 1.6742892869,
    upper: 116.0238131193,
    lower: 109.3266559716,
  },
  {
    i: 16,
    value: 105.4837927273,
    slope: -0.6921127273,
    intercept: 111.7128072727,
    sd: 1.1590136786,
    upper: 107.8018200845,
    lower: 103.1657653701,
  },
  {
    i: 29,
    value: 103.4515127273,
    slope: 0.6502606061,
    intercept: 97.5991672727,
    sd: 1.5529494622,
    upper: 106.5574116516,
    lower: 100.3456138029,
  },
];

describe("linearRegression band", () => {
  const candles = makeCandles(FIT_CLOSES);

  it.each(FIT_EXPECTED)("matches an independent least-squares fit at bar $i", (e) => {
    const v = linearRegression(candles, { period: 10 })[e.i].value!;
    expect(v.value).toBeCloseTo(e.value, 8);
    expect(v.slope).toBeCloseTo(e.slope, 8);
    expect(v.intercept).toBeCloseTo(e.intercept, 8);
    expect(v.residualStdDev).toBeCloseTo(e.sd, 8);
    expect(v.upper).toBeCloseTo(e.upper, 8);
    expect(v.lower).toBeCloseTo(e.lower, 8);
  });

  it("puts the band stdDev residual standard deviations from the line", () => {
    for (const { value: v } of linearRegression(candles, { period: 10, stdDev: 1.5 })) {
      if (!v) continue;
      expect(v.upper - v.value).toBeCloseTo(1.5 * v.residualStdDev, 10);
      expect(v.value - v.lower).toBeCloseTo(1.5 * v.residualStdDev, 10);
    }
  });

  it("has a zero-width band on a straight line", () => {
    const v = linearRegression(makeCandles([100, 102, 104, 106, 108]), { period: 5 })[4].value!;
    expect(v.residualStdDev).toBeCloseTo(0, 10);
    expect(v.upper).toBeCloseTo(108, 10);
    expect(v.lower).toBeCloseTo(108, 10);
  });

  it("labels the series with the period and the multiplier", () => {
    const series = linearRegression(candles, { period: 10, stdDev: 2.5 }) as unknown as {
      __meta?: { label?: string };
    };
    expect(series.__meta?.label).toBe("LinReg(10, 2.5)");
  });

  it.each([0, -1, Number.NaN])("rejects a stdDev of %s", (stdDev) => {
    expect(() => linearRegression(candles, { period: 10, stdDev })).toThrow(
      "Linear Regression standard deviation multiplier",
    );
  });
});
