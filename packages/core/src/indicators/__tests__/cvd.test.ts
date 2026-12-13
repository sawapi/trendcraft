import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../types";
import { defineSession } from "../session/session-definition";
import { adl } from "../volume/adl";
import { cvd, cvdWithSignal } from "../volume/cvd";

const makeCandle = (
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
): NormalizedCandle => ({ time, open, high, low, close, volume });

/** A bar where only open, close and volume matter. */
const bar = (time: number, open: number, close: number, volume: number): NormalizedCandle =>
  makeCandle(time, open, Math.max(open, close), Math.min(open, close), close, volume);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MIN15 = 15 * 60_000;

describe("cvd — bar direction (no lower-timeframe candles)", () => {
  it("should return empty for empty input", () => {
    expect(cvd([])).toEqual([]);
  });

  it("counts the whole volume as buying when close > open and as selling when close < open", () => {
    const result = cvd([bar(1000, 90, 110, 2000), bar(2000, 110, 90, 500)]);
    expect(result.map((p) => p.value)).toEqual([2000, 1500]);
  });

  it("counts an up bar that closed near its low as buying", () => {
    // open 100, close 101, high 120, low 100: the close sits near the bottom of
    // the range, but the bar still closed above its open.
    const result = cvd([makeCandle(1000, 100, 120, 100, 101, 1000)]);
    expect(result[0].value).toBe(1000);
  });

  it("breaks open == close against the previous close, then the previous side", () => {
    const result = cvd([
      bar(1000, 10, 10, 100), // first bar, flat: counts as up -> +100
      bar(2000, 10, 9, 50), // down -> -50
      bar(3000, 9, 9, 30), // flat, close == prev close -> previous side (down) -> -30
      bar(4000, 9.5, 9.5, 20), // flat, close > prev close -> up -> +20
      bar(5000, 9.2, 9.2, 10), // flat, close < prev close -> down -> -10
      makeCandle(6000, 9.2, 9.2, 9.2, 9.2, 40), // high == low, close == prev -> down -> -40
    ]);
    expect(result.map((p) => p.value)).toEqual([100, 50, 20, 40, 30, -10]);
  });

  it("is not the accumulation/distribution line", () => {
    // Bars that close above the open but in the lower part of their range: ADL
    // counts them as selling, CVD as buying.
    const candles = [
      makeCandle(1000, 100, 120, 99, 102, 1000),
      makeCandle(2000, 102, 125, 101, 104, 1000),
      makeCandle(3000, 104, 130, 103, 106, 1000),
    ];
    expect(cvd(candles).map((p) => p.value)).toEqual([1000, 2000, 3000]);
    expect(adl(candles).every((p) => p.value < 0)).toBe(true);
  });

  it("should preserve time values", () => {
    const candles = [
      makeCandle(1700000000000, 100, 110, 90, 100, 500),
      makeCandle(1700086400000, 100, 110, 90, 100, 500),
    ];
    const result = cvd(candles);
    expect(result[0].time).toBe(1700000000000);
    expect(result[1].time).toBe(1700086400000);
  });
});

