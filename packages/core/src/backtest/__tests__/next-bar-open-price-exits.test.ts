/**
 * `fillMode: "next-bar-open"` with `slTpMode: "intraday"`: an exit at a price
 * set before the bar fills on the bar that reaches it; an exit decided at a
 * close waits for the next open.
 */

import { describe, expect, it } from "vitest";
import type { BacktestOptions } from "../../types";
import { runBacktest } from "../engine";
import { portfolioBacktest } from "../portfolio";
import { runBacktestScaled } from "../scaled-entry";
import { at, makeCandles, never } from "./step-candles";

const OPTIONS: BacktestOptions = {
  capital: 100_000,
  fillMode: "next-bar-open",
  slTpMode: "intraday",
};

/** Signal on bar 1, entry at bar 2's open of 100. */
const ENTRY = [
  { o: 100, h: 100, l: 100, c: 100 },
  { o: 100, h: 100, l: 100, c: 100 },
  { o: 100, h: 100, l: 100, c: 100 },
];
/** The bar after the exits below; its open must never be an exit price. */
const AFTER = { o: 103, h: 103, l: 103, c: 103 };

const SCALED = {
  scaledEntry: { tranches: 2, strategy: "equal", intervalType: "price", priceInterval: -50 },
} as const;

type Case = {
  name: string;
  bars: { o: number; h: number; l: number; c: number }[];
  options: Partial<BacktestOptions>;
  exit: { bar: number; price: number; reason: string };
  scaled?: false;
};

const CASES: Case[] = [
  {
    name: "a stop loss, although the bar recovers",
    bars: [{ o: 100, h: 103, l: 95, c: 103 }],
    options: { stopLoss: 5 },
    exit: { bar: 3, price: 95, reason: "stopLoss" },
  },
  {
    name: "a stop loss the bar gapped through, at the open",
    bars: [{ o: 90, h: 91, l: 85, c: 88 }],
    options: { stopLoss: 5 },
    exit: { bar: 3, price: 90, reason: "stopLoss" },
  },
  {
    name: "a take profit",
    bars: [{ o: 100, h: 112, l: 99, c: 101 }],
    options: { takeProfit: 10 },
    exit: { bar: 3, price: 110.00000000000001, reason: "takeProfit" },
  },
  {
    name: "the stop when one bar reaches both stop and target",
    bars: [{ o: 100, h: 112, l: 94, c: 101 }],
    options: { stopLoss: 5, takeProfit: 10 },
    exit: { bar: 3, price: 95, reason: "stopLoss" },
  },
  {
    name: "a trailing stop, from the peak of the bars before",
    bars: [
      { o: 100, h: 120, l: 100, c: 119 },
      { o: 119, h: 119, l: 105, c: 118 },
    ],
    options: { trailingStop: 10 },
    exit: { bar: 4, price: 108, reason: "trailing" },
  },
  {
    name: "a breakeven stop, from the bar after it was armed",
    bars: [
      { o: 100, h: 106, l: 100, c: 106 },
      { o: 104, h: 104, l: 99, c: 102 },
    ],
    options: { breakevenStop: { threshold: 3 } },
    exit: { bar: 4, price: 100, reason: "breakeven" },
    scaled: false,
  },
  {
    name: "a short's stop loss",
    bars: [{ o: 100, h: 106, l: 98, c: 98 }],
    options: { direction: "short", stopLoss: 5 },
    exit: { bar: 3, price: 105, reason: "stopLoss" },
  },
];

