/**
 * Bars that share a typical price must read as "no change" even when the
 * computed values land on different sides of a rounding step.
 */

import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../types";
import { createCci } from "../incremental/momentum/cci";
import { createMfi } from "../incremental/volume/mfi";
import { cci } from "../momentum/cci";
import { mfi } from "../volume/mfi";

type Hlc = [high: number, low: number, close: number];

const toCandles = (bars: Hlc[]): NormalizedCandle[] =>
  bars.map(([high, low, close], i) => ({
    time: 1_700_000_000_000 + i * 86_400_000,
    open: close,
    high,
    low,
    close,
    volume: 1000,
  }));

const typical = (c: NormalizedCandle) => (c.high + c.low + c.close) / 3;

const streamed = (
  indicator: {
    next(c: NormalizedCandle): { value: number | null };
    peek(c: NormalizedCandle): { value: number | null };
  },
  candles: NormalizedCandle[],
) =>
  candles.map((c) => {
    const peeked = indicator.peek(c).value;
    const value = indicator.next(c).value;
    expect(peeked).toBe(value);
    return value;
  });

/** Two bars with the same high + low + close in cents whose computed typical prices differ. */
function findTie(): [Hlc, Hlc] {
  for (let cents = 6600; cents < 6700; cents++) {
    const a: Hlc = [(cents + 4) / 100, (cents - 4) / 100, cents / 100];
    const b: Hlc = [(cents + 6) / 100, (cents - 5) / 100, (cents - 1) / 100];
    const [ca, cb] = toCandles([a, b]);
    if (typical(ca) > typical(cb)) return [a, b];
  }
  throw new Error("no tie found");
}

describe("typical prices one rounding step apart", () => {
  const [a, b] = findTie();
  const alternating = toCandles(Array.from({ length: 40 }, (_, i) => (i % 2 ? b : a)));

  it("stimulus: the computed prices differ, by rounding only", () => {
    const [x, y] = alternating.map(typical);
    expect(x).not.toBe(y);
    expect(Math.abs(x - y)).toBeLessThan(1e-12);
  });

  it("add no money flow: MFI reads neutral", () => {
    // unequal volumes, so that ties read as moves would not cancel out to 50
    const bars = alternating.map((c, i) => ({ ...c, volume: i % 2 ? 3000 : 1000 }));
    const batch = mfi(bars, { period: 14 }).map((p) => p.value);
    expect(batch.slice(14)).toEqual(Array(26).fill(50));
    expect(streamed(createMfi({ period: 14 }), bars)).toEqual(batch);
  });

  it("a tie next to real moves leaves the MFI of the real moves", () => {
    // up, tie, down: with period 3 only the two real moves count
    const bars = toCandles([[65, 65, 65], a, b, [65, 65, 65]]);
    const up = typical(bars[1]);
    const down = typical(bars[3]);
    const expected = (100 * up) / (up + down);
    expect(mfi(bars, { period: 3 })[3].value).toBeCloseTo(expected, 9);
    expect(streamed(createMfi({ period: 3 }), bars)[3]).toBeCloseTo(expected, 9);
  });

  it("form a flat window: CCI reads 0", () => {
    const batch = cci(alternating, { period: 20 }).map((p) => p.value);
    expect(batch.slice(19)).toEqual(Array(21).fill(0));
    expect(streamed(createCci({ period: 20 }), alternating)).toEqual(batch);
  });
});

describe("MFI next to the tolerance", () => {
  it.each([
    [0.00000001, 0.00000002],
    [98765.43, 98765.44],
    [1e11, 1e11 + 0.01],
  ])("counts the move from %d to %d", (from, to) => {
    const up = toCandles([from, to].map((p): Hlc => [p, p, p]));
    const down = toCandles([to, from].map((p): Hlc => [p, p, p]));
    expect(mfi(up, { period: 1 })[1].value).toBe(100);
    expect(mfi(down, { period: 1 })[1].value).toBe(0);
    expect(streamed(createMfi({ period: 1 }), up)[1]).toBe(100);
    expect(streamed(createMfi({ period: 1 }), down)[1]).toBe(0);
  });

  it("reads neutral when the sum of a flat bar's prices overflows", () => {
    const bars = toCandles([1e308, 1e308].map((p): Hlc => [p, p, p]));
    expect(mfi(bars, { period: 1 })[1].value).toBe(50);
    expect(streamed(createMfi({ period: 1 }), bars)[1]).toBe(50);
  });
});

describe("CCI of a constant price", () => {
  it.each([2, 5, 14, 20, 100, 500])("reads 0 for period %d at any price", (period) => {
    for (const price of [0.07, 1.1, 66.06, 123.45, 98765.43]) {
      const bars = toCandles(Array.from({ length: period + 5 }, () => [price, price, price]));
      const batch = cci(bars, { period }).map((p) => p.value);
      expect(batch.slice(period - 1)).toEqual(Array(6).fill(0));
      expect(streamed(createCci({ period }), bars)).toEqual(batch);
    }
  });

  it("reads 0 once the last moving bar leaves the window", () => {
    const bars = toCandles(
      Array.from(
        { length: 60 },
        (_, i): Hlc =>
          i < 30 ? [70 + i * 0.37, 60 + i * 0.13, 65.01 + i * 0.29] : [66.1, 66.02, 66.06],
      ),
    );
    for (const values of [
      cci(bars, { period: 20 }).map((p) => p.value),
      streamed(createCci({ period: 20 }), bars),
    ]) {
      expect(values[48]).not.toBe(0);
      expect(values.slice(49)).toEqual(Array(11).fill(0));
    }
  });

  it("keeps a move of one small tick", () => {
    const bars = toCandles(
      Array.from({ length: 20 }, (_, i): Hlc => {
        const p = i === 19 ? 98765.44 : 98765.43;
        return [p, p, p];
      }),
    );
    expect(cci(bars, { period: 20 })[19].value).toBeGreaterThan(600);
    expect(streamed(createCci({ period: 20 }), bars)[19]).toBeGreaterThan(600);
  });
});