describe("cvd — lower-timeframe candles", () => {
  const T0 = Date.UTC(2024, 0, 2, 0, 0);

  // Two hourly bars built from 15-minute bars, plus a third hourly bar with no
  // 15-minute bars inside it. Hand calculation:
  //
  //   15m bar            open  close  vol  rule                         signed
  //   T0-15m (ignored)    9     9     999  before the first hourly bar   -
  //   T0                 10    11     100  close > open                  +100
  //   T0+15m             11    10.5    40  close < open                   -40
  //   T0+30m             10.5  10.5    30  flat, = prev close, prev down  -30
  //   T0+45m             10.6  10.6    20  flat, > prev close             +20
  //   -> hourly bar 1 delta = +50 (up 120, down 70)
  //   T0+60m             10.6  10.6    60  flat, = prev close, prev up    +60
  //   T0+75m             10.6  10.2    80  close < open                   -80
  //   T0+90m             10.2  10.2    10  flat, = prev close, prev down  -10
  //   T0+105m            10.2  10.3    25  close > open                   +25
  //   -> hourly bar 2 delta = -5
  //   hourly bar 3 has no 15m bars: own direction, 10.3 -> 10.1, vol 70  -70
  //
  //   CVD = 50, 45, -25
  const intrabars = [
    bar(T0 - MIN15, 9, 9, 999),
    bar(T0, 10, 11, 100),
    bar(T0 + MIN15, 11, 10.5, 40),
    bar(T0 + 2 * MIN15, 10.5, 10.5, 30),
    bar(T0 + 3 * MIN15, 10.6, 10.6, 20),
    bar(T0 + 4 * MIN15, 10.6, 10.6, 60),
    bar(T0 + 5 * MIN15, 10.6, 10.2, 80),
    bar(T0 + 6 * MIN15, 10.2, 10.2, 10),
    bar(T0 + 7 * MIN15, 10.2, 10.3, 25),
  ];
  const hourly = [
    makeCandle(T0, 10, 11, 10, 10.6, 190),
    makeCandle(T0 + HOUR, 10.6, 10.6, 10.2, 10.3, 175),
    makeCandle(T0 + 2 * HOUR, 10.3, 10.3, 10.1, 10.1, 70),
  ];

  it("builds each bar's delta from the lower-timeframe bars inside it", () => {
    const result = cvd(hourly, { lowerTimeframeCandles: intrabars });
    expect(result.map((p) => p.value)).toEqual([50, 45, -25]);
  });

  it("differs from the bars' own direction", () => {
    // Own direction: +190, -175, -70
    expect(cvd(hourly).map((p) => p.value)).toEqual([190, 15, -55]);
  });

  it("ignores lower-timeframe bars after the last bar's interval", () => {
    // The bars are an hour apart, so the last bar covers T0+2h..T0+3h. The
    // 15-minute bar inside it counts; the later ones (data newer than the
    // chart) do not.
    const later = [
      ...intrabars,
      bar(T0 + 2 * HOUR + MIN15, 10.3, 10.1, 70), // inside the third hour: -70
      bar(T0 + 3 * HOUR, 10.1, 12, 5000),
      bar(T0 + 30 * HOUR, 12, 13, 7000),
    ];
    const result = cvd(hourly, { lowerTimeframeCandles: later });
    expect(result.map((p) => p.value)).toEqual([50, 45, -25]);
  });

  it("ignores lower-timeframe bars in a gap between bars, also across a day reset", () => {
    // Regular-hours hourly bars (14:00 and 15:00 UTC) under 30-minute bars
    // that include after-hours and pre-market trading. The bar spacing is
    // one hour, so 15:00 covers 15:00-16:00 only.
    const day1 = Date.UTC(2024, 0, 2);
    const day2 = Date.UTC(2024, 0, 3);
    const MIN30 = 30 * 60_000;
    const chart = [
      bar(day1 + 14 * HOUR, 1, 2, 20),
      bar(day1 + 15 * HOUR, 1, 2, 20),
      bar(day2 + 14 * HOUR, 1, 2, 20),
      bar(day2 + 15 * HOUR, 1, 2, 20),
    ];
    const lower = [
      bar(day1 + 14 * HOUR, 1, 2, 10),
      bar(day1 + 14 * HOUR + MIN30, 1, 2, 10),
      bar(day1 + 15 * HOUR, 1, 2, 10),
      bar(day1 + 15 * HOUR + MIN30, 1, 2, 10),
      bar(day1 + 16 * HOUR, 1, 2, 1000), // after hours, day 1
      bar(day2 + 13 * HOUR, 1, 2, 1000), // pre-market, day 2
      bar(day2 + 14 * HOUR, 1, 2, 10),
      bar(day2 + 14 * HOUR + MIN30, 1, 2, 10),
      bar(day2 + 15 * HOUR, 1, 2, 10),
      bar(day2 + 15 * HOUR + MIN30, 1, 2, 10),
      bar(day2 + 16 * HOUR, 1, 2, 1000), // after hours, after the last bar
    ];
    const result = cvd(chart, { lowerTimeframeCandles: lower, anchor: "day" });
    expect(result.map((p) => p.value)).toEqual([20, 40, 20, 40]);
  });

  it("assigns every later lower-timeframe bar to a single bar (no spacing to measure)", () => {
    const result = cvd(hourly.slice(0, 1), { lowerTimeframeCandles: intrabars });
    // 50 - 5: the second hour's 15-minute bars land in the only hourly bar.
    expect(result.map((p) => p.value)).toEqual([45]);
  });

  it("falls back to the bar's own direction with an empty lower-timeframe array", () => {
    expect(cvd(hourly, { lowerTimeframeCandles: [] })).toEqual(cvd(hourly));
  });

  it("rejects lower-timeframe candles out of time order", () => {
    const shuffled = [intrabars[2], intrabars[1]];
    expect(() => cvd(hourly, { lowerTimeframeCandles: shuffled })).toThrow(/ascending time order/);
  });

  it("rejects lower-timeframe candles that share a time", () => {
    const repeated = [intrabars[1], intrabars[2], { ...intrabars[2], volume: 5 }, intrabars[3]];
    expect(() => cvd(hourly, { lowerTimeframeCandles: repeated })).toThrow(
      "cvd: lowerTimeframeCandles must not repeat a time (candles 1 and 2 have the same time)",
    );
  });

  it("matches the incremental form fed with the lower-timeframe bars", async () => {
    const { createCvd } = await import("../incremental/volume/cvd");
    const covered = intrabars.slice(1);
    const ind = createCvd();
    const values = covered.map((c) => ind.next(c).value);
    const batch = cvd(hourly.slice(0, 2), { lowerTimeframeCandles: covered });
    // Value after each hour's last 15-minute bar
    expect([values[3], values[7]]).toEqual(batch.map((p) => p.value));
  });
});

