import { describe, expect, it } from "vitest";
import type { BacktestOptions } from "../../types";
import { runBacktest } from "../engine";
import { runBacktestScaled } from "../scaled-entry";
import { at, makeCandles, never } from "./step-candles";

const INTRADAY: BacktestOptions = {
  capital: 100_000,
  fillMode: "same-bar-close",
  slTpMode: "intraday",
};

// Bars 0-1 flat at 100; the entry fills at bar 1's close (100).
const FLAT = [
  { o: 100, h: 100, l: 100, c: 100 },
  { o: 100, h: 100, l: 100, c: 100 },
];

describe("intraday stops on a bar that gaps through them", () => {
  it("fills a long stop at the open when the bar opens below it", () => {
    const candles = makeCandles([...FLAT, { o: 80, h: 82, l: 79, c: 81 }]);
    const result = runBacktest(candles, at(1), never, { ...INTRADAY, stopLoss: 5 });
    expect(result.trades[0].exitReason).toBe("stopLoss");
    // No trade happened at 95: the first price after the stop is the open.
    expect(result.trades[0].exitPrice).toBe(80);
  });

  it("fills a short stop at the open when the bar opens above it", () => {
    const candles = makeCandles([...FLAT, { o: 120, h: 121, l: 118, c: 119 }]);
    const result = runBacktest(candles, at(1), never, {
      ...INTRADAY,
      direction: "short",
      stopLoss: 5,
    });
    expect(result.trades[0].exitReason).toBe("stopLoss");
    expect(result.trades[0].exitPrice).toBe(120);
  });

  it("still fills at the stop price when the bar opens on the right side of it", () => {
    const candles = makeCandles([...FLAT, { o: 98, h: 99, l: 90, c: 91 }]);
    const result = runBacktest(candles, at(1), never, { ...INTRADAY, stopLoss: 5 });
    expect(result.trades[0].exitPrice).toBe(95);
  });
});

describe("intraday trailing and breakeven stops are not armed by the same bar's high", () => {
  it("checks a trailing stop against the peak of the bars before this one", () => {
    const candles = makeCandles([
      ...FLAT,
      { o: 100, h: 115, l: 100, c: 115 }, // peak 115 → stop 103.5
      { o: 119, h: 120, l: 104, c: 104 }, // low 104 stays above 103.5
      { o: 104, h: 105, l: 100, c: 101 }, // peak 120 → stop 108, opens below it
    ]);
    const result = runBacktest(candles, at(1), never, { ...INTRADAY, trailingStop: 10 });
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0].exitReason).toBe("trailing");
    // Not 108 on bar 3, which assumed the high of 120 came before the low.
    expect(result.trades[0].exitTime).toBe(candles[4].time);
    expect(result.trades[0].exitPrice).toBe(104);
  });

  it("runBacktestScaled trails the same way", () => {
    const candles = makeCandles([
      ...FLAT,
      { o: 100, h: 115, l: 100, c: 115 },
      { o: 119, h: 120, l: 104, c: 104 },
      { o: 104, h: 105, l: 100, c: 101 },
    ]);
    const result = runBacktestScaled(candles, at(1), never, {
      ...INTRADAY,
      trailingStop: 10,
      scaledEntry: { tranches: 2, strategy: "equal", intervalType: "price", priceInterval: -50 },
    });
    expect(result.trades[0].exitReason).toBe("trailing");
    expect(result.trades[0].exitTime).toBe(candles[4].time);
    expect(result.trades[0].exitPrice).toBe(104);
  });

  it("does not fire a breakeven stop on the bar that armed it", () => {
    const candles = makeCandles([
      ...FLAT,
      { o: 100, h: 106, l: 99, c: 103 }, // arms the stop (threshold 105)
      { o: 101, h: 102, l: 99, c: 100 }, // hits it
    ]);
    const result = runBacktest(candles, at(1), never, {
      ...INTRADAY,
      breakevenStop: { threshold: 5 },
    });
    expect(result.trades[0].exitReason).toBe("breakeven");
    expect(result.trades[0].exitTime).toBe(candles[3].time);
    expect(result.trades[0].exitPrice).toBe(100);
  });

  it("still trails from the same bar's high in close-only mode, where the close comes last", () => {
    const candles = makeCandles([
      ...FLAT,
      { o: 100, h: 115, l: 100, c: 115 },
      { o: 119, h: 120, l: 104, c: 104 }, // close 104 is below 120 × 0.9 = 108
    ]);
    const result = runBacktest(candles, at(1), never, {
      ...INTRADAY,
      slTpMode: "close-only",
      trailingStop: 10,
    });
    expect(result.trades[0].exitReason).toBe("trailing");
    expect(result.trades[0].exitTime).toBe(candles[3].time);
    expect(result.trades[0].exitPrice).toBe(104);
  });
});
