/**
 * Times of the slots after the last bar follow the typical gap of the
 * recent bars, so holiday weeks and weekends do not change the bar type.
 */

import { resample } from "trendcraft";
import { describe, expect, it } from "vitest";
import type { CandleData } from "../core/types";
import { futureBarTimes } from "../renderer/time-axis-marks";
import { makeCandle } from "./helpers/mock-ctx";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** US market holidays of 2024 that fall on a weekday */
const HOLIDAYS_2024 = new Set([
  "2024-01-01",
  "2024-01-15",
  "2024-02-19",
  "2024-03-29",
  "2024-05-27",
  "2024-06-19",
  "2024-07-04",
  "2024-09-02",
  "2024-11-28",
  "2024-12-25",
]);

/** Trading days of 2024 (weekdays that are not holidays) */
function tradingDays2024(): CandleData[] {
  const out: CandleData[] = [];
  for (let t = Date.UTC(2024, 0, 1); t <= Date.UTC(2024, 11, 31); t += DAY) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6 && !HOLIDAYS_2024.has(iso(t))) out.push(makeCandle(t, 100));
  }
  return out;
}

describe("futureBarTimes by bar type", () => {
  it("steps weekly bars from resample 7 days, holiday weeks included", () => {
    const weekly = resample(tradingDays2024(), "weekly") as CandleData[];
    // Weeks are dated by their first trading day: Tuesday after a Monday holiday
    expect(iso(weekly[weekly.length - 1].time)).toBe("2024-12-30");
    const times = futureBarTimes(weekly, 26, "UTC");
    expect(times.slice(0, 3).map(iso)).toEqual(["2025-01-06", "2025-01-13", "2025-01-20"]);
    expect(iso(times[25])).toBe("2025-06-30");
  });

  it("steps weekly bars dated by the last trading day to the usual Friday", () => {
    // Friday of each week, Thursday in the week of Good Friday
    const days = tradingDays2024();
    const weekly: CandleData[] = [];
    for (let i = 0; i < days.length; i++) {
      const next = days[i + 1];
      const week = (t: number) => Math.floor((t / DAY + 3) / 7);
      if (!next || week(next.time) !== week(days[i].time)) weekly.push(days[i]);
    }
    expect(weekly.map((c) => iso(c.time))).toContain("2024-03-28");
    const times = futureBarTimes(weekly, 3, "UTC");
    expect(iso(weekly[weekly.length - 1].time)).toBe("2024-12-31");
    // The last week is cut short on Tuesday; the weeks after end on Friday
    expect(times.map(iso)).toEqual(["2025-01-10", "2025-01-17", "2025-01-24"]);
  });

  it("steps 4-week bars 28 days", () => {
    const bars = Array.from({ length: 20 }, (_, i) =>
      makeCandle(Date.UTC(2024, 0, 1) + i * 28 * DAY, 100),
    );
    const last = bars[19].time;
    expect(futureBarTimes(bars, 2, "UTC")).toEqual([last + 28 * DAY, last + 56 * DAY]);
  });

  it("steps monthly bars from resample by calendar month", () => {
    const monthly = resample(tradingDays2024(), "monthly") as CandleData[];
    expect(iso(monthly[monthly.length - 1].time)).toBe("2024-12-02");
    expect(futureBarTimes(monthly, 3, "UTC").map(iso)).toEqual([
      "2025-01-02",
      "2025-02-02",
      "2025-03-02",
    ]);
  });

  it("gives one session of 1-minute bars no times", () => {
    const session = Array.from({ length: 390 }, (_, i) =>
      makeCandle(Date.UTC(2024, 0, 8, 14, 30) + i * 60_000, 100),
    );
    expect(futureBarTimes(session, 3, "UTC")).toEqual([]);
  });

  it("lands weekly bars on Monday after a week that starts on Tuesday", () => {
    const days = tradingDays2024().filter((c) => c.time < Date.UTC(2024, 8, 7));
    const weekly = resample(days, "weekly") as CandleData[];
    // The week of Labor Day starts on Tuesday
    expect(iso(weekly[weekly.length - 1].time)).toBe("2024-09-03");
    expect(futureBarTimes(weekly, 2, "UTC").map(iso)).toEqual(["2024-09-09", "2024-09-16"]);
  });

  it("steps weekly bars after the week still in progress", () => {
    // Weeks dated by their last day, every Friday; the last bar is Monday's
    const fridays = Array.from({ length: 60 }, (_, i) =>
      makeCandle(Date.UTC(2024, 0, 5) + i * 7 * DAY, 100),
    );
    const lastFriday = fridays[59].time;
    expect(iso(lastFriday)).toBe("2025-02-21");
    const weekly = [...fridays, makeCandle(lastFriday + 3 * DAY, 100)];
    expect(futureBarTimes(weekly, 2, "UTC").map(iso)).toEqual(["2025-03-07", "2025-03-14"]);
    // 2-week bars: the last bar is Monday of the period's first week
    const biweekly = Array.from({ length: 40 }, (_, i) =>
      makeCandle(Date.UTC(2024, 0, 5) + i * 14 * DAY, 100),
    );
    expect(iso(biweekly[39].time)).toBe("2025-07-04");
    biweekly.push(makeCandle(biweekly[39].time + 3 * DAY, 100));
    expect(futureBarTimes(biweekly, 2, "UTC").map(iso)).toEqual(["2025-08-01", "2025-08-15"]);
  });

  it("steps weekly bars after a week that opened on Friday", () => {
    // Weeks dated by their first day, every Monday; the last week opens on Friday
    const mondays = Array.from({ length: 60 }, (_, i) =>
      makeCandle(Date.UTC(2024, 0, 1) + i * 7 * DAY, 100),
    );
    const weekly = [...mondays, makeCandle(mondays[59].time + 11 * DAY, 100)];
    expect(iso(weekly[60].time)).toBe("2025-02-28");
    expect(futureBarTimes(weekly, 2, "UTC").map(iso)).toEqual(["2025-03-03", "2025-03-10"]);
  });

  it("does not put daily slots on a weekday with a one-off session", () => {
    const days = tradingDays2024();
    // A single Saturday session
    days.push(makeCandle(Date.UTC(2024, 10, 2), 100));
    days.sort((a, b) => a.time - b.time);
    const times = futureBarTimes(days, 6, "UTC");
    expect(times.map((t) => new Date(t).getUTCDay())).not.toContain(6);
    expect(times.map(iso)).toEqual([
      "2025-01-01",
      "2025-01-02",
      "2025-01-03",
      "2025-01-06",
      "2025-01-07",
      "2025-01-08",
    ]);
  });

  it("steps hourly bars of a market open around the clock over a week", () => {
    const bars = Array.from({ length: 200 }, (_, i) =>
      makeCandle(Date.UTC(2024, 0, 1) + i * HOUR, 100),
    );
    const last = bars[199].time;
    expect(futureBarTimes(bars, 2, "UTC")).toEqual([last + HOUR, last + 2 * HOUR]);
    // One bar missing in the last week: the market may close
    expect(
      futureBarTimes(
        bars.filter((_, i) => i !== 150),
        2,
        "UTC",
      ),
    ).toEqual([]);
  });

  it("gives intraday bars of less than a week no times", () => {
    // Forex: 3 days of 1-hour bars ending Friday 20:00 UTC, before the weekend close
    const fx = Array.from({ length: 72 }, (_, i) =>
      makeCandle(Date.UTC(2024, 5, 7, 20) - (71 - i) * HOUR, 100),
    );
    expect(futureBarTimes(fx, 3, "UTC")).toEqual([]);
    const fx5 = Array.from({ length: 500 }, (_, i) =>
      makeCandle(Date.UTC(2024, 5, 7, 21, 55) - (499 - i) * 300_000, 100),
    );
    expect(futureBarTimes(fx5, 3, "UTC")).toEqual([]);
    // Futures: Sunday 22:00 to Wednesday UTC with a daily 1-hour break
    const fut: CandleData[] = [];
    for (let t = Date.UTC(2024, 5, 2, 22); t < Date.UTC(2024, 5, 5, 19); t += HOUR) {
      if (new Date(t).getUTCHours() !== 21) fut.push(makeCandle(t, 100));
    }
    expect(futureBarTimes(fut, 3, "UTC")).toEqual([]);
  });
});