describe("cvd — lower-timeframe candles under monthly and yearly bars", () => {
  // Daily up-bars of volume 1 from `from` to `to` (UTC, exclusive).
  const dailyUp = (from: number, to: number): NormalizedCandle[] => {
    const out: NormalizedCandle[] = [];
    for (let t = from; t < to; t += DAY) out.push(bar(t, 1, 2, 1));
    return out;
  };

  it("counts every day of each calendar month", () => {
    const months = [1, 2, 3, 4, 5, 6].map((m) => bar(Date.UTC(2024, m, 1), 1, 2, 999));
    const lower = dailyUp(Date.UTC(2024, 1, 1), Date.UTC(2024, 7, 1));
    const result = cvd(months, { lowerTimeframeCandles: lower, anchor: "month" });
    // Feb 2024 has 29 days, Mar 31, Apr 30, May 31, Jun 30, Jul 31.
    expect(result.map((p) => p.value)).toEqual([29, 31, 30, 31, 30, 31]);
  });

  it("does not count days after the last monthly bar's month", () => {
    const months = Array.from({ length: 12 }, (_, i) => bar(Date.UTC(2023, 2 + i, 1), 1, 2, 999));
    const lower = dailyUp(Date.UTC(2023, 2, 1), Date.UTC(2024, 2, 10));
    const result = cvd(months, { lowerTimeframeCandles: lower, anchor: "month" });
    // The last bar is February 2024: 29 days, not March's first days too.
    expect(result[result.length - 1].value).toBe(29);
  });

  it("ends the last month at the month's end when bars are stamped on a trading day", () => {
    // Monthly bars on the first trading day: Jan 2, Feb 3, Mar 3 2025.
    const months = [Date.UTC(2025, 0, 2), Date.UTC(2025, 1, 3), Date.UTC(2025, 2, 3)].map((t) =>
      bar(t, 1, 2, 999),
    );
    const lower = dailyUp(Date.UTC(2025, 0, 2), Date.UTC(2025, 3, 10));
    const result = cvd(months, { lowerTimeframeCandles: lower, anchor: "month" });
    // March from the 3rd: 29 days, none of April's.
    expect(result[2].value).toBe(29);
  });

  it("keeps 4-week bars at 28 days", () => {
    const start = Date.UTC(2024, 0, 1);
    const weeks4 = [0, 1, 2].map((i) => bar(start + i * 28 * DAY, 1, 2, 999));
    const lower = dailyUp(start, start + 100 * DAY);
    const result = cvd(weeks4, { lowerTimeframeCandles: lower });
    expect(result[2].value - result[1].value).toBe(28);
  });

  const perBar = (series: { value: number }[]): number[] =>
    series.map((r, i) => (i === 0 ? r.value : r.value - series[i - 1].value));

  it("counts whole months under monthly bars stamped at local midnight east of UTC", () => {
    // JST months: Feb to May 2024, each bar at 15:00 UTC the day before the 1st.
    const months = [
      Date.UTC(2024, 0, 31, 15),
      Date.UTC(2024, 1, 29, 15),
      Date.UTC(2024, 2, 31, 15),
      Date.UTC(2024, 3, 30, 15),
    ].map((t) => bar(t, 1, 2, 999));
    const lower = dailyUp(Date.UTC(2024, 0, 31, 15), Date.UTC(2024, 5, 30, 15));
    const result = cvd(months, { lowerTimeframeCandles: lower });
    expect(perBar(result)).toEqual([29, 31, 30, 31]);
  });

  it("counts whole months under monthly bars stamped at local midnight west of UTC", () => {
    // US Eastern months (EST): Jan to Mar 2024, each bar at 05:00 UTC on the 1st.
    const months = [Date.UTC(2024, 0, 1, 5), Date.UTC(2024, 1, 1, 5), Date.UTC(2024, 2, 1, 5)].map(
      (t) => bar(t, 1, 2, 999),
    );
    const lower = dailyUp(Date.UTC(2024, 0, 1, 5), Date.UTC(2024, 4, 1, 5));
    const result = cvd(months, { lowerTimeframeCandles: lower });
    expect(perBar(result)).toEqual([31, 29, 31]);
  });

  it("runs 4-week bars up to the next bar when a holiday shifts one by a day", () => {
    const start = Date.UTC(2024, 0, 1);
    const days = [0, 28, 57, 84, 112, 140];
    const weeks4 = days.map((d) => bar(start + d * DAY, 1, 2, 999));
    const lower = dailyUp(start, start + 200 * DAY);
    const result = cvd(weeks4, { lowerTimeframeCandles: lower });
    // Each bar up to the next one; the last one the 28-day median gap long.
    expect(perBar(result)).toEqual([28, 29, 27, 28, 28, 28]);
  });

  it("ends the last of New York midnight monthly bars at New York midnight across DST", () => {
    // Feb 2023 to Jan 2024 at 00:00 New York (05:00 UTC in winter, 04:00 in summer).
    const nyMidnight = (y: number, m: number) => {
      const t = Date.UTC(y, m, 1);
      const d = new Date(t);
      // US DST 2023: Mar 12 to Nov 5.
      const dst = d >= new Date(Date.UTC(2023, 2, 12)) && d < new Date(Date.UTC(2023, 10, 5));
      return t + (dst ? 4 : 5) * HOUR;
    };
    const months = Array.from({ length: 12 }, (_, i) => bar(nyMidnight(2023, 1 + i), 1, 2, 999));
    const lower: NormalizedCandle[] = [];
    for (let t = Date.UTC(2024, 0, 31); t < Date.UTC(2024, 1, 2); t += HOUR)
      lower.push(bar(t, 1, 2, 1));
    const result = cvd(months, { lowerTimeframeCandles: lower });
    // The January bar takes Jan 31 up to 05:00 UTC on Feb 1: 29 hours of this data.
    expect(perBar(result)[11]).toBe(29);
  });

  it("does not take the next month's session under Tokyo first-trading-day bars", () => {
    // Tokyo midnight on each month's first trading day in 2001: the 1st
    // (15:00 UTC the day before) or the 2nd (15:00 UTC on the 1st).
    const days = [
      [1, 1],
      [2, 1],
      [3, 2],
      [4, 1],
      [5, 1],
      [6, 2],
    ];
    const months = days.map(([m, d]) => bar(Date.UTC(2001, m, d) - 9 * HOUR, 1, 2, 999));
    // August's first session, 09:00-15:00 JST on Wed Aug 1 (00:00-06:00 UTC).
    const lower: NormalizedCandle[] = [];
    for (let t = Date.UTC(2001, 7, 1); t < Date.UTC(2001, 7, 1, 6); t += HOUR)
      lower.push(bar(t, 1, 2, 1000));
    const result = cvd(months, { lowerTimeframeCandles: lower });
    // None of it belongs to July: the last bar keeps its own direction.
    expect(perBar(result)[5]).toBe(999);
  });

  it("keeps the spacing for bars a fixed 30 days apart", () => {
    const start = Date.UTC(2024, 0, 1);
    const bars30 = [0, 1, 2, 3].map((i) => bar(start + i * 30 * DAY, 1, 2, 999));
    const lower = dailyUp(start, start + 200 * DAY);
    const result = cvd(bars30, { lowerTimeframeCandles: lower });
    expect(perBar(result)).toEqual([30, 30, 30, 30]);
  });

  it.each([
    ["30-day bars", Date.UTC(2025, 0, 7), 30, 13],
    ["13-week bars", Date.UTC(2025, 0, 6), 91, 8],
    ["4-week bars from a Monday", Date.UTC(2024, 0, 8), 28, 3],
    ["4-week bars from another Monday", Date.UTC(2026, 0, 5), 28, 4],
  ])("keeps every bar whole for %s", (_, start, days, count) => {
    const bars = Array.from({ length: count }, (_, i) => bar(start + i * days * DAY, 1, 2, 999));
    const lower = dailyUp(start, start + (count + 1) * days * DAY);
    const result = cvd(bars, { lowerTimeframeCandles: lower });
    expect(perBar(result)).toEqual(Array(count).fill(days));
  });

  it("does not count the next month under a last bar stamped at JST midnight on the 2nd", () => {
    // JST trading-day months: Jan 4, Feb 2, Mar 2 2021 (15:00 UTC the day before).
    const months = [
      Date.UTC(2021, 0, 3, 15),
      Date.UTC(2021, 1, 1, 15),
      Date.UTC(2021, 2, 1, 15),
    ].map((t) => bar(t, 1, 2, 999));
    const lower = dailyUp(Date.UTC(2021, 0, 3, 15), Date.UTC(2021, 3, 20, 15));
    const result = cvd(months, { lowerTimeframeCandles: lower });
    // March from the 2nd (JST): Mar 1 15:00 UTC to Apr 1 00:00 UTC, 31 daily stamps at 15:00.
    expect(perBar(result)[2]).toBe(31);
  });

  it("ends the last of yearly bars stamped on Jan 2 at the next Jan 2", () => {
    const years = [2018, 2019, 2020, 2021, 2022, 2023].map((y) =>
      bar(Date.UTC(y, 0, 2), 1, 2, 999),
    );
    const lower = dailyUp(Date.UTC(2018, 0, 2), Date.UTC(2024, 5, 1));
    const result = cvd(years, { lowerTimeframeCandles: lower, anchor: "year" });
    expect(result.map((r) => r.value)).toEqual([365, 365, 366, 365, 365, 365]);
  });

  it("covers the whole month under the last of monthly bars stamped on the 5th", () => {
    const months = [0, 1, 2, 3, 4, 5].map((m) => bar(Date.UTC(2024, m, 5), 1, 2, 999));
    const lower = dailyUp(Date.UTC(2024, 0, 5), Date.UTC(2024, 8, 1));
    const result = cvd(months, { lowerTimeframeCandles: lower });
    // Jun 5 to Jul 5.
    expect(perBar(result)[5]).toBe(30);
  });

  it("counts a whole April after a 28-day February and a 31-day March", () => {
    const months = [Date.UTC(2023, 1, 1), Date.UTC(2023, 2, 1), Date.UTC(2023, 3, 1)].map((t) =>
      bar(t, 1, 2, 999),
    );
    const lower = dailyUp(Date.UTC(2023, 1, 1), Date.UTC(2023, 4, 15));
    const result = cvd(months, { lowerTimeframeCandles: lower });
    expect(perBar(result)).toEqual([28, 31, 30]);
  });

  it("counts a whole leap year under yearly bars", () => {
    const years = [2022, 2023, 2024].map((y) => bar(Date.UTC(y, 0, 1), 1, 2, 999));
    const lower = dailyUp(Date.UTC(2022, 0, 1), Date.UTC(2025, 0, 10));
    const result = cvd(years, { lowerTimeframeCandles: lower, anchor: "year" });
    expect(result.map((p) => p.value)).toEqual([365, 365, 366]);
  });
});

