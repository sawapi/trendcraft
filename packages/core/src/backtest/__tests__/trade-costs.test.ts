/**
 * `Trade.costs` / `BacktestResult.costs`: what trading cost, by cause.
 *
 * The parts are checked against figures worked out from the fills, not
 * against a second run without costs: under compounding, a run without costs
 * sizes its later trades differently, so the gap between the two runs is not
 * what was paid.
 */

import { describe, expect, it } from "vitest";
import { applyEquityCurveFilter } from "../../meta-strategy/equity-curve";
import { createPositionTracker } from "../../streaming/position-manager/position-tracker";
import type {
  BacktestOptions,
  BacktestResult,
  CostBreakdown,
  NormalizedCandle,
  Trade,
} from "../../types";
import { goldenCross } from "../conditions/ma-cross";
import { sumCosts } from "../costs";
import { runBacktest } from "../engine";
import { limitBelowClose } from "../order-types";
import { batchBacktest, portfolioBacktest } from "../portfolio";
import { runBacktestScaled } from "../scaled-entry";
import { at, stepCandles } from "./step-candles";

const DAY = 86_400_000;
const PARTS = ["commission", "slippage", "marginInterest", "tax"] as const;

/** Prices that swing enough for trades of both signs. */
function wave(n: number, phase = 0): NormalizedCandle[] {
  return Array.from({ length: n }, (_, i) => {
    const mid = 100 + 12 * Math.sin((i + phase) / 5) + 4 * Math.sin((i + phase) / 2);
    const open = mid - 0.5;
    const close = mid + 0.5;
    return {
      time: Date.UTC(2023, 0, 1) + i * DAY,
      open,
      high: close + 1,
      low: open - 1,
      close,
      volume: 1_000_000,
    };
  });
}

const everyTenth = (offset: number) => (_: unknown, __: unknown, i: number) => i % 10 === offset;

function costsOf(trade: Trade): CostBreakdown {
  if (!trade.costs) throw new Error("trade has no costs");
  return trade.costs;
}

function sharesOf(trade: Trade): number {
  return ((trade.return / trade.returnPercent) * 100) / trade.entryPrice;
}

/** Undo a fixed percent slippage: the price the fill was quoted at. */
function quoted(fill: number, percent: number, side: "buy" | "sell"): number {
  return side === "buy" ? fill / (1 + percent / 100) : fill / (1 - percent / 100);
}

/** P&L before costs, from the fills and the fixed slippage alone. */
function pnlBeforeCosts(trade: Trade, slippage: number): number {
  const short = trade.direction === "short";
  const entry = quoted(trade.entryPrice, slippage, short ? "sell" : "buy");
  const exit =
    trade.exitReason === "endOfData"
      ? trade.exitPrice
      : quoted(trade.exitPrice, slippage, short ? "buy" : "sell");
  return (short ? entry - exit : exit - entry) * sharesOf(trade);
}

function expectAccountedFor(result: BacktestResult, slippage: number): void {
  expect(result.trades.length).toBeGreaterThan(3);
  for (const trade of result.trades) {
    const costs = costsOf(trade);
    expect(trade.return + costs.total).toBeCloseTo(pnlBeforeCosts(trade, slippage), 5);
    expect(costs.total).toBeCloseTo(
      PARTS.reduce((sum, part) => sum + costs[part], 0),
      8,
    );
    expect(costs.commission).toBeGreaterThanOrEqual(0);
    expect(costs.slippage).toBeGreaterThanOrEqual(0);
    expect(costs.tax).toBe(trade.tax ?? 0);
  }
  for (const part of [...PARTS, "total"] as const) {
    const sum = result.trades.reduce((s, t) => s + costsOf(t)[part], 0);
    expect(result.costs?.[part]).toBeCloseTo(sum, 1);
  }
}