describe("next-bar-open + intraday fills on the bar that reaches the price", () => {
  it.each(CASES)("$name", ({ bars, options, exit, scaled }) => {
    const candles = makeCandles([...ENTRY, ...bars, AFTER, AFTER]);
    const runs = [runBacktest(candles, at(1), never, { ...OPTIONS, ...options })];
    if (scaled !== false) {
      runs.push(runBacktestScaled(candles, at(1), never, { ...OPTIONS, ...options, ...SCALED }));
    }
    for (const { trades } of runs) {
      expect(trades).toHaveLength(1);
      expect(trades[0].exitReason).toBe(exit.reason);
      expect(trades[0].exitTime).toBe(candles[exit.bar].time);
      expect(trades[0].exitPrice).toBeCloseTo(exit.price, 10);
    }
  });

  it("an ATR stop", () => {
    // Every bar spans 2, so ATR(2) is 2 and a 2x stop sits at 96.
    const flat = { o: 100, h: 101, l: 99, c: 100 };
    const candles = makeCandles([flat, flat, flat, flat, { ...flat, l: 90 }, AFTER]);
    const { trades } = runBacktest(candles, at(2), never, {
      ...OPTIONS,
      atrRisk: { atrPeriod: 2, atrStopMultiplier: 2 },
    });
    expect(trades[0].exitReason).toBe("stopLoss");
    expect(trades[0].exitTime).toBe(candles[4].time);
    expect(trades[0].exitPrice).toBe(96);
  });

  it("on the entry bar itself, after the fill at its open", () => {
    const candles = makeCandles([...ENTRY.slice(0, 2), { o: 100, h: 101, l: 90, c: 99 }, AFTER]);
    const { trades } = runBacktest(candles, at(1), never, { ...OPTIONS, stopLoss: 5 });
    expect(trades[0].entryTime).toBe(candles[2].time);
    expect(trades[0].exitTime).toBe(candles[2].time);
    expect(trades[0].exitPrice).toBe(95);
  });

  it("on the last bar, instead of being closed as endOfData", () => {
    const candles = makeCandles([...ENTRY, { o: 100, h: 103, l: 94, c: 103 }]);
    const { trades } = runBacktest(candles, at(1), never, { ...OPTIONS, stopLoss: 5 });
    expect(trades[0].exitReason).toBe("stopLoss");
    expect(trades[0].exitPrice).toBe(95);
  });

  it("does not take a new entry on the bar it exits", () => {
    const candles = makeCandles([...ENTRY, { o: 100, h: 103, l: 94, c: 103 }, AFTER, AFTER]);
    const { trades } = runBacktest(candles, at(1, 3), never, { ...OPTIONS, stopLoss: 5 });
    expect(trades).toHaveLength(1);
  });
});

describe.each(["next-bar-open", "same-bar-close"] as const)(
  "%s: levels reached on one bar",
  (fillMode) => {
    // Either mode is long from 100 before the bars under test.
    const run = (
      bars: Case["bars"],
      options: Partial<BacktestOptions>,
      engine: "single" | "scaled" = "single",
    ) => {
      const candles = makeCandles([...ENTRY, ...bars, AFTER]);
      const all = { ...OPTIONS, fillMode, ...options };
      return engine === "single"
        ? runBacktest(candles, at(1), never, all)
        : runBacktestScaled(candles, at(1), never, { ...all, ...SCALED });
    };
    const first = (...args: Parameters<typeof run>) => {
      const { exitReason, exitPrice } = run(...args).trades[0];
      return [exitReason, Number(exitPrice.toFixed(6))];
    };
    const rally = { o: 100, h: 120, l: 100, c: 119 }; // trails to 108 at 10%

    it.each(["single", "scaled"] as const)("a trailing stop beats the target (%s)", (engine) => {
      const options = { trailingStop: 10, takeProfit: 25 };
      expect(first([rally, { o: 105, h: 126, l: 104, c: 125 }], options, engine)).toEqual([
        "trailing",
        105,
      ]);
      expect(first([rally, { o: 119, h: 126, l: 104, c: 125 }], options, engine)).toEqual([
        "trailing",
        108,
      ]);
    });

    it.each(["single", "scaled"] as const)("the nearest stop fills (%s)", (engine) => {
      const options = { trailingStop: 10, stopLoss: 5 };
      expect(first([rally, { o: 115, h: 116, l: 90, c: 91 }], options, engine)).toEqual([
        "trailing",
        108,
      ]);
    });

    it("the nearest stop of a short is the lowest", () => {
      const drop = { o: 100, h: 100, l: 80, c: 81 }; // trails to 88 at 10%
      const options = { direction: "short", trailingStop: 10, stopLoss: 5 } as const;
      expect(first([drop, { o: 85, h: 110, l: 84, c: 109 }], options)).toEqual(["trailing", 88]);
    });

    it("a breakeven stop beats the target and a partial take profit", () => {
      const bars = [
        { o: 100, h: 106, l: 100, c: 105 },
        { o: 95, h: 111, l: 94, c: 110 },
      ];
      const breakevenStop = { threshold: 5 };
      expect(first(bars, { breakevenStop, takeProfit: 10 })).toEqual(["breakeven", 95]);
      const partialTakeProfit = { threshold: 10, sellPercent: 50 };
      expect(first(bars, { breakevenStop, partialTakeProfit })).toEqual(["breakeven", 95]);
    });

    describe("with margin, judged at the close", () => {
      const margin = (marginCallAction: "liquidate" | "reduceToMaintenance") => ({
        margin: { leverage: 3, maintenanceMargin: 0.25, marginCallAction },
      });
      const crash = { o: 100, h: 100, l: 70, c: 72 };

      it("a stop or target on the bar comes first", () => {
        const m = margin("liquidate");
        expect(first([crash], { ...m, trailingStop: 5 })).toEqual(["trailing", 95]);
        expect(first([{ ...crash, h: 111 }], { ...m, takeProfit: 10 })).toEqual([
          "takeProfit",
          110,
        ]);
        expect(first([crash], m)[0]).toBe("marginCall");
      });

      it("a stopped position is not reduced first", () => {
        const result = run([crash], { ...margin("reduceToMaintenance"), stopLoss: 5 });
        expect(result.trades.map((t) => t.exitReason)).toEqual(["stopLoss"]);
        expect(result.finalCapital).toBeCloseTo(85_000, 6);
      });
    });

    it("mfe and mae stop at the exit", () => {
      const [trade] = run([{ o: 101, h: 112, l: 60, c: 110 }], { stopLoss: 5 }).trades;
      expect(trade.mfe).toBeCloseTo(1, 10);
      expect(trade.mae).toBeCloseTo(5, 10);
    });
  },
);