describe("cvd — anchor", () => {
  it("never resets by default", () => {
    const candles = Array.from({ length: 5 }, (_, i) => bar(i * DAY, 1, 2, 10));
    expect(cvd(candles).map((p) => p.value)).toEqual([10, 20, 30, 40, 50]);
  });

  it("starts again at each UTC day", () => {
    const start = Date.UTC(2024, 0, 1, 20);
    const candles = Array.from({ length: 6 }, (_, i) => bar(start + i * 2 * HOUR, 1, 2, 10));
    // 20:00, 22:00 | 00:00, 02:00, 04:00, 06:00
    expect(cvd(candles, { anchor: "day" }).map((p) => p.value)).toEqual([10, 20, 10, 20, 30, 40]);
  });

  it("starts again at each week (Monday) and month", () => {
    // Fri 2024-01-26 .. Fri 2024-02-02, daily
    const start = Date.UTC(2024, 0, 26);
    const candles = Array.from({ length: 8 }, (_, i) => bar(start + i * DAY, 1, 2, 1));
    // Fri Sat Sun | Mon Tue Wed Thu Fri
    expect(cvd(candles, { anchor: "week" }).map((p) => p.value)).toEqual([1, 2, 3, 1, 2, 3, 4, 5]);
    // 26..31 Jan | 1, 2 Feb
    expect(cvd(candles, { anchor: "month" }).map((p) => p.value)).toEqual([1, 2, 3, 4, 5, 6, 1, 2]);
  });

  it("starts again at each year", () => {
    const candles = [
      bar(Date.UTC(2023, 11, 29), 1, 2, 5),
      bar(Date.UTC(2023, 11, 30), 1, 2, 5),
      bar(Date.UTC(2024, 0, 2), 2, 1, 3),
    ];
    expect(cvd(candles, { anchor: "year" }).map((p) => p.value)).toEqual([5, 10, -3]);
  });

  it("starts again at each session open; bars outside the session keep adding", () => {
    const session = defineSession("RTH", 14, 30, 21, 0);
    const day1 = Date.UTC(2024, 0, 2);
    const day2 = Date.UTC(2024, 0, 3);
    const candles = [
      bar(day1 + 14.5 * HOUR, 1, 2, 10), // open, day 1
      bar(day1 + 20 * HOUR, 1, 2, 10),
      bar(day1 + 22 * HOUR, 1, 2, 10), // after the close: still day 1's total
      bar(day2 + 13 * HOUR, 1, 2, 10), // pre-market: still day 1's total
      bar(day2 + 14.5 * HOUR, 1, 2, 10), // open, day 2: starts again
    ];
    const values = cvd(candles, { session }).map((p) => p.value);
    expect(values).toEqual([10, 20, 30, 40, 10]);
    expect(cvd(candles, { anchor: "session", session }).map((p) => p.value)).toEqual(values);
  });

  it("applies the anchor to bars built from lower-timeframe candles", () => {
    const d1 = Date.UTC(2024, 0, 1, 12);
    const d2 = Date.UTC(2024, 0, 2, 12);
    const bars = [bar(d1, 1, 2, 100), bar(d2, 1, 2, 100)];
    const intrabars = [bar(d1, 2, 1, 7), bar(d1 + HOUR, 1, 2, 3), bar(d2, 2, 1, 5)];
    expect(
      cvd(bars, { lowerTimeframeCandles: intrabars, anchor: "day" }).map((p) => p.value),
    ).toEqual([-4, -5]);
  });

  it("rejects an unknown anchor", () => {
    expect(() => cvd([bar(0, 1, 2, 1)], { anchor: "hour" as never })).toThrow(
      /CVD anchor must be one of/,
    );
  });

  it('rejects anchor "session" without a session', () => {
    expect(() => cvd([bar(0, 1, 2, 1)], { anchor: "session" })).toThrow(/needs a `session`/);
  });

  it("rejects a session combined with another anchor", () => {
    const session = defineSession("RTH", 14, 30, 21, 0);
    expect(() => cvd([bar(0, 1, 2, 1)], { anchor: "day", session })).toThrow(
      /cannot be combined with `session`/,
    );
  });
});

