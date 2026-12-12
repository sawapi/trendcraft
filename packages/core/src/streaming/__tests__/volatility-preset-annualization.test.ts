/**
 * The volatility presets annualize with a count of bars per year. Its default,
 * 252, suits daily bars; hourly bars need a count for hourly bars, or the
 * values come out a fraction of the true annual volatility. EWMA Volatility had
 * no field for it, and the field on Historical and Garman-Klass Volatility
 * stopped at 365, below any intraday count. All three now take the count, up
 * to one-minute bars around the clock.
 *
 * EWMA Volatility also drew a value from the first return, seeded from the
 * returns that followed it. It now starts where its live preset does, once
 * the seed returns are in, and reads the same price source and treats a bad
 * price the same way.
 *
 * With a count that can change, two copies of EWMA or Garman-Klass
 * Volatility that differ only in it got the same snapshot name and the same
 * legend, and a saved EWMA snapshot refused to resume with another count.
 */

import { describe, expect, it } from "vitest";
import { garmanKlass, historicalVolatility, indicatorPresets } from "../../index";
import { ewmaVolatility } from "../../indicators/volatility/garch";
import type { NormalizedCandle } from "../../types";
import { livePresets } from "../live-presets";

const HOUR = 3_600_000;
// Hourly bars around the clock: 24 a day.
const candles: NormalizedCandle[] = Array.from({ length: 300 }, (_, i) => {
  const close = 100 + 2 * Math.sin(i / 9) + 0.6 * Math.sin(i * 1.7) + i * 0.01;
  return {
    time: Date.UTC(2024, 0, 1) + i * HOUR,
    open: close - 0.15 * Math.cos(i),
    high: close + 0.3 + (i % 4) * 0.05,
    low: close - 0.3,
    close,
    volume: 1000 + i,
  };
});
const HOURLY_BARS_PER_YEAR = 24 * 365;

const VOL_PRESETS = ["ewmaVol", "hv", "garmanKlass"] as const;

function compute(id: string, params: Record<string, unknown>, bars = candles) {
  const fn = indicatorPresets[id].compute;
  if (!fn) throw new Error(`${id} preset has no compute`);
  return fn(bars, params) as { time: number; value: number | null }[];
}

function runLive(bars: NormalizedCandle[], params: Record<string, unknown>) {
  const live = livePresets.ewmaVol.createFactory(params)();
  return bars.map((c) => ({ time: c.time, value: live.next(c).value as number | null }));
}

const label = (series: unknown) => (series as { __meta?: { label?: string } }).__meta?.label;

function snapshotName(id: string, params: Record<string, unknown>) {
  const name = livePresets[id].snapshotName;
  return typeof name === "function" ? name({ ...livePresets[id].defaultParams, ...params }) : name;
}

describe("volatility presets: bars per year", () => {
  it.each(VOL_PRESETS)("%s has a bars-per-year field defaulting to 252", (id) => {
    const field = (indicatorPresets[id].paramSchema ?? []).find((p) => p.key === "annualFactor");
    expect(field).toBeDefined();
    expect(field?.default).toBe(252);
    expect(field?.max ?? 0).toBeGreaterThanOrEqual(60 * 24 * 365);
  });

  it.each(VOL_PRESETS)("%s says its values are annualized percentages", (id) => {
    const { description } = indicatorPresets[id];
    expect(description).toMatch(/annualized/i);
    expect(description).toMatch(/percent/i);
  });

  it("EWMA Volatility scales by the bars per year", () => {
    const daily = compute("ewmaVol", {});
    const hourly = compute("ewmaVol", { annualFactor: HOURLY_BARS_PER_YEAR });
    const ratio = Math.sqrt(HOURLY_BARS_PER_YEAR / 252);
    const last = daily.length - 1;
    expect(hourly[last].value).toBeCloseTo((daily[last].value as number) * ratio, 9);

    const returns = candles.slice(1).map((c, i) => Math.log(c.close / candles[i].close));
    const direct = ewmaVolatility(returns, { periodsPerYear: HOURLY_BARS_PER_YEAR });
    expect(hourly[last].value).toBeCloseTo(direct[direct.length - 1].value, 9);
  });

  it("Historical and Garman-Klass Volatility pass the bars per year through", () => {
    const params = { period: 20, annualFactor: HOURLY_BARS_PER_YEAR };
    expect(compute("hv", params)).toEqual(historicalVolatility(candles, params));
    expect(compute("garmanKlass", params)).toEqual(garmanKlass(candles, params));
  });
});

