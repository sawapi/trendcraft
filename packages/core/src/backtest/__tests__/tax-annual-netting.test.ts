/**
 * Tax is charged on realized P&L after costs, netted within a tax year.
 *
 * It used to be charged on each winning trade's gross profit, never netted
 * against losing trades: a trade from 100 to 110 and one back to 100 that left the
 * account where it started still paid tax on the first.
 */

import { describe, expect, it } from "vitest";
import { createPositionTracker } from "../../streaming/position-manager/position-tracker";
import type { BacktestOptions, BacktestResult, NormalizedCandle, Trade } from "../../types";
import { runBacktest } from "../engine";
import { batchBacktest } from "../portfolio";
import { runBacktestScaled } from "../scaled-entry";
import { at } from "./step-candles";

type RoundTrip = { entry: [string, number]; exit: [string, number] };

/**
 * Candles and entry/exit bar indices for a list of round trips, each given
 * as ISO times and prices. Bar 0 is a filler: the engine never trades it.
 */
function scenario(trips: RoundTrip[]): {
  candles: NormalizedCandle[];
  entries: number[];
  exits: number[];
} {
  const bar = (iso: string, price: number): NormalizedCandle => ({
    time: Date.parse(iso),
    open: price,
    high: price,
    low: price,
    close: price,
    volume: 1_000_000,
  });
  const candles = [bar("2000-01-01T00:00:00Z", trips[0].entry[1])];
  const entries: number[] = [];
  const exits: number[] = [];
  for (const t of trips) {
    entries.push(candles.length);
    candles.push(bar(...t.entry));
    exits.push(candles.length);
    candles.push(bar(...t.exit));
  }
  return { candles, entries, exits };
}

const FIXED_1000: BacktestOptions["sizing"] = { method: "custom", calculate: () => 1000 };

function run(trips: RoundTrip[], options: Partial<BacktestOptions>): BacktestResult {
  const { candles, entries, exits } = scenario(trips);
  return runBacktest(candles, at(...entries), at(...exits), {
    capital: 1_000_000,
    fillMode: "same-bar-close",
    sizing: FIXED_1000,
    ...options,
  });
}

// Rounded to the cent (and -0 folded into 0) so the tables below read exactly.
const taxes = (r: BacktestResult) =>
  r.trades.map((t) => (t.tax === undefined ? undefined : Math.round(t.tax * 100) / 100 + 0));
/**
 * Expect the run's per-close taxes, and that the account paid exactly their
 * sum: with fixed sizing, the untaxed run's capital minus the tax.
 */
function expectTaxes(trips: RoundTrip[], options: Partial<BacktestOptions>, expected: number[]) {
  const taxed = run(trips, options);
  const untaxed = run(trips, {});
  const total = expected.reduce((a, b) => a + b, 0);
  expect(taxed.finalCapital).toBeCloseTo(untaxed.finalCapital - total, 2);
  expect(taxes(taxed)).toEqual(expected);
  return taxed;
}

const sumTax = (trades: Trade[]) => trades.reduce((s, t) => s + (t.tax ?? 0), 0);

