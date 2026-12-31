/** `intrabarOrder`: which of a stop and a target fills on a bar that reached both. */

import { describe, expect, it } from "vitest";
import type { BacktestOptions, BacktestResult } from "../../types";
import { runBacktest } from "../engine";
import { batchBacktest, portfolioBacktest } from "../portfolio";
import { runBacktestScaled } from "../scaled-entry";
import { at, makeCandles, never } from "./step-candles";

const FLAT = { o: 100, h: 100, l: 100, c: 100 };
const UP = { o: 100, h: 106, l: 94, c: 103 };
const DOWN = { o: 100, h: 106, l: 94, c: 97 };
const DOJI = { o: 100, h: 106, l: 94, c: 100 };
const seen = (r: BacktestResult) =>
  r.trades.map((t) => [t.exitReason, Number(t.exitPrice.toFixed(6)), t.intrabarOrderAssumed]);
const base: BacktestOptions = {
  capital: 100_000,
  slTpMode: "intraday",
  stopLoss: 5,
  takeProfit: 5,
};
const engines = {
  single: (bar: typeof FLAT, o: Partial<BacktestOptions>) =>
    runBacktest(makeCandles([FLAT, FLAT, FLAT, bar, FLAT]), at(1), never, { ...base, ...o }),
  scaled: (bar: typeof FLAT, o: Partial<BacktestOptions>) =>
    runBacktestScaled(makeCandles([FLAT, FLAT, FLAT, bar, FLAT]), at(1), never, {
      ...base,
      ...o,
      scaledEntry: { tranches: 2, strategy: "equal", intervalType: "price", priceInterval: -50 },
    }),
};

describe.each(Object.entries(engines))("%s entry", (_, run) => {
  it.each([
    ["stop-first", "long", UP, "stopLoss"],
    ["stop-first", "long", DOWN, "stopLoss"],
    ["target-first", "long", UP, "takeProfit"],
    ["bar-direction", "long", UP, "stopLoss"],
    ["bar-direction", "long", DOWN, "takeProfit"],
    ["bar-direction", "long", DOJI, "stopLoss"],
    ["bar-direction", "short", UP, "takeProfit"],
    ["bar-direction", "short", DOWN, "stopLoss"],
  ] as const)("%s, %s", (intrabarOrder, direction, bar, reason) => {
    const [[exit, , assumed]] = seen(run(bar, { intrabarOrder, direction }));
    expect([exit, assumed]).toEqual([reason, true]);
  });

  it("the default is the stop, and says so on the trade", () => {
    expect(seen(run(DOWN, {}))).toEqual(seen(run(DOWN, { intrabarOrder: "stop-first" })));
    expect(seen(run(DOWN, {}))).toEqual([["stopLoss", 95, true]]);
  });

  it("an exit on one side, or at the open, is not an assumption", () => {
    for (const intrabarOrder of ["stop-first", "target-first", "bar-direction"] as const) {
      expect(seen(run({ ...UP, h: 104 }, { intrabarOrder }))).toEqual([
        ["stopLoss", 95, undefined],
      ]);
      expect(seen(run({ o: 94, h: 106, l: 93, c: 105 }, { intrabarOrder }))).toEqual([
        ["stopLoss", 94, undefined],
      ]);
      expect(seen(run({ o: 107, h: 108, l: 94, c: 95 }, { intrabarOrder }))).toEqual([
        ["takeProfit", 105, undefined],
      ]);
    }
  });

  it("a farther partial level does not mark an exit that the open settled", () => {
    const partialTakeProfit = { threshold: 8, sellPercent: 50 };
    for (const intrabarOrder of ["stop-first", "target-first", "bar-direction"] as const) {
      expect(
        seen(run({ o: 107, h: 109, l: 94, c: 96 }, { partialTakeProfit, intrabarOrder })),
      ).toEqual([["takeProfit", 105, undefined]]);
    }
  });

  it("a trailing stop set by the bars before counts as a stop", () => {
    const options = { stopLoss: undefined, trailingStop: 5 };
    expect(seen(run(DOWN, options))).toEqual([["trailing", 95, true]]);
    expect(seen(run(DOWN, { ...options, intrabarOrder: "bar-direction" }))).toEqual([
      ["takeProfit", 105, true],
    ]);
  });

  it("a partial exit follows the same order", () => {
    const partial = { takeProfit: undefined, partialTakeProfit: { threshold: 3, sellPercent: 50 } };
    expect(seen(run(DOWN, { ...partial, intrabarOrder: "bar-direction" }))).toEqual([
      ["partialTakeProfit", 103, true],
      ["stopLoss", 95, true],
    ]);
    expect(seen(run(UP, { ...partial, intrabarOrder: "bar-direction" }))).toEqual([
      ["stopLoss", 95, true],
    ]);
  });

  it("the assumption is on record, the default too, where it was used", () => {
    expect(run(UP, {}).settings?.intrabarOrder).toBe("stop-first");
    expect(run(UP, { slTpMode: "close-only" }).settings?.intrabarOrder).toBeUndefined();
  });

  it("does nothing in close-only mode, and rejects an unknown order", () => {
    const close = { slTpMode: "close-only", intrabarOrder: "target-first" } as const;
    expect(run(DOWN, close).trades.some((t) => t.intrabarOrderAssumed)).toBe(false);
    // @ts-expect-error not an order
    expect(() => run(DOWN, { intrabarOrder: "random" })).toThrow(/intrabarOrder/);
  });
});

it("scale-out levels and the stop share a bar in the order chosen", () => {
  const options = {
    takeProfit: undefined,
    scaleOut: {
      levels: [
        { threshold: 2, sellPercent: 50 },
        { threshold: 4, sellPercent: 50 },
      ],
    },
  };
  expect(seen(engines.single(DOWN, options))).toEqual([["stopLoss", 95, true]]);
  expect(seen(engines.single(DOWN, { ...options, intrabarOrder: "bar-direction" }))).toEqual([
    ["scaleOut", 102, true],
    ["scaleOut", 104, true],
    ["stopLoss", 95, true],
  ]);
});

it("a stop that this bar's high would have moved waits for the next bar, unmarked", () => {
  const stops = { stopLoss: undefined, takeProfit: undefined };
  const bar = { o: 100, h: 106, l: 98, c: 99 };
  for (const option of [{ trailingStop: 5 }, { breakevenStop: { threshold: 3 } }]) {
    const result = engines.single(bar, { ...stops, ...option, intrabarOrder: "bar-direction" });
    expect(result.trades.filter((t) => t.intrabarOrderAssumed)).toEqual([]);
    expect(result.trades.map((t) => t.exitTime)).toEqual([result.lastBarTime]);
  }
});

it("reaches every symbol of a batch and a portfolio, shared account included", () => {
  const candles = makeCandles([FLAT, FLAT, FLAT, DOWN, FLAT]);
  const datasets = [
    { symbol: "A", candles },
    { symbol: "B", candles },
  ];
  const options = { ...base, intrabarOrder: "bar-direction" as const };
  const { capital, ...tradeOptions } = options;
  const shared = { capital, tradeOptions, allocation: { type: "equal" } } as const;
  const results = [
    batchBacktest(datasets, at(1), never, options),
    portfolioBacktest(datasets, at(1), never, shared),
    portfolioBacktest(datasets, at(1), never, { ...shared, maxPositions: 2 }),
  ];
  for (const { symbols } of results) {
    for (const { result } of symbols) expect(seen(result)).toEqual([["takeProfit", 105, true]]);
  }
});
