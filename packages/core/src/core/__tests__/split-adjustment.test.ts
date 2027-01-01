import { describe, expect, it } from "vitest";
import type { Candle } from "../../types";
import { validateCandles } from "../../validation";
import { adjustForSplits, type StockSplit } from "../split-adjustment";

const day = (d: number) => Date.UTC(2024, 0, d);
const bar = (time: number | string, price: number, volume = 1000): Candle => ({
  time,
  open: price,
  high: price * 1.25,
  low: price * 0.75,
  close: price * 1.125,
  volume,
});

describe("adjustForSplits", () => {
  it("puts the bars before a split in new shares and leaves the rest", () => {
    const candles = [bar(day(1), 400), bar(day(2), 440), bar(day(3), 108, 4000)];
    const out = adjustForSplits(candles, [{ time: "2024-01-03", from: 1, to: 4 }]);
    expect(out).toEqual([bar(day(1), 100, 4000), bar(day(2), 110, 4000), bar(day(3), 108, 4000)]);
  });

  it("raises the prices before a reverse split and does not round volume", () => {
    const out = adjustForSplits(
      [bar(day(1), 0.5, 7), bar(day(2), 10)],
      [{ time: day(2), from: 20, to: 1 }],
    );
    expect(out[0]).toEqual(bar(day(1), 10, 7 / 20));
  });

  it("combines several splits, in any order, also two at the same time", () => {
    const candles = [bar(day(1), 600), bar(day(2), 300), bar(day(3), 50)];
    const splits: StockSplit[] = [
      { time: day(3), from: 1, to: 3 },
      { time: day(2), from: 1, to: 2 },
      { time: day(3), from: 1, to: 2 },
    ];
    const closes = (s: StockSplit[]) => adjustForSplits(candles, s).map((c) => c.close);
    expect(closes(splits)).toEqual([56.25, 56.25, 56.25]);
    expect(closes([...splits].reverse())).toEqual([56.25, 56.25, 56.25]);
  });

  it("applies a split after the last candle to all, and one before the first to none", () => {
    const candles = [bar(day(2), 100), bar(day(3), 100)];
    const price = (time: number) =>
      adjustForSplits(candles, [{ time, from: 1, to: 2 }]).map((c) => c.open);
    expect(price(day(9))).toEqual([50, 50]);
    expect(price(day(1))).toEqual([100, 100]);
    expect(price(day(2))).toEqual([100, 100]);
  });

  it("returns new candles in time order and keeps the input", () => {
    const candles = [bar("2024-01-02", 50), bar("2024-01-01", 100)];
    const before = structuredClone(candles);
    const splits = [{ time: "2024-01-02", from: 1, to: 2 }];
    const out = adjustForSplits(candles, splits);
    expect(out.map((c) => [c.time, c.open])).toEqual([
      [day(1), 50],
      [day(2), 50],
    ]);
    expect(candles).toEqual(before);

    const normalized = adjustForSplits(out, []);
    expect(normalized).toEqual(out);
    expect(normalized[0]).not.toBe(out[0]);
    expect(adjustForSplits([], splits)).toEqual([]);
  });

  it("refuses a split it cannot read", () => {
    const run = (split: unknown) => () => adjustForSplits([], [split as StockSplit]);
    const refusal = "Split at index 0 needs a time and positive from and to";
    expect(run({ time: day(1), from: 0, to: 1 })).toThrow(refusal);
    expect(run({ time: day(1), from: 1, to: -2 })).toThrow("1, -2)");
    expect(run({ time: day(1), from: -1, to: -2 })).toThrow(refusal);
    expect(run({ time: day(1), from: 1, to: 0 })).toThrow(refusal);
    expect(run({ time: day(1), from: 1 })).toThrow("1, undefined)");
    expect(run({ time: day(1), from: 1, to: Number.POSITIVE_INFINITY })).toThrow(refusal);
    expect(run({ time: day(1), from: Number.POSITIVE_INFINITY, to: 1 })).toThrow(refusal);
    expect(run({ time: "soon", from: 1, to: 2 })).toThrow("Invalid time format");
    expect(run({ time: Number.NaN, from: 1, to: 2 })).toThrow(refusal);
  });
});