describe("costs of a hand-worked round trip", () => {
  const FIXED_100: BacktestOptions["sizing"] = { method: "custom", calculate: () => 100 };

  it("splits a long trade into commission, slippage and tax", () => {
    const candles = stepCandles([
      { price: 100, bars: 3 },
      { price: 120, bars: 3 },
    ]);
    const { trades, costs } = runBacktest(candles, at(1), at(3), {
      capital: 100_000,
      sizing: FIXED_100,
      commission: 5,
      commissionRate: 0.1,
      slippage: 1,
      taxRate: 20,
    });
    // Buys 100 at 101 (quoted 100), sells 100 at 118.8 (quoted 120).
    const commission = 5 + 10.1 + 5 + 11.88;
    const slippage = 100 + 120;
    const tax = 0.2 * (1780 - commission);
    expect(trades).toHaveLength(1);
    const c = costsOf(trades[0]);
    expect(c.commission).toBeCloseTo(commission, 8);
    expect(c.slippage).toBeCloseTo(slippage, 8);
    expect(c.tax).toBeCloseTo(tax, 8);
    expect(c.marginInterest).toBe(0);
    expect(trades[0].return + c.total).toBeCloseTo(2000, 8);
    expect(costs?.total).toBeCloseTo(commission + slippage + tax, 2);
  });

  it("counts a short's slippage as a cost on both fills", () => {
    const candles = stepCandles([
      { price: 120, bars: 3 },
      { price: 100, bars: 3 },
    ]);
    const { trades } = runBacktest(candles, at(1), at(3), {
      capital: 100_000,
      direction: "short",
      sizing: FIXED_100,
      slippage: 1,
    });
    // Sells at 118.8 (quoted 120), buys back at 101 (quoted 100).
    expect(costsOf(trades[0]).slippage).toBeCloseTo(120 + 100, 8);
    expect(trades[0].return + costsOf(trades[0]).total).toBeCloseTo(2000, 8);
  });

  it("reports the interest on a margin loan", () => {
    const candles = stepCandles([
      { price: 100, bars: 3 },
      { price: 110, bars: 12 },
    ]);
    const { trades } = runBacktest(candles, at(1), at(11), {
      capital: 100_000,
      margin: {
        leverage: 2,
        maintenanceMargin: 0.25,
        interestRate: 0.365,
        marginCallAction: "liquidate",
      },
    });
    // 100,000 borrowed for the 10 days between the fills at 0.1% a day.
    expect(costsOf(trades[0]).marginInterest).toBeCloseTo(1000, 6);
    expect(costsOf(trades[0]).total).toBeCloseTo(1000, 6);
  });

  it("charges no slippage on the forced close at the end of the data", () => {
    const candles = stepCandles([{ price: 100, bars: 5 }]);
    const { trades } = runBacktest(candles, at(1), at(), {
      capital: 100_000,
      sizing: FIXED_100,
      slippage: 1,
    });
    expect(trades[0].exitReason).toBe("endOfData");
    expect(costsOf(trades[0]).slippage).toBeCloseTo(100, 8);
  });

  it("reports a tax refund as a negative cost", () => {
    const candles = stepCandles([
      { price: 100, bars: 3 },
      { price: 120, bars: 4 },
      { price: 110, bars: 3 },
    ]);
    const { trades, costs } = runBacktest(candles, at(1, 4), at(3, 7), {
      capital: 100_000,
      sizing: FIXED_100,
      taxRate: 20,
    });
    expect(trades.map((t) => costsOf(t).tax)).toEqual([400, -200]);
    expect(costs).toEqual({
      commission: 0,
      slippage: 0,
      marginInterest: 0,
      tax: 200,
      total: 200,
    });
  });
});

