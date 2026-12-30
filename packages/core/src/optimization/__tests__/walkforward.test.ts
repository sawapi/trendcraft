import { describe, expect, it, vi } from "vitest";
import { deadCross, goldenCross } from "../../backtest/conditions/ma-cross";
import { mulberry32 } from "../../core/random";
import type { BacktestOptions, NormalizedCandle, PresetCondition } from "../../types";
import type {
  OptimizationMetric,
  WalkForwardPeriod,
  WalkForwardResult,
} from "../../types/optimization";
import { param } from "../grid-search";
import {
  calculatePeriodCount,
  generatePeriodBoundaries,
  getOutOfSampleEquityCurve,
  stitchOosEquity,
  summarizeWalkForward,
  walkForwardAnalysis,
  walkForwardAnalysisSafe,
  wfeRatio,
} from "../walkforward";
import { aggregateInOutMetrics, countTestPeriods } from "../walkforward-shared";

const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000;

/** Build a full OptimizationMetric record, defaulting unspecified keys to 0. */
function metricsRecord(over: { returns?: number; winRate?: number } = {}) {
  return {
    sharpe: 0,
    calmar: 0,
    mar: 0,
    profitFactor: 0,
    recoveryFactor: 0,
    returns: over.returns ?? 0,
    winRate: over.winRate ?? 0,
    tradeCount: 0,
    maxDrawdown: 0,
  };
}

/** Minimal WalkForwardResult carrying only the fields the helpers read. */
function makeWfResult(periods: Partial<WalkForwardPeriod>[]): WalkForwardResult {
  return { periods } as unknown as WalkForwardResult;
}

/**
 * Generate test candles with upward trend
 */
function generateUpTrendCandles(count: number, startPrice = 100): NormalizedCandle[] {
  const candles: NormalizedCandle[] = [];
  const baseTime = Date.now() - count * 24 * 60 * 60 * 1000;
  let price = startPrice;

  for (let i = 0; i < count; i++) {
    price *= 1.002; // ~0.2% daily increase
    const dailyRange = price * 0.015;

    candles.push({
      time: baseTime + i * 24 * 60 * 60 * 1000,
      open: price - dailyRange * 0.25,
      high: price + dailyRange * 0.5,
      low: price - dailyRange * 0.5,
      close: price,
      volume: 1000000,
    });
  }

  return candles;
}

// Simple condition: enter at specific index
const createEnterCondition = (enterAfter: number): PresetCondition => ({
  type: "preset",
  name: "paramEnter",
  evaluate: (_indicators, _candle, index) => index === enterAfter,
});

// Simple condition: exit after N bars
const createExitCondition = (holdBars: number, enterAfter: number): PresetCondition => ({
  type: "preset",
  name: "paramExit",
  evaluate: (_indicators, _candle, index) => index === enterAfter + holdBars,
});

