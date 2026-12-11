/**
 * MTF Context Tests
 */

import { describe, expect, it } from "vitest";
import type { MtfContext, NormalizedCandle } from "../../types";
import {
  buildMtfIndexMap,
  containingCandleIndices,
  createMtfContext,
  getCurrentMtfIndicatorValue,
  getMtfCandle,
  getMtfIndicator,
  getMtfTimeframes,
  hasMtfTimeframe,
  setMtfIndicator,
  updateMtfIndices,
} from "../mtf-context";

// Helper to create daily candles
function createDailyCandles(days: number, startTime = 0): NormalizedCandle[] {
  const MS_PER_DAY = 86400000;
  return Array(days)
    .fill(null)
    .map((_, i) => ({
      time: startTime + i * MS_PER_DAY,
      open: 100 + i,
      high: 105 + i,
      low: 95 + i,
      close: 102 + i,
      volume: 1000 + i * 10,
    }));
}

// Create candles starting from a specific date
function createDailyCandlesFromDate(startDate: Date, days: number): NormalizedCandle[] {
  const MS_PER_DAY = 86400000;
  const startTime = startDate.getTime();
  return Array(days)
    .fill(null)
    .map((_, i) => ({
      time: startTime + i * MS_PER_DAY,
      open: 100 + i,
      high: 105 + i,
      low: 95 + i,
      close: 102 + i,
      volume: 1000 + i * 10,
    }));
}

describe("createMtfContext", () => {
  it("should create context with specified timeframes", () => {
    const candles = createDailyCandles(100);
    const context = createMtfContext(candles, ["weekly"]);

    expect(context.datasets).toBeDefined();
    expect(context.indices).toBeDefined();
    expect(context.currentTime).toBe(0);
  });

  it("should resample daily candles to weekly", () => {
    // Create 30 days of data starting from a Monday
    const startDate = new Date("2024-01-01"); // This is a Monday
    const candles = createDailyCandlesFromDate(startDate, 35); // 5 weeks

    const context = createMtfContext(candles, ["weekly"]);
    const weeklyDataset = context.datasets.get("weekly");

    expect(weeklyDataset).toBeDefined();
    // Should have about 5 weekly candles
    expect(weeklyDataset?.candles.length).toBeGreaterThanOrEqual(4);
    expect(weeklyDataset?.candles.length).toBeLessThanOrEqual(6);
  });

  it("should resample daily candles to monthly", () => {
    // Create 90 days of data
    const startDate = new Date("2024-01-01");
    const candles = createDailyCandlesFromDate(startDate, 90); // ~3 months

    const context = createMtfContext(candles, ["monthly"]);
    const monthlyDataset = context.datasets.get("monthly");

    expect(monthlyDataset).toBeDefined();
    // Should have about 3 monthly candles
    expect(monthlyDataset?.candles.length).toBeGreaterThanOrEqual(2);
    expect(monthlyDataset?.candles.length).toBeLessThanOrEqual(4);
  });

  it("should create multiple timeframe datasets", () => {
    const startDate = new Date("2024-01-01");
    const candles = createDailyCandlesFromDate(startDate, 90);

    const context = createMtfContext(candles, ["weekly", "monthly"]);

    expect(context.datasets.has("weekly")).toBe(true);
    expect(context.datasets.has("monthly")).toBe(true);
  });

  it("should handle empty candles array", () => {
    const context = createMtfContext([], ["weekly"]);

    // Implementation may create empty dataset or no dataset
    // Just verify context is created successfully
    expect(context).toBeDefined();
    expect(context.datasets).toBeDefined();
  });

  it("should initialize indicator cache for each timeframe", () => {
    const candles = createDailyCandles(50);
    const context = createMtfContext(candles, ["weekly"]);

    const weeklyDataset = context.datasets.get("weekly");
    expect(weeklyDataset?.indicators).toBeDefined();
    // indicators is Record<string, unknown>, not Map
    expect(typeof weeklyDataset?.indicators).toBe("object");
  });
});

