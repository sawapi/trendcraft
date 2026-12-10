import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../types";
import { ichimoku } from "../trend/ichimoku";

describe("ichimoku", () => {
  // Helper to create candles with OHLC data
  const makeCandles = (
    data: Array<{ high: number; low: number; close: number }>,
  ): NormalizedCandle[] =>
    data.map((d, i) => ({
      time: 1700000000000 + i * 86400000,
      open: d.close,
      high: d.high,
      low: d.low,
      close: d.close,
      volume: 1000,
    }));

  it("should throw if period is less than 1", () => {
    const candles = makeCandles([{ high: 110, low: 90, close: 100 }]);
    expect(() => ichimoku(candles, { tenkanPeriod: 0 })).toThrow(
      "Ichimoku tenkanPeriod must be at least 1",
    );
    expect(() => ichimoku(candles, { kijunPeriod: 0 })).toThrow(
      "Ichimoku kijunPeriod must be at least 1",
    );
  });

  it("should return null for insufficient data", () => {
    const candles = makeCandles([
      { high: 110, low: 90, close: 100 },
      { high: 120, low: 100, close: 110 },
    ]);

    const result = ichimoku(candles, { tenkanPeriod: 5 });
    expect(result[0].value.tenkan).toBeNull();
    expect(result[1].value.tenkan).toBeNull();
  });

  it("should calculate Tenkan-sen correctly", () => {
    // Create 10 candles to test 9-period Tenkan
    const candles = makeCandles([
      { high: 100, low: 90, close: 95 },
      { high: 105, low: 85, close: 100 },
      { high: 110, low: 95, close: 105 },
      { high: 115, low: 100, close: 110 },
      { high: 120, low: 105, close: 115 },
      { high: 125, low: 110, close: 120 },
      { high: 130, low: 115, close: 125 },
      { high: 135, low: 120, close: 130 },
      { high: 140, low: 125, close: 135 },
    ]);

    const result = ichimoku(candles, { tenkanPeriod: 9 });

    // Tenkan at index 8 (first valid): (highest high + lowest low) / 2
    // Highest high in period: 140, Lowest low: 85
    // Tenkan = (140 + 85) / 2 = 112.5
    expect(result[8].value.tenkan).toBe(112.5);
  });

  it("should calculate Kijun-sen correctly", () => {
    // Use smaller period for easier testing
    const candles = makeCandles([
      { high: 100, low: 80, close: 90 },
      { high: 110, low: 85, close: 95 },
      { high: 115, low: 90, close: 100 },
    ]);

    const result = ichimoku(candles, { tenkanPeriod: 2, kijunPeriod: 3 });

    // Kijun at index 2: (highest high + lowest low) / 2 over 3 periods
    // Highest: 115, Lowest: 80
    // Kijun = (115 + 80) / 2 = 97.5
    expect(result[2].value.kijun).toBe(97.5);
  });

  it("should calculate Senkou Span A with displacement", () => {
    // Create enough candles for displacement calculation
    const data = Array.from({ length: 30 }, (_, i) => ({
      high: 100 + i * 2,
      low: 80 + i * 2,
      close: 90 + i * 2,
    }));
    const candles = makeCandles(data);

    const result = ichimoku(candles, { tenkanPeriod: 9, kijunPeriod: 9, displacement: 5 });

    // Senkou A at current index uses values calculated 'displacement' bars ago
    // At index 14, it uses tenkan and kijun from index 9
    const idx = 14;
    const _sourceIdx = idx - 5;

    // Verify Senkou A is calculated
    expect(result[idx].value.senkouA).not.toBeNull();
  });

  it("should handle chikou span (lagging line)", () => {
    const data = Array.from({ length: 30 }, (_, i) => ({
      high: 100 + i,
      low: 90 + i,
      close: 95 + i,
    }));
    const candles = makeCandles(data);

    const result = ichimoku(candles, { displacement: 5 });

    // Chikou at index 20 shows close price from index 25
    expect(result[20].value.chikou).toBe(candles[25].close);

    // Last few candles won't have chikou (no future data)
    expect(result[result.length - 1].value.chikou).toBeNull();
  });

  it("should handle empty array", () => {
    expect(ichimoku([])).toEqual([]);
  });

  it("should preserve time values in result", () => {
    const candles = makeCandles([
      { high: 110, low: 90, close: 100 },
      { high: 120, low: 100, close: 110 },
    ]);

    const result = ichimoku(candles);
    expect(result[0].time).toBe(candles[0].time);
    expect(result[1].time).toBe(candles[1].time);
  });
  describe("future (the cloud ahead of the last candle)", () => {
    // Trending, noisy data long enough for every span to be warmed up
    const series = Array.from({ length: 140 }, (_, i) => {
      const mid = 100 + i * 0.4 + Math.sin(i / 5) * 6;
      return { high: mid + 2 + (i % 3), low: mid - 2 - (i % 4), close: mid };
    });

    it("holds the spans the later rows will show", () => {
      const all = ichimoku(makeCandles(series));
      const n = 100;
      const head = ichimoku(makeCandles(series.slice(0, n)));

      expect(head.future).toHaveLength(26);
      head.future.forEach((ahead, k) => {
        expect(ahead.senkouA).not.toBeNull();
        expect(ahead.senkouB).not.toBeNull();
        expect(ahead.senkouA).toBe(all[n + k].value.senkouA);
        expect(ahead.senkouB).toBe(all[n + k].value.senkouB);
      });
    });

    it("follows a custom displacement", () => {
      const opts = { tenkanPeriod: 7, kijunPeriod: 22, senkouBPeriod: 44, displacement: 22 };
      const all = ichimoku(makeCandles(series), opts);
      const head = ichimoku(makeCandles(series.slice(0, 90)), opts);

      expect(head.future).toHaveLength(22);
      head.future.forEach((ahead, k) => {
        expect(ahead).toEqual({
          senkouA: all[90 + k].value.senkouA,
          senkouB: all[90 + k].value.senkouB,
        });
      });
    });

    it("is null where the spans are not warmed up yet", () => {
      // 60 candles: Span B needs 52, so its first value is at index 51; the
      // future bar k comes from index 60 + k - 26.
      const head = ichimoku(makeCandles(series.slice(0, 60)));
      expect(head.future).toHaveLength(26);
      expect(head.future[0].senkouB).toBeNull(); // from index 34
      expect(head.future[16].senkouB).toBeNull(); // from index 50
      expect(head.future[17].senkouB).not.toBeNull(); // from index 51
      expect(head.future[0].senkouA).not.toBeNull(); // Kijun has a value from index 25
    });

    it("leaves the rows as they were", () => {
      const result = ichimoku(makeCandles(series));
      expect(result).toHaveLength(series.length);
      expect(Object.keys(result)).toEqual(series.map((_, i) => String(i)));
      expect(JSON.parse(JSON.stringify(result))).toEqual(result.map((p) => ({ ...p })));
    });

    it("is empty without candles", () => {
      expect(ichimoku([]).future).toEqual([]);
    });
  });

  it("labels the series with its periods", () => {
    const candles = makeCandles([{ high: 110, low: 90, close: 100 }]);
    expect(ichimoku(candles).__meta?.label).toBe("Ichimoku(9, 26, 52)");
    expect(
      ichimoku(candles, { tenkanPeriod: 7, kijunPeriod: 22, senkouBPeriod: 44 }).__meta?.label,
    ).toBe("Ichimoku(7, 22, 44)");
    // The displacement is named only when it is not the usual 26
    expect(ichimoku(candles, { displacement: 22 }).__meta?.label).toBe("Ichimoku(9, 26, 52, 22)");
    expect(ichimoku(candles, { displacement: 26 }).__meta?.label).toBe("Ichimoku(9, 26, 52)");
  });
});
