import { describe, expect, it } from "vitest";
import { mulberry32 } from "../../core/random";
import type {
  ConditionFn,
  NormalizedCandle,
  PortfolioBacktestOptions,
  SymbolData,
} from "../../types";
import { runBacktest } from "../engine";
import { portfolioBacktest } from "../portfolio";

const DAY = 86_400_000;
const START = Date.UTC(2024, 0, 1);

/** Bars given as [open, high, low, close] or one flat price, a day apart */
function symbol(
  name: string,
  bars: (number | [number, number, number, number])[],
  firstDay = 0,
): SymbolData {
  return {
    symbol: name,
    candles: bars.map((bar, i) => {
      const [open, high, low, close] = Array.isArray(bar) ? bar : [bar, bar, bar, bar];
      return { time: START + (firstDay + i) * DAY, open, high, low, close, volume: 1000 };
    }),
  };
}

const day = (candle: NormalizedCandle) => Math.round((candle.time - START) / DAY);

/** Signals on given days, for the symbols whose first open is in the plan */
function on(plan: Record<number, number[]>): ConditionFn {
  return (_indicators, candle, _index, candles) =>
    plan[candles[0].open]?.includes(day(candle)) ?? false;
}
const never: ConditionFn = () => false;
const always: ConditionFn = () => true;

function run(
  datasets: SymbolData[],
  entry: ConditionFn,
  exit: ConditionFn,
  options: Partial<PortfolioBacktestOptions>,
) {
  return portfolioBacktest(datasets, entry, exit, {
    capital: 1000,
    allocation: { type: "equal" },
    ...options,
  });
}