describe("tax netted within the tax year", () => {
  it("100 → 110 → back to 100: no tax on a year that made nothing", () => {
    const trips: RoundTrip[] = [
      { entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 110] },
      { entry: ["2024-04-01T00:00:00Z", 110], exit: ["2024-05-01T00:00:00Z", 100] },
    ];

    // Full-capital sizing, as in the issue: no tax ends at 100,000.
    const { candles, entries, exits } = scenario(trips);
    const opts: BacktestOptions = { capital: 100_000, fillMode: "same-bar-close" };
    const untaxed = runBacktest(candles, at(...entries), at(...exits), opts);
    expect(untaxed.finalCapital).toBeCloseTo(100_000, 6);
    const taxed = runBacktest(candles, at(...entries), at(...exits), {
      ...opts,
      taxRate: 20.315,
    });
    // The old model taxed the first trade's 10,000 and refunded nothing,
    // ending at 98,153. Now the year pays 20.315% of its net gain: the tax
    // withheld on the first trade shrank the second position, so the loss is
    // 9,815.3 and the net gain 184.7.
    expect(taxed.finalCapital).not.toBeCloseTo(98_153, 0);
    const pretaxNet = taxed.trades.reduce((s, t) => s + t.return + (t.tax ?? 0), 0);
    expect(pretaxNet).toBeCloseTo(184.7, 1);
    expect(sumTax(taxed.trades)).toBeCloseTo(0.20315 * pretaxNet, 6);
    expect(taxed.finalCapital).toBeCloseTo(100_000 + pretaxNet * (1 - 0.20315), 2);

    // With equal-size trades the year nets to exactly zero: no tax at all.
    const fixed = run(trips, { taxRate: 20.315 });
    expect(taxes(fixed)).toEqual([2031.5, -2031.5]);
    expect(fixed.finalCapital).toBeCloseTo(1_000_000, 6);
  });

  it("taxes the P&L after commission and slippage, and a loss after a gain is refunded", () => {
    const result = run(
      [
        { entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 110] },
        { entry: ["2024-04-01T00:00:00Z", 110], exit: ["2024-05-01T00:00:00Z", 106] },
      ],
      { taxRate: 20, commission: 10 },
    );
    // Trade 1: 10,000 − 20 commission = 9,980 → 1,996 tax.
    // Trade 2: −4,000 − 20 = −4,020; the year nets 5,960 → 1,192 due, 804 refunded.
    expect(result.trades[0].tax).toBeCloseTo(1996, 6);
    expect(result.trades[1].tax).toBeCloseTo(-804, 6);
    expect(result.trades[1].return).toBeCloseTo(-4020 + 804, 6);
    expect(result.finalCapital).toBeCloseTo(1_000_000 + 5960 - 1192, 2);
  });

  it("a losing trade alone pays no tax", () => {
    const result = run(
      [{ entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 100.5] }],
      { taxRate: 20, commissionRate: 0.6 },
    );
    // Up 0.5% before commission, down after it.
    expect(result.trades[0].return).toBeLessThan(0);
    expect(result.trades[0].tax).toBe(0);
  });

  it("carries a year's net loss forward, and lets it expire", () => {
    const trips: RoundTrip[] = [
      { entry: ["2023-02-01T00:00:00Z", 100], exit: ["2023-03-01T00:00:00Z", 95] }, // −5,000
      { entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 108] }, // +8,000
      { entry: ["2024-04-01T00:00:00Z", 100], exit: ["2024-05-01T00:00:00Z", 101] }, // +1,000
    ];
    // 2024 nets 8,000 − 5,000 carried = 3,000 → 600; then 4,000 → 800.
    expectTaxes(trips, { taxRate: 20 }, [0, 600, 200]);
    // No carryforward: 2024 is taxed in full.
    expectTaxes(trips, { taxRate: 20, lossCarryforwardYears: 0 }, [0, 1600, 200]);
  });

  it("uses the oldest carried loss first, only as much as needed, and drops expired ones", () => {
    const trips: RoundTrip[] = [
      { entry: ["2021-02-01T00:00:00Z", 100], exit: ["2021-03-01T00:00:00Z", 97] }, // −3,000
      { entry: ["2022-02-01T00:00:00Z", 100], exit: ["2022-03-01T00:00:00Z", 97] }, // −3,000
      { entry: ["2023-02-01T00:00:00Z", 100], exit: ["2023-03-01T00:00:00Z", 103] }, // +3,000
      { entry: ["2025-02-01T00:00:00Z", 100], exit: ["2025-03-01T00:00:00Z", 103] }, // +3,000
    ];
    // 2023 uses the 2021 loss. In 2025 the 2022 loss is still within 3 years
    // and covers the gain; the 2021 one would have expired.
    expectTaxes(trips, { taxRate: 20, lossCarryforwardYears: 3 }, [0, 0, 0, 0]);
    // With 2 years, the 2022 loss has expired by 2025.
    expectTaxes(trips, { taxRate: 20, lossCarryforwardYears: 2 }, [0, 0, 0, 600]);
  });

  it("starts the tax year on taxYearStart", () => {
    const trips: RoundTrip[] = [
      { entry: ["2024-03-01T00:00:00Z", 100], exit: ["2024-04-01T00:00:00Z", 110] },
      { entry: ["2024-04-08T00:00:00Z", 110], exit: ["2024-04-10T00:00:00Z", 100] },
    ];
    // Calendar year: one year, the loss refunds the gain's tax.
    expectTaxes(trips, { taxRate: 20 }, [2000, -2000]);
    // UK year from 6 April: the gain is in 2023-24 and the loss in 2024-25.
    const uk = expectTaxes(trips, { taxRate: 20, taxYearStart: { month: 4, day: 6 } }, [2000, 0]);
    expect(uk.settings.taxYearStart).toEqual({ month: 4, day: 6 });
  });

  it("decides a close's tax year in the clock of taxTimezoneOffsetMs", () => {
    const trips: RoundTrip[] = [
      { entry: ["2024-06-01T00:00:00Z", 100], exit: ["2024-07-01T00:00:00Z", 110] },
      // 2024-12-31 20:00 UTC is 2025-01-01 05:00 in JST.
      { entry: ["2024-12-01T00:00:00Z", 110], exit: ["2024-12-31T20:00:00Z", 100] },
    ];
    expectTaxes(trips, { taxRate: 20 }, [2000, -2000]);
    expectTaxes(trips, { taxRate: 20, taxTimezoneOffsetMs: 9 * 3_600_000 }, [2000, 0]);
  });

  it("taxRate 0 or absent records no tax", () => {
    const trips: RoundTrip[] = [
      { entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 110] },
    ];
    const none = run(trips, {});
    const zero = run(trips, { taxRate: 0 });
    expect(none.trades[0]).not.toHaveProperty("tax");
    expect(zero.trades).toEqual(none.trades);
    expect(zero.finalCapital).toBe(none.finalCapital);
  });

  it("a February 29 start begins on March 1 in a non-leap year", () => {
    const trips: RoundTrip[] = [
      { entry: ["2025-01-10T00:00:00Z", 100], exit: ["2025-02-28T00:00:00Z", 110] },
      { entry: ["2025-02-28T12:00:00Z", 110], exit: ["2025-03-01T00:00:00Z", 100] },
    ];
    // 2025-02-28 is still in the year that began 2024-02-29; 2025-03-01 starts the next.
    expectTaxes(trips, { taxRate: 20, taxYearStart: { month: 2, day: 29 } }, [2000, 0]);
  });

  it("leaves the default lossCarryforwardYears out of the settings", () => {
    const trips: RoundTrip[] = [
      { entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 110] },
    ];
    const infinite = run(trips, { taxRate: 20, lossCarryforwardYears: Number.POSITIVE_INFINITY });
    expect(infinite.settings).not.toHaveProperty("lossCarryforwardYears");
    expect(
      run(trips, { taxRate: 20, lossCarryforwardYears: 3 }).settings.lossCarryforwardYears,
    ).toBe(3);
  });

  it("batchBacktest nets each symbol on its own", () => {
    const a = scenario([
      { entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 110] },
    ]);
    const b = scenario([
      { entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 90] },
    ]);
    const result = batchBacktest(
      [
        { symbol: "A", candles: a.candles },
        { symbol: "B", candles: b.candles },
      ],
      at(...a.entries),
      at(...a.exits),
      { capital: 2_000_000, fillMode: "same-bar-close", sizing: FIXED_1000, taxRate: 20 },
    );
    // A gains 10,000 and B loses 10,000 in the same year, but the netting is
    // per symbol: A pays 2,000 and B gets no refund.
    expect(result.symbols.map((s) => taxes(s.result))).toEqual([[2000], [0]]);
  });

  it("rejects invalid tax options", () => {
    const trips: RoundTrip[] = [
      { entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 110] },
    ];
    expect(() => run(trips, { taxRate: 20, taxYearStart: { month: 2, day: 30 } })).toThrow(
      /taxYearStart.day/,
    );
    expect(() => run(trips, { taxRate: 20, lossCarryforwardYears: -1 })).toThrow(
      /lossCarryforwardYears/,
    );
  });

  it("runBacktestScaled nets tax the same way", () => {
    const trips: RoundTrip[] = [
      { entry: ["2024-02-01T00:00:00Z", 100], exit: ["2024-03-01T00:00:00Z", 110] },
      { entry: ["2024-04-01T00:00:00Z", 100], exit: ["2024-05-01T00:00:00Z", 90] },
    ];
    const { candles, entries, exits } = scenario(trips);
    const result = runBacktestScaled(candles, at(...entries), at(...exits), {
      capital: 100_000,
      fillMode: "same-bar-close",
      taxRate: 20,
      scaledEntry: { tranches: 2, strategy: "equal", intervalType: "price", priceInterval: -50 },
    });
    // One tranche of half the capital fills each time: 500 shares make
    // +5,000; after it, 520 shares lose 5,200. The year nets −200, so the
    // tax paid on the first trade is refunded in full.
    expect(result.trades.map((t) => t.return + (t.tax ?? 0))).toEqual([5000, -5200]);
    expect(taxes(result)).toEqual([1000, -1000]);
    expect(result.finalCapital).toBeCloseTo(99_800, 6);
  });
});