describe("next-bar-open still delays what is decided at a close", () => {
  const candles = makeCandles([...ENTRY, { o: 100, h: 101, l: 94, c: 94 }, AFTER, AFTER]);

  it.each([
    ["a signal exit", at(3), { ...OPTIONS }, "signal"],
    ["a time exit", never, { ...OPTIONS, timeExit: { maxHoldDays: 1 } }, "timeExit"],
    ["a close-only stop", never, { ...OPTIONS, slTpMode: "close-only", stopLoss: 5 }, "stopLoss"],
  ] as const)("%s fills at the next open", (_name, exit, options, reason) => {
    const { trades } = runBacktest(candles, at(1), exit, options);
    expect(trades[0].exitReason).toBe(reason);
    expect(trades[0].exitTime).toBe(candles[4].time);
    expect(trades[0].exitPrice).toBe(103);
  });
});

describe("portfolioBacktest peakConcurrentPositions", () => {
  it("counts a position entered at the close and stopped on that bar", () => {
    const candles = makeCandles(Array(6).fill({ o: 100, h: 101, l: 99, c: 100 }));
    const result = portfolioBacktest([{ symbol: "A", candles }], at(1), never, {
      capital: 100_000,
      allocation: { type: "equal" },
      tradeOptions: {
        ...OPTIONS,
        orderType: { type: "limit", price: 100 },
        timeInForce: "cls",
        slippage: 0.1,
        stopLoss: 0.05,
      },
    });
    expect(result.allTrades.length).toBe(1);
    expect(result.peakConcurrentPositions).toBe(1);
  });

  it("counts a position stopped during the bar another one opens on", () => {
    // A holds from bar 2 and is stopped during bar 4; B enters at bar 4's open.
    const flat = { o: 100, h: 100, l: 100, c: 100 };
    const a = makeCandles([flat, flat, flat, flat, { ...flat, l: 90 }, flat]);
    const b = makeCandles([flat, flat, flat, flat, { ...flat, o: 101 }, flat]);
    const result = portfolioBacktest(
      [
        { symbol: "A", candles: a },
        { symbol: "B", candles: b },
      ],
      (_ind, _candle, i, all) => i === (all?.[4].open === 101 ? 3 : 1),
      never,
      {
        capital: 100_000,
        allocation: { type: "equal" },
        tradeOptions: { fillMode: "next-bar-open", slTpMode: "intraday", stopLoss: 5 },
      },
    );
    expect(result.peakConcurrentPositions).toBe(2);
  });
});
