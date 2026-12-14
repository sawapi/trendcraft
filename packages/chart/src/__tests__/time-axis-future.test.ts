// @vitest-environment happy-dom
/**
 * The time axis under the bar slots after the last candle (the Ichimoku
 * cloud ahead): those slots get times, marks and labels like the bars.
 */

import { ichimoku } from "trendcraft";
import { describe, expect, it } from "vitest";
import type { TimeScale } from "../core/scale";
import { type CandleData, DARK_THEME } from "../core/types";
import { createChart } from "../index";
import { renderGrid, renderTimeAxis } from "../renderer/axis-renderer";
import { futureBarTimes, timeAxisMarks } from "../renderer/time-axis-marks";
import { makeCandle, makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

const DAY = 86_400_000;

/** `count` daily bars from `start`, on the weekdays `days` (0 = Sunday) */
function dailyBars(start: number, count: number, days = [1, 2, 3, 4, 5]): CandleData[] {
  const out: CandleData[] = [];
  for (let t = start; out.length < count; t += DAY) {
    if (days.includes(new Date(t).getUTCDay())) out.push(makeCandle(t, 100));
  }
  return out;
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

describe("futureBarTimes", () => {
  it("steps daily bars to the next weekdays the data trades on", () => {
    // 2024-01-01 is a Monday; 60 weekdays end on Friday 2024-03-22
    const candles = dailyBars(Date.UTC(2024, 0, 1), 60);
    expect(iso(candles[59].time)).toBe("2024-03-22");
    const times = futureBarTimes(candles, 6, "UTC");
    expect(times.map(iso)).toEqual([
      "2024-03-25",
      "2024-03-26",
      "2024-03-27",
      "2024-03-28",
      "2024-03-29",
      "2024-04-01",
    ]);
  });

  it("keeps weekends for data that trades every day", () => {
    const candles = dailyBars(Date.UTC(2024, 0, 1), 60, [0, 1, 2, 3, 4, 5, 6]);
    const times = futureBarTimes(candles, 3, "UTC");
    expect(times.map(iso)).toEqual(["2024-03-01", "2024-03-02", "2024-03-03"]);
  });

  it("steps monthly bars by calendar month, ending short months on their last day", () => {
    const monthly = [Date.UTC(2023, 9, 31), Date.UTC(2023, 10, 30), Date.UTC(2023, 11, 31)].map(
      (t) => makeCandle(t, 100),
    );
    expect(futureBarTimes(monthly, 3, "UTC").map(iso)).toEqual([
      "2024-01-31",
      "2024-02-29",
      "2024-03-31",
    ]);
  });

  it("reads the weekday in the chart's time zone", () => {
    // Bars at 15:00 UTC on weekdays are midnight the next day in Tokyo:
    // Tuesday to Saturday there
    const candles = dailyBars(Date.UTC(2024, 0, 1, 15), 60);
    const times = futureBarTimes(candles, 2, "Asia/Tokyo");
    const tokyoDay = (t: number) => new Date(t + 9 * 3_600_000).getUTCDay();
    expect(times.map(tokyoDay)).toEqual([2, 3]);
  });

  it("gives intraday bars with closed hours no times", () => {
    const candles: CandleData[] = [];
    for (let d = 0; d < 5; d++) {
      for (let h = 0; h < 7; h++) candles.push(makeCandle(Date.UTC(2024, 0, 1 + d, 14 + h), 100));
    }
    expect(futureBarTimes(candles, 5, "UTC")).toEqual([]);
  });

  it("steps intraday bars of a market open around the clock over a week", () => {
    const candles = Array.from({ length: 200 }, (_, i) =>
      makeCandle(Date.UTC(2024, 0, 1) + i * 3_600_000, 100),
    );
    const last = candles[199].time;
    expect(futureBarTimes(candles, 3, "UTC")).toEqual([
      last + 3_600_000,
      last + 7_200_000,
      last + 10_800_000,
    ]);
  });

  it("steps 12-hour and 16-hour bars by their interval", () => {
    for (const hours of [12, 16]) {
      const step = hours * 3_600_000;
      const candles = Array.from({ length: 100 }, (_, i) =>
        makeCandle(Date.UTC(2024, 0, 1) + i * step, 100),
      );
      const last = candles[99].time;
      expect(futureBarTimes(candles, 3, "UTC")).toEqual([
        last + step,
        last + 2 * step,
        last + 3 * step,
      ]);
    }
  });

  it("gives 1-minute bars of a market that closes no times", () => {
    // Five US sessions, 09:30-16:00 New York (14:30-21:00 UTC), ending at the close
    const candles: CandleData[] = [];
    for (let d = 0; d < 5; d++) {
      for (let m = 0; m < 390; m++) {
        candles.push(makeCandle(Date.UTC(2024, 0, 8 + d, 14, 30) + m * 60_000, 100));
      }
    }
    expect(futureBarTimes(candles, 3, "America/New_York")).toEqual([]);
  });

  it("returns the same array while nothing changes", () => {
    const candles = dailyBars(Date.UTC(2024, 0, 1), 60);
    expect(futureBarTimes(candles, 26, "UTC")).toBe(futureBarTimes(candles, 26, "UTC"));
    expect(futureBarTimes(candles, 0, "UTC")).toEqual([]);
  });
});

describe("the time axis after the last bar", () => {
  // Weekdays from 2024-01-01 to Friday 2024-05-31
  const candles = dailyBars(Date.UTC(2024, 0, 1), 110);
  const n = candles.length;

  function viewWithRoom(slots: number): TimeScale {
    const ts = makeTimeScale(n, 1600);
    ts.timeZone = "UTC";
    ts.setRightOffset(slots);
    ts.scrollToEnd();
    return ts;
  }

  it("labels the slots ahead with their projected times", () => {
    expect(iso(candles[n - 1].time)).toBe("2024-05-31");
    const ts = viewWithRoom(26);
    const future = futureBarTimes(candles, 26, "UTC");
    // The first slot ahead is Monday June 3, the start of a month
    expect(iso(future[0])).toBe("2024-06-03");
    const marks = timeAxisMarks(candles, ts, future);
    expect(marks).toContain(n);
    expect(Math.max(...marks)).toBeLessThan(n + 26);

    const ctx = mockCtx();
    renderTimeAxis(
      ctx,
      candles,
      ts,
      0,
      400,
      1600,
      30,
      DARK_THEME,
      11,
      undefined,
      undefined,
      future,
    );
    const calls = (ctx.fillText as unknown as { mock: { calls: [string, number, number][] } }).mock
      .calls;
    const lastBarX = ts.indexToX(n - 1);
    const ahead = calls.filter(([, x]) => x > lastBarX);
    expect(ahead.map(([label]) => label)).toContain("Jun");
  });

  it("draws grid lines under the marks ahead", () => {
    const ts = viewWithRoom(26);
    const future = futureBarTimes(candles, 26, "UTC");
    const ctx = mockCtx();
    renderGrid(ctx, makePriceScale(), 0, 0, 1600, 400, DARK_THEME, ts, candles, 6, future);
    const xs = (ctx.moveTo as unknown as { mock: { calls: [number, number][] } }).mock.calls.map(
      ([x]) => x,
    );
    expect(xs.some((x) => x > ts.indexToX(n - 1))).toBe(true);
  });

  it("stops at the last bar without times ahead", () => {
    const ts = viewWithRoom(26);
    const marks = timeAxisMarks(candles, ts);
    expect(Math.max(...marks)).toBeLessThan(n);
  });
});

describe("a chart with Ichimoku", () => {
  it("labels the time axis under the cloud ahead", () => {
    const candles = dailyBars(Date.UTC(2024, 0, 1), 110);
    const el = document.createElement("div");
    document.body.appendChild(el);
    const labels: [string, number][] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_t, prop) => {
          if (prop === "canvas") return null;
          if (prop === "measureText") return () => ({ width: 20 }) as TextMetrics;
          if (prop === "fillText") return (s: string, x: number) => labels.push([s, x]);
          return () => {};
        },
        set: () => true,
      },
    ) as unknown as CanvasRenderingContext2D;
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
    const original = proto.getContext;
    proto.getContext = () => ctx;
    try {
      const chart = createChart(el, {
        width: 1600,
        height: 400,
        animationDuration: 0,
        timeZone: "UTC",
      });
      chart.setCandles(candles);
      chart.addIndicator(ichimoku(candles));
      labels.length = 0;
      (chart as unknown as { _render: () => void })._render();
      expect(labels.map(([s]) => s)).toContain("Jun");
      chart.destroy();
    } finally {
      proto.getContext = original;
    }
  });
});
