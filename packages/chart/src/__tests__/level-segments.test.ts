// @vitest-environment happy-dom
/**
 * The opening range, the previous session's range and the last confirmed
 * swing high and low each hold one level for a run of bars and then jump to
 * the next. They were drawn as a line through every bar, which joined one
 * level to the next with a slanted stroke at each change. Each run is now
 * its own flat segment across its bars' slots, as the pivot levels are.
 */

import { openingRange, sessionBreakout, swingPoints } from "trendcraft";
import { beforeAll, describe, expect, it } from "vitest";
import type { InternalSeries } from "../core/data-layer";
import { defaultRegistry } from "../core/series-registry";
import { DARK_THEME } from "../core/types";
import { createChart } from "../index";
import { registerTrendCraftPresets } from "../presets";
import { dispatchSeries } from "../renderer/series-dispatcher";
import { makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

beforeAll(() => {
  // The TrendCraft rules go into the shared registry when a chart
  // registers them.
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () =>
    mockCtx();
  const el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 200, height: 200 });
  registerTrendCraftPresets(chart);
  chart.destroy();
  el.remove();
});

const HOUR = 3_600_000;
/** Four UTC days of hourly bars that swing up and down through each day. */
const candles = Array.from({ length: 96 }, (_, i) => {
  const close = 100 + 6 * Math.sin(i / 3) + i * 0.05;
  return {
    time: Date.UTC(2024, 0, 2) + i * HOUR,
    open: close - 0.4,
    high: close + 1 + (i % 5) * 0.1,
    low: close - 1 - (i % 3) * 0.1,
    close,
    volume: 1,
  };
});

function series(data: unknown[]): InternalSeries {
  return {
    id: "s",
    paneId: "main",
    scaleId: "right",
    type: "line",
    config: {},
    data: data as InternalSeries["data"],
    visible: true,
  };
}

type Op = { op: "move" | "line"; x: number; y: number };

/** Every moveTo / lineTo the series draws, in order. */
function strokes(s: InternalSeries) {
  const ctx = mockCtx();
  const ops: Op[] = [];
  (ctx as unknown as Record<string, unknown>).moveTo = (x: number, y: number) =>
    ops.push({ op: "move", x, y });
  (ctx as unknown as Record<string, unknown>).lineTo = (x: number, y: number) =>
    ops.push({ op: "line", x, y });
  const ts = makeTimeScale(s.data.length, 1920);
  dispatchSeries(ctx, s, ts, makePriceScale(400, 80, 120), undefined, 1920, DARK_THEME);
  return { ops, ts };
}

/** Runs of one equal, non-null value: `[first, last]` bar index. */
function runs(values: readonly (number | null)[]): [number, number][] {
  const out: [number, number][] = [];
  let i = 0;
  while (i < values.length) {
    if (values[i] === null || values[i] === undefined) {
      i++;
      continue;
    }
    let last = i;
    while (last + 1 < values.length && values[last + 1] === values[i]) last++;
    out.push([i, last]);
    i = last + 1;
  }
  return out;
}

function expectFlatSegments(data: unknown[], ruleName: string, channels: string[]) {
  const rule = defaultRegistry.detect(data as InternalSeries["data"]);
  expect(rule?.name).toBe(ruleName);
  const decomposed = defaultRegistry.decomposeAll(data as InternalSeries["data"], rule!);
  expect([...decomposed.keys()]).toEqual(channels);

  const { ops, ts } = strokes(series(data));
  const half = ts.barSpacing / 2;
  const expected = channels.flatMap((name) =>
    runs(decomposed.get(name) ?? []).flatMap(([first, last]) => [
      { op: "move", x: ts.indexToX(first) - half },
      { op: "line", x: ts.indexToX(last) + half },
    ]),
  );
  // The level changes at least once in every channel, so a line through
  // every bar would have drawn a slanted stroke somewhere.
  for (const name of channels) {
    expect(runs(decomposed.get(name) ?? []).length).toBeGreaterThan(1);
  }
  expect(ops.length).toBe(expected.length);
  ops.forEach((o, k) => {
    expect(o.op).toBe(expected[k].op);
    expect(o.x).toBeCloseTo(expected[k].x, 6);
  });
  // Flat: each segment ends at the height it starts.
  for (let k = 0; k < ops.length; k += 2) expect(ops[k + 1].y).toBe(ops[k].y);
}

describe("levels are drawn as flat segments with a break at each change", () => {
  it("Opening Range: one segment per session, none joining the sessions", () => {
    expectFlatSegments(openingRange(candles, { minutes: 60 }), "openingRange", ["high", "low"]);
  });

  it("Session Breakout: one segment per previous-session range", () => {
    expectFlatSegments(sessionBreakout(candles), "sessionBreakout", ["high", "low"]);
  });

  it("Swing Points: one segment per confirmed swing level", () => {
    expectFlatSegments(swingPoints(candles, { leftBars: 3, rightBars: 3 }), "swingPoints", [
      "high",
      "low",
    ]);
  });
});