describe("Walk-Forward Analysis", () => {
  describe("calculatePeriodCount", () => {
    it("should return 0 when insufficient data", () => {
      expect(calculatePeriodCount(100, 100, 50, 50)).toBe(0);
      expect(calculatePeriodCount(149, 100, 50, 50)).toBe(0);
    });

    it("should calculate correct period count", () => {
      // 500 candles, window=100, step=50, test=50 -> (500-100-50)/50 + 1 = 8
      expect(calculatePeriodCount(500, 100, 50, 50)).toBe(8);
    });

    it("should return 1 when exactly enough data", () => {
      expect(calculatePeriodCount(150, 100, 50, 50)).toBe(1);
    });
  });

  describe("generatePeriodBoundaries", () => {
    it("should generate correct boundaries", () => {
      const candles = generateUpTrendCandles(300);
      const boundaries = generatePeriodBoundaries(candles, {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });

      expect(boundaries.length).toBeGreaterThan(0);

      // Check first boundary
      expect(boundaries[0].trainStart).toBe(0);
      expect(boundaries[0].trainEnd).toBe(99);
      expect(boundaries[0].testStart).toBe(100);
      expect(boundaries[0].testEnd).toBe(149);

      // Check second boundary
      if (boundaries.length > 1) {
        expect(boundaries[1].trainStart).toBe(50);
        expect(boundaries[1].trainEnd).toBe(149);
        expect(boundaries[1].testStart).toBe(150);
        expect(boundaries[1].testEnd).toBe(199);
      }
    });

    it("should return empty array for insufficient data", () => {
      const candles = generateUpTrendCandles(50);
      const boundaries = generatePeriodBoundaries(candles, {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });

      expect(boundaries).toEqual([]);
    });

    it("should use default options", () => {
      const candles = generateUpTrendCandles(500);
      const boundaries = generatePeriodBoundaries(candles);

      // Default: windowSize=252, stepSize=63, testSize=63
      // Should have at least 1 period
      expect(boundaries.length).toBeGreaterThanOrEqual(1);
    });

    it("leaves a purge gap between every training and test window", () => {
      const candles = generateUpTrendCandles(320);
      const boundaries = generatePeriodBoundaries(candles, {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
        purgeBars: 10,
      });

      expect(boundaries.length).toBeGreaterThan(0);
      for (const b of boundaries) {
        // The 10 purged bars belong to neither window
        expect(b.testStart - b.trainEnd - 1).toBe(10);
        expect(b.testEnd).toBeLessThan(candles.length);
      }
      expect(boundaries[0].trainEnd).toBe(99);
      expect(boundaries[0].testStart).toBe(110);
      expect(boundaries[0].testEnd).toBe(159);

      // purgeBars: 0 (default) keeps the legacy adjacent layout
      const adjacent = generatePeriodBoundaries(candles, {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });
      expect(adjacent[0].testStart).toBe(100);
    });

    it("purge gap reduces the period count when data is tight", () => {
      // 160 bars fit exactly one purged period (100 + 10 + 50)
      expect(calculatePeriodCount(160, 100, 50, 50, 10)).toBe(1);
      expect(calculatePeriodCount(159, 100, 50, 50, 10)).toBe(0);
      // Without purge the same data fits one period with 10 bars to spare
      expect(calculatePeriodCount(160, 100, 50, 50)).toBe(1);
    });
  });

  describe("walkForwardAnalysis", () => {
    it("should run walk-forward analysis", () => {
      const candles = generateUpTrendCandles(300);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 15, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });

      expect(result.periods.length).toBeGreaterThan(0);
      expect(result.aggregateMetrics).toBeDefined();
      expect(result.recommendation).toBeDefined();
    });

    it("aggregates the 'mar' metric (regression: mar was missing from metricKeys)", () => {
      const candles = generateUpTrendCandles(300);
      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 15, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
        metric: "mar",
      });

      // Before the fix "mar" was absent from metricKeys, so these were
      // undefined (violating the Record<OptimizationMetric, number> type) and
      // stabilityRatio silently collapsed to 0 for any mar-optimized run.
      expect(Number.isFinite(result.aggregateMetrics.avgInSample.mar)).toBe(true);
      expect(Number.isFinite(result.aggregateMetrics.avgOutOfSample.mar)).toBe(true);
    });

    it("should throw error for insufficient data", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(params.enterAfter),
        exit: createExitCondition(10, params.enterAfter),
      });

      expect(() =>
        walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 15, 5)], {
          windowSize: 100,
          stepSize: 50,
          testSize: 50,
        }),
      ).toThrow(/Insufficient data/);
    });

    it("should call progress callback", () => {
      const candles = generateUpTrendCandles(300);
      const progressFn = vi.fn();

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 10, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
        progressCallback: progressFn,
      });

      expect(progressFn).toHaveBeenCalledTimes(result.periods.length);
    });

    it("should calculate aggregate metrics", () => {
      const candles = generateUpTrendCandles(300);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 10, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });

      expect(result.aggregateMetrics.avgInSample).toHaveProperty("sharpe");
      expect(result.aggregateMetrics.avgInSample).toHaveProperty("returns");
      expect(result.aggregateMetrics.avgOutOfSample).toHaveProperty("sharpe");
      expect(result.aggregateMetrics.avgOutOfSample).toHaveProperty("returns");
      expect(typeof result.aggregateMetrics.stabilityRatio).toBe("number");
    });

    it("should generate recommendation", () => {
      const candles = generateUpTrendCandles(400);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 15, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });

      expect(result.recommendation.useOptimizedParams).toBeDefined();
      expect(typeof result.recommendation.reason).toBe("string");
    });

    it("should record best params for each period", () => {
      const candles = generateUpTrendCandles(300);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 15, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });

      for (const period of result.periods) {
        expect(period.bestParams).toHaveProperty("enterAfter");
        expect(period.inSampleMetrics).toBeDefined();
        expect(period.outOfSampleMetrics).toBeDefined();
      }
    });
  });

  describe("summarizeWalkForward", () => {
    it("should summarize results", () => {
      const candles = generateUpTrendCandles(300);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 10, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });

      const summary = summarizeWalkForward(result);

      expect(summary.periodCount).toBe(result.periods.length);
      expect(typeof summary.avgInSampleReturn).toBe("number");
      expect(typeof summary.avgOutOfSampleReturn).toBe("number");
      expect(typeof summary.stabilityRatio).toBe("number");
      expect(typeof summary.profitablePeriods).toBe("number");
      expect(typeof summary.recommendation).toBe("string");
    });
  });

  describe("getOutOfSampleEquityCurve", () => {
    it("should generate equity curve", () => {
      const candles = generateUpTrendCandles(300);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 10, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });

      const curve = getOutOfSampleEquityCurve(result);

      expect(curve.length).toBe(result.periods.length);
      for (const point of curve) {
        expect(point).toHaveProperty("time");
        expect(point).toHaveProperty("equity");
        expect(typeof point.equity).toBe("number");
      }
    });

    it("should use custom initial capital", () => {
      const candles = generateUpTrendCandles(300);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 10, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
      });

      const curve100k = getOutOfSampleEquityCurve(result, 100000);
      const curve200k = getOutOfSampleEquityCurve(result, 200000);

      // Ratios should be the same, but absolute values different
      if (curve100k.length > 0 && curve200k.length > 0) {
        const ratio100k = curve100k[0].equity / 100000;
        const ratio200k = curve200k[0].equity / 200000;
        expect(ratio100k).toBeCloseTo(ratio200k, 5);
      }
    });
  });

  describe("wfeRatio", () => {
    // Spans of exactly one year make annualization a no-op, so WFE
    // reduces to the plain out-of-sample / in-sample return ratio.
    it("equals OOS/IS return ratio when both windows span one year", () => {
      const result = makeWfResult([
        {
          trainStart: 0,
          trainEnd: MS_PER_YEAR,
          testStart: MS_PER_YEAR,
          testEnd: 2 * MS_PER_YEAR,
          inSampleMetrics: metricsRecord({ returns: 20 }),
          outOfSampleMetrics: metricsRecord({ returns: 10 }),
        },
      ]);
      expect(wfeRatio(result)).toBeCloseTo(0.5, 10);
    });

    it("averages per-period WFE", () => {
      const result = makeWfResult([
        {
          trainStart: 0,
          trainEnd: MS_PER_YEAR,
          testStart: MS_PER_YEAR,
          testEnd: 2 * MS_PER_YEAR,
          inSampleMetrics: metricsRecord({ returns: 20 }),
          outOfSampleMetrics: metricsRecord({ returns: 10 }), // WFE 0.5
        },
        {
          trainStart: 2 * MS_PER_YEAR,
          trainEnd: 3 * MS_PER_YEAR,
          testStart: 3 * MS_PER_YEAR,
          testEnd: 4 * MS_PER_YEAR,
          inSampleMetrics: metricsRecord({ returns: 10 }),
          outOfSampleMetrics: metricsRecord({ returns: 10 }), // WFE 1.0
        },
      ]);
      expect(wfeRatio(result)).toBeCloseTo(0.75, 10);
    });

    it("skips periods with non-positive in-sample return and is NaN when none qualify", () => {
      const result = makeWfResult([
        {
          trainStart: 0,
          trainEnd: MS_PER_YEAR,
          testStart: MS_PER_YEAR,
          testEnd: 2 * MS_PER_YEAR,
          inSampleMetrics: metricsRecord({ returns: -5 }),
          outOfSampleMetrics: metricsRecord({ returns: 10 }),
        },
      ]);
      expect(Number.isNaN(wfeRatio(result))).toBe(true);
    });

    it("is not capped above 1 when OOS beats IS", () => {
      const result = makeWfResult([
        {
          trainStart: 0,
          trainEnd: MS_PER_YEAR,
          testStart: MS_PER_YEAR,
          testEnd: 2 * MS_PER_YEAR,
          inSampleMetrics: metricsRecord({ returns: 10 }),
          outOfSampleMetrics: metricsRecord({ returns: 25 }),
        },
      ]);
      expect(wfeRatio(result)).toBeCloseTo(2.5, 10);
    });
  });

  describe("stitchOosEquity", () => {
    it("compounds each OOS trade onto a leading anchor point", () => {
      const result = makeWfResult([
        {
          testStart: 1000,
          testBacktest: {
            initialCapital: 100_000,
            trades: [
              { exitTime: 2000, return: 10_000, returnPercent: 10 },
              { exitTime: 3000, return: -5_500, returnPercent: -5 },
            ],
          },
        },
        {
          testStart: 4000,
          testBacktest: {
            initialCapital: 100_000,
            trades: [{ exitTime: 5000, return: 20_000, returnPercent: 20 }],
          },
        },
      ] as unknown as Partial<WalkForwardPeriod>[]);

      const curve = stitchOosEquity(result, 100_000);

      // 1 anchor + 3 trades
      expect(curve.length).toBe(4);
      expect(curve[0]).toEqual({ time: 1000, equity: 100_000 });
      expect(curve[1].equity).toBeCloseTo(110_000, 6); // +10%
      expect(curve[2].equity).toBeCloseTo(104_500, 6); // -5%
      expect(curve[3].equity).toBeCloseTo(125_400, 6); // +20%
      // Times are non-decreasing.
      for (let i = 1; i < curve.length; i++) {
        expect(curve[i].time).toBeGreaterThanOrEqual(curve[i - 1].time);
      }
    });

    it("returns an empty curve for no periods", () => {
      expect(stitchOosEquity(makeWfResult([]), 100_000)).toEqual([]);
    });

    it("keeps the curve chronological when test windows overlap", () => {
      // Overlapping windows (stepSize < testSize): period 2 holds a trade
      // that exited before period 1's last trade. A global sort must keep
      // exit times non-decreasing across the whole stitched curve.
      const result = makeWfResult([
        {
          testStart: 1000,
          testBacktest: {
            initialCapital: 100_000,
            trades: [
              { exitTime: 2000, return: 5_000, returnPercent: 5 },
              { exitTime: 6000, return: 5_250, returnPercent: 5 },
            ],
          },
        },
        {
          testStart: 4000,
          testBacktest: {
            initialCapital: 100_000,
            trades: [{ exitTime: 5000, return: 5_000, returnPercent: 5 }],
          },
        },
      ] as unknown as Partial<WalkForwardPeriod>[]);

      const curve = stitchOosEquity(result, 100_000);
      const times = curve.map((p) => p.time);
      expect(times).toEqual([1000, 2000, 5000, 6000]);
      for (let i = 1; i < times.length; i++) {
        expect(times[i]).toBeGreaterThanOrEqual(times[i - 1]);
      }
    });

    it("is finer than the per-period equity curve", () => {
      const candles = generateUpTrendCandles(300);
      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });
      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 10, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
        // The fixture trades at a fixed index inside each window's slice;
        // with warm-up history in front, that index lands in the history.
        warmupBars: 0,
      });

      const perPeriod = getOutOfSampleEquityCurve(result);
      const stitched = stitchOosEquity(result);
      // At least as many points as periods (anchor + trades), never fewer.
      expect(stitched.length).toBeGreaterThanOrEqual(perPeriod.length);
    });

    it("moves the account once for a scaled-out position, not once per slice", () => {
      // Full-capital sizing with a partial take-profit: each slice's
      // returnPercent is the whole position's return, so compounding it per
      // slice counted the position's move twice.
      const candles = generateUpTrendCandles(300);
      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: {
          capital: 100_000,
          partialTakeProfit: { threshold: 1, sellPercent: 50 },
        } as BacktestOptions,
      });
      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 10, 5)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
        warmupBars: 0,
      });
      const trades = result.periods.flatMap((p) => p.testBacktest.trades);
      expect(trades.some((t) => t.isPartial)).toBe(true);
      const chained = result.periods.reduce(
        (equity, p) => equity * (p.testBacktest.finalCapital / p.testBacktest.initialCapital),
        100_000,
      );
      const curve = stitchOosEquity(result, 100_000);
      expect(curve[curve.length - 1].equity).toBeCloseTo(chained, 1);
    });

    it("moves the account by each trade's P&L, not by its return on the position", () => {
      // A quarter of the account in each position: a trade that lost 8% on
      // its position moved the account by 2%.
      const candles = generateUpTrendCandles(300).map((c, i) =>
        i % 9 < 4 ? c : { ...c, close: c.close * 0.94, low: c.low * 0.9 },
      );
      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(3, Math.round(params.enterAfter)),
        options: {
          capital: 100_000,
          sizing: { method: "fixed-fractional", fractionPercent: 25 },
        } as BacktestOptions,
      });
      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 2, 4, 2)], {
        windowSize: 100,
        stepSize: 50,
        testSize: 50,
        warmupBars: 0,
      });
      const traded = result.periods.filter((p) => p.testBacktest.trades.length > 0);
      expect(traded.length).toBeGreaterThan(0);
      // With non-overlapping windows, the stitched curve ends where the
      // period backtests' own final capitals, chained, end.
      const chained = result.periods.reduce(
        (equity, p) => equity * (p.testBacktest.finalCapital / p.testBacktest.initialCapital),
        100_000,
      );
      // finalCapital is rounded to cents, so allow a few cents.
      const curve = stitchOosEquity(result, 100_000);
      expect(curve[curve.length - 1].equity).toBeCloseTo(chained, 1);
      // And the position-level returns, compounded on the whole account,
      // would not.
      const levered = result.periods
        .flatMap((p) => p.testBacktest.trades)
        .reduce((equity, t) => equity * (1 + t.returnPercent / 100), 100_000);
      expect(Math.abs(levered - chained)).toBeGreaterThan(1);
    });
  });

  describe("edge cases", () => {
    it("should handle single period", () => {
      const candles = generateUpTrendCandles(200);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = walkForwardAnalysis(candles, createStrategy, [param("enterAfter", 5, 10, 5)], {
        windowSize: 100,
        stepSize: 100, // Large step = fewer periods
        testSize: 50,
      });

      expect(result.periods.length).toBeGreaterThanOrEqual(1);
    });

    it("should handle different metrics", () => {
      const candles = generateUpTrendCandles(300);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAfter)),
        exit: createExitCondition(10, Math.round(params.enterAfter)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const sharpeResult = walkForwardAnalysis(
        candles,
        createStrategy,
        [param("enterAfter", 5, 10, 5)],
        {
          windowSize: 100,
          stepSize: 50,
          testSize: 50,
          metric: "sharpe",
        },
      );

      const returnsResult = walkForwardAnalysis(
        candles,
        createStrategy,
        [param("enterAfter", 5, 10, 5)],
        {
          windowSize: 100,
          stepSize: 50,
          testSize: 50,
          metric: "returns",
        },
      );

      // Both should complete successfully
      expect(sharpeResult.periods.length).toBeGreaterThan(0);
      expect(returnsResult.periods.length).toBeGreaterThan(0);
    });
  });
});

