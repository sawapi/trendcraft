/**
 * Indicators that branch on the sign of a price move, or compare a move with a
 * threshold, must not act on floating-point rounding.
 */
import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../types";
import { createAwesomeOscillator } from "../incremental/momentum/awesome-oscillator";
import { createWeisWave } from "../incremental/volume/weis-wave";
import { awesomeOscillator } from "../momentum/awesome-oscillator";
import { weisWave } from "../volume/weis-wave";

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

type Streaming = {
  next(c: NormalizedCandle): { value: unknown };
  peek(c: NormalizedCandle): { value: unknown };
};

const streamed = (indicator: Streaming, candles: NormalizedCandle[]) =>
  candles.map((c) => {
    const peeked = indicator.peek(c).value;
    const { value } = indicator.next(c);
    expect(peeked).toEqual(value);
    return value;
  });

describe("Awesome Oscillator", () => {
  it("reads exactly 0 on identical bars, at any price", () => {
    for (const price of [0.07, 1.1, 66.04, 123.45, 98765.43]) {
      const candles = toCandles(Array<Hlc>(60).fill([price, price, price]));
      const values = awesomeOscillator(candles).map((p) => p.value);
      expect(values.slice(33)).toEqual(Array(27).fill(0));
      expect(streamed(createAwesomeOscillator(), candles)).toEqual(values);
    }
  });

  it("keeps a one-tick move", () => {
    const flat = Array<Hlc>(40).fill([98765.43, 98765.43, 98765.43]);
    const candles = toCandles([...flat, [98765.44, 98765.44, 98765.44]]);
    expect(awesomeOscillator(candles)[40].value).toBeCloseTo(0.01 / 5 - 0.01 / 34, 6);
    expect(streamed(createAwesomeOscillator(), candles)[40]).toBeGreaterThan(0.001);
  });
});

describe("Weis Wave threshold", () => {
  const directions = (prices: number[], method: "close" | "highlow", threshold: number) => {
    const candles = toCandles(prices.map((p): Hlc => [p, p, p]));
    const batch = weisWave(candles, { method, threshold }).map((p) => p.value);
    const stream = streamed(createWeisWave({ method, threshold }), candles);
    // The stream cannot know the first bar's direction yet
    expect(stream.slice(1)).toEqual(batch.slice(1));
    return batch.map((v) => v.direction);
  };

  it.each(["close", "highlow"] as const)("%s: a move of exactly the threshold continues", (m) => {
    // The computed differences are 0.020000000000010232, just over 0.02
    expect(66.01 - 65.99).toBeGreaterThan(0.02);
    expect(directions([65.96, 66.01, 65.99], m, 0.02)).toEqual(["up", "up", "up"]);
    expect(directions([66.05, 65.99, 66.01], m, 0.02)).toEqual(["down", "down", "down"]);
    // The rounding error follows the larger of the two prices
    expect(170.49 - 0.6).toBeGreaterThan(169.89);
    expect(directions([170.48, 170.49, 0.6], m, 169.89)).toEqual(["up", "up", "up"]);
  });

  it.each(["close", "highlow"] as const)("%s: a move one tick larger reverses", (m) => {
    expect(directions([65.96, 66.01, 65.98], m, 0.02)).toEqual(["up", "up", "down"]);
    expect(directions([66.05, 65.99, 66.02], m, 0.02)).toEqual(["down", "down", "up"]);
  });
});
