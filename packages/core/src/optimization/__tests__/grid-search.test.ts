import { describe, expect, it, vi } from "vitest";
import type { BacktestOptions, NormalizedCandle, PresetCondition } from "../../types";
import {
  constraint,
  countCombinations,
  GRID_SEARCH_EPSILON_FACTOR,
  generateParameterCombinations,
  getTopResults,
  gridSearch,
  param,
  summarizeGridSearch,
} from "../grid-search";
import { computeRecommendedParams, extractSensitivityData } from "../strategy-dna";

/**
 * Generate test candles with upward trend
 */
function generateUpTrendCandles(count: number, startPrice = 100): NormalizedCandle[] {
  const candles: NormalizedCandle[] = [];
  const baseTime = Date.now() - count * 24 * 60 * 60 * 1000;
  let price = startPrice;

  for (let i = 0; i < count; i++) {
    price *= 1.003; // ~0.3% daily increase
    const dailyRange = price * 0.02;

    candles.push({
      time: baseTime + i * 24 * 60 * 60 * 1000,
      open: price - dailyRange * 0.25,
      high: price + dailyRange * 0.25,
      low: price - dailyRange * 0.5,
      close: price,
      volume: 1000000,
    });
  }

  return candles;
}

// Simple condition: enter at specific index based on parameter
const createEnterCondition = (enterIndex: number): PresetCondition => ({
  type: "preset",
  name: "paramEnter",
  evaluate: (_indicators, _candle, index) => index === enterIndex,
});

// Simple condition: exit after N bars
const createExitCondition = (holdBars: number): PresetCondition => ({
  type: "preset",
  name: "paramExit",
  evaluate: (_indicators, _candle, index, _candles) => {
    // This is a simplified exit - just exit after holdBars from start
    return index === holdBars + 5;
  },
});