describe("cvdWithSignal", () => {
  it("should return empty for empty input", () => {
    expect(cvdWithSignal([])).toEqual([]);
  });

  it("should compute signal as EMA of CVD", () => {
    // 15 candles, all bullish (close > open), so CVD grows linearly
    const candles = Array.from({ length: 15 }, (_, i) =>
      makeCandle((i + 1) * 1000, 90, 110, 90, 110, 1000),
    );
    // Each delta = +1000, CVD = 1000, 2000, ... 15000

    const result = cvdWithSignal(candles, { signalPeriod: 5 });
    expect(result).toHaveLength(15);

    // Signal should be null for first 4 bars (period-1 = 4)
    for (let i = 0; i < 4; i++) {
      expect(result[i].value.signal).toBeNull();
    }

    // Signal at index 4 = SMA of first 5 CVD values = (1000+2000+3000+4000+5000)/5 = 3000
    expect(result[4].value.signal).toBe(3000);

    // After that, signal should be non-null
    for (let i = 5; i < 15; i++) {
      expect(result[i].value.signal).not.toBeNull();
    }
  });

  it("should apply smoothing when smoothing > 1", () => {
    const candles = Array.from({ length: 20 }, (_, i) =>
      makeCandle((i + 1) * 1000, 90, 110, 90, 110, 1000),
    );

    const noSmoothing = cvdWithSignal(candles, { smoothing: 1 });
    const withSmoothing = cvdWithSignal(candles, { smoothing: 5 });

    // With smoothing, CVD values should differ from raw CVD (after the seed period)
    // The smoothed CVD lags the raw CVD
    expect(withSmoothing[10].value.cvd).not.toBe(noSmoothing[10].value.cvd);
  });

  it("should have cvd values matching raw cvd when smoothing=1", () => {
    const candles = [
      makeCandle(1000, 90, 110, 90, 110, 1000),
      makeCandle(2000, 110, 110, 90, 90, 1000),
      makeCandle(3000, 90, 110, 90, 110, 500),
    ];

    const rawCvd = cvd(candles);
    const withSignal = cvdWithSignal(candles, { smoothing: 1, signalPeriod: 2 });

    for (let i = 0; i < rawCvd.length; i++) {
      expect(withSignal[i].value.cvd).toBe(rawCvd[i].value);
    }
  });

  it("passes the CVD options through", () => {
    const start = Date.UTC(2024, 0, 1, 20);
    const candles = Array.from({ length: 4 }, (_, i) => bar(start + i * 2 * HOUR, 1, 2, 10));
    const result = cvdWithSignal(candles, { anchor: "day", signalPeriod: 2 });
    expect(result.map((p) => p.value.cvd)).toEqual(
      cvd(candles, { anchor: "day" }).map((p) => p.value),
    );
  });
});