describe("Walk-Forward Analysis — indicator warm-up", () => {
  // Seeded random walk long enough for eleven 252/63 folds.
  function walk(n: number): NormalizedCandle[] {
    const rnd = mulberry32(3);
    const start = Date.UTC(2015, 0, 1);
    let close = 100;
    return Array.from({ length: n }, (_, i) => {
      close *= 1 + (rnd() - 0.5) * 0.04;
      return {
        time: start + i * 86400000,
        open: close,
        high: close * 1.01,
        low: close * 0.99,
        close,
        volume: 1000,
      };
    });
  }

  // A 60-bar cross: cold, it cannot fire in the first 60 bars of a 63-bar
  // test window, so almost every fold scores zero trades.
  const crossStrategy = (params: Record<string, number>) => ({
    entry: goldenCross(10, params.period),
    exit: deadCross(10, params.period),
    options: { capital: 100_000 } as BacktestOptions,
  });
  const ranges = [param("period", 40, 60, 10)];
  const options = { windowSize: 252, stepSize: 63, testSize: 63 };

  it("feeds each window its preceding history by default", () => {
    const candles = walk(1000);
    const warm = walkForwardAnalysis(candles, crossStrategy, ranges, options);
    const cold = walkForwardAnalysis(candles, crossStrategy, ranges, { ...options, warmupBars: 0 });

    const tradedFolds = (r: WalkForwardResult) =>
      r.periods.filter((p) => p.outOfSampleMetrics.tradeCount > 0).length;
    // On this series: 2 of 11 folds trade cold, 8 of 11 warm (the rest
    // simply have no cross inside their 63 bars).
    expect(tradedFolds(cold)).toBeLessThanOrEqual(3);
    expect(tradedFolds(warm)).toBeGreaterThanOrEqual(tradedFolds(cold) + 4);
  });

  it("keeps out-of-sample trades and equity inside the test window", () => {
    const candles = walk(1000);
    const result = walkForwardAnalysis(candles, crossStrategy, ranges, options);

    for (const period of result.periods) {
      const bt = period.testBacktest;
      expect(bt?.equityCurve).toHaveLength(options.testSize);
      expect(bt?.firstBarTime).toBe(period.testStart);
      for (const trade of bt?.trades ?? []) {
        expect(trade.entryTime).toBeGreaterThanOrEqual(period.testStart);
        expect(trade.exitTime).toBeLessThanOrEqual(period.testEnd);
      }
    }
  });

  it("caps the history at warmupBars", () => {
    const candles = walk(1000);
    // Ten bars of history cannot warm a 40-60 bar cross, so the capped run
    // sits between cold and fully warm.
    const capped = walkForwardAnalysis(candles, crossStrategy, ranges, {
      ...options,
      warmupBars: 10,
    });
    const cold = walkForwardAnalysis(candles, crossStrategy, ranges, { ...options, warmupBars: 0 });
    for (let i = 0; i < capped.periods.length; i++) {
      expect(capped.periods[i].testBacktest?.equityCurve).toHaveLength(options.testSize);
    }
    expect(capped.periods.length).toBe(cold.periods.length);
  });

  it("rejects a warmupBars set by the strategy factory", () => {
    const candles = walk(400);
    const own = (params: Record<string, number>) => ({
      ...crossStrategy(params),
      options: { capital: 100_000, warmupBars: 20 } as BacktestOptions,
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(() => walkForwardAnalysis(candles, own, ranges, options)).toThrow(
        /Set warmupBars on the walk-forward options/,
      );
      // Rejected up front, not after gridSearch swallowed it per combination.
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("rejects an invalid warmupBars", () => {
    const candles = walk(400);
    expect(() =>
      walkForwardAnalysis(candles, crossStrategy, ranges, { ...options, warmupBars: -1 }),
    ).toThrow(/warmupBars/);
  });
});

describe("Walk-Forward Analysis — test periods without a trade", () => {
  /**
   * A rule that wins, or loses, on every trade but signals only once every
   * `every` bars: the price moves 3% over the ten bars after each signal and
   * drifts back until the next.
   */
  function runSparse(every: number, isWin: (signal: number) => boolean = () => true) {
    let price = 100;
    const candles: NormalizedCandle[] = Array.from({ length: 1500 }, (_, i) => {
      const k = i % every;
      const drift = 0.03 / (every - 10);
      const up = isWin(Math.floor(i / every));
      if (i > 0) price *= k >= 2 && k < 12 ? (up ? 1.003 : 0.997) : up ? 1 - drift : 1 + drift;
      const time = Date.UTC(2020, 0, 1) + i * 86_400_000;
      return { time, open: price, high: price, low: price, close: price, volume: 1000 };
    });
    const phase = new Map(candles.map((c, i) => [c.time, i % every]));
    const result = walkForwardAnalysis(
      candles,
      () => ({
        entry: (_indicators, candle) => phase.get(candle.time) === 0,
        exit: (_indicators, candle) => phase.get(candle.time) === 10,
        options: { capital: 1_000_000 },
      }),
      [param("unused", 1, 1, 1)],
    );
    return { ...result.recommendation, ...countTestPeriods(result.periods) };
  }

  it("counts the profitable share among the periods that traded", () => {
    // Every period trades: nothing changes.
    expect(runSparse(25)).toMatchObject({ total: 19, traded: 19, useOptimizedParams: true });

    const sparse = runSparse(100);
    expect(sparse).toMatchObject({ total: 19, traded: 12, profitable: 12 });
    expect(sparse.useOptimizedParams).toBe(true);
    expect(sparse.reason).toContain("100% of the 12 periods that traded were profitable");
  });

  it.each([150, 250])(
    "says it cannot judge when too few periods trade (every %i bars)",
    (every) => {
      const result = runSparse(every);
      expect(result.profitable).toBe(result.traded);
      expect(result.traded).toBeLessThan(result.total / 2);
      expect(result.useOptimizedParams).toBe(false);
      expect(result.reason).toContain(
        `Not enough trades to judge: only ${result.traded} of 19 test periods traded`,
      );
      expect(result.reason).not.toMatch(/stability|overfitting|poor/i);
    },
  );

  it("names the criterion that failed", () => {
    const losing = runSparse(100, () => false);
    expect(losing.useOptimizedParams).toBe(false);
    expect(losing.reason).toContain("Poor out-of-sample performance (0% of the 12 periods");
    // Stable enough, but fewer than half of the periods win.
    const mixed = runSparse(25, (signal) => signal % 5 < 2);
    expect(mixed.useOptimizedParams).toBe(false);
    expect(mixed.reason).not.toContain("Low stability");
  });
});

describe("Walk-Forward Analysis — periods that select nothing", () => {
  // Buys every `every` bars and sells 5 bars later, only on the first
  // `activeBars` candles. The price rises throughout, so every trade wins.
  const candles = generateUpTrendCandles(700);
  const run = (
    activeBars: number,
    options: Parameters<typeof walkForwardAnalysis>[3] = {},
    ranges = [param("every", 10, 20, 10)],
  ) => {
    const at = new Map(candles.map((c, i) => [c.time, i]));
    const index = (time: number) => at.get(time) ?? 0;
    return walkForwardAnalysisSafe(
      candles,
      ({ every }) => ({
        entry: (_i, candle) => index(candle.time) < activeBars && index(candle.time) % every === 0,
        exit: (_i, candle) => index(candle.time) % every === 5,
        options: { capital: 100_000 },
      }),
      ranges,
      { windowSize: 100, stepSize: 100, testSize: 100, metric: "returns", ...options },
    );
  };
  const atLeast = (value: number) => ({
    constraints: [{ metric: "tradeCount" as const, operator: ">=" as const, value }],
  });

  it("skips them instead of testing the range minima", () => {
    const result = run(400, atLeast(5));
    if (!result.ok) throw result.error;
    const { periods, skippedPeriods } = result.value;
    // Six windows; training windows 5 and 6 start after the last signal.
    expect(periods).toHaveLength(4);
    expect(skippedPeriods).toHaveLength(2);
    expect(skippedPeriods[0]).toMatchObject({
      trainStart: candles[400].time,
      trainEnd: candles[499].time,
      testStart: candles[500].time,
      testEnd: candles[599].time,
      combinationsTested: 2,
    });
    expect(skippedPeriods[0].reason).toContain("satisfied the constraints");
    expect(summarizeWalkForward(result.value)).toMatchObject({
      periodCount: 4,
      skippedPeriodCount: 2,
    });
    expect(getOutOfSampleEquityCurve(result.value)).toHaveLength(4);
  });

  it("leaves combinations the paramFilter rejects out of combinationsTested", () => {
    const result = run(400, { ...atLeast(5), paramFilter: ({ every }) => every < 20 });
    if (!result.ok) throw result.error;
    expect(result.value.skippedPeriods[0].combinationsTested).toBe(1);
  });

  it("does not recommend parameters when most periods were skipped", () => {
    // Every tested period traded and won, but only 2 of 6 could be tested.
    const result = run(200, atLeast(5));
    if (!result.ok) throw result.error;
    const { periods, recommendation } = result.value;
    expect(periods).toHaveLength(2);
    expect(recommendation.useOptimizedParams).toBe(false);
    expect(recommendation.suggestedParams).toBeUndefined();
    expect(recommendation.reason).toMatch(/only \d of 6 test periods traded, and 4 were skipped/);
  });

  it("fails when no period selects anything", () => {
    const result = run(700, atLeast(1000));
    if (result.ok) throw new Error("expected an error");
    expect(result.error.code).toBe("OPTIMIZATION_FAILED");
    expect(result.error.message).toMatch(
      /No walk-forward period selected a parameter combination \(6 period\(s\) evaluated\)/,
    );
  });

  it("skips windows whose score is undefined, also without constraints", () => {
    // Calmar is NaN without a drawdown, and a run without trades has none.
    const result = run(0, { metric: "calmar" });
    if (result.ok) throw new Error("expected an error");
    expect(result.error.message).toContain("No walk-forward period selected");
  });

  it("reports the strategy's own error when every combination throws", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(() =>
        walkForwardAnalysis(
          candles,
          () => {
            throw new Error("broken strategy");
          },
          [param("every", 10, 20, 10)],
          { windowSize: 100, stepSize: 100, testSize: 100 },
        ),
      ).toThrow("broken strategy");
    } finally {
      warn.mockRestore();
    }
  });

  it("does not blame one combination that throws when others ran", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(() =>
        walkForwardAnalysis(
          candles,
          ({ every }) => {
            if (every === 10) throw new Error("Insufficient data for 10");
            return { entry: () => true, exit: () => false };
          },
          [param("every", 10, 20, 10)],
          { windowSize: 100, stepSize: 100, testSize: 100, ...atLeast(1000) },
        ),
      ).toThrow("No walk-forward period selected");
    } finally {
      warn.mockRestore();
    }
  });

  it("skips windows without a trade when optimizing maxDrawdown", () => {
    const result = run(400, { metric: "maxDrawdown" });
    if (!result.ok) throw result.error;
    expect(result.value.periods).toHaveLength(4);
    expect(result.value.skippedPeriods).toHaveLength(2);
  });

  it("changes nothing when every period selected parameters", () => {
    const result = run(700);
    if (!result.ok) throw result.error;
    expect(result.value.skippedPeriods).toEqual([]);
    expect(result.value.periods).toHaveLength(6);
    expect(result.value.recommendation.useOptimizedParams).toBe(true);
  });

  it("reads a stored result that has no skippedPeriods", () => {
    const result = run(700);
    if (!result.ok) throw result.error;
    const { skippedPeriods: _, ...stored } = result.value;
    expect(summarizeWalkForward(stored as WalkForwardResult).skippedPeriodCount).toBe(0);
  });
});