describe("Grid Search Optimization", () => {
  describe("generateParameterCombinations", () => {
    it("should return single empty object for empty ranges", () => {
      const combinations = generateParameterCombinations([]);
      expect(combinations).toEqual([{}]);
    });

    it("should generate correct combinations for single parameter", () => {
      const ranges = [param("period", 5, 10, 5)];
      const combinations = generateParameterCombinations(ranges);

      expect(combinations).toHaveLength(2);
      expect(combinations).toContainEqual({ period: 5 });
      expect(combinations).toContainEqual({ period: 10 });
    });

    it("should generate correct combinations for multiple parameters", () => {
      const ranges = [param("fast", 5, 10, 5), param("slow", 20, 25, 5)];
      const combinations = generateParameterCombinations(ranges);

      expect(combinations).toHaveLength(4);
      expect(combinations).toContainEqual({ fast: 5, slow: 20 });
      expect(combinations).toContainEqual({ fast: 5, slow: 25 });
      expect(combinations).toContainEqual({ fast: 10, slow: 20 });
      expect(combinations).toContainEqual({ fast: 10, slow: 25 });
    });

    it("should handle decimal steps correctly", () => {
      const ranges = [param("threshold", 0.1, 0.3, 0.1)];
      const combinations = generateParameterCombinations(ranges);

      expect(combinations).toHaveLength(3);
      expect(combinations[0].threshold).toBeCloseTo(0.1, 5);
      expect(combinations[1].threshold).toBeCloseTo(0.2, 5);
      expect(combinations[2].threshold).toBeCloseTo(0.3, 5);
    });

    it("should not generate values above max when step does not divide range evenly", () => {
      const ranges = [param("threshold", 0, 1, 0.4)];
      const combinations = generateParameterCombinations(ranges);

      expect(combinations).toEqual([{ threshold: 0 }, { threshold: 0.4 }, { threshold: 0.8 }]);
    });
  });

  describe("countCombinations", () => {
    it("should return 1 for empty ranges", () => {
      expect(countCombinations([])).toBe(1);
    });

    it("should count single parameter correctly", () => {
      expect(countCombinations([param("a", 1, 5, 1)])).toBe(5);
      expect(countCombinations([param("a", 10, 20, 2)])).toBe(6);
    });

    it("should multiply for multiple parameters", () => {
      const ranges = [
        param("a", 1, 3, 1), // 3 values
        param("b", 10, 20, 5), // 3 values
      ];
      expect(countCombinations(ranges)).toBe(9);
    });

    it("should match generated combinations when range is not evenly divisible by step", () => {
      const ranges = [param("threshold", 0, 1, 0.4)];
      expect(countCombinations(ranges)).toBe(generateParameterCombinations(ranges).length);
    });
  });

  describe("GRID_SEARCH_EPSILON_FACTOR", () => {
    it("is the same constant getParameterValues uses internally", () => {
      // Documented as 1_000_000; check explicitly so callers reproducing
      // grid points externally know the magic number.
      expect(GRID_SEARCH_EPSILON_FACTOR).toBe(1_000_000);
    });
  });

  describe("param helper", () => {
    it("should create parameter range object", () => {
      const range = param("period", 10, 30, 5);
      expect(range).toEqual({
        name: "period",
        min: 10,
        max: 30,
        step: 5,
      });
    });
  });

  describe("constraint helper", () => {
    it("should create constraint object", () => {
      const c = constraint("winRate", ">=", 50);
      expect(c).toEqual({
        metric: "winRate",
        operator: ">=",
        value: 50,
      });
    });
  });

  describe("gridSearch", () => {
    it("should find best parameters for simple strategy", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(Math.round(params.holdBars)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(candles, createStrategy, [
        param("enterAt", 5, 10, 5),
        param("holdBars", 10, 15, 5),
      ]);

      expect(result.totalCombinations).toBe(4);
      expect(result.bestParams).toBeDefined();
      expect(typeof result.bestScore).toBe("number");
    });

    it("should filter by constraints", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(Math.round(params.holdBars)),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(
        candles,
        createStrategy,
        [param("enterAt", 5, 10, 5), param("holdBars", 10, 15, 5)],
        {
          constraints: [constraint("winRate", ">=", 0)], // Very low bar
        },
      );

      expect(result.validCombinations).toBeGreaterThanOrEqual(0);
    });

    it("skips combinations rejected by paramFilter before backtesting", () => {
      const candles = generateUpTrendCandles(50);

      const seen: Array<Record<string, number>> = [];
      const createStrategy = (params: Record<string, number>) => {
        seen.push(params);
        return {
          entry: createEnterCondition(Math.round(params.enterAt)),
          exit: createExitCondition(Math.round(params.holdBars)),
          options: { capital: 100000 } as BacktestOptions,
        };
      };

      const result = gridSearch(
        candles,
        createStrategy,
        [param("enterAt", 5, 10, 5), param("holdBars", 10, 15, 5)],
        // Reject the (enterAt=10, holdBars=10) cell — 1 of 4 combos.
        { paramFilter: (p) => !(p.enterAt === 10 && p.holdBars === 10) },
      );

      // The rejected combo never reached the factory (no backtest spent).
      expect(seen.some((p) => p.enterAt === 10 && p.holdBars === 10)).toBe(false);
      // …and never appears in the ranked results / best params.
      for (const entry of result.results) {
        expect(entry.params.enterAt === 10 && entry.params.holdBars === 10).toBe(false);
      }
      if (result.bestParams) {
        expect(result.bestParams.enterAt === 10 && result.bestParams.holdBars === 10).toBe(false);
      }
    });

    it("should call progress callback", () => {
      const candles = generateUpTrendCandles(50);
      const progressFn = vi.fn();

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(10),
        options: { capital: 100000 } as BacktestOptions,
      });

      gridSearch(candles, createStrategy, [param("enterAt", 5, 15, 5)], {
        progressCallback: progressFn,
      });

      expect(progressFn).toHaveBeenCalledTimes(3);
      expect(progressFn).toHaveBeenCalledWith(1, 3);
      expect(progressFn).toHaveBeenCalledWith(2, 3);
      expect(progressFn).toHaveBeenCalledWith(3, 3);
    });

    it("should throw error when too many combinations", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(params.a),
        exit: createExitCondition(10),
      });

      // Create ranges that would generate > 10000 combinations
      const ranges = [
        param("a", 1, 100, 1), // 100 values
        param("b", 1, 200, 1), // 200 values = 20000 total
      ];

      expect(() => gridSearch(candles, createStrategy, ranges)).toThrow(
        /Too many parameter combinations/,
      );
    });

    it("should allow custom maxCombinations", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.a)),
        exit: createExitCondition(10),
      });

      // This would fail with default maxCombinations
      const ranges = [
        param("a", 1, 100, 1), // 100 values
        param("b", 1, 200, 1), // 200 values = 20000 total
      ];

      expect(() =>
        gridSearch(candles, createStrategy, ranges, {
          maxCombinations: 50000,
        }),
      ).not.toThrow();
    });

    it("should sort results by score descending", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(10),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(candles, createStrategy, [param("enterAt", 5, 20, 5)], {
        keepAllResults: true,
      });

      for (let i = 1; i < result.results.length; i++) {
        expect(result.results[i - 1].score).toBeGreaterThanOrEqual(result.results[i].score);
      }
    });

    it("should optimize for different metrics", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(10),
        options: { capital: 100000 } as BacktestOptions,
      });

      const sharpeResult = gridSearch(candles, createStrategy, [param("enterAt", 5, 15, 5)], {
        metric: "sharpe",
      });

      const returnsResult = gridSearch(candles, createStrategy, [param("enterAt", 5, 15, 5)], {
        metric: "returns",
      });

      expect(sharpeResult.metric).toBe("sharpe");
      expect(returnsResult.metric).toBe("returns");
    });
  });

  describe("getTopResults", () => {
    it("should return top N results", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(10),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(candles, createStrategy, [param("enterAt", 5, 25, 5)], {
        keepAllResults: true,
      });

      const top2 = getTopResults(result, 2);
      expect(top2.length).toBeLessThanOrEqual(2);
    });
  });

  describe("summarizeGridSearch", () => {
    it("should summarize results correctly", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(10),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(candles, createStrategy, [param("enterAt", 5, 15, 5)]);

      const summary = summarizeGridSearch(result);

      expect(summary.totalTested).toBe(3);
      expect(summary.metric).toBe("sharpe");
      expect(summary.bestParams).toBeDefined();
      expect(typeof summary.validPercent).toBe("number");
    });
  });

  describe("null fallback when no valid combinations", () => {
    // Documents the contract that bestScore / bestParams are `null`
    // (not `0` / `{}`) when no combination satisfies the constraints.
    // The legacy `0` fallback was indistinguishable from an actual
    // optimum of zero — callers couldn't tell "no result" from "result
    // is exactly zero". null is the explicit empty-state signal.
    it("returns null bestScore and bestParams when no combination passes constraints", () => {
      const candles = generateUpTrendCandles(50);
      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(10),
        options: { capital: 100000 } as BacktestOptions,
      });
      const result = gridSearch(
        candles,
        createStrategy,
        [param("enterAt", 5, 10, 5)],
        // Impossible constraint — no combination will pass.
        { constraints: [constraint("sharpe", ">=", 9999)] },
      );
      expect(result.validCombinations).toBe(0);
      expect(result.bestScore).toBeNull();
      expect(result.bestParams).toBeNull();
    });

    it("returns non-null bestScore and bestParams when at least one combination is valid", () => {
      const candles = generateUpTrendCandles(50);
      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(10),
        options: { capital: 100000 } as BacktestOptions,
      });
      const result = gridSearch(candles, createStrategy, [param("enterAt", 5, 10, 5)]);
      // No constraints, so every combination "passes" trivially.
      expect(result.validCombinations).toBeGreaterThan(0);
      expect(result.bestScore).not.toBeNull();
      expect(result.bestParams).not.toBeNull();
    });
  });

  describe("edge cases", () => {
    it("should handle empty parameter ranges", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = () => ({
        entry: createEnterCondition(5),
        exit: createExitCondition(10),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(candles, createStrategy, []);

      expect(result.totalCombinations).toBe(1);
      expect(result.results.length).toBeGreaterThanOrEqual(0);
    });

    it("should handle single value ranges", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(10),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(candles, createStrategy, [param("enterAt", 5, 5, 1)]);

      expect(result.totalCombinations).toBe(1);
    });
  });

  describe("NaN / Infinity score handling", () => {
    // Regression for an A6 audit finding: when `metric` is calmar /
    // mar / recoveryFactor and a combination has maxDrawdown=0 (e.g.
    // a single tiny winning trade), the metric returns NaN
    // (empyrical / pyfolio convention). Without an isFinite guard,
    // any combination producing such a result was eligible to win
    // the ranking — flat strategies could outrank legitimate ones
    // simply because they were lucky enough to never draw down.
    it("excludes non-finite scores from default results array (without keepAllResults)", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(1),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(candles, createStrategy, [param("enterAt", 5, 10, 1)], {
        metric: "calmar",
      });

      // Default behavior: NaN scores filtered out so downstream
      // consumers (strategy-dna's computeRecommendedParams /
      // extractSensitivityData) don't have to re-guard.
      for (const r of result.results) {
        expect(Number.isFinite(r.score)).toBe(true);
      }
    });

    it("keeps non-finite scores at the end when keepAllResults is true", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(1),
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(candles, createStrategy, [param("enterAt", 5, 10, 1)], {
        metric: "calmar",
        keepAllResults: true,
      });

      // With keepAllResults, NaN entries surface for inspection but
      // sink to the end of the sorted array.
      let firstNaNIdx = -1;
      for (let i = 0; i < result.results.length; i++) {
        if (!Number.isFinite(result.results[i].score)) {
          firstNaNIdx = i;
          break;
        }
      }
      if (firstNaNIdx >= 0) {
        for (let i = firstNaNIdx; i < result.results.length; i++) {
          expect(Number.isFinite(result.results[i].score)).toBe(false);
        }
      }
    });

    it("rejects NaN score (Calmar with maxDD=0) from being treated as best", () => {
      const candles = generateUpTrendCandles(50);

      const createStrategy = (params: Record<string, number>) => ({
        entry: createEnterCondition(Math.round(params.enterAt)),
        exit: createExitCondition(1), // Exit one bar later — minimizes DD
        options: { capital: 100000 } as BacktestOptions,
      });

      const result = gridSearch(candles, createStrategy, [param("enterAt", 5, 10, 1)], {
        metric: "calmar",
      });

      // Either every score is finite (all combinations had a real DD)
      // or, when some scored NaN, the bestScore is still finite (or
      // null when no finite score existed). Specifically: NaN must
      // never be reported as bestScore.
      if (result.bestScore !== null) {
        expect(Number.isFinite(result.bestScore)).toBe(true);
      }

      // Ranking is deterministic: NaN scores sink to the end of the
      // sorted results list.
      let firstNaNIdx = -1;
      for (let i = 0; i < result.results.length; i++) {
        if (!Number.isFinite(result.results[i].score)) {
          firstNaNIdx = i;
          break;
        }
      }
      if (firstNaNIdx >= 0) {
        for (let i = firstNaNIdx; i < result.results.length; i++) {
          expect(Number.isFinite(result.results[i].score)).toBe(false);
        }
      }
    });
  });
});

