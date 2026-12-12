import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../types";
import { pivotPoints } from "../price/pivot-points";

describe("pivotPoints", () => {
  // Helper to create candles with OHLC data
  const makeCandles = (
    data: Array<{ open: number; high: number; low: number; close: number }>,
  ): NormalizedCandle[] =>
    data.map((d, i) => ({
      time: 1700000000000 + i * 86400000,
      open: d.open,
      high: d.high,
      low: d.low,
      close: d.close,
      volume: 1000,
    }));

  it("should return null for first candle (no previous data)", () => {
    const candles = makeCandles([{ open: 100, high: 110, low: 90, close: 105 }]);

    const result = pivotPoints(candles);
    expect(result[0].value.pivot).toBeNull();
    expect(result[0].value.r1).toBeNull();
    expect(result[0].value.s1).toBeNull();
  });

  it("should calculate standard pivot points correctly", () => {
    const candles = makeCandles([
      { open: 100, high: 120, low: 80, close: 100 }, // Previous day
      { open: 105, high: 125, low: 85, close: 110 }, // Current day
    ]);

    const result = pivotPoints(candles);

    // Pivot = (High + Low + Close) / 3 = (120 + 80 + 100) / 3 = 100
    expect(result[1].value.pivot).toBe(100);

    // R1 = 2 × Pivot - Low = 2 × 100 - 80 = 120
    expect(result[1].value.r1).toBe(120);

    // R2 = Pivot + (High - Low) = 100 + 40 = 140
    expect(result[1].value.r2).toBe(140);

    // R3 = High + 2 × (Pivot - Low) = 120 + 2 × 20 = 160
    expect(result[1].value.r3).toBe(160);

    // S1 = 2 × Pivot - High = 2 × 100 - 120 = 80
    expect(result[1].value.s1).toBe(80);

    // S2 = Pivot - (High - Low) = 100 - 40 = 60
    expect(result[1].value.s2).toBe(60);

    // S3 = Low - 2 × (High - Pivot) = 80 - 2 × 20 = 40
    expect(result[1].value.s3).toBe(40);
  });

  it("should calculate fibonacci pivot points", () => {
    const candles = makeCandles([
      { open: 100, high: 120, low: 80, close: 100 },
      { open: 105, high: 125, low: 85, close: 110 },
    ]);

    const result = pivotPoints(candles, { method: "fibonacci" });

    // Pivot = (120 + 80 + 100) / 3 = 100
    // Range = 40
    expect(result[1].value.pivot).toBe(100);
    expect(result[1].value.r1).toBeCloseTo(100 + 0.382 * 40, 2); // 115.28
    expect(result[1].value.r2).toBeCloseTo(100 + 0.618 * 40, 2); // 124.72
    expect(result[1].value.s1).toBeCloseTo(100 - 0.382 * 40, 2); // 84.72
    expect(result[1].value.s2).toBeCloseTo(100 - 0.618 * 40, 2); // 75.28
  });

  it("should calculate woodie pivot points", () => {
    const candles = makeCandles([
      { open: 100, high: 120, low: 80, close: 100 },
      { open: 105, high: 125, low: 85, close: 110 },
    ]);

    const result = pivotPoints(candles, { method: "woodie" });

    // Woodie Pivot = (High + Low + 2 × Open of current day) / 4
    // = (120 + 80 + 2 × 105) / 4 = 410 / 4 = 102.5
    expect(result[1].value.pivot).toBe(102.5);
  });

  it("should calculate camarilla pivot points", () => {
    const candles = makeCandles([
      { open: 100, high: 120, low: 80, close: 100 },
      { open: 105, high: 125, low: 85, close: 110 },
    ]);

    const result = pivotPoints(candles, { method: "camarilla" });

    // Camarilla uses close-based calculations
    // Range = 40
    expect(result[1].value.r1).toBeCloseTo(100 + 40 * (1.1 / 12), 2); // 103.67
    expect(result[1].value.r2).toBeCloseTo(100 + 40 * (1.1 / 6), 2); // 107.33
    expect(result[1].value.r3).toBeCloseTo(100 + 40 * (1.1 / 4), 2); // 111
    expect(result[1].value.s1).toBeCloseTo(100 - 40 * (1.1 / 12), 2); // 96.33
  });

  it("should calculate demark pivot points from the previous bar's own close and open", () => {
    // Previous bar closed below its open: X = High + 2 × Low + Close
    const down = makeCandles([
      { open: 110, high: 120, low: 80, close: 100 },
      { open: 105, high: 125, low: 85, close: 110 },
    ]);
    const result1 = pivotPoints(down, { method: "demark" });
    // X = 120 + 160 + 100 = 380, Pivot = X / 4 = 95
    expect(result1[1].value.pivot).toBe(95);
    expect(result1[1].value.r1).toBe(380 / 2 - 80);
    expect(result1[1].value.s1).toBe(380 / 2 - 120);

    // Previous bar closed above its open: X = 2 × High + Low + Close
    const up = makeCandles([
      { open: 90, high: 120, low: 80, close: 100 },
      { open: 105, high: 125, low: 85, close: 110 },
    ]);
    // X = 240 + 80 + 100 = 420, Pivot = 105
    expect(pivotPoints(up, { method: "demark" })[1].value.pivot).toBe(105);

    // Previous bar closed at its open: X = High + Low + 2 × Close
    const flat = makeCandles([
      { open: 100, high: 120, low: 80, close: 100 },
      { open: 105, high: 125, low: 85, close: 110 },
    ]);
    // X = 120 + 80 + 200 = 400, Pivot = 100
    expect(pivotPoints(flat, { method: "demark" })[1].value.pivot).toBe(100);

    // DeMark only has R1/S1
    expect(result1[1].value.r2).toBeNull();
    expect(result1[1].value.s2).toBeNull();
  });

  it("should not let the current bar's open pick the DeMark case", () => {
    // The previous bar fell (close 100 < open 110), but the current bar
    // opens below that close. The previous bar's own direction decides.
    const candles = makeCandles([
      { open: 110, high: 120, low: 80, close: 100 },
      { open: 90, high: 125, low: 85, close: 110 },
    ]);
    const result = pivotPoints(candles, { method: "demark" });
    // X = High + 2 × Low + Close = 120 + 160 + 100 = 380
    expect(result[1].value.pivot).toBe(95);
  });

  it("should handle empty array", () => {
    expect(pivotPoints([])).toEqual([]);
  });

  it("should preserve time values in result", () => {
    const candles = makeCandles([
      { open: 100, high: 110, low: 90, close: 105 },
      { open: 105, high: 115, low: 95, close: 110 },
    ]);

    const result = pivotPoints(candles);
    expect(result[0].time).toBe(candles[0].time);
    expect(result[1].time).toBe(candles[1].time);
  });

  it("should calculate support and resistance hierarchy correctly", () => {
    const candles = makeCandles([
      { open: 100, high: 120, low: 80, close: 100 },
      { open: 105, high: 125, low: 85, close: 110 },
    ]);

    const result = pivotPoints(candles);

    // Resistance should be: R3 > R2 > R1 > Pivot
    expect(result[1].value.r3).toBeGreaterThan(result[1].value.r2!);
    expect(result[1].value.r2).toBeGreaterThan(result[1].value.r1!);
    expect(result[1].value.r1).toBeGreaterThan(result[1].value.pivot!);

    // Support should be: S3 < S2 < S1 < Pivot
    expect(result[1].value.s3).toBeLessThan(result[1].value.s2!);
    expect(result[1].value.s2).toBeLessThan(result[1].value.s1!);
    expect(result[1].value.s1).toBeLessThan(result[1].value.pivot!);
  });

  it("keeps the per-bar levels by default", () => {
    const candles = makeCandles([
      { open: 100, high: 120, low: 80, close: 100 },
      { open: 105, high: 125, low: 85, close: 110 },
      { open: 108, high: 130, low: 100, close: 120 },
    ]);
    const byDefault = pivotPoints(candles);
    expect(pivotPoints(candles, { period: "bar" })).toEqual(byDefault);
    expect(byDefault[1].value.pivot).toBe(100);
    expect(byDefault[2].value.pivot).toBeCloseTo((125 + 85 + 110) / 3, 10);
  });

  it("rejects an unknown period", () => {
    expect(() => pivotPoints([], { period: "hour" as never })).toThrow(/pivotPoints period/);
  });
});