describe("aggregateInOutMetrics with a profit factor of Infinity", () => {
  // A period with no losing trade has a profit factor of Infinity: a value,
  // not missing data like NaN.
  const INF = Number.POSITIVE_INFINITY;
  const m = (profitFactor: number): Record<OptimizationMetric, number> => ({
    sharpe: 1,
    calmar: 1,
    mar: 1,
    profitFactor,
    recoveryFactor: 1,
    returns: 1,
    winRate: 50,
    tradeCount: 3,
    maxDrawdown: 5,
  });

  it("carries a no-loss period into the average instead of dropping it", () => {
    const { avgInSample } = aggregateInOutMetrics([m(INF), m(0), m(0)], [m(1)], "profitFactor");
    // Dropping the Infinity period averaged the best period away to 0.
    expect(avgInSample.profitFactor).toBe(INF);
  });

  it("averages Infinity, not 0, when every period had no losing trade", () => {
    const { avgInSample, stabilityRatio } = aggregateInOutMetrics(
      [m(INF), m(INF)],
      [m(INF)],
      "profitFactor",
    );
    expect(avgInSample.profitFactor).toBe(INF);
    // Both sides without a loss: as stable as it gets, not Infinity / Infinity = NaN.
    expect(stabilityRatio).toBe(1);
  });

  it("scores no stability when only the in-sample side never lost", () => {
    const { stabilityRatio } = aggregateInOutMetrics([m(INF)], [m(1.5)], "profitFactor");
    expect(stabilityRatio).toBe(0);
  });

  it("still drops an undefined (NaN) period", () => {
    const { avgInSample } = aggregateInOutMetrics([m(Number.NaN), m(2)], [m(2)], "profitFactor");
    expect(avgInSample.profitFactor).toBe(2);
  });
});