describe("EWMA Volatility preset: static and live agree", () => {
  it.each([{}, { annualFactor: HOURLY_BARS_PER_YEAR }, { source: "high" }])(
    "params %j",
    (params) => {
      const staticValues = compute("ewmaVol", { lambda: 0.94, ...params });
      const liveValues = runLive(candles, { lambda: 0.94, ...params });

      // The static series starts at the second candle, the first with a return.
      const liveFromSecond = liveValues.slice(1);
      expect(staticValues.map((p) => p.time)).toEqual(liveFromSecond.map((p) => p.time));
      for (let i = 0; i < staticValues.length; i++) {
        const s = staticValues[i].value;
        const l = liveFromSecond[i].value as number | null;
        if (l === null) expect(s).toBeNull();
        else expect(s).toBeCloseTo(l, 9);
      }
      expect(staticValues.some((p) => p.value === null)).toBe(true);
    },
  );
});

describe("EWMA Volatility preset: static and live agree on a bad price", () => {
  it("counts a zero close as a zero return instead of throwing", () => {
    const bars = candles.map((c, i) => (i === 50 ? { ...c, close: 0 } : c));
    const staticValues = compute("ewmaVol", {}, bars);
    const liveFromSecond = runLive(bars, {}).slice(1);
    expect(staticValues).toHaveLength(liveFromSecond.length);
    for (let i = 0; i < staticValues.length; i++) {
      const s = staticValues[i].value;
      const l = liveFromSecond[i].value;
      if (l === null) expect(s).toBeNull();
      else expect(s).toBeCloseTo(l, 9);
    }
    expect(staticValues.every((p) => p.value === null || Number.isFinite(p.value))).toBe(true);
  });
});

describe("volatility presets: copies that differ only in bars per year", () => {
  it.each([
    ["ewmaVol", "ewma0.94", "ewma0.94_1764"],
    ["garmanKlass", "gk20", "gk20_1764"],
    ["hv", "hv_close_20_252", "hv_close_20_1764"],
  ])("%s gets its own snapshot name", (id, daily, hourly) => {
    expect(snapshotName(id, {})).toBe(daily);
    expect(snapshotName(id, { annualFactor: 252 })).toBe(daily);
    expect(snapshotName(id, { annualFactor: 1764 })).toBe(hourly);
  });

  it.each([
    ["ewmaVol", "EWMA Vol(0.94)", "EWMA Vol(0.94, 1764)"],
    ["garmanKlass", "GK Vol(20)", "GK Vol(20, 1764)"],
    ["hv", "HV(20)", "HV(20, 1764)"],
  ])("%s names the bars per year in its label when not 252", (id, daily, hourly) => {
    const defaults = indicatorPresets[id].defaultParams ?? {};
    expect(label(compute(id, defaults))).toBe(daily);
    expect(label(compute(id, { ...defaults, annualFactor: 252 }))).toBe(daily);
    expect(label(compute(id, { ...defaults, annualFactor: 1764 }))).toBe(hourly);
  });
});

describe("EWMA Volatility live preset: resuming with other bars per year", () => {
  it("resumes a 252 snapshot at 1764 and rescales from there", () => {
    const split = 150;
    const daily = livePresets.ewmaVol.createFactory({ lambda: 0.94 })();
    for (const c of candles.slice(0, split)) daily.next(c);
    const snapshot = daily.getState();

    const hourly = livePresets.ewmaVol.createFactory({ lambda: 0.94, annualFactor: 1764 })(
      snapshot,
    );
    const ratio = Math.sqrt(1764 / 252);
    for (const c of candles.slice(split)) {
      const d = daily.next(c).value as number;
      expect(hourly.next(c).value as number).toBeCloseTo(d * ratio, 9);
    }
  });
});