describe("costs account for the whole gap between P&L before and after them", () => {
  const candles = wave(240);
  const costly: BacktestOptions = {
    capital: 100_000,
    commission: 3,
    commissionRate: 0.2,
    slippage: 0.3,
    taxRate: 20,
  };
  const scenarios: Array<[string, Partial<BacktestOptions>]> = [
    ["a long run", {}],
    ["a short run", { direction: "short" }],
    ["fills at the close", { fillMode: "same-bar-close" }],
    ["a limit order", { orderType: { type: "limit", price: limitBelowClose(0.2) } }],
    ["a partial take-profit", { partialTakeProfit: { threshold: 2, sellPercent: 40 } }],
    [
      "scale-out levels",
      {
        scaleOut: {
          levels: [
            { threshold: 2, sellPercent: 30 },
            { threshold: 4, sellPercent: 30 },
          ],
        },
      },
    ],
    ["a volume-limited fill", { volumeConstraint: { maxVolumePercent: 0.05 } }],
    ["intraday stops", { stopLoss: 3, takeProfit: 5, slTpMode: "intraday" }],
  ];

  it.each(scenarios)("%s", (_name, extra) => {
    expectAccountedFor(
      runBacktest(candles, everyTenth(2), everyTenth(8), { ...costly, ...extra }),
      0.3,
    );
  });

  it("margin, reduced on margin calls", () => {
    const falling = stepCandles([
      { price: 100, bars: 3 },
      { price: 90, bars: 2 },
      { price: 82, bars: 2 },
      { price: 76, bars: 2 },
      { price: 71, bars: 4 },
    ]);
    const result = runBacktest(falling, at(1), at(), {
      capital: 100_000,
      commissionRate: 0.1,
      slippage: 0.3,
      margin: {
        leverage: 2,
        maintenanceMargin: 0.4,
        interestRate: 0.1,
        marginCallAction: "reduceToMaintenance",
      },
    });
    expectAccountedFor(result, 0.3);
    for (const t of result.trades) expect(costsOf(t).marginInterest).toBeGreaterThan(0);
  });

  it.each(["long", "short"] as const)("a %s run entered in tranches", (direction) => {
    const result = runBacktestScaled(candles, everyTenth(2), everyTenth(8), {
      ...costly,
      direction,
      partialTakeProfit: { threshold: 2, sellPercent: 40 },
      scaledEntry: { tranches: 3, strategy: "pyramid", intervalType: "price", priceInterval: -1 },
    });
    expectAccountedFor(result, 0.3);
    expect(result.trades.some((t) => t.isPartial)).toBe(true);
  });

  it("a run in tranches still open at the end of the data", () => {
    const flat = stepCandles([{ price: 100, bars: 8 }]);
    const { trades } = runBacktestScaled(flat, at(1, 3), at(), {
      capital: 100_000,
      slippage: 1,
      scaledEntry: { tranches: 2, strategy: "equal", intervalType: "signal" },
    });
    expect(trades.map((t) => t.exitReason)).toEqual(["endOfData"]);
    // 100,000 bought at 101 (quoted 100); the forced close pays no slippage.
    expect(costsOf(trades[0]).slippage).toBeCloseTo(100_000 / 101, 6);
  });

  it("a slippage model, bar by bar", () => {
    const result = runBacktest(candles, everyTenth(2), everyTenth(8), {
      capital: 100_000,
      slippageModel: { type: "volatility", atrMultiplier: 0.1 },
    });
    const bar = new Map(candles.map((c) => [c.time, c]));
    // The first trades fill before the ATR has warmed up, without slippage.
    const closed = result.trades.filter(
      (t) => t.exitReason === "signal" && t.entryTime > candles[20].time,
    );
    expect(closed.length).toBeGreaterThan(3);
    for (const t of closed) {
      const entryOpen = bar.get(t.entryTime)?.open ?? Number.NaN;
      const exitOpen = bar.get(t.exitTime)?.open ?? Number.NaN;
      const slipped = t.entryPrice - entryOpen + (exitOpen - t.exitPrice);
      expect(costsOf(t).slippage).toBeCloseTo(slipped * sharesOf(t), 5);
      expect(costsOf(t).slippage).toBeGreaterThan(0);
    }
  });
});

describe("costs across symbols", () => {
  const datasets = [
    { symbol: "A", candles: wave(240) },
    { symbol: "B", candles: wave(240, 7) },
  ];
  const costly = { commissionRate: 0.2, slippage: 0.3, taxRate: 20 };

  it.each([
    [
      "batchBacktest",
      () => batchBacktest(datasets, everyTenth(2), everyTenth(8), { capital: 200_000, ...costly }),
    ],
    [
      "portfolioBacktest",
      () =>
        portfolioBacktest(datasets, everyTenth(2), everyTenth(8), {
          capital: 200_000,
          allocation: { type: "equal" },
          tradeOptions: costly,
        }),
    ],
    [
      "portfolioBacktest with one account",
      () =>
        portfolioBacktest(datasets, everyTenth(2), everyTenth(8), {
          capital: 200_000,
          allocation: { type: "equal" },
          maxPositions: 2,
          tradeOptions: costly,
        }),
    ],
  ])("%s sums every trade", (_name, run) => {
    const { portfolio, allTrades } = run();
    const total = allTrades.reduce((sum, t) => sum + costsOf(t).total, 0);
    expect(total).toBeGreaterThan(0);
    expect(portfolio.costs?.total).toBeCloseTo(total, 1);
  });
});