describe("aggregateInOutMetrics with maxDrawdown, where smaller is better", () => {
  const m = (maxDrawdown: number): Record<OptimizationMetric, number> => ({
    sharpe: 1,
    calmar: 1,
    mar: 1,
    profitFactor: 1.5,
    recoveryFactor: 1,
    returns: 1,
    winRate: 50,
    tradeCount: 3,
    maxDrawdown,
  });

  it("scores a deeper out-of-sample drawdown as less stable", () => {
    // 10% in sample, 20% out of sample: half as good out of sample.
    expect(aggregateInOutMetrics([m(10)], [m(20)], "maxDrawdown").stabilityRatio).toBe(0.5);
  });

  it("caps a shallower out-of-sample drawdown at 1", () => {
    expect(aggregateInOutMetrics([m(20)], [m(10)], "maxDrawdown").stabilityRatio).toBe(1);
    expect(aggregateInOutMetrics([m(10)], [m(0)], "maxDrawdown").stabilityRatio).toBe(1);
  });

  it("floors both drawdowns at 1 percentage point", () => {
    // A near-zero in-sample drawdown does not make a tiny out-of-sample one
    // look like total instability.
    expect(aggregateInOutMetrics([m(0)], [m(0.1)], "maxDrawdown").stabilityRatio).toBe(1);
    expect(aggregateInOutMetrics([m(0)], [m(4)], "maxDrawdown").stabilityRatio).toBe(0.25);
  });
});
