import { describe, expect, it } from "vitest";
import { periodsPerYearFromSpan } from "../../analysis/return-metrics";
import { runBacktest } from "../../backtest";
import { EMPTY_EXTENDED_METRICS_FIXTURE } from "../../backtest/__tests__/backtest-result-fixture";
import { deadCross, goldenCross } from "../../backtest/conditions/ma-cross";
import type { BacktestResult, NormalizedCandle, Trade } from "../../types";
import {
  calculateStatistics,
  formatMonteCarloResult,
  runMonteCarloSimulation,
  summarizeMonteCarloResult,
} from "../monte-carlo";

/**
 * Create deterministic trades for reproducible tests
 */
function createDeterministicTrades(): Trade[] {
  const baseTime = Date.now();
  return [
    {
      entryTime: baseTime,
      entryPrice: 100,
      exitTime: baseTime + 86400000,
      exitPrice: 110,
      return: 100,
      returnPercent: 10,
      holdingDays: 1,
    },
    {
      entryTime: baseTime + 86400000 * 2,
      entryPrice: 110,
      exitTime: baseTime + 86400000 * 3,
      exitPrice: 105,
      return: -50,
      returnPercent: -4.55,
      holdingDays: 1,
    },
    {
      entryTime: baseTime + 86400000 * 4,
      entryPrice: 105,
      exitTime: baseTime + 86400000 * 5,
      exitPrice: 115,
      return: 100,
      returnPercent: 9.52,
      holdingDays: 1,
    },
    {
      entryTime: baseTime + 86400000 * 6,
      entryPrice: 115,
      exitTime: baseTime + 86400000 * 7,
      exitPrice: 120,
      return: 50,
      returnPercent: 4.35,
      holdingDays: 1,
    },
    {
      entryTime: baseTime + 86400000 * 8,
      entryPrice: 120,
      exitTime: baseTime + 86400000 * 9,
      exitPrice: 112,
      return: -80,
      returnPercent: -6.67,
      holdingDays: 1,
    },
  ];
}

/**
 * Create a mock backtest result
 */
function createMockBacktestResult(
  trades: Trade[],
  overrides: Partial<BacktestResult> = {},
): BacktestResult {
  const totalReturn = trades.reduce((sum, t) => sum + t.return, 0);
  const totalReturnPercent = trades.reduce((sum, t) => sum + t.returnPercent, 0);
  const wins = trades.filter((t) => t.return > 0);
  const losses = trades.filter((t) => t.return <= 0);
  const totalProfit = wins.reduce((sum, t) => sum + t.return, 0);
  const totalLoss = Math.abs(losses.reduce((sum, t) => sum + t.return, 0));

  return {
    initialCapital: 10000,
    finalCapital: 10000 + totalReturn,
    totalReturn,
    totalReturnPercent,
    tradeCount: trades.length,
    winRate: (wins.length / trades.length) * 100,
    maxDrawdown: 10,
    sharpeRatio: 1.2,
    ...EMPTY_EXTENDED_METRICS_FIXTURE,
    profitFactor: totalLoss > 0 ? totalProfit / totalLoss : 999,
    avgHoldingDays: 7,
    trades,
    settings: {
      fillMode: "next-bar-open",
      slTpMode: "close-only",
      slippage: 0,
      commission: 0,
      commissionRate: 0,
      taxRate: 0,
    },
    drawdownPeriods: [],
    ...overrides,
  };
}