describe("costs of streamed positions", () => {
  const options = { capital: 100_000, commissionRate: 0.1, slippage: 1 };

  it("matches the split of a backtest, also after a save and restore", () => {
    const first = createPositionTracker(options);
    first.openPosition(100, 100, 0);
    const restored = createPositionTracker(options, JSON.parse(JSON.stringify(first.getState())));
    const { trade } = restored.closePosition(120, DAY, "exit-signal");
    expect(costsOf(trade).commission).toBeCloseTo(10.1 + 11.88, 8);
    expect(costsOf(trade).slippage).toBeCloseTo(100 + 120, 8);
    expect(trade.return + costsOf(trade).total).toBeCloseTo(2000, 8);
  });

  it("counts a short's slippage as a cost on both fills", () => {
    const tracker = createPositionTracker({ ...options, direction: "short" });
    tracker.openPosition(120, 100, 0);
    const { trade } = tracker.closePosition(100, DAY, "exit-signal");
    expect(costsOf(trade).slippage).toBeCloseTo(120 + 100, 8);
    expect(trade.return + costsOf(trade).total).toBeCloseTo(2000, 8);
  });

  it("reports the exit slippage alone for a position saved without the entry's", () => {
    const first = createPositionTracker(options);
    first.openPosition(100, 100, 0);
    const state = JSON.parse(JSON.stringify(first.getState()));
    delete state.position.entrySlippage;
    const { trade } = createPositionTracker(options, state).closePosition(120, DAY, "exit-signal");
    expect(costsOf(trade).slippage).toBeCloseTo(120, 8);
  });
});

describe("results without every trade's costs", () => {
  it("is all zeros for a run without trades", () => {
    const { costs } = runBacktest(wave(30), at(), at(), { capital: 1000 });
    expect(costs).toEqual({ commission: 0, slippage: 0, marginInterest: 0, tax: 0, total: 0 });
    expect(runBacktest([], goldenCross(), at(), { capital: 1000 }).costs).toEqual(costs);
  });

  it("gives no sum when one trade carries no breakdown", () => {
    const { trades } = runBacktest(wave(240), everyTenth(2), everyTenth(8), {
      capital: 1000,
      commissionRate: 0.1,
    });
    expect(sumCosts(trades)).toBeDefined();
    expect(sumCosts([...trades, { ...trades[0], costs: undefined }])).toBeUndefined();
  });

  it("scales tax and costs with a trade the equity-curve filter shrinks", () => {
    // Up 20, down 10, down 10, up 20: after the losses the filter halves the
    // last trade, which pays tax again.
    const candles = stepCandles(
      [100, 120, 100, 90, 100, 90, 100, 130].map((price) => ({ price, bars: 3 })),
    );
    const result = runBacktest(candles, at(1, 7, 13, 19), at(4, 10, 16, 22), {
      capital: 100_000,
      sizing: { method: "custom", calculate: () => 100 },
      commissionRate: 0.2,
      slippage: 0.3,
      taxRate: 20,
    });
    const { filtered } = applyEquityCurveFilter(result, {
      type: "ma",
      maPeriod: 2,
      filteredSizeFactor: 0.5,
    });
    expect(filtered.trades).toHaveLength(4);
    const full = result.trades[3];
    const halved = filtered.trades[3];
    expect(full.tax).toBeGreaterThan(0);
    expect(halved.return).toBeCloseTo(full.return / 2, 8);
    expect(halved.tax).toBeCloseTo((full.tax ?? 0) / 2, 8);
    for (const part of [...PARTS, "total"] as const) {
      expect(costsOf(halved)[part]).toBeCloseTo(costsOf(full)[part] / 2, 8);
    }
    expect(filtered.costs).toEqual(sumCosts(filtered.trades));
  });

  it("rounds each figure of the sum to 2 decimals", () => {
    const part = { commission: 0.004, slippage: 0.004, marginInterest: 0, tax: -0.004 };
    const trade = { costs: { ...part, total: 0.004 } } as Trade;
    expect(sumCosts([trade, trade])).toEqual({
      commission: 0.01,
      slippage: 0.01,
      marginInterest: 0,
      tax: -0.01,
      total: 0.01,
    });
  });
});