describe("portfolioBacktest with maxPositions", () => {
  const three = [
    symbol("A", [10, 10, 10, 10, 10]),
    symbol("B", [20, 20, 20, 20, 20]),
    symbol("C", [40, 40, 40, 40, 40]),
  ];

  it("holds at most maxPositions and lists the entries left out", () => {
    const result = run(three, on({ 10: [0, 1], 20: [1], 40: [1] }), never, { maxPositions: 2 });
    expect(result.allTrades.map((t) => t.symbol)).toEqual(["A", "B"]);
    expect(result.peakConcurrentPositions).toBe(2);
    expect(result.skippedEntries).toEqual([
      { symbol: "C", time: START + 2 * DAY, signalTime: START + DAY, reason: "noSlot" },
    ]);
  });

  it("gives each entry 1 / maxPositions of the account's current equity", () => {
    // A's 500 double before B enters, so B gets half of 1500 and doubles too.
    const datasets = [symbol("A", [10, 10, 10, 20, 20, 20]), symbol("B", [30, 30, 30, 30, 30, 60])];
    const result = run(datasets, on({ 10: [1], 30: [3] }), on({ 10: [3] }), { maxPositions: 2 });
    expect(result.symbols.map((s) => s.result.totalReturn)).toEqual([500, 750]);
    expect(result.portfolio.finalCapital).toBe(2250);
  });

  it("fills the highest rank first, and the order of the datasets without one", () => {
    const entry = on({ 10: [1], 20: [1], 40: [1] });
    const first = (options: Partial<PortfolioBacktestOptions>) =>
      run(three, entry, never, { maxPositions: 1, ...options }).allTrades.map((t) => t.symbol);
    expect(first({})).toEqual(["A"]);
    expect(first({ rank: (_i, candle) => candle.close })).toEqual(["C"]);
    expect(first({ rank: (_i, candle) => -candle.close })).toEqual(["A"]);
    const atClose = { tradeOptions: { fillMode: "same-bar-close" as const } };
    expect(first({ ...atClose, rank: (_i, candle) => candle.close })).toEqual(["C"]);
    // Equal ranks keep the order; null and NaN come last.
    expect(first({ rank: () => 1 })).toEqual(["A"]);
    expect(first({ rank: (_i, c) => (c.close === 20 ? -5 : null) })).toEqual(["B"]);
    expect(first({ rank: (_i, c) => (c.close === 40 ? -5 : Number.NaN) })).toEqual(["C"]);
  });

  it("ranks an entry on the bar it was signalled on", () => {
    const seen: number[] = [];
    run([three[0]], on({ 10: [1] }), never, {
      maxPositions: 1,
      rank: (_indicators, candle, index, candles) => {
        expect(candles[index]).toBe(candle);
        seen.push(index);
        return 0;
      },
    });
    expect(seen).toEqual([1]);
  });

  it("lets an exit at the open pay for an entry at the same open", () => {
    const result = run(three.slice(0, 2), on({ 10: [1], 20: [2] }), on({ 10: [2] }), {
      maxPositions: 1,
    });
    // A leaves and B enters at the open of day 3.
    expect(result.allTrades.map((t) => [t.symbol, t.entryTime, t.exitTime])).toEqual([
      ["A", START + 2 * DAY, START + 3 * DAY],
      ["B", START + 3 * DAY, START + 4 * DAY],
    ]);
    expect(result.skippedEntries).toEqual([]);
  });

  it("does not let a stop during the bar free a slot for that bar's open", () => {
    const datasets = [
      symbol("A", [10, 10, 10, [10, 10, 5, 6], 6, 6]),
      symbol("B", [20, 20, 20, 20, 20, 20]),
    ];
    const result = run(datasets, on({ 10: [1], 20: [2] }), never, {
      maxPositions: 1,
      tradeOptions: { stopLoss: 20, slTpMode: "intraday" },
    });
    expect(result.allTrades).toHaveLength(1);
    expect(result.allTrades[0]).toMatchObject({ symbol: "A", exitTime: START + 3 * DAY });
    expect(result.skippedEntries).toMatchObject([
      { symbol: "B", time: START + 3 * DAY, reason: "noSlot" },
    ]);
  });

  it("lets a stop during the bar free the slot for an entry at that bar's close", () => {
    const datasets = [
      symbol("A", [10, 10, 10, [10, 10, 5, 6], 6, 6]),
      symbol("B", [20, 20, 20, 20, 20, 20]),
    ];
    const result = run(datasets, on({ 10: [1], 20: [3] }), never, {
      maxPositions: 1,
      tradeOptions: { stopLoss: 20, slTpMode: "intraday", fillMode: "same-bar-close" },
    });
    expect(result.allTrades.map((t) => [t.symbol, t.entryTime])).toEqual([
      ["A", START + DAY],
      ["B", START + 3 * DAY],
    ]);
    expect(result.peakConcurrentPositions).toBe(1);
  });

  it("shrinks an entry to the cash left, and skips it when there is next to none", () => {
    // A grows to 6 times its cost, so a third of the equity is more than the
    // cash that is left.
    const datasets = [
      symbol("A", [10, 10, 10, 60, 60, 60, 60]),
      symbol("B", [20, 20, 20, 20, 20, 20, 20]),
      symbol("C", [40, 40, 40, 40, 40, 40, 40]),
    ];
    const result = run(datasets, on({ 10: [1], 20: [3], 40: [3] }), never, { maxPositions: 3 });
    // Equity 2666.67, a third is 888.89; cash is 666.67, so B takes it all.
    expect(result.resizedEntryCount).toBe(1);
    expect(result.allTrades.map((t) => t.symbol)).toEqual(["A", "B"]);
    expect(result.skippedEntries).toMatchObject([{ symbol: "C", reason: "insufficientCash" }]);
    expect(result.peakConcurrentPositions).toBe(2);

    // At 60 times its cost A leaves B about 3% of its share: still an entry.
    datasets[0] = symbol("A", [10, 10, 10, 600, 600, 600, 600]);
    const late = run(datasets, on({ 10: [1], 20: [3] }), never, { maxPositions: 3 });
    expect(late.allTrades.map((t) => t.symbol)).toEqual(["A", "B"]);
  });

  it("sizes an entry at the open from the equity after the exits at that open", () => {
    // A is sold at 12, above its close of 10; B gets all of the 1200.
    const datasets = [symbol("A", [10, 10, 10, 12, 12, 12]), symbol("B", [20, 20, 20, 20, 40, 40])];
    const entry = on({ 10: [1], 20: [2] });
    const result = run(datasets, entry, on({ 10: [2] }), { maxPositions: 1 });
    expect(result.symbols.map((s) => s.result.totalReturn)).toEqual([200, 1200]);
    // The cost of A's exit is no shortage of cash for B.
    const withCosts = run(datasets, entry, on({ 10: [2] }), {
      maxPositions: 1,
      tradeOptions: { commissionRate: 1 },
    });
    expect(withCosts.allTrades).toHaveLength(2);
    expect(withCosts.resizedEntryCount).toBe(0);
  });

  it("gives sizing the account's equity, also at the open", () => {
    const seen: number[] = [];
    run(three.slice(0, 2), on({ 10: [1], 20: [2] }), never, {
      maxPositions: 2,
      tradeOptions: {
        sizing: {
          method: "custom",
          calculate: ({ equity }) => {
            seen.push(equity);
            return 10;
          },
        },
      },
    });
    expect(seen).toEqual([1000, 1000]);
  });

  it("lists an entry whose commission takes all it was given", () => {
    for (const commission of [19.9, 20]) {
      const result = run([three[0]], on({ 10: [1] }), never, {
        capital: 100,
        maxPositions: 5,
        tradeOptions: { commission, commissionRate: 1 },
      });
      expect(result.allTrades).toEqual([]);
      expect(result.skippedEntries).toMatchObject([{ reason: "insufficientCash" }]);
    }
  });

  it("closes a symbol's last bar after the entries at that close", () => {
    const datasets = [symbol("A", [10, 10, 10]), three[1]];
    const result = run(datasets, on({ 10: [1], 20: [2] }), never, {
      maxPositions: 1,
      tradeOptions: { fillMode: "same-bar-close" },
    });
    expect(result.allTrades.map((t) => t.symbol)).toEqual(["A"]);
    expect(result.skippedEntries).toMatchObject([{ symbol: "B", reason: "noSlot" }]);
  });

  it("does not call an entry its own sizing declined short of cash", () => {
    const datasets = [symbol("A", [10, 10, 10, 60, 60, 60, 60]), symbol("B", Array(7).fill(20))];
    const options = (commission: number, declined: boolean) => ({
      maxPositions: 2,
      tradeOptions: {
        commission,
        sizing: {
          method: "custom" as const,
          calculate: ({ entryPrice }: { entryPrice: number }) =>
            entryPrice === 20 && declined ? 0 : 1000,
        },
      },
    });
    const entry = on({ 10: [1], 20: [3] });
    // B wants half of the grown equity, which is more than the cash left.
    expect(run(datasets, entry, never, options(0, true)).skippedEntries).toEqual([]);
    expect(run(datasets, entry, never, options(0, false)).resizedEntryCount).toBe(1);
    // A fixed commission can take all the cash there is.
    expect(run(datasets, entry, never, options(499, false)).skippedEntries).toMatchObject([
      { symbol: "B", reason: "insufficientCash" },
    ]);
  });

  it("uses the weights of a fixed allocation and maxSymbolExposure", () => {
    const entry = on({ 10: [1], 20: [1] });
    const pnl = (options: Partial<PortfolioBacktestOptions>) => {
      const datasets = [symbol("A", [10, 10, 10, 20, 20]), symbol("B", [20, 20, 20, 40, 40])];
      return run(datasets, entry, never, { maxPositions: 2, ...options }).symbols.map(
        (s) => s.result.totalReturn,
      );
    };
    // Both prices double, so the P&L equals the amount invested.
    expect(pnl({})).toEqual([500, 500]);
    expect(pnl({ allocation: { type: "fixed", weights: { A: 0.7, B: 0.3 } } })).toEqual([700, 300]);
    expect(pnl({ allocation: { type: "fixed", weights: { A: 1, B: 0 } } })).toEqual([1000, 0]);
    expect(pnl({ maxSymbolExposure: 10 })).toEqual([100, 100]);
  });

  it("nets tax across symbols", () => {
    // A gains 500 and B, closed on the same day, loses 500.
    const datasets = [
      symbol("A", [10, 10, 10, 20, 20]),
      symbol("B", [40, 40, 40, [40, 40, 0.0001, 0.0001], 0.0001]),
    ];
    const options = { tradeOptions: { taxRate: 20 } };
    const entry = on({ 10: [1], 40: [1] });
    const shared = run(datasets, entry, never, { ...options, maxPositions: 2 });
    const separate = run(datasets, entry, never, options);
    expect(shared.portfolio.finalCapital).toBeCloseTo(1000, 1);
    expect(separate.portfolio.finalCapital).toBeCloseTo(900, 1);
  });

  it("holds a symbol without a bar at its last close", () => {
    const b = symbol("B", [20, 20, 20, 20, 20, 20]);
    const a = symbol("A", [10, 10, 10, 20, 20, 20]);
    a.candles.splice(4, 1); // no bar on day 4
    const result = run([a, b], on({ 10: [1] }), never, { maxPositions: 2 });
    expect(result.equityCurve.map((p) => p.equity)).toEqual([1000, 1000, 1000, 1500, 1500, 1500]);
  });

  it("closes a symbol on its own last bar and reuses the slot", () => {
    const result = run([symbol("A", [10, 10, 10]), three[1]], on({ 10: [1], 20: [2] }), never, {
      maxPositions: 1,
    });
    expect(result.allTrades.map((t) => [t.symbol, t.exitTime])).toEqual([
      ["A", START + 2 * DAY],
      ["B", START + 4 * DAY],
    ]);
  });

  it("accepts candles out of order, sharing a time, or too few to trade", () => {
    const shuffled = symbol("A", [10, 11, 12, 13, 14]);
    shuffled.candles.reverse();
    const twice = symbol("B", [20, 21, 22, 23]);
    twice.candles[2] = { ...twice.candles[2], time: twice.candles[1].time };
    const datasets = [shuffled, twice, symbol("C", [40]), symbol("D", [])];
    const result = run(datasets, always, never, { maxPositions: 4 });
    expect(result.allTrades.map((t) => t.symbol).sort()).toEqual(["A", "B"]);
    const times = result.equityCurve.map((p) => p.time);
    expect(times).toEqual([...new Set(times)].sort((x, y) => x - y));
    expect(result.symbols).toHaveLength(4);
  });

  it("sizes from the account's equity and shows a custom sizing all closed trades", () => {
    // A buys 10 shares at 10 and sells them at 20; then B is sized.
    const datasets = [symbol("A", [10, 10, 20, 20, 20]), three[1]];
    const seen: [number, number][] = [];
    run(datasets, on({ 10: [1], 20: [3] }), on({ 10: [2] }), {
      maxPositions: 2,
      tradeOptions: {
        fillMode: "same-bar-close",
        sizing: {
          method: "custom",
          calculate: ({ equity, closedTrades }) => {
            seen.push([equity, closedTrades.length]);
            return 10;
          },
        },
      },
    });
    expect(seen).toEqual([
      [1000, 0],
      [1100, 1],
    ]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects maxPositions %s", (n) => {
    expect(() => run(three, always, never, { maxPositions: n })).toThrow(/positive integer/);
  });

  it.each([-1, Number.NaN])("rejects maxSymbolExposure %s", (maxSymbolExposure) => {
    expect(() => run(three, always, never, { maxPositions: 2, maxSymbolExposure })).toThrow(
      /maxSymbolExposure/,
    );
  });

  describe("with maxPortfolioDrawdown", () => {
    const at = (d: number) => START + d * DAY;
    // A gets 500 of the 1000: at 8 the account is exactly 10% down, at 9 only 5%.
    const falling = [
      symbol("A", [10, 10, 10, 8, 9, 9, 9, 9]),
      symbol("B", [20, 20, 20, 20, 20, 20, 20, 20]),
    ];
    const halt = { maxPositions: 2, maxPortfolioDrawdown: 10 };

    it("makes no entry at the limit and resumes when the account recovers", () => {
      const entry = on({ 10: [1], 20: [3, 4] });
      const result = run(falling, entry, never, halt);
      expect(result.skippedEntries).toEqual([
        { symbol: "B", time: at(4), signalTime: at(3), reason: "drawdown" },
      ]);
      expect(result.allTrades.map((t) => [t.symbol, t.entryTime])).toEqual([
        ["A", at(2)],
        ["B", at(5)],
      ]);
      // A is not sold because of the halt.
      expect(result.allTrades[0].exitReason).toBe("endOfData");
      expect(result).not.toHaveProperty("haltedSince");
      const above = run(falling, entry, never, { ...halt, maxPortfolioDrawdown: 10.1 });
      expect(above.skippedEntries).toEqual([]);
    });

    it("stays halted to the end once nothing is open, and says since when", () => {
      const datasets = [symbol("A", [10, 10, 10, 8, 8, 8, 8]), symbol("B", Array(7).fill(20))];
      const result = run(datasets, on({ 10: [1], 20: [3, 4, 5] }), on({ 10: [3] }), halt);
      expect(result.allTrades.map((t) => t.symbol)).toEqual(["A"]);
      expect(result.skippedEntries?.map((s) => s.reason)).toEqual(Array(3).fill("drawdown"));
      expect(result.haltedSince).toBe(at(3));
    });

    it("counts the exits at the same open", () => {
      // The close at 8 halts; A is then sold at 11, so B may enter at that open.
      const datasets = [symbol("A", [10, 10, 10, 8, 11, 11]), symbol("B", Array(6).fill(20))];
      const result = run(datasets, on({ 10: [1], 20: [3] }), on({ 10: [3] }), halt);
      expect(result.allTrades.map((t) => t.symbol)).toEqual(["A", "B"]);
      expect(result.skippedEntries).toEqual([]);
    });

    it("measures from the highest close, not from the starting capital", () => {
      // 1000, then 1500 at A's 20, then 1300: 13% below the peak.
      const datasets = [symbol("A", [10, 10, 10, 20, 16, 16]), symbol("B", Array(6).fill(30))];
      const result = run(datasets, on({ 10: [1], 30: [4] }), never, halt);
      expect(result.skippedEntries).toMatchObject([{ symbol: "B", reason: "drawdown" }]);
      expect(result.haltedSince).toBe(at(4));
    });

    it("takes the peak from the end of a bar, not from an exit at the open", () => {
      // A's exit at 14 lifts the account to 1200 at the open; B, bought there,
      // closes the bar 10% down. The highest close is 1080: C may still enter.
      const datasets = [
        symbol("A", [10, 10, 10, 10, 14, 14, 14]),
        symbol("B", [20, 20, 20, 20, [20, 20, 16, 16], 16, 16]),
        symbol("C", [30, 30, 30, 30, 30, 30, 30]),
      ];
      const result = run(datasets, on({ 10: [1], 20: [3], 30: [4] }), on({ 10: [3] }), halt);
      expect(result.equityCurve[4].equity).toBe(1080);
      expect(result.allTrades.map((t) => t.symbol)).toEqual(["A", "B", "C"]);
    });

    it("checks once for all entries of the same moment", () => {
      // The commission of either entry takes the account past 2%.
      const options = { ...halt, maxPortfolioDrawdown: 2, tradeOptions: { commission: 30 } };
      const result = run(three, on({ 10: [1], 20: [1] }), never, options);
      expect(result.allTrades.map((t) => t.symbol)).toEqual(["A", "B"]);
      expect(result.haltedSince).toBe(at(2));
    });

    it("names the halt, not the slots, when both keep an entry out", () => {
      const result = run(falling, on({ 10: [1], 20: [3] }), never, { ...halt, maxPositions: 1 });
      expect(result.skippedEntries).toMatchObject([{ symbol: "B", reason: "drawdown" }]);
    });

    it("uses the equity at that close for an entry at the close", () => {
      const tradeOptions = { fillMode: "same-bar-close" as const };
      const result = run(falling, on({ 10: [1], 20: [3, 4] }), never, { ...halt, tradeOptions });
      expect(result.skippedEntries).toEqual([
        { symbol: "B", time: at(3), signalTime: at(3), reason: "drawdown" },
      ]);
      expect(result.allTrades.map((t) => t.entryTime)).toEqual([at(1), at(4)]);
    });

    it.each([0, -5, Number.NaN])("rejects %s", (maxPortfolioDrawdown) => {
      expect(() => run(three, always, never, { maxPositions: 2, maxPortfolioDrawdown })).toThrow(
        /maxPortfolioDrawdown must be a positive number/,
      );
    });
  });

  it("rejects what a shared account does not support", () => {
    expect(() =>
      run(three, always, never, {
        maxPositions: 2,
        tradeOptions: {
          orderType: { type: "limit", price: 10 },
          margin: { leverage: 2, maintenanceMargin: 0.25, marginCallAction: "liquidate" },
        },
      }),
    ).toThrow(/orderType[\s\S]*margin/);
    expect(() => run(three, always, never, { rank: () => 1 })).toThrow(/set `maxPositions`/);
  });

  it("adds no new fields without maxPositions", () => {
    const result = run(three, always, never, {});
    expect(result).not.toHaveProperty("skippedEntries");
    expect(result).not.toHaveProperty("resizedEntryCount");
  });
});

describe("portfolioBacktest with maxPositions on random data", () => {
  const cases = Array.from({ length: 150 }, (_, seed) => {
    const random = mulberry32(seed + 1);
    const chance = (p: number) => random() < p;
    const datasets = Array.from({ length: 2 + Math.floor(random() * 4) }, (_, s) => {
      let price = 50 + random() * 100;
      const candles: NormalizedCandle[] = [];
      for (let i = 0; i < 60; i++) {
        if (chance(0.1)) continue; // calendars differ
        const open = price * (1 + (random() - 0.5) * 0.06);
        const close = open * (1 + (random() - 0.5) * 0.08);
        candles.push({
          time: START + i * 7 * DAY,
          open,
          high: Math.max(open, close) * (1 + random() * 0.03),
          low: Math.min(open, close) * (1 - random() * 0.03),
          close,
          volume: 1000,
        });
        price = close;
      }
      return { symbol: `S${s}`, candles };
    });
    const signal =
      (salt: number, p: number): ConditionFn =>
      (_indicators, candle) => {
        const x = Math.sin(candle.close * 12.9898 + salt) * 43758.5453;
        return x - Math.floor(x) < p;
      };
    const tradeOptions: PortfolioBacktestOptions["tradeOptions"] = {
      fillMode: chance(0.5) ? "next-bar-open" : "same-bar-close",
      slTpMode: chance(0.5) ? "intraday" : "close-only",
      direction: chance(0.3) ? "short" : "long",
      commissionRate: random() * 0.3,
      taxRate: chance(0.5) ? 20 : 0,
      ...(chance(0.6) ? { stopLoss: 2 + random() * 6 } : {}),
      ...(chance(0.6) ? { takeProfit: 2 + random() * 8 } : {}),
      ...(chance(0.3) ? { partialTakeProfit: { threshold: 2, sellPercent: 50 } } : {}),
      ...(chance(0.3) ? { sizing: { method: "risk-based" as const, riskPercent: 2 } } : {}),
    };
    return { seed, datasets, entry: signal(1, 0.4), exit: signal(2, 0.15), tradeOptions, random };
  });

  it("keeps the slot limit, and accounts for every unit of money", () => {
    let trades = 0;
    for (const { seed, datasets, entry, exit, tradeOptions, random } of cases) {
      const maxPositions = 1 + Math.floor(random() * datasets.length);
      const result = run(datasets, entry, exit, { capital: 100_000, maxPositions, tradeOptions });
      trades += result.allTrades.length;
      const label = `seed ${seed}`;
      expect(result.peakConcurrentPositions, label).toBeLessThanOrEqual(maxPositions);
      const pnl = result.allTrades.reduce((sum, t) => sum + t.return, 0);
      const { finalCapital } = result.portfolio;
      // Trades and symbols are rounded to cents.
      expect(Math.abs(100_000 + pnl - finalCapital), label).toBeLessThan(1);
      const bySymbol = result.symbols.reduce((sum, s) => sum + s.result.totalReturn, 0);
      expect(Math.abs(100_000 + bySymbol - finalCapital), label).toBeLessThan(0.1);
      expect(result.equityCurve.at(-1)?.equity, label).toBeCloseTo(finalCapital, 1);
    }
    expect(trades).toBeGreaterThan(1000);
  });

  it("changes nothing before maxPortfolioDrawdown first turns an entry down", () => {
    let halted = 0;
    for (const { seed, datasets, entry, exit, tradeOptions } of cases) {
      const options = { capital: 100_000, maxPositions: 2, tradeOptions };
      const free = run(datasets, entry, exit, options);
      const limited = run(datasets, entry, exit, { ...options, maxPortfolioDrawdown: 8 });
      const first = limited.skippedEntries?.find((s) => s.reason === "drawdown")?.time;
      const untilHalt = (curve: typeof free.equityCurve) =>
        curve.filter((p) => first === undefined || p.time < first);
      expect(untilHalt(limited.equityCurve), `seed ${seed}`).toEqual(untilHalt(free.equityCurve));
      if (first !== undefined) halted++;
    }
    expect(halted).toBeGreaterThan(20);
    expect(halted).toBeLessThan(cases.length);
  });

  it("matches runBacktest with one symbol and one slot", () => {
    for (const { seed, datasets, entry, exit, tradeOptions } of cases) {
      const options = { capital: 100_000, tradeOptions };
      const shared = run([datasets[0]], entry, exit, { ...options, maxPositions: 1 });
      const single = runBacktest(datasets[0].candles, entry, exit, {
        capital: 100_000,
        ...tradeOptions,
      });
      const { equityCurve: a, ...rest } = shared.symbols[0].result;
      const { equityCurve: b, ...expected } = single;
      expect(rest.trades.length, `seed ${seed}`).toBe(expected.trades.length);
      expect(rest.finalCapital, `seed ${seed}`).toBeCloseTo(expected.finalCapital, 1);
      expect(a?.length).toBe(b?.length);
      a?.forEach((equity, i) => {
        expect(equity, `seed ${seed} bar ${i}`).toBeCloseTo(b?.[i] ?? Number.NaN, 4);
      });
    }
  });
});