describe("buildMtfIndexMap", () => {
  it("should create index mapping from daily to weekly", () => {
    const startDate = new Date("2024-01-01");
    const candles = createDailyCandlesFromDate(startDate, 21); // 3 weeks

    const context = createMtfContext(candles, ["weekly"]);
    const indexMap = buildMtfIndexMap(candles, context);

    expect(indexMap.has("weekly")).toBe(true);
    const weeklyMap = indexMap.get("weekly")!;

    // Each daily candle should map to a weekly candle index
    expect(weeklyMap.length).toBe(21);

    // First week candles should map to same index
    const firstWeekIndices = weeklyMap.slice(0, 5);
    expect(new Set(firstWeekIndices).size).toBeLessThanOrEqual(2);
  });

  it("should map daily indices to correct weekly indices", () => {
    const startDate = new Date("2024-01-01"); // Monday
    const candles = createDailyCandlesFromDate(startDate, 14); // 2 weeks

    const context = createMtfContext(candles, ["weekly"]);
    const indexMap = buildMtfIndexMap(candles, context);
    const weeklyMap = indexMap.get("weekly")!;

    // Days in first week should map to index 0 or early indices
    // Days in second week should map to higher indices
    const firstWeekMax = Math.max(...weeklyMap.slice(0, 5));
    const secondWeekMin = Math.min(...weeklyMap.slice(7, 12));

    // Second week should map to same or higher indices
    expect(secondWeekMin).toBeGreaterThanOrEqual(firstWeekMax);
  });
});

describe("containingCandleIndices", () => {
  const at = (time: number): NormalizedCandle => ({
    time,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
    volume: 1,
  });

  it("maps each lower bar to the higher bar whose period contains it", () => {
    const higher = [at(10), at(20), at(40)];
    const lower = [at(5), at(10), at(15), at(20), at(30), at(40), at(55)];
    // before the first | 10 | 10 | 20 | gap -> 20 | 40 | after the last -> 40
    expect(containingCandleIndices(lower, higher)).toEqual([-1, 0, 0, 1, 1, 2, 2]);
  });

  it("returns -1 for every bar when there are no higher bars", () => {
    expect(containingCandleIndices([at(1), at(2)], [])).toEqual([-1, -1]);
  });
});

describe("updateMtfIndices", () => {
  it("should update indices for current time", () => {
    const startDate = new Date("2024-01-01");
    const candles = createDailyCandlesFromDate(startDate, 21);

    const context = createMtfContext(candles, ["weekly"]);
    const indexMap = buildMtfIndexMap(candles, context);

    // Update to day 10
    updateMtfIndices(context, indexMap, 10, candles[10].time);

    expect(context.currentTime).toBe(candles[10].time);
    expect(context.indices.has("weekly")).toBe(true);
    expect(context.indices.get("weekly")).toBeGreaterThanOrEqual(0);
  });

  it("should progress indices as time advances", () => {
    const startDate = new Date("2024-01-01");
    const candles = createDailyCandlesFromDate(startDate, 28);

    const context = createMtfContext(candles, ["weekly"]);
    const indexMap = buildMtfIndexMap(candles, context);

    // Update to day 5
    updateMtfIndices(context, indexMap, 5, candles[5].time);
    const weeklyIndexDay5 = context.indices.get("weekly");

    // Update to day 15
    updateMtfIndices(context, indexMap, 15, candles[15].time);
    const weeklyIndexDay15 = context.indices.get("weekly");

    // Index should be same or higher after more time passes
    expect(weeklyIndexDay15).toBeGreaterThanOrEqual(weeklyIndexDay5!);
  });
});

describe("MTF look-ahead prevention", () => {
  // Two trading weeks, Mon-Fri (2024-01-01 is a Monday). Distinct weekly
  // closes so a leak is unmistakable: week 1 closes at 15, week 2 at 25.
  function week(mondayIso: string, closes: number[]): NormalizedCandle[] {
    const start = Date.parse(`${mondayIso}T00:00:00Z`);
    const MS_PER_DAY = 86400000;
    return closes.map((close, i) => ({
      time: start + i * MS_PER_DAY,
      open: close,
      high: close + 0.5,
      low: close - 0.5,
      close,
      volume: 1000,
    }));
  }

  const candles = [
    ...week("2024-01-01", [11, 12, 13, 14, 15]),
    ...week("2024-01-08", [21, 22, 23, 24, 25]),
  ];

  it("exposes only the last closed higher-timeframe candle, never the forming one", () => {
    const context = createMtfContext(candles, ["1w"]);
    const indexMap = buildMtfIndexMap(candles, context);

    const visibleCloses = candles.map((c, i) => {
      updateMtfIndices(context, indexMap, i, c.time);
      return getMtfCandle(context, "1w")?.close ?? null;
    });

    // Week 1 (indices 0-4): no week has closed yet -> null. Critically NOT 15
    // (week 1's own Friday close), which the forming weekly bar already knows.
    expect(visibleCloses.slice(0, 5)).toEqual([null, null, null, null, null]);
    // Week 2 (indices 5-9): the only closed week is week 1 -> 15. Never 25
    // (week 2's own close), which lies in the future during week 2.
    expect(visibleCloses.slice(5, 10)).toEqual([15, 15, 15, 15, 15]);
  });

  it("returns null from value getters while no higher-timeframe candle has closed", () => {
    const context = createMtfContext(candles, ["1w"]);
    const indexMap = buildMtfIndexMap(candles, context);

    // First bar of the dataset: no closed weekly candle exists yet.
    updateMtfIndices(context, indexMap, 0, candles[0].time);
    expect(getMtfCandle(context, "1w")).toBeNull();
    expect(context.indices.get("1w")).toBe(-1);
  });
});

