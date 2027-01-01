import { describe, expect, it } from "vitest";
import { mulberry32 } from "../../core/random";
import { atr, heikinAshi, resample, runBacktest } from "../../index";
import type { NormalizedCandle } from "../../types";
import { blendCandles } from "../blend-candles";

const DAY = 86_400_000;
/** A repeatable walk; every bar is built from 50 steps */
function walk(seed: number, bars: number, start = 100): NormalizedCandle[] {
  const random = mulberry32(seed);
  const next = () => random() - 0.5;
  let price = start;
  return Array.from({ length: bars }, (_, i) => {
    const open = price;
    let high = price;
    let low = price;
    for (let k = 0; k < 50; k++) {
      price *= Math.exp(next() * 0.01);
      high = Math.max(high, price);
      low = Math.min(low, price);
    }
    return { time: Date.UTC(2024, 0, 1) + i * DAY, open, high, low, close: price, volume: 100 };
  });
}
const a = walk(1, 120);
const b = walk(2, 120, 50);
const ratio = (x = a, y = b) =>
  blendCandles([
    { candles: x, weight: 1 },
    { candles: y, weight: -1 },
  ]);

describe("blendCandles", () => {
  it("calculates open and close exactly", () => {
    ratio().forEach((c, i) => {
      expect(c.open).toBeCloseTo(a[i].open / b[i].open, 10);
      expect(c.close).toBeCloseTo(a[i].close / b[i].close, 10);
    });
  });
  it("keeps high and low outside the body and inside the widest possible bar", () => {
    ratio().forEach((c, i) => {
      expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
      expect(c.high).toBeLessThanOrEqual((a[i].high / b[i].low) * (1 + 1e-12));
      expect(c.low).toBeGreaterThanOrEqual((a[i].low / b[i].high) * (1 - 1e-12));
    });
  });
  it("marks the first five bars, where only the body is known", () => {
    expect(
      ratio()
        .map((c) => c.highLow)
        .slice(0, 7),
    ).toEqual(["body", "body", "body", "body", "body", "estimated", "estimated"]);
  });
  it("turns over when the parts are swapped", () => {
    const x = ratio();
    const y = ratio(b, a);
    x.forEach((c, i) => expect(y[i].low).toBeCloseTo(1 / c.high, 10));
  });
  it("uses only the shared bars", () => {
    const out = ratio(
      a,
      b.filter((_, i) => i % 7 !== 3),
    );
    expect(out.length).toBe(b.filter((_, i) => i % 7 !== 3).length);
    expect(
      ratio(
        a,
        b.map((c) => ({ ...c, time: c.time + 3_600_000 })),
      ),
    ).toEqual([]);
  });
  it("does not change earlier bars when later ones arrive", () => {
    expect(ratio(a.slice(0, 80), b.slice(0, 80))).toEqual(ratio().slice(0, 80));
  });
  it("adds a spread that may go below zero", () => {
    const out = blendCandles(
      [
        { candles: a, weight: 1 },
        { candles: a, weight: -1.5 },
      ],
      { mode: "sum" },
    );
    expect(out.at(-1)?.close).toBeCloseTo((a.at(-1)?.close ?? 0) * -0.5, 10);
    expect(atr(out, { period: 14 }).at(-1)?.value).toBeGreaterThan(0);
  });
  it("estimates high and low from the ranges and moves of the parts", () => {
    // Worked out apart from this code, from the same candles
    const spread = blendCandles(
      [
        { candles: a, weight: 1 },
        { candles: b, weight: -1.5 },
      ],
      { mode: "sum" },
    );
    const product = ratio();
    for (const [candles, i, high, low] of [
      [product, 60, 2.034952, 1.94612],
      [product, 90, 2.334175, 2.257],
      [product, 110, 3.118747, 3.01731],
      [spread, 60, 24.232957, 20.445414],
      [spread, 90, 32.444219, 30.134455],
      [spread, 110, 55.80279, 52.792734],
    ] as const) {
      expect(candles[i].high).toBeCloseTo(high, 5);
      expect(candles[i].low).toBeCloseTo(low, 5);
    }
  });
  it("never lets the estimate cut into the body", () => {
    // The parts always move together, so they are expected to cancel out. On the last bar they part
    const day = (i: number, close: number) => ({
      time: Date.UTC(2024, 0, 1) + i * DAY,
      open: 100,
      high: Math.max(100, close) + 1,
      low: Math.min(100, close) - 1,
      close,
      volume: 0,
    });
    const x = Array.from({ length: 12 }, (_, i) => day(i, i % 2 ? 110 : 90));
    const y = x.map((c, i) => (i === 11 ? day(i, 91) : c));
    const bar = ratio(x, y)[11];
    expect(bar.high).toBeCloseTo(110 / 91, 10);
    expect(bar.low).toBeCloseTo(1, 10);
  });
  it("leaves volume at 0", () => {
    expect(ratio().every((c) => c.volume === 0)).toBe(true);
  });
  it("widens a part whose high is below its body to the body", () => {
    const broken = a.map((c, i) => (i % 9 === 0 ? { ...c, high: c.low } : c));
    const widened = a.map((c, i) => (i % 9 === 0 ? { ...c, high: Math.max(c.open, c.close) } : c));
    expect(ratio(broken)).toEqual(ratio(widened));
  });
  it("comes close to the real range of a ratio", () => {
    // Two parts that share part of every step, and the ratio followed step by step
    const random = mulberry32(7);
    const next = () => random() - 0.5;
    const x: NormalizedCandle[] = [];
    const y: NormalizedCandle[] = [];
    const real: NormalizedCandle[] = [];
    let p = 100;
    let q = 50;
    for (let i = 0; i < 400; i++) {
      const bars = [p, q, p / q].map((v) => ({
        time: Date.UTC(2024, 0, 1) + i * DAY,
        open: v,
        high: v,
        low: v,
        close: v,
        volume: 0,
      }));
      for (let k = 0; k < 200; k++) {
        const shared = next() * 0.01;
        p *= Math.exp(shared + next() * 0.007);
        q *= Math.exp(shared + next() * 0.007);
        [p, q, p / q].forEach((v, j) => {
          bars[j].high = Math.max(bars[j].high, v);
          bars[j].low = Math.min(bars[j].low, v);
          bars[j].close = v;
        });
      }
      x.push(bars[0]);
      y.push(bars[1]);
      real.push(bars[2]);
    }
    const range = (c: NormalizedCandle[]) => c.slice(50).reduce((s, b) => s + b.high - b.low, 0);
    const built = ratio(x, y);
    expect(Math.abs(range(built) / range(real) - 1)).toBeLessThan(0.1);
    // High by high and low by low is far off on the same bars
    const byField = x.map((b, i) => {
      const body = [b.open / y[i].open, b.close / y[i].close];
      return {
        ...b,
        high: Math.max(b.high / y[i].high, ...body),
        low: Math.min(b.low / y[i].low, ...body),
      };
    });
    expect(range(byField) / range(real)).toBeLessThan(0.75);
  });
  it("rejects bad input", () => {
    expect(() => blendCandles([{ candles: a, weight: 1 }])).toThrow("at least two parts");
    expect(() =>
      blendCandles([
        { candles: a, weight: 0 },
        { candles: b, weight: 1 },
      ]),
    ).toThrow("weight");
    expect(() =>
      blendCandles([
        { candles: a, weight: 1 },
        { candles: b, weight: Number.NaN },
      ]),
    ).toThrow("weight");
    expect(() =>
      blendCandles(
        [
          { candles: a, weight: 1 },
          { candles: b, weight: -1 },
        ],
        // @ts-expect-error not a mode
        { mode: "ratio" },
      ),
    ).toThrow("mode");
    expect(() =>
      ratio(
        a,
        b.map((c) => ({ ...c, low: 0 })),
      ),
    ).toThrow("above 0");
  });
  it("works with the rest of the library; the mark is lost in resample", () => {
    const r = ratio();
    expect(heikinAshi(r).length).toBe(r.length);
    expect("highLow" in resample(r, "weekly")[5]).toBe(false);
    expect(
      runBacktest(
        r,
        () => true,
        () => false,
        { capital: 1000 },
      ).trades.length,
    ).toBeGreaterThan(0);
  });
});