describe("Monte Carlo Simulation", () => {
  describe("calculateStatistics", () => {
    it("should return zeros for empty array", () => {
      const stats = calculateStatistics([]);
      expect(stats.mean).toBe(0);
      expect(stats.median).toBe(0);
      expect(stats.stdDev).toBe(0);
    });

    it("should calculate correct mean", () => {
      const stats = calculateStatistics([1, 2, 3, 4, 5]);
      expect(stats.mean).toBe(3);
    });

    it("should calculate correct median for odd count", () => {
      const stats = calculateStatistics([1, 2, 3, 4, 5]);
      expect(stats.median).toBe(3);
    });

    it("should calculate correct median for even count", () => {
      const stats = calculateStatistics([1, 2, 3, 4]);
      expect(stats.median).toBe(2.5);
    });

    it("should calculate correct standard deviation", () => {
      const stats = calculateStatistics([2, 4, 4, 4, 5, 5, 7, 9]);
      expect(stats.stdDev).toBeCloseTo(2, 1);
    });

    it("should calculate correct percentiles", () => {
      const values = Array.from({ length: 100 }, (_, i) => i + 1);
      const stats = calculateStatistics(values);

      expect(stats.percentile5).toBeCloseTo(5.95, 1);
      expect(stats.percentile25).toBeCloseTo(25.75, 1);
      expect(stats.percentile75).toBeCloseTo(75.25, 1);
      expect(stats.percentile95).toBeCloseTo(95.05, 1);
      expect(stats.min).toBe(1);
      expect(stats.max).toBe(100);
    });
  });

  describe("runMonteCarloSimulation", () => {
    it("should throw error for less than 2 trades", () => {
      const trades = createDeterministicTrades().slice(0, 1);
      const result = createMockBacktestResult(trades);

      expect(() => runMonteCarloSimulation(result)).toThrow(
        "Need at least 2 trades for Monte Carlo simulation",
      );
    });

    it("should run with default options", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);

      const mcResult = runMonteCarloSimulation(backtest);

      expect(mcResult.simulationCount).toBe(1000);
      expect(mcResult.assessment.confidenceLevel).toBe(0.95);
      expect(mcResult.statistics.sharpe).toBeDefined();
      expect(mcResult.statistics.maxDrawdown).toBeDefined();
      expect(mcResult.statistics.totalReturnPercent).toBeDefined();
      expect(mcResult.statistics.profitFactor).toBeDefined();
    });

    it("should run with custom simulation count", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);

      const mcResult = runMonteCarloSimulation(backtest, {
        simulations: 100,
      });

      expect(mcResult.simulationCount).toBe(100);
    });

    it("should be reproducible with seed", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);

      const result1 = runMonteCarloSimulation(backtest, {
        simulations: 100,
        seed: 42,
      });
      const result2 = runMonteCarloSimulation(backtest, {
        simulations: 100,
        seed: 42,
      });

      expect(result1.statistics.sharpe.mean).toBe(result2.statistics.sharpe.mean);
      expect(result1.downside.probLoss).toBe(result2.downside.probLoss);
      expect(result1.downside.riskOfRuin).toBe(result2.downside.riskOfRuin);
    });

    it("should produce different max drawdown distributions with different seeds", () => {
      // Max drawdown is path-dependent, so different shuffles should produce different values
      const trades: Trade[] = Array.from({ length: 20 }, (_, i) => ({
        entryTime: Date.now() + i * 86400000,
        entryPrice: 100,
        exitTime: Date.now() + (i + 1) * 86400000,
        exitPrice: i % 3 === 0 ? 95 : 110, // Mix of wins and losses
        return: i % 3 === 0 ? -50 : 100,
        returnPercent: i % 3 === 0 ? -5 : 10,
        holdingDays: 1,
      }));
      const backtest = createMockBacktestResult(trades);

      const result1 = runMonteCarloSimulation(backtest, {
        simulations: 500,
        seed: 42,
      });
      const result2 = runMonteCarloSimulation(backtest, {
        simulations: 500,
        seed: 99999,
      });

      // Max drawdown statistics should differ because drawdown is path-dependent
      // At minimum, the percentiles or stdDev should be different
      const maxDDMatch =
        result1.statistics.maxDrawdown.percentile5 === result2.statistics.maxDrawdown.percentile5 &&
        result1.statistics.maxDrawdown.percentile95 === result2.statistics.maxDrawdown.percentile95;
      expect(maxDDMatch).toBe(false);
    });

    it("should preserve original result values", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades, {
        sharpeRatio: 1.5,
        maxDrawdown: 8,
        totalReturnPercent: 15,
        profitFactor: 2.5,
      });

      const mcResult = runMonteCarloSimulation(backtest, { simulations: 100 });

      expect(mcResult.originalResult.sharpe).toBe(1.5);
      expect(mcResult.originalResult.maxDrawdown).toBe(8);
      expect(mcResult.originalResult.totalReturnPercent).toBe(15);
      expect(mcResult.originalResult.profitFactor).toBe(2.5);
    });

    it("should produce downside probabilities between 0 and 1 that sum consistently", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);

      const mcResult = runMonteCarloSimulation(backtest, { simulations: 100 });

      const { probProfit, probLoss, riskOfRuin } = mcResult.downside;
      for (const p of [probProfit, probLoss, riskOfRuin]) {
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
      }
      expect(probProfit + probLoss).toBeCloseTo(1, 10);
    });

    it("uses the default ruin threshold of 50% and respects an override", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);

      const def = runMonteCarloSimulation(backtest, { simulations: 100, seed: 1 });
      expect(def.downside.ruinThreshold).toBe(50);

      const strict = runMonteCarloSimulation(backtest, {
        simulations: 100,
        seed: 1,
        ruinThreshold: 5,
      });
      expect(strict.downside.ruinThreshold).toBe(5);
      // A lower (easier-to-hit) ruin threshold can only increase risk of ruin.
      expect(strict.downside.riskOfRuin).toBeGreaterThanOrEqual(def.downside.riskOfRuin);
    });

    it("should calculate confidence intervals", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);

      const mcResult = runMonteCarloSimulation(backtest, {
        simulations: 100,
        confidenceLevel: 0.95,
      });

      expect(mcResult.confidenceInterval.sharpe.lower).toBeDefined();
      expect(mcResult.confidenceInterval.sharpe.upper).toBeDefined();
      expect(mcResult.confidenceInterval.sharpe.lower).toBeLessThanOrEqual(
        mcResult.confidenceInterval.sharpe.upper,
      );
    });

    it("should provide assessment", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);

      const mcResult = runMonteCarloSimulation(backtest, { simulations: 100 });

      expect(typeof mcResult.assessment.reason).toBe("string");
      expect(mcResult.assessment.reason.length).toBeGreaterThan(0);
      expect(mcResult.assessment.confidenceLevel).toBe(0.95);
    });

    it("should call progress callback", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);

      let callCount = 0;
      let lastCurrent = 0;

      runMonteCarloSimulation(backtest, {
        simulations: 50,
        progressCallback: (current, total) => {
          callCount++;
          lastCurrent = current;
          expect(total).toBe(50);
          expect(current).toBeGreaterThanOrEqual(1);
          expect(current).toBeLessThanOrEqual(50);
        },
      });

      expect(callCount).toBe(50);
      expect(lastCurrent).toBe(50);
    });
  });

  describe("formatMonteCarloResult", () => {
    it("should format result as string", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);
      const mcResult = runMonteCarloSimulation(backtest, { simulations: 100 });

      const formatted = formatMonteCarloResult(mcResult);

      expect(typeof formatted).toBe("string");
      expect(formatted).toContain("Monte Carlo Simulation Results");
      expect(formatted).toContain("Simulations:");
      expect(formatted).toContain("Sharpe:");
      expect(formatted).toContain("Assessment:");
    });

    it("should include the downside-risk summary", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);
      const mcResult = runMonteCarloSimulation(backtest, { simulations: 100 });

      const formatted = formatMonteCarloResult(mcResult);

      expect(formatted).toContain("Downside risk:");
      expect(formatted).toContain("P(profit):");
      expect(formatted).toContain("Risk of ruin");
    });
  });

  describe("summarizeMonteCarloResult", () => {
    it("should return summary object", () => {
      const trades = createDeterministicTrades();
      const backtest = createMockBacktestResult(trades);
      const mcResult = runMonteCarloSimulation(backtest, { simulations: 100 });

      const summary = summarizeMonteCarloResult(mcResult);

      expect(typeof summary.probProfit).toBe("number");
      expect(typeof summary.probLoss).toBe("number");
      expect(typeof summary.riskOfRuin).toBe("number");
      expect(summary.expectedSharpe).toHaveProperty("mean");
      expect(summary.expectedSharpe).toHaveProperty("median");
      expect(summary.sharpe95CI).toHaveProperty("lower");
      expect(summary.sharpe95CI).toHaveProperty("upper");
    });
  });

  describe("edge cases", () => {
    it("should handle trades with all wins", () => {
      const trades: Trade[] = Array.from({ length: 5 }, (_, i) => ({
        entryTime: Date.now() + i * 86400000,
        entryPrice: 100,
        exitTime: Date.now() + (i + 1) * 86400000,
        exitPrice: 110,
        return: 100,
        returnPercent: 10,
        holdingDays: 1,
      }));

      const backtest = createMockBacktestResult(trades);
      const mcResult = runMonteCarloSimulation(backtest, { simulations: 100 });

      // All wins shuffled should still be all wins
      expect(mcResult.statistics.totalReturnPercent.mean).toBeGreaterThan(0);
    });

    it("should handle trades with all losses", () => {
      const trades: Trade[] = Array.from({ length: 5 }, (_, i) => ({
        entryTime: Date.now() + i * 86400000,
        entryPrice: 100,
        exitTime: Date.now() + (i + 1) * 86400000,
        exitPrice: 90,
        return: -100,
        returnPercent: -10,
        holdingDays: 1,
      }));

      const backtest = createMockBacktestResult(trades);
      const mcResult = runMonteCarloSimulation(backtest, { simulations: 100 });

      expect(mcResult.statistics.totalReturnPercent.mean).toBeLessThan(0);
    });

    it("should handle exactly 2 trades", () => {
      const trades = createDeterministicTrades().slice(0, 2);
      const backtest = createMockBacktestResult(trades);

      const mcResult = runMonteCarloSimulation(backtest, { simulations: 100 });

      expect(mcResult.simulationCount).toBe(100);
    });
  });

  describe("resampling method", () => {
    // A clearly mixed win/loss set so bootstrap draws differ from each other.
    const mixedTrades: Trade[] = Array.from({ length: 20 }, (_, i) => ({
      entryTime: Date.now() + i * 86400000,
      entryPrice: 100,
      exitTime: Date.now() + (i + 1) * 86400000,
      exitPrice: i % 3 === 0 ? 92 : 108,
      return: i % 3 === 0 ? -80 : 80,
      returnPercent: i % 3 === 0 ? -8 : 8,
      holdingDays: 1,
    }));

    it("shuffle leaves total return invariant across simulations", () => {
      const backtest = createMockBacktestResult(mixedTrades);
      const mc = runMonteCarloSimulation(backtest, {
        simulations: 200,
        seed: 42,
        method: "shuffle",
      });
      // Permuting trade order cannot change the compounded total return
      // (multiplication is commutative); only float rounding wiggles it.
      expect(mc.statistics.totalReturnPercent.stdDev).toBeLessThan(1e-6);
    });

    it("bootstrap varies total return across simulations", () => {
      const backtest = createMockBacktestResult(mixedTrades);
      const mc = runMonteCarloSimulation(backtest, {
        simulations: 200,
        seed: 42,
        method: "bootstrap",
      });
      // Resampling with replacement changes the multiset of returns, so
      // total return genuinely varies — the whole point of the mode.
      expect(mc.statistics.totalReturnPercent.stdDev).toBeGreaterThan(0);
      expect(mc.statistics.totalReturnPercent.percentile5).toBeLessThan(
        mc.statistics.totalReturnPercent.percentile95,
      );
    });

    it("defaults to bootstrap", () => {
      const backtest = createMockBacktestResult(mixedTrades);
      const explicit = runMonteCarloSimulation(backtest, {
        simulations: 200,
        seed: 42,
        method: "bootstrap",
      });
      const defaulted = runMonteCarloSimulation(backtest, { simulations: 200, seed: 42 });
      expect(defaulted.statistics.totalReturnPercent.stdDev).toBe(
        explicit.statistics.totalReturnPercent.stdDev,
      );
    });

    it("P(loss) is 0 for all-win trades and 1 for all-loss trades", () => {
      const allWins: Trade[] = Array.from({ length: 8 }, (_, i) => ({
        entryTime: Date.now() + i * 86400000,
        entryPrice: 100,
        exitTime: Date.now() + (i + 1) * 86400000,
        exitPrice: 110,
        // 10% of the 10,000 starting account: the resampler compounds the
        // dollar P&L as a share of equity, not the trade's notional return.
        return: 1000,
        returnPercent: 10,
        holdingDays: 1,
      }));
      const allLosses: Trade[] = allWins.map((t) => ({
        ...t,
        exitPrice: 90,
        return: -1000,
        returnPercent: -10,
      }));

      const winMc = runMonteCarloSimulation(createMockBacktestResult(allWins), {
        simulations: 100,
        seed: 7,
      });
      const lossMc = runMonteCarloSimulation(createMockBacktestResult(allLosses), {
        simulations: 100,
        seed: 7,
      });

      expect(winMc.downside.probLoss).toBe(0);
      expect(winMc.downside.probProfit).toBe(1);
      expect(lossMc.downside.probLoss).toBe(1);
      expect(lossMc.downside.probProfit).toBe(0);

      // All-win trades never draw down past the ruin threshold; all-loss
      // trades compound straight down past any sane threshold.
      expect(winMc.downside.riskOfRuin).toBe(0);
      expect(lossMc.downside.riskOfRuin).toBe(1);
    });

    it("shuffle assessment reflects drawdown sequence risk, not returns", () => {
      const backtest = createMockBacktestResult(mixedTrades);
      const shuffle = runMonteCarloSimulation(backtest, {
        simulations: 200,
        seed: 42,
        method: "shuffle",
      });
      const bootstrap = runMonteCarloSimulation(backtest, {
        simulations: 200,
        seed: 42,
        method: "bootstrap",
      });
      // Returns are invariant under shuffle, so significance must come
      // from the drawdown distribution — never the misleading "all
      // resamples profitable" claim that a shared return rule produced.
      expect(shuffle.assessment.reason).toMatch(/ordering|drawdown/i);
      expect(shuffle.assessment.reason).not.toMatch(/profitable/i);
      // Bootstrap keeps the profitability framing.
      expect(bootstrap.assessment.reason).toMatch(/profitable/i);
    });
  });

  describe("account-level reconstruction", () => {
    // Oscillating closes with a slight downward drift, so the MA cross
    // trades often enough for sizing to matter.
    function sawtooth(n: number): NormalizedCandle[] {
      const start = Date.UTC(2024, 0, 1);
      return Array.from({ length: n }, (_, i) => {
        const close = 100 - i * 0.05 + 6 * Math.sin(i / 3);
        return {
          time: start + i * 86400000,
          open: close,
          high: close + 0.5,
          low: close - 0.5,
          close,
          volume: 1000,
        };
      });
    }

    it("shuffle reproduces the engine's return under fractional sizing", () => {
      const candles = sawtooth(200);
      const result = runBacktest(candles, goldenCross(2, 5), deadCross(2, 5), {
        capital: 100_000,
        sizing: { method: "fixed-fractional", fractionPercent: 20 },
      });
      expect(result.tradeCount).toBeGreaterThan(5);

      const mc = runMonteCarloSimulation(result, { simulations: 200, method: "shuffle", seed: 7 });

      // Total return is order-invariant under shuffle, so every simulation
      // must land on the engine's own figure — not the 100%-of-equity one.
      // (`totalReturnPercent` is rounded to 2 dp and `finalCapital` to the
      // cent, so compare from the latter at a matching tolerance.)
      const engineReturn =
        ((result.finalCapital - result.initialCapital) / result.initialCapital) * 100;
      expect(mc.statistics.totalReturnPercent.mean).toBeCloseTo(engineReturn, 3);
      expect(mc.statistics.totalReturnPercent.stdDev).toBeLessThan(1e-9);
      // Drawdown can only differ by ordering, and is bounded by the engine's
      // closed-trade scale rather than inflated fivefold.
      expect(mc.statistics.maxDrawdown.max).toBeLessThan(result.maxDrawdown * 2);
    });

    it("annualises Sharpe by trade frequency, not by 1/trade count", () => {
      // The same per-trade return pattern at a daily cadence, at three
      // lengths. The per-trade Sharpe is identical, so the annualised one
      // must scale with sqrt(trades per year) — not shrink as sqrt(252/n).
      const build = (n: number): Trade[] =>
        Array.from({ length: n }, (_, i) => {
          const pct = i % 3 === 0 ? -2 : 2;
          return {
            entryTime: Date.UTC(2024, 0, 1) + i * 86400000,
            entryPrice: 100,
            exitTime: Date.UTC(2024, 0, 1) + (i + 1) * 86400000,
            exitPrice: 100 + pct,
            return: pct * 100,
            returnPercent: pct,
            holdingDays: 1,
          };
        });

      const sharpes = [6, 60, 600].map((n) => {
        const trades = build(n);
        const mc = runMonteCarloSimulation(createMockBacktestResult(trades), {
          simulations: 50,
          method: "shuffle",
          seed: 1,
        });
        const ppy = periodsPerYearFromSpan(
          n,
          trades[0].entryTime,
          trades[trades.length - 1].exitTime,
        );
        return mc.statistics.sharpe.mean / Math.sqrt(ppy);
      });

      // De-annualised, all three are the same per-trade Sharpe (within the
      // small drift that compounding a fixed-dollar P&L introduces).
      expect(sharpes[1]).toBeCloseTo(sharpes[0], 1);
      expect(sharpes[2]).toBeCloseTo(sharpes[0], 1);
      expect(sharpes[0]).toBeGreaterThan(0.2);
    });
  });
});