describe("MTF timeframe aliases", () => {
  // 2 weeks from a Monday so the last bar has a closed weekly candle.
  const candles = createDailyCandlesFromDate(new Date("2024-01-01"), 14);

  it("resolves alias and canonical spellings to the same dataset", () => {
    const context = createMtfContext(candles, ["1w"]);
    // Built under "1w", but a condition asking for "weekly" must still find it.
    expect(hasMtfTimeframe(context, "weekly")).toBe(true);
    expect(hasMtfTimeframe(context, "1w")).toBe(true);

    const indexMap = buildMtfIndexMap(candles, context);
    const last = candles.length - 1;
    updateMtfIndices(context, indexMap, last, candles[last].time);

    const viaCanonical = getMtfCandle(context, "1w");
    const viaAlias = getMtfCandle(context, "weekly");
    expect(viaAlias).not.toBeNull();
    expect(viaAlias).toEqual(viaCanonical);
  });

  it("works when built with the alias and queried with the canonical form", () => {
    const context = createMtfContext(candles, ["weekly"]);
    expect(hasMtfTimeframe(context, "1w")).toBe(true);
    expect(hasMtfTimeframe(context, "weekly")).toBe(true);
  });
});

describe("getMtfCandle", () => {
  it("should retrieve candle for specified timeframe", () => {
    const startDate = new Date("2024-01-01");
    const candles = createDailyCandlesFromDate(startDate, 21);

    const context = createMtfContext(candles, ["weekly"]);
    const indexMap = buildMtfIndexMap(candles, context);
    updateMtfIndices(context, indexMap, 10, candles[10].time);

    const weeklyCandle = getMtfCandle(context, "weekly");

    expect(weeklyCandle).toBeDefined();
    expect(weeklyCandle).toHaveProperty("time");
    expect(weeklyCandle).toHaveProperty("open");
    expect(weeklyCandle).toHaveProperty("close");
  });

  it("should return undefined or null for missing timeframe", () => {
    const candles = createDailyCandles(21);
    const context = createMtfContext(candles, ["weekly"]);

    const monthlyCandle = getMtfCandle(context, "monthly");
    expect(monthlyCandle == null).toBe(true);
  });
});

describe("getMtfIndicator / setMtfIndicator", () => {
  it("should store and retrieve indicator data", () => {
    const candles = createDailyCandles(21);
    const context = createMtfContext(candles, ["weekly"]);

    const rsiData = [
      { time: 1, value: 50 },
      { time: 2, value: 55 },
    ];

    setMtfIndicator(context, "weekly", "rsi_14", rsiData);
    const retrieved = getMtfIndicator<typeof rsiData>(context, "weekly", "rsi_14");

    expect(retrieved).toEqual(rsiData);
  });

  it("should return undefined for missing indicator", () => {
    const candles = createDailyCandles(21);
    const context = createMtfContext(candles, ["weekly"]);

    const result = getMtfIndicator(context, "weekly", "nonexistent");
    expect(result).toBeUndefined();
  });

  it("should return undefined for missing timeframe", () => {
    const candles = createDailyCandles(21);
    const context = createMtfContext(candles, ["weekly"]);

    const result = getMtfIndicator(context, "monthly", "rsi_14");
    expect(result).toBeUndefined();
  });

  it("should allow updating indicator data", () => {
    const candles = createDailyCandles(21);
    const context = createMtfContext(candles, ["weekly"]);

    setMtfIndicator(context, "weekly", "rsi_14", [{ time: 1, value: 50 }]);
    setMtfIndicator(context, "weekly", "rsi_14", [{ time: 1, value: 60 }]);

    const result = getMtfIndicator<Array<{ time: number; value: number }>>(
      context,
      "weekly",
      "rsi_14",
    );
    expect(result?.[0].value).toBe(60);
  });
});