describe("gridSearch ranks a profit factor with no losing trade first", () => {
  // Price climbs to 119 at bar 19, falls to 100 by bar 29, then climbs again.
  // Each combination makes one trade, held 5 bars: entering at 5 wins (no
  // losing trade, profit factor Infinity), entering at 18 loses (0).
  const candles: NormalizedCandle[] = Array.from({ length: 45 }, (_, i) => {
    const price = i < 20 ? 100 + i : i < 30 ? 119 - (i - 19) * 1.9 : 100 + (i - 29);
    return {
      time: Date.UTC(2024, 0, 1) + i * 86_400_000,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: 1000,
    };
  });
  const createStrategy = (params: Record<string, number>) => ({
    entry: {
      type: "preset",
      name: "enterAt",
      evaluate: (_i, _c, index) => index === params.enterAt,
    } as PresetCondition,
    exit: {
      type: "preset",
      name: "exitAfter",
      evaluate: (_i, _c, index) => index === params.enterAt + 5,
    } as PresetCondition,
  });

  it("picks the no-loss combination as best and sorts the loser last", () => {
    // enterAt 5 and 18: one never loses, the other only loses.
    const result = gridSearch(candles, createStrategy, [param("enterAt", 5, 18, 13)], {
      metric: "profitFactor",
    });
    expect(result.validCombinations).toBe(2);
    expect(result.bestParams).toEqual({ enterAt: 5 });
    expect(result.bestScore).toBe(Number.POSITIVE_INFINITY);
    expect(result.results.map((r) => r.score)).toEqual([Number.POSITIVE_INFINITY, 0]);
  });
});