describe("backtest and streaming settle identical tax", () => {
  const trips: RoundTrip[] = [
    { entry: ["2023-03-01T00:00:00Z", 100], exit: ["2023-04-03T00:00:00Z", 112] },
    { entry: ["2023-04-03T12:00:00Z", 112], exit: ["2023-04-04T00:00:00Z", 106] },
    { entry: ["2024-01-10T00:00:00Z", 106], exit: ["2024-02-01T00:00:00Z", 90] },
    { entry: ["2024-03-01T00:00:00Z", 90], exit: ["2024-04-05T23:00:00Z", 99] },
    { entry: ["2024-06-01T00:00:00Z", 99], exit: ["2024-07-01T00:00:00Z", 110] },
    { entry: ["2025-08-01T00:00:00Z", 110], exit: ["2025-09-01T00:00:00Z", 104] },
    { entry: ["2026-05-01T00:00:00Z", 104], exit: ["2026-06-01T00:00:00Z", 125] },
  ];
  const taxOptions = {
    taxRate: 20.315,
    taxYearStart: { month: 4, day: 6 },
    taxTimezoneOffsetMs: 3_600_000,
    lossCarryforwardYears: 1,
  };
  const costs = { commission: 3, commissionRate: 0.1, slippage: 0.05 };

  it("trade for trade, through a saved and restored streaming state", () => {
    const backtest = run(trips, { ...taxOptions, ...costs });

    const options = { capital: 1_000_000, ...taxOptions, ...costs };
    let tracker = createPositionTracker(options);
    for (const [i, t] of trips.entries()) {
      tracker.openPosition(t.entry[1], 1000, Date.parse(t.entry[0]));
      tracker.closePosition(t.exit[1], Date.parse(t.exit[0]), "exit-signal");
      if (i === 2) {
        // Round-trip the state through JSON mid-run.
        const saved = JSON.parse(JSON.stringify(tracker.getState()));
        expect(saved.taxState).toBeDefined();
        tracker = createPositionTracker(options, saved);
      }
    }
    const streamed = tracker.getTrades();

    expect(streamed).toHaveLength(trips.length);
    for (const [i, t] of streamed.entries()) {
      expect(t.tax).toBeCloseTo(backtest.trades[i].tax as number, 6);
      expect(t.return).toBeCloseTo(backtest.trades[i].return, 6);
    }
    expect(tracker.getAccount().currentCapital).toBeCloseTo(backtest.finalCapital, 2);
    // Some closes paid, some were refunded, and a carried loss covered a gain.
    expect(streamed.some((t) => (t.tax ?? 0) < 0)).toBe(true);
    expect(streamed.some((t) => (t.tax ?? 0) > 0)).toBe(true);
    expect(streamed[3].return).toBeGreaterThan(0);
    expect(streamed[3].tax).toBeCloseTo(0, 9);
  });
});
