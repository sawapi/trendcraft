/**
 * The Pivot Points presets compute the levels per period, picked from the
 * bar spacing, so a chart shows flat daily, weekly or monthly levels rather
 * than levels recomputed every bar. The functions keep per-bar levels as
 * their default.
 */

import { describe, expect, it } from "vitest";
import { indicatorPresets, pivotPoints } from "../../index";
import type { NormalizedCandle } from "../../types";
import { createLiveCandle } from "../live-candle";
import { livePresets } from "../live-presets";

const DAY = 86_400_000;
const candles: NormalizedCandle[] = Array.from({ length: 120 }, (_, i) => {
  const close = 100 + 8 * Math.sin(i / 6) + i * 0.1;
  return {
    time: Date.UTC(2024, 0, 1) + i * DAY,
    open: close - 0.4,
    high: close + 1.2,
    low: close - 1.1,
    close,
    volume: 1000 + i,
  };
});

describe("Pivot Points preset defaults", () => {
  it("defaults to the period picked from the bar spacing", () => {
    expect(livePresets.pivotPoints.defaultParams).toEqual({ method: "standard", period: "auto" });
    const compute = indicatorPresets.pivotPoints.compute;
    if (!compute) throw new Error("pivotPoints preset has no compute");
    // Daily bars: monthly levels.
    expect(compute(candles, {})).toEqual(pivotPoints(candles, { period: "month" }));
  });

  it("streams the same levels as it computes", () => {
    const factory = livePresets.pivotPoints.createFactory?.(livePresets.pivotPoints.defaultParams);
    if (!factory) throw new Error("pivotPoints preset has no factory");
    const live = factory();
    const streamed = candles.map((c) => live.next(c).value);
    const computed = indicatorPresets.pivotPoints.compute?.(candles, {}).map((s) => s.value);
    expect(streamed).toEqual(computed);
  });

  it("names an instance by its method, and its period unless auto", () => {
    const name = livePresets.pivotPoints.snapshotName as (p: Record<string, unknown>) => string;
    expect(name({ method: "standard", period: "auto" })).toBe("pivot_standard");
    expect(name({ method: "camarilla", period: "day" })).toBe("pivot_camarilla_day");
  });
});

describe("Pivot Points auto period in a live candle", () => {
  // 15-minute bars of a 14:30–21:00 UTC weekday session, from the last bar
  // of a session: the first gap spans the night, the typical gap is 15
  // minutes, so the batch picks daily levels.
  const bars: NormalizedCandle[] = [];
  for (let d = 0; d < 15; d++) {
    const day = Date.UTC(2024, 0, 1) + d * DAY;
    const dow = new Date(day).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (let m = 14 * 60 + 30; m < 21 * 60; m += 15) {
      const i = bars.length;
      const close = 100 + 3 * Math.sin(i / 7);
      bars.push({
        time: day + m * 60_000,
        open: close - 0.3,
        high: close + 0.8,
        low: close - 0.9,
        close,
        volume: 1,
      });
    }
  }
  const fromLastBar = bars.slice(25);

  it("picks the period the batch picks for the same history", () => {
    const history = fromLastBar.slice(0, 200);
    const streamed = fromLastBar.slice(200);
    const batch = pivotPoints(fromLastBar, { period: "auto" });
    expect((batch as { __meta?: { label?: string } }).__meta?.label).toBe("Pivot(daily)");

    const preset = livePresets.pivotPoints;
    const live = createLiveCandle({ history });
    live.addIndicator("pivot", preset.createFactory(preset.defaultParams));
    const values = streamed.map((c) => {
      live.addCandle(c);
      return live.getIndicator("pivot");
    });
    expect(values).toEqual(batch.slice(200).map((r) => r.value));
  });
});
