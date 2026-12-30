/**
 * Intraday bars: time-axis labels and grid lines sit on days and round clock
 * times (12, 6, 3, 1 hours; 30, 15, 5, 1 minutes), not on every Nth bar.
 */

import { describe, expect, it, vi } from "vitest";
import { wallClock } from "../core/time-zone";
import type { CandleData } from "../core/types";
import { DARK_THEME } from "../core/types";
import { renderTimeAxis, timeAxisMarks } from "../renderer/axis-renderer";
import { makeCandle, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

vi.mock("../core/time-zone", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../core/time-zone")>();
  return { ...actual, wallClock: vi.fn(actual.wallClock) };
});

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** `n` bars with no break, `step` apart. */
const steady = (step: number, n: number, from = Date.UTC(2026, 2, 2)): CandleData[] =>
  Array.from({ length: n }, (_, i) => makeCandle(from + i * step, 100));

/** 09:30-16:00 New York sessions on weekdays from 2026-04-01 (UTC-4 throughout). */
const sessions = (step: number, days: number): CandleData[] => {
  const out: CandleData[] = [];
  for (let d = 0; d < days; d++) {
    const day = Date.UTC(2026, 3, 1) + d * DAY;
    if (new Date(day).getUTCDay() % 6 === 0) continue;
    for (let t = day + 13.5 * HOUR; t < day + 20 * HOUR; t += step) out.push(makeCandle(t, 100));
  }
  return out;
};

/** A 1000 px view of the last `bars` bars. */
function view(candles: CandleData[], bars: number, timeZone?: string) {
  const ts = makeTimeScale(candles.length, 1000);
  ts.timeZone = timeZone;
  ts.setVisibleRange(candles.length - bars, candles.length);
  return ts;
}

function labels(candles: CandleData[], bars: number, timeZone?: string): string[] {
  const ctx = mockCtx();
  const ts = view(candles, bars, timeZone);
  renderTimeAxis(ctx, candles, ts, 0, 400, 1000, 24, DARK_THEME, 11);
  return (ctx.fillText as unknown as { mock: { calls: [string][] } }).mock.calls.map(([t]) => t);
}

describe("intraday time axis labels", () => {
  // Every 29th bar was labelled: "Mar 19 02:00", "Mar 20 05:00", ...
  it("puts hourly labels on day starts over two weeks", () => {
    const candles = steady(HOUR, 720, Date.UTC(2026, 2, 2, 5));
    expect(labels(candles, 336)).toEqual([
      "Mar 19",
      "Mar 21",
      "Mar 23",
      "Mar 25",
      "Mar 27",
      "Mar 29",
      "Apr",
    ]);
  });

  it("adds rounder times first as the view narrows, and the date once a day", () => {
    const hourly = steady(HOUR, 720);
    expect(labels(hourly, 72).slice(0, 6)).toEqual([
      "Mar 29",
      "06:00",
      "12:00",
      "18:00",
      "Mar 30",
      "06:00",
    ]);
    expect(labels(hourly, 24).slice(0, 4)).toEqual(["Mar 31", "03:00", "06:00", "09:00"]);
    const fives = steady(5 * MIN, 288 * 3);
    expect(labels(fives, 72).slice(0, 4)).toEqual(["Mar 4 18:00", "18:30", "19:00", "19:30"]);
    expect(labels(fives, 144).slice(0, 4)).toEqual(["Mar 4 12:00", "13:00", "14:00", "15:00"]);
    expect(labels(steady(MIN, 1440), 60).slice(0, 4)).toEqual([
      "Mar 2 23:00",
      "23:05",
      "23:10",
      "23:15",
    ]);
  });

  it("labels a session's first bar with its date alone, then round times", () => {
    const candles = sessions(5 * MIN, 30);
    expect(labels(candles, 156, "America/New_York")).toEqual([
      "Apr 29",
      "12:00",
      "14:00",
      "Apr 30",
      "12:00",
      "15:00",
    ]);
    expect(labels(sessions(HOUR, 30), 35, "America/New_York").slice(0, 4)).toEqual([
      "Apr 24",
      "12:30",
      "Apr 27",
      "12:30",
    ]);
  });

  it("gives the date again where a session opens on a date already shown", () => {
    // In Tokyo a New York session runs from 22:30 past midnight.
    expect(labels(sessions(5 * MIN, 30), 156, "Asia/Tokyo")).toEqual([
      "Apr 29 22:30",
      "Apr 30",
      "03:00",
      "Apr 30 22:30",
      "May",
      "03:00",
    ]);
  });

  // The label clamped at the left edge can push out a day's own label. The
  // day's next label then read "Jan 12" on the 12:30 bar.
  it("gives date and time where the day's own label had no room", () => {
    const candles = [
      ...steady(45 * MIN, 5, Date.UTC(2026, 0, 9, 3)),
      ...steady(45 * MIN, 9, Date.UTC(2026, 0, 12)),
    ];
    const ctx = mockCtx();
    ctx.measureText = () => ({ width: 78 }) as TextMetrics;
    const ts = makeTimeScale(candles.length, 290);
    ts.timeZone = "Asia/Tokyo";
    ts.setVisibleRange(0, candles.length);
    renderTimeAxis(ctx, candles, ts, 0, 400, 290, 24, DARK_THEME, 11);
    const { calls } = (ctx.fillText as unknown as { mock: { calls: [string][] } }).mock;
    expect(calls.map(([t]) => t)).toEqual(["Jan 9 12:00", "Jan 12 12:00"]);
  });

  it("reads the clock in the chart's time zone", () => {
    const candles = steady(30 * MIN, 480);
    for (const tz of ["Asia/Kolkata", "America/New_York", undefined]) {
      const marks = timeAxisMarks(candles, view(candles, 100, tz));
      expect(marks.length).toBeGreaterThan(5);
      for (const i of marks) {
        const wall = wallClock(candles[i].time, tz);
        expect(wall.getUTCHours() % 6).toBe(0);
        expect(wall.getUTCMinutes()).toBe(0);
      }
    }
  });
});