describe("validateCandles with a list of splits", () => {
  // Prices drift a little each day; a 1-for-20 reverse split comes on day 15
  // with a fall of almost a half on the same day (x10.5, not x20).
  const raw = Array.from({ length: 30 }, (_, i) => {
    const price = (i < 14 ? 1 : 10.5) * (1 + 0.01 * Math.sin(i));
    return { time: day(i + 1), open: price, high: price, low: price, close: price, volume: 1000 };
  });
  const split: StockSplit = { time: day(15), from: 20, to: 1 };
  const check = (candles: Candle[], splits: StockSplit[]) =>
    validateCandles(candles, { splits }).warnings.filter((w) => w.category === "split");

  it("warns about a split the data is not adjusted for", () => {
    const found = check(raw, [split]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: "warning", index: 14, time: day(15) });
    expect(found[0].message).toContain("Not adjusted for the 1-for-20 split at index 14");
  });

  it("is quiet once the data is adjusted", () => {
    expect(check(adjustForSplits(raw, [split]), [split])).toEqual([]);
  });

  it.each([14, 16])("finds the split when its time is a bar off (day %i)", (d) => {
    const found = check(raw, [{ ...split, time: day(d) }]);
    expect(found).toHaveLength(1);
    expect(found[0].time).toBe(day(15));
  });

  it("takes a move nearer to the split than to none as unadjusted", () => {
    // A 4-for-1 split: half-way, on a log scale, is a fall to a half.
    const quarter = (open: number) =>
      check([bar(day(1), 80), { ...bar(day(2), 1), open }], [{ time: day(2), from: 1, to: 4 }]);
    expect(quarter(48)).toEqual([]); // close 90 -> open 48, x0.53
    expect(quarter(42)).toHaveLength(1); // x0.47
  });

  it("reports only the split that is missing", () => {
    const earlier: StockSplit = { time: day(5), from: 1, to: 3 };
    const candles = adjustForSplits(raw, [split]).map((c) =>
      c.time < day(5)
        ? { ...c, open: c.open * 3, close: c.close * 3, high: c.high * 3, low: c.low * 3 }
        : c,
    );
    expect(check(candles, [split, earlier]).map((w) => w.time)).toEqual([day(5)]);
  });

  it("takes splits between the same two bars together", () => {
    const both: StockSplit[] = [
      { time: day(15), from: 500, to: 1 },
      { time: day(15), from: 1, to: 25 },
    ];
    expect(check(raw, both)).toHaveLength(1);
    expect(check(raw, [both[0], { time: day(15), from: 1, to: 500 }])).toEqual([]);
  });

  it("skips splits that it cannot judge", () => {
    expect(check(raw, [{ time: day(1), from: 20, to: 1 }])).toEqual([]);
    expect(check(raw, [{ time: day(31), from: 20, to: 1 }])).toEqual([]);
    // 11-for-10 on a day with a 6% fall: an ordinary move is as large
    const small = [bar(day(1), 100), { ...bar(day(2), 1), open: 105 }];
    expect(check(small, [{ time: day(2), from: 10, to: 11 }])).toEqual([]);
    const sixForFive = [bar(day(1), 80), { ...bar(day(2), 1), open: 75 }];
    expect(check(sixForFive, [{ time: day(2), from: 5, to: 6 }])).toEqual([]);
    const fiveForFour = [bar(day(1), 80), { ...bar(day(2), 1), open: 72 }];
    expect(check(fiveForFour, [{ time: day(2), from: 4, to: 5 }])).toHaveLength(1);
  });

  it("gives the input position of bars that are out of order, past bad rows", () => {
    const bad = { ...raw[0], close: Number.NaN };
    const found = check([raw[20], bad, ...raw.slice(0, 20)], [split]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ index: 16, time: day(15) });
  });

  it("looks past bars without a price", () => {
    const empty = { ...raw[14], time: day(15) - 1000, open: 0, close: 0 };
    const found = check([...raw.slice(0, 14), empty, ...raw.slice(14)], [split]);
    expect(found.map((w) => w.index)).toEqual([15]);
  });

  it("throws on a split it cannot read", () => {
    expect(() => check(raw, [{ time: day(15), from: 20, to: 0 }])).toThrow("20, 0)");
  });
});