/** Bars of 5 minutes from midnight UTC on the given days, with these highs and lows. */
function fiveMinuteBars(days: { day: number; highs: number[]; lows: number[] }[]) {
  return days.flatMap(({ day, highs, lows }) =>
    highs.map((high, k) => ({
      time: Date.UTC(2024, 0, day) + k * 5 * 60_000,
      open: (high + lows[k]) / 2,
      high,
      low: lows[k],
      close: (high + lows[k]) / 2,
      volume: 1,
    })),
  );
}

describe("level segments: single bars and a forming opening range", () => {
  it("a level held for one bar is one flat segment a bar's slot wide", () => {
    // High levels: one bar at 104 between runs of 103 and 105, and one
    // bar at 101 on the last bar.
    const highs = [103, 103, 104, 105, 105, 101];
    const data = highs.map((high, i) => ({
      time: Date.UTC(2024, 0, 2) + i * 3_600_000,
      value: { isSwingHigh: false, isSwingLow: false, swingHighPrice: high, swingLowPrice: null },
    }));
    const { ops, ts } = strokes(series(data));
    expect(ops.map((o) => o.op)).toEqual([
      "move",
      "line",
      "move",
      "line",
      "move",
      "line",
      "move",
      "line",
    ]);
    expect(ts.barSpacing).toBeGreaterThan(0);
    const segs = [0, 2, 4, 6].map((k) => ({ from: ops[k], to: ops[k + 1] }));
    // The single bars at index 2 and 5 (the last bar).
    for (const [seg, index] of [
      [segs[1], 2],
      [segs[3], 5],
    ] as const) {
      expect(seg.to.y).toBe(seg.from.y);
      expect(seg.to.x - seg.from.x).toBeCloseTo(ts.barSpacing, 6);
      expect(seg.from.x).toBeCloseTo(ts.indexToX(index) - ts.barSpacing / 2, 6);
    }
    // The last bar's slot ends inside the drawing width, so it is seen.
    expect(segs[3].to.x).toBeLessThanOrEqual(1920);
    expect(segs[3].from.x).toBeGreaterThanOrEqual(0);
  });

  it("an opening range that widens bar by bar is one flat segment per value, with no joins", () => {
    // 30-minute range on 5-minute bars: the first six bars of each day
    // form it. The high rises on bars 0, 1, 2 and 4 (bar 3 and 5 stay
    // under it); the low falls on bars 0 and 2.
    const candles5 = fiveMinuteBars([
      {
        day: 2,
        highs: [101, 102, 103, 102.5, 104, 103, 103.5, 103, 102, 103, 102, 101],
        lows: [99, 99.5, 98, 98.5, 99, 98.2, 99, 98.5, 98.4, 98.3, 98.6, 99],
      },
      {
        day: 3,
        highs: [100.5, 101.5, 101, 101, 100.8, 101.2, 101, 100, 100, 100, 100, 100],
        lows: [97, 97.5, 96.5, 97, 96, 97, 97, 97, 97, 97, 97, 97],
      },
    ]);
    const data = openingRange(candles5, { minutes: 30 });
    const high = data.map((d) => d.value.high);
    expect(high).toEqual([
      101, 102, 103, 103, 104, 104, 104, 104, 104, 104, 104, 104, 100.5, 101.5, 101.5, 101.5, 101.5,
      101.5, 101.5, 101.5, 101.5, 101.5, 101.5, 101.5,
    ]);

    const { ops, ts } = strokes(series(data));
    const half = ts.barSpacing / 2;
    // Alternating move / line: every stroke starts afresh, so no stroke
    // joins one value to the next.
    ops.forEach((o, k) => expect(o.op).toBe(k % 2 === 0 ? "move" : "line"));
    for (let k = 0; k < ops.length; k += 2) expect(ops[k + 1].y).toBe(ops[k].y);

    // The high channel comes first: one segment per run of one value.
    const highRuns: [number, number][] = [
      [0, 0],
      [1, 1],
      [2, 3],
      [4, 11],
      [12, 12],
      [13, 23],
    ];
    highRuns.forEach(([first, last], r) => {
      expect(ops[2 * r].x).toBeCloseTo(ts.indexToX(first) - half, 6);
      expect(ops[2 * r + 1].x).toBeCloseTo(ts.indexToX(last) + half, 6);
    });
    // Each step up while forming is drawn higher than the one before.
    for (let r = 1; r < 4; r++) expect(ops[2 * r].y).toBeLessThan(ops[2 * (r - 1)].y);

    const low = data.map((d) => d.value.low);
    const segments = runs(high).length + runs(low).length;
    expect(ops.length).toBe(2 * segments);
  });
});
