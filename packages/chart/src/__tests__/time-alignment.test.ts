/**
 * Series data and per-bar primitives are placed on the chart's candles by
 * time. Data computed on part of the candles (a slice, or a live history
 * that has dropped its oldest bars) belongs at its own bars, not at the
 * first ones.
 */
import { describe, expect, it, vi } from "vitest";
import { alignToCandles } from "../core/align-to-candles";
import { DataLayer } from "../core/data-layer";
import type { PrimitiveRenderContext } from "../core/plugin-types";
import type { PriceScale, TimeScale } from "../core/scale";
import type { CandleData, PaneRect } from "../core/types";
import { createRegimeHeatmap } from "../plugins/regime-heatmap";
import { createSessionZones } from "../plugins/session-zones";
import { createSqueezeDots } from "../plugins/squeeze-dots";
import { createWyckoffPhase } from "../plugins/wyckoff-phase";

const N = 10;
const candles: CandleData[] = Array.from({ length: N }, (_, i) => ({
  time: 1000 + i * 60,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
}));
/** The last 5 bars, as a live history of `maxHistory: 5` would hold them. */
const tail = candles.slice(5);

function chartData(): DataLayer {
  const dl = new DataLayer();
  dl.setCandles(candles);
  return dl;
}

function mockCtx() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    fillText: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    setLineDash: vi.fn(),
    roundRect: vi.fn(),
    closePath: vi.fn(),
    arcTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    measureText: vi.fn((t: string) => ({ width: t.length * 5 })),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "top",
  } as unknown as CanvasRenderingContext2D;
}

const ts = {
  startIndex: 0,
  endIndex: N,
  barSpacing: 10,
  indexToX: (i: number) => i * 10 + 5,
} as TimeScale;

function renderCtx(ctx: CanvasRenderingContext2D, dataLayer: DataLayer): PrimitiveRenderContext {
  return {
    ctx,
    pane: { id: "main", x: 0, y: 0, width: 100, height: 100 } as PaneRect,
    timeScale: ts,
    priceScale: { priceToY: (p: number) => 200 - p } as PriceScale,
    dataLayer,
    fontFamily: "sans-serif",
  } as PrimitiveRenderContext;
}

/** Bar index of each full-height column fill (x = i * 10 + 5 - 5). */
function columns(ctx: CanvasRenderingContext2D): number[] {
  const calls = (ctx.fillRect as unknown as { mock: { calls: number[][] } }).mock.calls;
  return calls.map((c) => Math.round(c[0] / 10));
}

describe("SeriesHandle.setData", () => {
  it("places a series computed on the last bars at those bars", () => {
    const dl = chartData();
    const handle = dl.addSeries([], { label: "x" }, "line");
    handle.setData(tail.map((c, k) => ({ time: c.time, value: k + 1 })));
    const data = dl.getAllSeries()[0].data;
    expect(data).toHaveLength(N);
    expect(data.slice(0, 5).every((p) => p.value === null)).toBe(true);
    expect(data[5]).toEqual({ time: tail[0].time, value: 1 });
    expect(data[9]).toEqual({ time: tail[4].time, value: 5 });
  });

  it("keeps a point after the last candle for the bar still to come", () => {
    const dl = chartData();
    const handle = dl.addSeries([], { label: "x" }, "line");
    const next = candles[N - 1].time + 60;
    handle.setData([...candles.map((c) => ({ time: c.time, value: 1 })), { time: next, value: 2 }]);
    const data = dl.getAllSeries()[0].data;
    expect(data).toHaveLength(N + 1);
    expect(data[N]).toEqual({ time: next, value: 2 });
  });
});

describe("SeriesHandle.setData with times that match no candle", () => {
  it("warns once and draws nothing", () => {
    const dl = chartData();
    const warn = vi.fn();
    dl.setOnWarn(warn);
    const handle = dl.addSeries([], { label: "x" }, "line");
    // Same length as the candles, but in seconds while the candles are in ms.
    const seconds = candles.map((c, k) => ({ time: c.time / 1000, value: k }));
    handle.setData(seconds);
    handle.setData(seconds);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/none of the 10 points/);
    const data = dl.getAllSeries()[0].data;
    expect(data.every((p) => p.value === null)).toBe(true);
  });

  it("does not warn for an empty series", () => {
    const dl = chartData();
    const warn = vi.fn();
    dl.setOnWarn(warn);
    dl.addSeries([], { label: "x" }, "line").setData([]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("per-bar primitives", () => {
  it("session zones shade the bars with the zone's time", () => {
    const plugin = createSessionZones(
      tail.map((c) => ({ time: c.time, value: { zone: "Asian KZ", inKillZone: true } })),
    );
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    expect(columns(ctx)).toEqual([5, 6, 7, 8, 9]);
  });

  it("regime heatmap shades the bars with the regime's time", () => {
    const plugin = createRegimeHeatmap(
      tail.map((c) => ({ time: c.time, value: { regime: 2, label: "trending-up" } })),
    );
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    expect(columns(ctx)).toEqual([5, 6, 7, 8, 9]);
  });

  it("wyckoff timeline marks the bars with the phase's time", () => {
    const plugin = createWyckoffPhase(
      tail.map((c) => ({ time: c.time, value: { phase: "markup", confidence: 50 } })),
      [],
      [],
      { showRangeBox: false, showEventLabels: false, showPhaseBadge: false },
    );
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    expect(columns(ctx)).toEqual([5, 6, 7, 8, 9]);
  });

  it("squeeze dots sit on the bars with the squeeze's time", () => {
    // On for the first 3 tail bars, off after: 3 red dots and a release.
    const state = tail.map((c, k) => ({ time: c.time, value: k < 3 }));
    const plugin = createSqueezeDots(state, tail, { showRail: false });
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    const xs = (ctx.arc as unknown as { mock: { calls: number[][] } }).mock.calls.map((c) =>
      Math.round((c[0] - 5) / 10),
    );
    expect(xs).toEqual([5, 6, 7, 8]);
  });
});

describe("alignToCandles", () => {
  it("aligns an array again after it grows in place", () => {
    const dl = chartData();
    const data = tail.slice(0, 3).map((c) => ({ time: c.time, value: 1 }));
    expect(alignToCandles(data, dl)[8]).toBeUndefined();
    data.push({ time: tail[3].time, value: 2 });
    expect(alignToCandles(data, dl)[8]).toEqual({ time: tail[3].time, value: 2 });
  });
});
