/**
 * Klinger and Weis Wave take a bar's direction from a sum of its prices. Bars
 * with equal sums must read as unchanged even when the computed values land on
 * different sides of a rounding step.
 */
import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../types";
import { createKlinger } from "../incremental/volume/klinger";
import { createWeisWave } from "../incremental/volume/weis-wave";
import { klinger } from "../volume/klinger";
import { weisWave } from "../volume/weis-wave";

type Hlc = [high: number, low: number, close: number];

const toCandles = (bars: Hlc[], volumes = [1000]): NormalizedCandle[] =>
  bars.map(([high, low, close], i) => ({
    time: 1_700_000_000_000 + i * 86_400_000,
    open: close,
    high,
    low,
    close,
    volume: volumes[i % volumes.length],
  }));

function streamed<T>(
  indicator: {
    next(c: NormalizedCandle): { value: T };
    peek(c: NormalizedCandle): { value: T };
  },
  candles: NormalizedCandle[],
): T[] {
  return candles.map((c) => {
    const peeked = indicator.peek(c).value;
    const { value } = indicator.next(c);
    expect(peeked).toEqual(value);
    return value;
  });
}

const periods = { shortPeriod: 2, longPeriod: 3, signalPeriod: 2 };
const kvo = (candles: NormalizedCandle[]) => {
  const batch = klinger(candles, periods).map((p) => p.value);
  expect(streamed(createKlinger(periods), candles)).toEqual(batch);
  return batch.map((v) => v.kvo);
};
const waves = (candles: NormalizedCandle[], threshold = 0) => {
  const options = { method: "highlow", threshold } as const;
  const batch = weisWave(candles, options).map((p) => p.value);
  // The stream cannot know the first bar's direction yet, so compare from the second
  expect(streamed(createWeisWave(options), candles).slice(1)).toEqual(batch.slice(1));
  return batch;
};

describe("Klinger: bars with the same high + low + close", () => {
  // 198.33 both, computed one rounding step apart
  const a: Hlc = [66.15, 66.07, 66.11];
  const b: Hlc = [66.17, 66.06, 66.1];
  const sum = ([h, l, c]: Hlc) => h + l + c;
  const [low, high] = sum(a) < sum(b) ? [a, b] : [b, a];

  it("stimulus: the computed sums differ, by rounding only", () => {
    expect(sum(high)).toBeGreaterThan(sum(low));
    expect(sum(high) - sum(low)).toBeLessThan(1e-12);
  });

  it("counts them as unchanged, which is down", () => {
    const volumes = [1000, 3000];
    const bars = toCandles(
      Array.from({ length: 12 }, (_, i) => (i % 2 ? high : low)),
      volumes,
    );
    // Every bar is down, so the volume force is never positive
    const flow = (candles: NormalizedCandle[]) => {
      let cm = candles[0].high - candles[0].low;
      let trend = 1;
      return candles.map((c, i) => {
        if (i === 0) return 0;
        const dm = c.high - c.low;
        cm = trend === -1 ? cm + dm : dm;
        trend = -1;
        return -c.volume * Math.abs(2 * (dm / cm) - 1) * 100;
      });
    };
    const ema = (values: number[], period: number) => {
      const out: (number | null)[] = [];
      let prev = values.slice(0, period).reduce((s, v) => s + v, 0) / period;
      values.forEach((v, i) => {
        if (i >= period) prev += (v - prev) * (2 / (period + 1));
        out.push(i < period - 1 ? null : prev);
      });
      return out;
    };
    const vf = flow(bars);
    const [short, long] = [ema(vf, 2), ema(vf, 3)];
    kvo(bars).forEach((value, i) => {
      if (i < 2) expect(value).toBeNull();
      else expect(value).toBeCloseTo((short[i] as number) - (long[i] as number), 6);
    });
  });

  it.each([
    [0.00000001, 0.00000002],
    [98765.43, 98765.44],
    [1e11, 1e11 + 0.01],
  ])("still counts the move from %d to %d as up", (from, to) => {
    const step = (p: number): Hlc => [p, p - p / 100, p];
    const values = kvo(toCandles([step(from), step(from), step(from), step(to)]));
    // The reversal puts the whole volume of the bar up: a volume force of +100,000.
    // Counted as down, the value would stay near 5,555.
    expect(values[3]).toBeCloseTo(27_777.78, 1);
  });
});

describe("Weis Wave highlow: bars with the same midpoint", () => {
  const mid = ([h, l]: Hlc) => (h + l) / 2;
  /** Two bars with one midpoint in cents, the second computed lower. */
  const [upper, lower] = ((): [Hlc, Hlc] => {
    for (let cents = 6600; cents < 6700; cents++) {
      for (let r = 1; r < 10; r++) {
        const x: Hlc = [(cents + r) / 100, (cents - r) / 100, cents / 100];
        const y: Hlc = [(cents + r + 1) / 100, (cents - r - 1) / 100, cents / 100];
        if (mid(x) > mid(y)) return [x, y];
      }
    }
    throw new Error("no tie found");
  })();

  it("stimulus: the computed midpoints differ, by rounding only", () => {
    expect(mid(upper)).toBeGreaterThan(mid(lower));
    expect(mid(upper) - mid(lower)).toBeLessThan(1e-12);
  });

  it("does not end an up wave", () => {
    const values = waves(toCandles([[60, 59, 60], upper, lower, upper, lower]));
    expect(values.map((v) => v.direction)).toEqual(Array(5).fill("up"));
    expect(values[4].waveVolume).toBe(5000);
  });

  it("does not end a down wave", () => {
    const values = waves(toCandles([[70, 69, 70], lower, upper, lower, upper]));
    expect(values.map((v) => v.direction)).toEqual(Array(5).fill("down"));
    expect(values[4].waveVolume).toBe(5000);
  });

  it("does not set the first direction", () => {
    expect(waves(toCandles([upper, lower]))[1]).toEqual({ waveVolume: 2000, direction: "up" });
  });

  it("still ends a wave on a one-tick move", () => {
    const tick = (p: number): Hlc => [p, p, p];
    const values = waves(toCandles([98765.42, 98765.43, 98765.42].map(tick)));
    expect(values[2]).toEqual({ waveVolume: 1000, direction: "down" });
  });
});