describe("intraday marks", () => {
  /** The longest stretch of the data with no mark, in px, at `spacing` px per bar. */
  const longestGap = (candles: CandleData[], spacing: number, tz?: string) => {
    const ts = makeTimeScale(candles.length, candles.length * spacing);
    ts.timeZone = tz;
    ts.setVisibleRange(0, candles.length);
    const marks = [0, ...timeAxisMarks(candles, ts), candles.length];
    return Math.max(...marks.slice(1).map((m, k) => m - marks[k])) * ts.barSpacing;
  };

  it("spaces steady bars evenly down to 5 minutes, and leaves no long gap below", () => {
    for (const step of [1_000, 5_000, 30_000, MIN, 5 * MIN, 15 * MIN, HOUR, 4 * HOUR]) {
      const candles = steady(step, 2000);
      for (const bars of [20, 30, 45, 60, 90, 140, 200, 300, 450]) {
        const marks = timeAxisMarks(candles, view(candles, bars));
        const gaps = marks.slice(1).map((m, k) => m - marks[k]);
        // Days are thinned from each month's start, so they may be uneven.
        if (step >= 5 * MIN && Math.max(...gaps) * step < DAY) {
          expect([step, bars, new Set(gaps).size]).toEqual([step, bars, 1]);
        }
        expect(Math.max(...gaps) * (1000 / bars)).toBeLessThan(260);
      }
    }
  });

  // A futures week opens on Sunday evening. Read in UTC, Sunday has four
  // 15-minute bars: its mark left no room for Monday's, and Monday, held back
  // by the day left out, had no mark at all (960 px).
  it.each<[string, number, string | undefined]>([
    ["15-minute", 15 * MIN, undefined],
    ["5-minute", 5 * MIN, undefined],
    ["1-hour", HOUR, "America/New_York"],
  ])("marks the day after a day of a few %s bars", (_name, step, tz) => {
    const futures: CandleData[] = [];
    for (let t = Date.UTC(2026, 0, 4, 23); futures.length < 2500; t += step) {
      const ny = new Date(t - 5 * HOUR);
      const day = ny.getUTCDay();
      const h = ny.getUTCHours();
      const open = day === 0 ? h >= 18 : day === 5 ? h < 17 : day !== 6 && h !== 17;
      if (open) futures.push(makeCandle(t, 100));
    }
    for (const spacing of [6, 8, 10, 14]) {
      expect(longestGap(futures, spacing, tz)).toBeLessThan(330);
    }
  });

  // 01:55 fitted after 01:45 until the 02:00 bar came and took its place.
  it("keeps every mark when bars are appended to steady data", () => {
    const candles = steady(MIN, 1000);
    const ts = view(candles, 120);
    let before = timeAxisMarks(candles, ts);
    for (let k = 0; k < 200; k++) {
      candles.push(makeCandle(candles[candles.length - 1].time + MIN, 100));
      ts.setTotalCount(candles.length);
      ts.setVisibleRange(candles.length - 120, candles.length);
      const now = timeAxisMarks(candles, ts);
      expect(now).toEqual(expect.arrayContaining(before.filter((i) => i >= candles.length - 120)));
      // Ranking only the new bar gives what ranking all of them does.
      expect(now).toEqual(timeAxisMarks([...candles], ts));
      before = now;
    }
  });

  it("ranks only the appended bars, and all of them after a trim or a new zone", () => {
    const candles = steady(MIN, 5000);
    const ts = view(candles, 120);
    timeAxisMarks(candles, ts);
    const calls = (change: () => void) => {
      change();
      ts.setTotalCount(candles.length);
      vi.mocked(wallClock).mockClear();
      const marks = timeAxisMarks(candles, ts);
      const n = vi.mocked(wallClock).mock.calls.length;
      expect(marks).toEqual(timeAxisMarks([...candles], ts));
      return n;
    };
    const append = () => candles.push(makeCandle(candles[candles.length - 1].time + MIN, 100));
    expect(calls(append)).toBeLessThan(1000);
    expect(
      calls(() => {
        append();
        candles.shift();
      }),
    ).toBeGreaterThanOrEqual(5000);
    expect(
      calls(() => {
        ts.timeZone = "Asia/Kolkata";
      }),
    ).toBeGreaterThanOrEqual(5000);
  });
});