describe("gridSearch with metric maxDrawdown", () => {
  // Flat at 100, a dip to 80 at bars 12-13, then back to 100. Entering at
  // bar 5 and holding `hold` bars rides into the dip or exits before it.
  const DAY = 86_400_000;
  const closes = Array.from({ length: 30 }, (_, i) => (i === 12 || i === 13 ? 80 : 100));
  const candles: NormalizedCandle[] = closes.map((close, i) => ({
    time: Date.UTC(2024, 0, 1) + i * DAY,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1000,
  }));
  const createStrategy = (params: Record<string, number>) => ({
    // trade = 0 never enters, so the run has no trades and no drawdown.
    entry: {
      type: "preset",
      name: "enterAt5",
      evaluate: (_i, _c, index) => params.trade === 1 && index === 5,
    } as PresetCondition,
    exit: {
      type: "preset",
      name: "exitAfter",
      evaluate: (_i, _c, index) => index === 5 + params.hold,
    } as PresetCondition,
    options: { capital: 100000 } as BacktestOptions,
  });

  it("picks the smallest drawdown and ranks results ascending", () => {
    const result = gridSearch(
      candles,
      createStrategy,
      [param("trade", 1, 1, 1), param("hold", 2, 14, 6)],
      { metric: "maxDrawdown" },
    );
    const drawdowns = result.results.map((r) => r.metrics.maxDrawdown);
    // hold 2 exits before the dip; holds 8 and 14 ride it down 20%.
    expect(Math.min(...drawdowns)).toBe(0);
    expect(Math.max(...drawdowns)).toBeCloseTo(20, 6);
    expect(result.bestParams).toEqual({ trade: 1, hold: 2 });
    expect(result.bestScore).toBe(0);
    expect(drawdowns).toEqual([...drawdowns].sort((a, b) => a - b));
  });

  it("does not let a run without trades win on its zero drawdown", () => {
    const result = gridSearch(
      candles,
      createStrategy,
      [param("trade", 0, 1, 1), param("hold", 8, 8, 1)],
      { metric: "maxDrawdown" },
    );
    expect(result.bestParams).toEqual({ trade: 1, hold: 8 });
    expect(result.bestScore).toBeCloseTo(20, 6);
    expect(result.validCombinations).toBe(1);
    expect(result.results.every((r) => r.backtest.tradeCount > 0)).toBe(true);
  });

  it("ranks runs without trades last when keepAllResults keeps them", () => {
    const result = gridSearch(
      candles,
      createStrategy,
      [param("trade", 0, 1, 1), param("hold", 2, 8, 6)],
      { metric: "maxDrawdown", keepAllResults: true },
    );
    expect(result.results.map((r) => r.params)).toEqual([
      { trade: 1, hold: 2 },
      { trade: 1, hold: 8 },
      { trade: 0, hold: 2 },
      { trade: 0, hold: 8 },
    ]);
    expect(result.bestParams).toEqual({ trade: 1, hold: 2 });
    // The recommendation and the safe zones skip them too, in whatever
    // order the results come.
    const shuffled = [...result.results].reverse();
    expect(computeRecommendedParams({ ...result, results: shuffled }).params).toEqual({
      trade: 1,
      hold: 2,
    });
    const { safeZones } = extractSensitivityData(shuffled, "maxDrawdown");
    expect(safeZones.find((z) => z.paramName === "trade")).toEqual({
      paramName: "trade",
      min: 1,
      max: 1,
    });
  });
});
