import { describe, expect, it } from "vitest";
import { decimateCandles, getDecimationTarget, lttb } from "../core/decimation";
import type { CandleData, DataPoint } from "../core/types";

describe("lttb", () => {
  function makeData(count: number): DataPoint<number>[] {
    return Array.from({ length: count }, (_, i) => ({
      time: i * 1000,
      value: Math.sin(i * 0.1) * 100,
    }));
  }

  it("returns original data if already smaller than target", () => {
    const data = makeData(10);
    const result = lttb(data, 20);
    expect(result.points.length).toBe(10);
    expect(result.originalIndices.length).toBe(10);
  });

  it("reduces data to target count", () => {
    const data = makeData(1000);
    const result = lttb(data, 100);
    expect(result.points.length).toBe(100);
    expect(result.originalIndices.length).toBe(100);
  });

  it("preserves first and last points", () => {
    const data = makeData(500);
    const result = lttb(data, 50);
    expect(result.points[0].time).toBe(data[0].time);
    expect(result.points[result.points.length - 1].time).toBe(data[data.length - 1].time);
  });

  it("originalIndices are monotonic, in-range, and shift by offset", () => {
    const data = makeData(500);
    const result = lttb(data, 50, 1000);
    expect(result.originalIndices[0]).toBe(1000);
    expect(result.originalIndices[result.originalIndices.length - 1]).toBe(1000 + 499);
    for (let i = 1; i < result.originalIndices.length; i++) {
      expect(result.originalIndices[i]).toBeGreaterThan(result.originalIndices[i - 1]);
    }
  });

  it("handles null values gracefully", () => {
    const data: DataPoint<number | null>[] = [
      { time: 0, value: 10 },
      { time: 1, value: null },
      { time: 2, value: 20 },
      { time: 3, value: null },
      { time: 4, value: 30 },
    ];
    // Only 3 valid points, which equals target → returns original
    const result = lttb(data, 3);
    expect(result.points.length).toBe(5);
  });

  it("keeps a null gap as a break instead of joining across it", () => {
    // 2000 points with values missing at 600..699 (a 100-point gap).
    const data: DataPoint<number | null>[] = Array.from({ length: 2000 }, (_, i) => ({
      time: i * 1000,
      value: i >= 600 && i < 700 ? null : Math.sin(i * 0.1) * 100,
    }));
    const result = lttb(data, 200);
    // One null survives, between the last point before the gap and the
    // first point after it.
    const nullAt = result.points.findIndex((p) => p.value === null);
    expect(nullAt).toBeGreaterThan(0);
    expect(result.points.filter((p) => p.value === null).length).toBe(1);
    expect(result.originalIndices[nullAt - 1]).toBe(599);
    expect(result.originalIndices[nullAt]).toBe(600);
    expect(result.originalIndices[nullAt + 1]).toBe(700);
    // No segment between two drawn points spans the gap.
    for (let i = 1; i < result.points.length; i++) {
      if (result.points[i].value === null || result.points[i - 1].value === null) continue;
      const a = result.originalIndices[i - 1];
      const b = result.originalIndices[i];
      expect(a < 600 && b >= 700).toBe(false);
    }
    // Still decimated to about the target.
    expect(result.points.length).toBeLessThanOrEqual(203);
  });

  it("stays near the target when values alternate with nulls", () => {
    const data: DataPoint<number | null>[] = Array.from({ length: 100_000 }, (_, i) => ({
      time: i,
      value: i % 2 === 0 ? Math.sin(i * 0.001) : null,
    }));
    const result = lttb(data, 800);
    expect(result.points.length).toBeLessThanOrEqual(801);
    expect(result.points.length).toBeGreaterThan(700);
  });

  it("stays near the target with many short stretches", () => {
    // 10,000 stretches of 10 values, each followed by one null.
    const data: DataPoint<number | null>[] = Array.from({ length: 110_000 }, (_, i) => ({
      time: i,
      value: i % 11 === 10 ? null : Math.cos(i * 0.01),
    }));
    const result = lttb(data, 800);
    expect(result.points.length).toBeLessThanOrEqual(801);
  });

  it("stays near the target with as many wide gaps as fit", () => {
    // Stretches of 5 values separated by gaps of exactly the kept width.
    const target = 100;
    const n = 20_000;
    const minGap = Math.ceil((2 * n) / target);
    const period = 5 + minGap;
    const data: DataPoint<number | null>[] = Array.from({ length: n }, (_, i) => ({
      time: i,
      value: i % period < 5 ? i : null,
    }));
    const result = lttb(data, target);
    expect(result.points.length).toBeLessThanOrEqual(target + 1);
    // Every gap is kept as a break.
    const gaps = Math.floor((n - 1) / period);
    expect(result.points.filter((p) => p.value === null).length).toBe(gaps);
  });

  it("gives identical output to plain LTTB when there are only leading nulls", () => {
    const data: DataPoint<number | null>[] = Array.from({ length: 1000 }, (_, i) => ({
      time: i,
      value: i < 20 ? null : Math.cos(i * 0.05) * 10 + i * 0.01,
    }));
    const result = lttb(data, 100);
    expect(result.points.length).toBe(100);
    expect(result.points.every((p) => p.value !== null)).toBe(true);
    expect(result.originalIndices[0]).toBe(20);
    expect(result.originalIndices[99]).toBe(999);
  });

  it("returns empty for empty input", () => {
    const result = lttb([], 10);
    expect(result.points.length).toBe(0);
    expect(result.originalIndices.length).toBe(0);
  });
});