describe("cvd presets", () => {
  // The chart merges a preset's defaultParams with the caller's params, so a
  // preset given only `session` must anchor to it, as `cvd()` does.
  const session = defineSession("RTH", 14, 30, 21, 0);
  const day1 = Date.UTC(2024, 0, 2);
  const day2 = Date.UTC(2024, 0, 3);
  const candles = [
    bar(day1 + 14.5 * HOUR, 1, 2, 10),
    bar(day1 + 18 * HOUR, 1, 2, 10),
    bar(day2 + 14.5 * HOUR, 2, 1, 4),
    bar(day2 + 18 * HOUR, 1, 2, 10),
  ];

  it("cvd: a session given alone anchors to it", async () => {
    const { indicatorPresets } = await import("../../streaming/indicator-presets");
    const preset = indicatorPresets.cvd;
    const params = { ...preset.defaultParams, session };
    const expected = cvd(candles, { session }).map((p) => p.value);
    expect(expected).toEqual([10, 20, -4, 6]);
    expect(preset.compute?.(candles, params).map((p) => p.value)).toEqual(expected);

    const ind = preset.createFactory?.(params)();
    expect(candles.map((c) => ind?.next(c).value)).toEqual(expected);
  });

  it("cvdWithSignal: a session given alone anchors to it", async () => {
    const { indicatorPresets } = await import("../../streaming/indicator-presets");
    const preset = indicatorPresets.cvdWithSignal;
    const params = { ...preset.defaultParams, session };
    const result = preset.compute?.(candles, params) as { value: { cvd: number } }[];
    expect(result.map((p) => p.value.cvd)).toEqual([10, 20, -4, 6]);
  });

  it("defaults to no reset", async () => {
    const { indicatorPresets } = await import("../../streaming/indicator-presets");
    const preset = indicatorPresets.cvd;
    expect(preset.compute?.(candles, preset.defaultParams).map((p) => p.value)).toEqual(
      cvd(candles).map((p) => p.value),
    );
  });
});
