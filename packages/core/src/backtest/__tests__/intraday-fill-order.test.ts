/**
 * `slTpMode: "intraday"`: fills on one bar happen in an order the price can take.
 */

import { describe, expect, it } from "vitest";
import type { BacktestOptions, BacktestResult } from "../../types";
import { runBacktest } from "../engine";
import { runBacktestScaled } from "../scaled-entry";
import { at, makeCandles, never } from "./step-candles";

const FLAT = { o: 100, h: 100, l: 100, c: 100 };
/** Signal on bar 1; long from 100 on bar 2's open or bar 1's close. */
const ENTRY = [FLAT, FLAT, FLAT];
const fills = (result: BacktestResult) =>
  result.trades.map((t) => [t.exitReason, Number(t.exitPrice.toFixed(6))]);

describe.each(["next-bar-open", "same-bar-close"] as const)("partial exits (%s)", (fillMode) => {
  const base: BacktestOptions = { capital: 100_000, fillMode, slTpMode: "intraday" };
  const run = (bar: typeof FLAT, options: Partial<BacktestOptions>) =>
    runBacktest(makeCandles([...ENTRY, bar, FLAT]), at(1), never, { ...base, ...options });
  const rally = { o: 100, h: 111, l: 100, c: 109 };
  const partialTakeProfit = { threshold: 5, sellPercent: 50 };

  it("a partial take profit fills on the way to the full target", () => {
    const result = run(rally, { takeProfit: 10, partialTakeProfit });
    expect(fills(result)).toEqual([
      ["partialTakeProfit", 105],
      ["takeProfit", 110],
    ]);
    expect(result.finalCapital).toBeCloseTo(107_500, 6);
    expect(result.trades[0].mfe).toBeCloseTo(5, 10);
    expect(result.trades[1].mfe).toBeCloseTo(10, 10);
  });

  it("scale-out levels fill nearest first, with the partial take profit and the full target", () => {
    const levels = [
      { threshold: 8, sellPercent: 50 },
      { threshold: 3, sellPercent: 50 },
      { threshold: 20, sellPercent: 50 },
    ];
    expect(fills(run(rally, { takeProfit: 10, partialTakeProfit, scaleOut: { levels } }))).toEqual([
      ["scaleOut", 103],
      ["partialTakeProfit", 105],
      ["scaleOut", 108],
      ["takeProfit", 110],
    ]);
  });

  it("a partial level at or beyond the full target is not taken", () => {
    for (const threshold of [10, 10.5]) {
      const options = { takeProfit: 10, partialTakeProfit: { threshold, sellPercent: 50 } };
      expect(fills(run(rally, options))).toEqual([["takeProfit", 110]]);
    }
  });

  it("a partial level that sells everything leaves nothing for the full target", () => {
    const options = { takeProfit: 10, partialTakeProfit: { threshold: 5, sellPercent: 100 } };
    expect(fills(run(rally, options))).toEqual([["partialTakeProfit", 105]]);
  });

  it("a stop on the bar still comes before every target", () => {
    const options = { takeProfit: 10, partialTakeProfit, stopLoss: 5 };
    expect(fills(run({ ...rally, l: 94 }, options))).toEqual([["stopLoss", 95]]);
  });

  describe("what the open already reaches comes before a stop reached later", () => {
    const gapUp = { o: 112, h: 113, l: 94, c: 95 };

    it("a full target, with the partial levels before it", () => {
      const options = { stopLoss: 5, takeProfit: 10 };
      expect(fills(run(gapUp, options))).toEqual([["takeProfit", 110]]);
      expect(fills(run(gapUp, { ...options, partialTakeProfit }))).toEqual([
        ["partialTakeProfit", 105],
        ["takeProfit", 110],
      ]);
    });

    it("a partial level; the rest goes at the stop", () => {
      const levels = [
        { threshold: 5, sellPercent: 50 },
        { threshold: 12.5, sellPercent: 50 }, // only the high reaches it
      ];
      const result = run(gapUp, { stopLoss: 5, scaleOut: { levels } });
      expect(fills(result)).toEqual([
        ["scaleOut", 105],
        ["stopLoss", 95],
      ]);
      expect(result.finalCapital).toBeCloseTo(100_000, 6);
    });

    it("a short", () => {
      const bar = { o: 88, h: 106, l: 87, c: 105 };
      const options = { direction: "short", stopLoss: 5, takeProfit: 10 } as const;
      expect(fills(run(bar, options))).toEqual([["takeProfit", 90]]);
    });

    it("but a stop the open is beyond comes first", () => {
      const options = { stopLoss: 5, takeProfit: 10 };
      expect(fills(run({ o: 94, h: 111, l: 93, c: 110 }, options))).toEqual([["stopLoss", 94]]);
    });
  });

  it("a short's nearest level is the highest", () => {
    const result = run(
      { o: 100, h: 100, l: 89, c: 91 },
      { direction: "short", takeProfit: 10, partialTakeProfit },
    );
    expect(fills(result)).toEqual([
      ["partialTakeProfit", 95],
      ["takeProfit", 90],
    ]);
  });

  it("runBacktestScaled does the same", () => {
    const result = runBacktestScaled(makeCandles([...ENTRY, rally, FLAT]), at(1), never, {
      ...base,
      takeProfit: 10,
      partialTakeProfit,
      scaledEntry: { tranches: 2, strategy: "equal", intervalType: "price", priceInterval: -50 },
    });
    expect(fills(result)).toEqual([
      ["partialTakeProfit", 105],
      ["takeProfit", 110],
    ]);
  });
});