describe("getCurrentMtfIndicatorValue", () => {
  it("should retrieve current indicator value based on index", () => {
    const candles = createDailyCandles(21);
    const context = createMtfContext(candles, ["weekly"]);
    const indexMap = buildMtfIndexMap(candles, context);

    const indicatorData = [
      { time: 1, value: 50 },
      { time: 2, value: 55 },
      { time: 3, value: 60 },
    ];
    setMtfIndicator(context, "weekly", "rsi_14", indicatorData);

    // Set index to 1
    updateMtfIndices(context, indexMap, 7, candles[7].time);

    const value = getCurrentMtfIndicatorValue<number>(context, "weekly", "rsi_14");
    expect(value).toBeDefined();
  });

  it("should return undefined or null when index is out of bounds", () => {
    const candles = createDailyCandles(21);
    const context = createMtfContext(candles, ["weekly"]);

    setMtfIndicator(context, "weekly", "rsi_14", [{ time: 1, value: 50 }]);

    // Set index beyond data length
    context.indices.set("weekly", 100);

    const value = getCurrentMtfIndicatorValue(context, "weekly", "rsi_14");
    // Should be null or undefined when out of bounds
    expect(value == null).toBe(true);
  });
});

describe("hasMtfTimeframe", () => {
  it("should return true for existing timeframe", () => {
    const candles = createDailyCandles(21);
    const context = createMtfContext(candles, ["weekly"]);

    expect(hasMtfTimeframe(context, "weekly")).toBe(true);
  });

  it("should return false for missing timeframe", () => {
    const candles = createDailyCandles(21);
    const context = createMtfContext(candles, ["weekly"]);

    expect(hasMtfTimeframe(context, "monthly")).toBe(false);
  });
});

describe("getMtfTimeframes", () => {
  it("should return all available timeframes", () => {
    const candles = createDailyCandles(90);
    const context = createMtfContext(candles, ["weekly", "monthly"]);

    const timeframes = getMtfTimeframes(context);
    expect(timeframes).toContain("weekly");
    expect(timeframes).toContain("monthly");
  });

  it("should return empty array for context with no timeframes", () => {
    const context: MtfContext = {
      datasets: new Map(),
      indices: new Map(),
      currentTime: 0,
    };

    const timeframes = getMtfTimeframes(context);
    expect(timeframes).toHaveLength(0);
  });
});

describe("integration scenarios", () => {
  it("should work end-to-end for backtest simulation", () => {
    // Simulate backtest loop
    const startDate = new Date("2024-01-01");
    const candles = createDailyCandlesFromDate(startDate, 60);

    const context = createMtfContext(candles, ["weekly"]);
    const indexMap = buildMtfIndexMap(candles, context);

    // Simulate iterating through candles
    for (let i = 20; i < candles.length; i++) {
      updateMtfIndices(context, indexMap, i, candles[i].time);

      const weeklyCandle = getMtfCandle(context, "weekly");
      expect(weeklyCandle).toBeDefined();

      const weeklyIndex = context.indices.get("weekly");
      expect(weeklyIndex).toBeDefined();
      expect(weeklyIndex).toBeGreaterThanOrEqual(0);
    }
  });

  it("should maintain consistent indices during forward iteration", () => {
    const startDate = new Date("2024-01-01");
    const candles = createDailyCandlesFromDate(startDate, 30);

    const context = createMtfContext(candles, ["weekly"]);
    const indexMap = buildMtfIndexMap(candles, context);

    let previousIndex = -1;
    for (let i = 0; i < candles.length; i++) {
      updateMtfIndices(context, indexMap, i, candles[i].time);

      const currentIndex = context.indices.get("weekly")!;

      // Index should never decrease
      expect(currentIndex).toBeGreaterThanOrEqual(previousIndex);
      previousIndex = currentIndex;
    }
  });
});