describe("pivotPoints with a period", () => {
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  /** 2024-01-01 00:00 UTC, a Monday. */
  const MONDAY = Date.UTC(2024, 0, 1);

  type Bar = { time: number; open: number; high: number; low: number; close: number };
  const toCandles = (bars: Bar[]): NormalizedCandle[] => bars.map((b) => ({ ...b, volume: 1 }));

  /** Six-hourly bars over three UTC days, each day with its own range. */
  const sixHourly = toCandles(
    [
      // Day 1: open 100, high 110, low 95, close 105
      [100, 104, 98, 102],
      [102, 110, 101, 108],
      [108, 109, 95, 97],
      [97, 106, 96, 105],
      // Day 2: open 106, high 120, low 104, close 118
      [106, 112, 104, 111],
      [111, 120, 110, 119],
      [119, 119, 113, 115],
      [115, 118, 114, 118],
      // Day 3
      [117, 121, 116, 120],
      [120, 122, 118, 119],
    ].map(([open, high, low, close], i) => ({
      time: MONDAY + i * 6 * HOUR,
      open,
      high,
      low,
      close,
    })),
  );

  it("holds the previous day's levels for the whole day", () => {
    const result = pivotPoints(sixHourly, { period: "day" });
    // Day 1 has no completed day before it.
    for (let i = 0; i < 4; i++) expect(result[i].value.pivot).toBeNull();
    // Day 2 uses day 1's H/L/C: (110 + 95 + 105) / 3.
    const day1 = (110 + 95 + 105) / 3;
    for (let i = 4; i < 8; i++) {
      expect(result[i].value.pivot).toBeCloseTo(day1, 10);
      expect(result[i].value.r1).toBeCloseTo(2 * day1 - 95, 10);
      expect(result[i].value.s3).toBeCloseTo(95 - 2 * (110 - day1), 10);
    }
    // Day 3 steps to day 2's H/L/C: (120 + 104 + 118) / 3.
    for (let i = 8; i < 10; i++) {
      expect(result[i].value.pivot).toBeCloseTo((120 + 104 + 118) / 3, 10);
    }
  });

  it("weights the open of the current day for Woodie, not the bar's open", () => {
    const result = pivotPoints(sixHourly, { method: "woodie", period: "day" });
    // Day 2 opens at 106; its later bars open at 111, 119 and 115.
    for (let i = 4; i < 8; i++) {
      expect(result[i].value.pivot).toBeCloseTo((110 + 95 + 2 * 106) / 4, 10);
    }
  });

  it("reads the DeMark case from the previous day's open and close", () => {
    const result = pivotPoints(sixHourly, { method: "demark", period: "day" });
    // Day 1 opened at 100 and closed at 105: X = 2 × High + Low + Close.
    const x = 2 * 110 + 95 + 105;
    expect(result[4].value.pivot).toBeCloseTo(x / 4, 10);
    expect(result[7].value.r1).toBeCloseTo(x / 2 - 95, 10);
  });

  it("starts weeks on Monday 00:00 UTC", () => {
    // Daily bars from Monday 2024-01-01 to Monday 2024-01-15.
    const bars = toCandles(
      Array.from({ length: 15 }, (_, i) => ({
        time: MONDAY + i * DAY,
        open: 100 + i,
        high: 105 + i,
        low: 95 + i,
        close: 101 + i,
      })),
    );
    const result = pivotPoints(bars, { period: "week" });
    // The first week has none.
    for (let i = 0; i < 7; i++) expect(result[i].value.pivot).toBeNull();
    // Monday 2024-01-08 to Sunday 2024-01-14 use 2024-01-01..07.
    const week1 = (111 + 95 + 107) / 3;
    for (let i = 7; i < 14; i++) expect(result[i].value.pivot).toBeCloseTo(week1, 10);
    // Monday 2024-01-15 uses 2024-01-08..14: high 118, low 102, close 114.
    expect(result[14].value.pivot).toBeCloseTo((118 + 102 + 114) / 3, 10);
  });

  it("does not take a week the data begins inside as a full week", () => {
    // Daily bars from Wednesday 2024-01-03 to Wednesday 2024-01-17.
    const bars = toCandles(
      Array.from({ length: 15 }, (_, i) => ({
        time: MONDAY + (i + 2) * DAY,
        open: 100 + i,
        high: 105 + i,
        low: 95 + i,
        close: 101 + i,
      })),
    );
    const result = pivotPoints(bars, { period: "week" });
    // Wed..Sun of the first week, and the whole next week: no levels, as
    // Monday and Tuesday of the first week are missing.
    for (let i = 0; i < 12; i++) expect(result[i].value.pivot).toBeNull();
    // Monday 2024-01-15 uses 2024-01-08..14: high 116, low 100, close 112.
    for (let i = 12; i < 15; i++) {
      expect(result[i].value.pivot).toBeCloseTo((116 + 100 + 112) / 3, 10);
    }
  });

  it("does not take a day the data begins inside as a full day", () => {
    // From the third bar of day 1: two of its bars are missing, more than
    // the six-hour gap between its bars.
    const result = pivotPoints(sixHourly.slice(2), { period: "day" });
    for (let i = 0; i < 6; i++) expect(result[i].value.pivot).toBeNull();
    expect(result[6].value.pivot).toBeCloseTo((120 + 104 + 118) / 3, 10);
  });

  // Weekday-only daily bars from `from` (UTC midnight), `count` of them.
  const weekdayBars = (from: number, count: number): NormalizedCandle[] => {
    const bars: Bar[] = [];
    for (let d = 0; bars.length < count; d++) {
      const time = from + d * DAY;
      const dow = new Date(time).getUTCDay();
      if (dow === 0 || dow === 6) continue;
      bars.push({ time, open: 100 + d, high: 103 + d, low: 97 + d, close: 101 + d });
    }
    return toCandles(bars);
  };

  it("uses a first month that starts after a holiday", () => {
    // From Tuesday 2024-01-02: New Year's Day is missing, as on an exchange.
    const bars = weekdayBars(Date.UTC(2024, 0, 2), 50);
    const result = pivotPoints(bars, { period: "month" });
    const jan = bars.filter((b) => b.time < Date.UTC(2024, 1, 1));
    const feb1 = result.findIndex((r) => r.time === Date.UTC(2024, 1, 1));
    const high = Math.max(...jan.map((b) => b.high));
    const low = Math.min(...jan.map((b) => b.low));
    const close = jan[jan.length - 1].close;
    expect(result[feb1].value.pivot).toBeCloseTo((high + low + close) / 3, 10);
  });

  it("does not use a first month the data begins halfway into", () => {
    const bars = weekdayBars(Date.UTC(2024, 0, 15), 50);
    const result = pivotPoints(bars, { period: "month" });
    for (const r of result) {
      if (r.time < Date.UTC(2024, 2, 1)) expect(r.value.pivot).toBeNull();
    }
    const mar1 = result.findIndex((r) => r.time === Date.UTC(2024, 2, 1));
    expect(result[mar1].value.pivot).not.toBeNull();
  });

  it("takes a first month that starts up to one bar gap late as a full one", () => {
    // Fri 2024-10-04: three sessions (Oct 1-3) missing, no longer than the
    // weekend gaps inside October, so the rule cannot tell it from a holiday.
    const bars = weekdayBars(Date.UTC(2024, 9, 4), 30);
    const result = pivotPoints(bars, { period: "month" });
    const nov1 = result.findIndex((r) => r.time === Date.UTC(2024, 10, 1));
    expect(result[nov1].value.pivot).not.toBeNull();
  });

  // Hourly bars of a 14:30–20:30 UTC session on weekdays, from `firstHour`
  // of the first day.
  const sessionBars = (firstHour: number): NormalizedCandle[] => {
    const bars: Bar[] = [];
    for (let d = 1; d <= 5; d++) {
      for (let h = 0; h < 7; h++) {
        if (d === 1 && h < firstHour) continue;
        const time = MONDAY + d * DAY + 14.5 * HOUR + h * HOUR;
        const p = 100 + d * 10 + h;
        bars.push({ time, open: p, high: p + 2, low: p - 2, close: p + 1 });
      }
    }
    return toCandles(bars);
  };

  it("uses a first day that starts at a session open after 00:00 UTC", () => {
    const result = pivotPoints(sessionBars(0), { period: "day" });
    // Day 1 (Tuesday) is 7 bars; day 2's first bar uses it.
    expect(result[7].value.pivot).toBeCloseTo((118 + 108 + 117) / 3, 10);
  });

  it("does not use a first day the data begins mid-session", () => {
    // Day 1 starts three hours into the session.
    const result = pivotPoints(sessionBars(3), { period: "day" });
    for (let i = 0; i < 11; i++) expect(result[i].value.pivot).toBeNull();
    expect(result[11].value.pivot).not.toBeNull();
  });

  it("uses calendar months", () => {
    const bars = toCandles(
      Array.from({ length: 70 }, (_, i) => ({
        time: MONDAY + i * DAY,
        open: 100,
        high: 100 + (i % 31),
        low: 90 - (i % 7),
        close: 100 + i / 10,
      })),
    );
    const result = pivotPoints(bars, { period: "month" });
    // January (31 bars) has none; February uses January; March uses February.
    expect(result[30].value.pivot).toBeNull();
    const jan = bars.slice(0, 31);
    const janPivot =
      (Math.max(...jan.map((b) => b.high)) + Math.min(...jan.map((b) => b.low)) + jan[30].close) /
      3;
    expect(result[31].value.pivot).toBeCloseTo(janPivot, 10);
    expect(result[59].value.pivot).toBeCloseTo(janPivot, 10);
    expect(result[60].value.pivot).not.toBeCloseTo(janPivot, 10);
  });

  it.each([
    [5 * 60_000, "day"],
    [15 * 60_000, "day"],
    [30 * 60_000, "week"],
    [HOUR, "week"],
    [DAY, "month"],
    [7 * DAY, "month"],
  ] as const)("picks the period for bars %i ms apart", (spacing, expected) => {
    const bars = toCandles(
      Array.from({ length: 400 }, (_, i) => ({
        time: MONDAY + i * spacing,
        open: 100 + Math.sin(i),
        high: 102 + Math.sin(i),
        low: 98 + Math.sin(i),
        close: 100 + Math.cos(i),
      })),
    );
    expect(pivotPoints(bars, { period: "auto" })).toEqual(pivotPoints(bars, { period: expected }));
  });

  it("judges auto by the typical gap, not a weekend or holiday", () => {
    // Weekday-only daily bars: most gaps are a day, Mondays follow a
    // three-day gap.
    const weekdays: Bar[] = [];
    for (let d = 0; weekdays.length < 60; d++) {
      const time = MONDAY + d * DAY;
      const dow = new Date(time).getUTCDay();
      if (dow === 0 || dow === 6) continue;
      weekdays.push({ time, open: 100 + d, high: 103 + d, low: 97 + d, close: 101 + d });
    }
    const bars = toCandles(weekdays);
    expect(pivotPoints(bars, { period: "auto" })).toEqual(pivotPoints(bars, { period: "month" }));
  });

  it("names the period in the label", () => {
    const label = (s: unknown) => (s as { __meta?: { label?: string } }).__meta?.label;
    expect(label(pivotPoints(sixHourly))).toBe("Pivot");
    expect(label(pivotPoints(sixHourly, { period: "day" }))).toBe("Pivot(daily)");
    expect(label(pivotPoints(sixHourly, { period: "auto" }))).toBe("Pivot(weekly)");
    expect(label(pivotPoints(sixHourly, { method: "camarilla", period: "month" }))).toBe(
      "Pivot(camarilla, monthly)",
    );
  });
});