describe("a queued tranche and the levels its open already reaches", () => {
  // Second tranche queued at the close of 97 (below -2%), bought at the next open.
  const run = (next: typeof FLAT, options: Partial<BacktestOptions>) =>
    runBacktestScaled(
      makeCandles([...ENTRY, { o: 100, h: 100, l: 97, c: 97 }, next, { ...FLAT, c: 100 }]),
      at(1),
      never,
      {
        capital: 100_000,
        slTpMode: "intraday",
        ...options,
        scaledEntry: { tranches: 2, strategy: "equal", intervalType: "price", priceInterval: -2 },
      },
    );

  it("a stop the open gapped through closes the position and cancels the tranche", () => {
    const result = run({ o: 94, h: 99, l: 93, c: 98 }, { stopLoss: 5 });
    expect(fills(result)).toEqual([["stopLoss", 94]]);
    expect(result.trades[0].entryPrice).toBe(100);
    // half the capital lost 6%; the reserve for the tranche came back
    expect(result.finalCapital).toBeCloseTo(97_000, 6);
  });

  it("so does a trailing stop", () => {
    const result = run({ o: 94, h: 99, l: 93, c: 98 }, { trailingStop: 5 });
    expect(fills(result)).toEqual([["trailing", 94]]);
    expect(result.trades[0].entryPrice).toBe(100);
  });

  it("and a target, at its price", () => {
    const result = run({ o: 112, h: 113, l: 111, c: 112 }, { takeProfit: 10 });
    expect(fills(result)).toEqual([["takeProfit", 110]]);
    expect(result.trades[0].entryPrice).toBe(100);
  });

  it("even when the bar falls to the stop later", () => {
    const bar = { o: 112, h: 113, l: 94, c: 95 };
    const result = run(bar, { stopLoss: 5, takeProfit: 10 });
    expect(fills(result)).toEqual([["takeProfit", 110]]);
    expect(result.finalCapital).toBeCloseTo(105_000, 6);
    const partialTakeProfit = { threshold: 5, sellPercent: 100 };
    expect(fills(run(bar, { stopLoss: 5, partialTakeProfit }))).toEqual([
      ["partialTakeProfit", 105],
    ]);
  });

  it("a partial take profit sells first and the tranche is still bought", () => {
    const partialTakeProfit = { threshold: 5, sellPercent: 50 };
    const result = run({ o: 106, h: 106, l: 106, c: 106 }, { partialTakeProfit });
    expect(fills(result)).toEqual([
      ["partialTakeProfit", 105],
      ["endOfData", 100],
    ]);
    expect(result.trades[0].entryPrice).toBe(100);
    // 250 shares left at 100, and 50,000 bought at 106
    expect(result.trades[1].entryPrice).toBeCloseTo(75_000 / (250 + 50_000 / 106), 8);
  });

  it("a partial take profit of everything cancels the tranche", () => {
    const partialTakeProfit = { threshold: 5, sellPercent: 100 };
    const result = run({ o: 106, h: 106, l: 106, c: 106 }, { partialTakeProfit });
    expect(fills(result)).toEqual([["partialTakeProfit", 105]]);
  });

  it("otherwise the tranche is bought and the levels move with the average", () => {
    const result = run({ o: 96, h: 96, l: 94, c: 95 }, { stopLoss: 5 });
    expect(fills(result)).toEqual([["endOfData", 100]]);
    expect(result.trades[0].entryPrice).toBeLessThan(98);
  });

  it("close-only still buys the tranche at the open", () => {
    const result = run({ o: 94, h: 99, l: 93, c: 98 }, { stopLoss: 5, slTpMode: "close-only" });
    expect(result.trades[0].entryPrice).toBeLessThan(97);
  });
});