describe("decimateCandles", () => {
  function makeCandles(count: number): CandleData[] {
    return Array.from({ length: count }, (_, i) => ({
      time: i * 86400000,
      open: 100 + i,
      high: 102 + i,
      low: 98 + i,
      close: 101 + i,
      volume: 1000 * (i + 1),
    }));
  }

  it("returns original slice if within maxBars", () => {
    const candles = makeCandles(50);
    const result = decimateCandles(candles, 0, 50, 100);
    expect(result.candles.length).toBe(50);
    expect(result.originalIndices.length).toBe(50);
    expect(result.originalIndices[0]).toBe(0);
    expect(result.originalIndices[49]).toBe(49);
  });

  it("reduces to maxBars count", () => {
    const candles = makeCandles(1000);
    const result = decimateCandles(candles, 0, 1000, 200);
    expect(result.candles.length).toBe(200);
    expect(result.originalIndices.length).toBe(200);
  });

  it("preserves OHLCV extremes in buckets", () => {
    const candles = makeCandles(100);
    const result = decimateCandles(candles, 0, 100, 10);
    // Each bucket of 10 candles: high should be max of bucket, low should be min
    expect(result.candles[0].open).toBe(candles[0].open);
    expect(result.candles[0].close).toBe(candles[9].close);
    expect(result.candles[0].high).toBeGreaterThanOrEqual(candles[0].high);
    expect(result.candles[0].low).toBeLessThanOrEqual(candles[9].low);
  });

  it("sums volume across bucket", () => {
    const candles = makeCandles(10);
    const result = decimateCandles(candles, 0, 10, 2);
    const firstBucketVolume = candles.slice(0, 5).reduce((s, c) => s + c.volume, 0);
    expect(result.candles[0].volume).toBe(firstBucketVolume);
  });

  it("clamps out-of-range indices instead of throwing on undefined candle", () => {
    // The viewport can lag a setCandles call by a frame, leaving the renderer
    // requesting a range past the data. Reading `candles[bStart].open` would
    // crash without the clamp.
    const candles = makeCandles(50);
    expect(() => decimateCandles(candles, 0, 200, 20)).not.toThrow();
    const past = decimateCandles(candles, 60, 200, 20);
    expect(past.candles).toEqual([]);
    expect(past.originalIndices.length).toBe(0);
    const overshoot = decimateCandles(candles, 0, 200, 20);
    expect(overshoot.candles.length).toBe(20);
    for (let i = 0; i < overshoot.originalIndices.length; i++) {
      expect(overshoot.originalIndices[i]).toBeLessThan(50);
    }
  });

  it("originalIndices are monotonic, in-range, and land inside each bucket", () => {
    const candles = makeCandles(100);
    const result = decimateCandles(candles, 10, 90, 8);
    // 8 buckets across range [10, 90)
    expect(result.candles.length).toBe(8);
    for (let i = 0; i < result.originalIndices.length; i++) {
      const idx = result.originalIndices[i];
      expect(idx).toBeGreaterThanOrEqual(10);
      expect(idx).toBeLessThan(90);
      if (i > 0) {
        expect(idx).toBeGreaterThan(result.originalIndices[i - 1]);
      }
    }
  });
});

describe("getDecimationTarget", () => {
  it("returns 0 when no decimation needed", () => {
    expect(getDecimationTarget(100, 800)).toBe(0);
  });

  it("returns target when too many points", () => {
    const target = getDecimationTarget(5000, 800);
    expect(target).toBe(800);
    expect(target).toBeLessThan(5000);
  });
});
