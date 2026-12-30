import { describe, expect, it } from "vitest";
import { runBacktestCarryingTax, type TaxCarry } from "../../backtest/engine";
import type { BacktestOptions, Condition, NormalizedCandle, Trade } from "../../types";
import { anchoredWalkForwardAnalysis } from "../anchored-walkforward";
import type { ConditionDefinition } from "../combination-search";
import { param } from "../grid-search";
import { walkForwardAnalysis } from "../walkforward";
import { testWindowTaxCarry } from "../walkforward-shared";

const DAY = 86_400_000;
const RATE = 20;

/**
 * 5-bar segments. In each, the entry fills at bar 1's close (100) and
 * the exit at bar 3's close (the segment's exit price). With 100,000 of
 * capital a segment's trade makes 1,000 × (exit − 100).
 */
function segments(start: number, exits: number[]): NormalizedCandle[] {
  const candles: NormalizedCandle[] = [];
  for (const exit of exits) {
    for (const close of [100, 100, 100, exit, 100]) {
      const time = start + candles.length * DAY;
      candles.push({ time, open: close, high: close, low: close, close, volume: 1000 });
    }
  }
  return candles;
}

const entryAt: Condition = (_ind, _candle, i) => i % 5 === 1;
const exitAt: Condition = (_ind, _candle, i) => i % 5 === 3;

// Bars are cut into windows with no warm-up, so a window's bar index is its
// position inside the 5-bar segment.
const OPTIONS: BacktestOptions = { capital: 100_000, fillMode: "same-bar-close", taxRate: RATE };

/** Reference: tax due on a year's net gain, after losses carried in. */
function referenceTax(pnlByYear: number[]): number {
  let carried = 0;
  let total = 0;
  for (const pnl of pnlByYear) {
    const net = pnl - carried;
    if (net >= 0) {
      total += (RATE / 100) * net;
      carried = 0;
    } else {
      carried = -net;
    }
  }
  return total;
}

function rolling(
  candles: NormalizedCandle[],
  constraints: { metric: "returns"; operator: "<="; value: number }[] = [],
) {
  return walkForwardAnalysis(
    candles,
    () => ({ entry: entryAt, exit: exitAt, options: OPTIONS }),
    [param("unused", 1, 1, 1)],
    { windowSize: 5, stepSize: 5, testSize: 5, warmupBars: 0, constraints },
  );
}

const oosTrades = (periods: { testBacktest?: { trades: Trade[] } }[]): Trade[] =>
  periods.flatMap((p) => p.testBacktest?.trades ?? []);

describe("walk-forward test windows settle tax as one account", () => {
  it("a loss in one test window refunds the tax paid in an earlier one the same year", () => {
    // Test windows: +10,000 then −10,000, both in November 2023.
    const candles = segments(Date.UTC(2023, 10, 1), [105, 110, 90]);
    const trades = oosTrades(rolling(candles).periods);
    expect(trades.map((t) => t.exitPrice)).toEqual([110, 90]);
    expect(trades.map((t) => t.tax)).toEqual([2_000, -2_000]);
    const paid = trades.reduce((s, t) => s + (t.tax ?? 0), 0);
    expect(paid).toBe(referenceTax([10_000 - 10_000]));
    expect(paid).toBe(0);
  });

  it("a year's net loss in one test window is carried into a later window", () => {
    // Test window 1 closes −10,000 in 2023; window 2 closes +10,000 on
    // 2024-01-02 (bar 13 of a series starting 2023-12-20).
    const candles = segments(Date.UTC(2023, 11, 20), [105, 90, 110]);
    const trades = oosTrades(rolling(candles).periods);
    expect(new Date(trades[1].exitTime).getUTCFullYear()).toBe(2024);
    expect(trades.map((t) => t.tax)).toEqual([0, 0]);
    expect(referenceTax([-10_000, 10_000])).toBe(0);
  });

  it("the ledger passes a skipped period unchanged", () => {
    // The second period trains on the +8% segment, which the constraint
    // rejects, so only the first (+10,000) and third (−10,000) are tested.
    const candles = segments(Date.UTC(2023, 10, 1), [105, 110, 105, 90]);
    const result = rolling(candles, [{ metric: "returns", operator: "<=", value: 5 }]);
    expect(result.skippedPeriods.map((p) => p.trainStart)).toEqual([candles[5].time]);
    expect(oosTrades(result.periods).map((t) => t.tax)).toEqual([2_000, -2_000]);
  });

  it("training windows still net on their own", () => {
    const candles = segments(Date.UTC(2023, 10, 1), [105, 110, 90]);
    const { periods } = rolling(candles);
    // The first window trains on the +5,000 segment alone and pays 1,000.
    expect(periods[0].inSampleMetrics.returns).toBeCloseTo(4, 10);
  });

  it("anchored walk-forward carries the ledger across its test windows", () => {
    const candles = segments(Date.UTC(2023, 10, 1), [105, 110, 90]);
    const def = (name: string, cond: Condition): ConditionDefinition[] => [
      { name, displayName: name, create: () => cond },
    ];
    const result = anchoredWalkForwardAnalysis(
      candles,
      def("entry", entryAt),
      def("exit", exitAt),
      {
        anchorDate: candles[0].time,
        initialTrainSize: 5,
        expansionStep: 5,
        testSize: 5,
        warmupBars: 0,
      },
      { backtestOptions: OPTIONS, maxEntryConditions: 1, maxExitConditions: 1 },
    );
    const trades = oosTrades(result.periods);
    expect(trades.map((t) => t.tax)).toEqual([2_000, -2_000]);
  });
});

describe("testWindowTaxCarry", () => {
  it("shares one ledger when test windows do not overlap", () => {
    expect(
      testWindowTaxCarry([
        { testStart: 5, testEnd: 9 },
        { testStart: 10, testEnd: 14 },
      ]),
    ).toEqual({});
  });

  it("nets each window on its own when test windows overlap", () => {
    expect(
      testWindowTaxCarry([
        { testStart: 5, testEnd: 14 },
        { testStart: 10, testEnd: 19 },
      ]),
    ).toBeUndefined();
  });
});

describe("a run without tax passes the carried ledger on unchanged", () => {
  it("a later taxed run still refunds tax paid before the untaxed one", () => {
    const candles = segments(Date.UTC(2023, 10, 1), [110, 105, 90]);
    const seg = (k: number) => candles.slice(5 * k, 5 * k + 5);
    const carry: TaxCarry = {};
    const run = (k: number, taxRate: number) =>
      runBacktestCarryingTax(seg(k), entryAt, exitAt, { ...OPTIONS, taxRate }, undefined, carry);
    expect(run(0, RATE).trades[0].tax).toBe(2_000);
    const before = carry.state;
    expect(run(1, 0).trades[0].tax).toBeUndefined();
    expect(carry.state).toBe(before);
    expect(run(2, RATE).trades[0].tax).toBe(-2_000);
  });
});
