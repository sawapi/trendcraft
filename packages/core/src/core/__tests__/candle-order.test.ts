import { describe, expect, it } from "vitest";
import { backtestByRegime } from "../../analysis/backtest-by-regime";
import { report } from "../../analysis/tearsheet";
import { runBacktest } from "../../backtest/engine";
import { scoreBacktestResult } from "../../backtest/scoring";
import { sma } from "../../indicators/moving-average/sma";
import type { NormalizedCandle } from "../../types";
import { validateCandles } from "../../validation/validate";
import { ensureInTimeOrder, ensureNormalized } from "../normalize";

const DAY = 86_400_000;
const START = Date.UTC(2024, 0, 1);

function bars(closes: number[]): NormalizedCandle[] {
  return closes.map((close, i) => ({
    time: START + i * DAY,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 100,
  }));
}

const ASC = bars([100, 102, 101, 105, 104, 108, 110]);

describe("ensureNormalized and candle time order", () => {
  it("returns candles in time order as they are", () => {
    expect(ensureNormalized(ASC)).toBe(ASC);
  });

  it("sorts epoch-millisecond candles given newest first into a copy", () => {
    const reversed = [...ASC].reverse();
    const out = ensureNormalized(reversed);
    expect(out).toEqual(ASC);
    expect(reversed[0]).toBe(ASC[ASC.length - 1]);
  });

  it("sorts a single swapped pair", () => {
    const swapped = [...ASC];
    [swapped[2], swapped[3]] = [swapped[3], swapped[2]];
    expect(ensureNormalized(swapped)).toEqual(ASC);
  });

  it("gives an indicator the same values for reversed input", () => {
    expect(sma([...ASC].reverse(), { period: 3 })).toEqual(sma(ASC, { period: 3 }));
  });

  it("notices a bar appended out of order after an earlier call", () => {
    const live = ASC.slice(0, 5);
    ensureNormalized(live);
    live.push({ ...ASC[1], time: START - DAY });
    expect(ensureNormalized(live)[0].time).toBe(START - DAY);
  });

  it("keeps candles that share a time, in their order", () => {
    const dup = [ASC[0], ASC[2], { ...ASC[1], time: ASC[2].time }, ASC[1]];
    const out = ensureNormalized(dup);
    expect(out.map((c) => c.time)).toEqual([ASC[0].time, ASC[1].time, ASC[2].time, ASC[2].time]);
    expect(out[2]).toBe(dup[1]);
    expect(out[3]).toBe(dup[2]);
  });
});

describe("validateCandles reports candles out of time order", () => {
  it("flags each candle earlier than the one before it", () => {
    const swapped = [...ASC];
    [swapped[2], swapped[3]] = [swapped[3], swapped[2]];
    const result = validateCandles(swapped, { gaps: false, spikes: false, stale: false });
    expect(result.valid).toBe(false);
    expect(result.errors.filter((f) => f.category === "order").map((f) => f.index)).toEqual([3]);
  });

  it("can be turned off", () => {
    const result = validateCandles([...ASC].reverse(), { order: false, gaps: false });
    expect(result.errors.some((f) => f.category === "order")).toBe(false);
  });

  it("finds nothing in candles in time order", () => {
    expect(validateCandles(ASC).errors.some((f) => f.category === "order")).toBe(false);
  });
});

describe("functions that step through the candles use the same order as their indicators", () => {
  it("runBacktest hands each condition the bar its indicators' index points to", () => {
    const swapped = bars(Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i) * 5));
    [swapped[10], swapped[11]] = [swapped[11], swapped[10]];
    const mismatches: number[] = [];
    runBacktest(
      swapped,
      (_ind, candle, index, all) => {
        if (sma(all, { period: 1 })[index].time !== candle.time) mismatches.push(index);
        return false;
      },
      () => false,
      { capital: 10_000 },
    );
    expect(mismatches).toEqual([]);
  });
});

describe("functions that take a backtest result read its candles in time order", () => {
  const ordered = bars(Array.from({ length: 120 }, (_, i) => 100 + Math.sin(i / 4) * 6 + i * 0.05));
  const reversed = [...ordered].reverse();
  const enter = (_i: unknown, _c: unknown, index: number) => index % 20 === 2;
  const exit = (_i: unknown, _c: unknown, index: number) => index % 20 === 12;
  const run = (c: typeof ordered) => runBacktest(c, enter, exit, { capital: 10_000 });

  it("report gives reversed candles the figures of ordered ones", () => {
    const a = report(run(ordered), { candles: ordered });
    const b = report(run(reversed), { candles: reversed });
    expect(b.annualizedVolatilityPercent).toBeCloseTo(a.annualizedVolatilityPercent, 10);
    expect(b.sharpeRatio).toBeCloseTo(a.sharpeRatio, 10);
  });

  it("scoreBacktestResult gives reversed candles the score of ordered ones", () => {
    const a = scoreBacktestResult(run(ordered), { candles: ordered });
    const b = scoreBacktestResult(run(reversed), { candles: reversed });
    expect(b.breakdown.sharpe).toEqual(a.breakdown.sharpe);
    expect(b.score).toBeCloseTo(a.score, 10);
  });

  it("backtestByRegime sorts the candles and their labels alike", () => {
    const label = (t: number, i: number) => ({
      time: t,
      value: i < 60 ? { regime: 0, label: "low" } : { regime: 1, label: "high" },
    });
    const regimes = ordered.map((c, i) => label(c.time, i));
    const a = backtestByRegime(run(ordered), { candles: ordered, regimes });
    const b = backtestByRegime(run(reversed), {
      candles: reversed,
      regimes: [...regimes].reverse(),
    });
    expect(JSON.stringify(b.regimes)).toBe(JSON.stringify(a.regimes));
  });

  it("sorts the same unsorted array once and hands out one copy", () => {
    expect(ensureInTimeOrder(reversed)).toBe(ensureInTimeOrder(reversed));
  });
});