describe("calculateStatistics with infinite values", () => {
  // A resample with no losing trade has a profit factor of Infinity. It is a
  // value: ranked, and carried through the mean.
  const INF = Number.POSITIVE_INFINITY;

  it("ranks Infinity in the median and percentiles and carries it into the mean", () => {
    const stats = calculateStatistics([1, 2, 3, INF, INF]);
    expect(stats.median).toBe(3);
    expect(stats.percentile95).toBe(INF);
    expect(stats.min).toBe(1);
    expect(stats.max).toBe(INF);
    // A mean over the finite values alone would say 2 and hide 40% of the samples.
    expect(stats.mean).toBe(INF);
    expect(stats.stdDev).toBeNaN();
  });

  it("does not interpolate between two infinities into NaN", () => {
    const stats = calculateStatistics([1, INF, INF, INF]);
    expect(stats.percentile75).toBe(INF);
    expect(stats.median).toBe(INF);
  });
});

describe("shuffle compares drawdowns measured the same way", () => {
  // All winners: every ordering closes each trade at a new equity high, so
  // the drawdown at trade close is 0 in every ordering, the original one
  // included. The backtest's bar-to-bar figure (12%) comes from a position
  // that dipped before it closed in profit; no ordering of closed trades
  // can be compared with it.
  const winners = createDeterministicTrades().map((t) => ({
    ...t,
    exitPrice: t.entryPrice * 1.05,
    return: 50,
    returnPercent: 5,
  }));
  const result = createMockBacktestResult(winners, { maxDrawdown: 12 });
  const mc = runMonteCarloSimulation(result, { method: "shuffle", simulations: 200, seed: 7 });

  it("reports the original order's drawdown at trade close beside the backtest's", () => {
    expect(mc.originalResult.maxDrawdown).toBe(12);
    expect(mc.originalResult.tradeMaxDrawdown).toBe(0);
    expect(mc.statistics.maxDrawdown.max).toBe(0);
  });

  it("names the trade-close figure in the verdict, not the bar-to-bar one", () => {
    expect(mc.assessment.reason).toContain("observed order's 0.0%");
    expect(mc.assessment.reason).not.toContain("12.0%");
  });

  it("puts that figure beside the resampled mean in the formatted output", () => {
    const text = formatMonteCarloResult(mc);
    expect(text).toContain("Max DD at trade close: 0.00% (mean: 0.00%)");
    expect(text).toContain("Max DD bar-to-bar (backtest): 12.00%");
  });

  it("can find trade order material where the bar-to-bar figure hid it", () => {
    // Mixed trades in a gentle order: wins and losses alternate, so the
    // original order draws down little at trade close while many orderings
    // stack the losses. Against a bar-to-bar figure deeper than any of them
    // no ordering ever looked worse, and the verdict could only say "barely".
    const mixed = createDeterministicTrades();
    const r = createMockBacktestResult(mixed, { maxDrawdown: 40 });
    const mc = runMonteCarloSimulation(r, { method: "shuffle", simulations: 500, seed: 3 });
    expect(mc.statistics.maxDrawdown.max).toBeLessThan(40);
    expect(mc.assessment.reason).toContain("materially affects");
    expect(mc.statistics.maxDrawdown.max).toBeGreaterThan(mc.originalResult.tradeMaxDrawdown);
  });

  it("equals the resampled drawdown of an unshuffled order", () => {
    const losers = createDeterministicTrades();
    const r = createMockBacktestResult(losers, { maxDrawdown: 30 });
    const one = runMonteCarloSimulation(r, { method: "shuffle", simulations: 2, seed: 1 });
    let capital = 10_000;
    let peak = capital;
    let dd = 0;
    for (const t of losers) {
      capital += t.return;
      peak = Math.max(peak, capital);
      dd = Math.max(dd, ((peak - capital) / peak) * 100);
    }
    expect(one.originalResult.tradeMaxDrawdown).toBeCloseTo(dd, 6);
  });
});
