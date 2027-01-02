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
import { type CandleData, DARK_THEME, type PaneRect } from "../core/types";
import { createAndrewsPitchfork } from "../plugins/andrews-pitchfork";
import { createMarketProfile } from "../plugins/market-profile";
import { createPricePatterns } from "../plugins/price-patterns";
import { createRegimeHeatmap } from "../plugins/regime-heatmap";
import { createSessionZones } from "../plugins/session-zones";
import { buildSmcState } from "../plugins/smc-adapter";
import { createSmcLayer } from "../plugins/smc-layer";
import { createSqueezeDots } from "../plugins/squeeze-dots";
import { createTradeAnalysis } from "../plugins/trade-analysis";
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
    theme: DARK_THEME,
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

describe("SeriesHandle.update", () => {
  /** A series added as addIndicator adds it: laid on the candles by time. */
  function addAligned(dl: DataLayer, points: { time: number; value: number | null }[]) {
    return dl.addSeries(dl.alignToCandles(points), { label: "x" }, "line");
  }

  it("puts a point at the bar with its time when the series ends before the last bar", () => {
    const dl = chartData();
    // Computed on the first 7 bars, then given the 8th.
    const handle = addAligned(
      dl,
      candles.slice(0, 7).map((c) => ({ time: c.time, value: 1 })),
    );
    handle.update({ time: candles[7].time, value: 2 });
    const data = dl.getAllSeries()[0].data;
    expect(data).toHaveLength(N);
    expect(data[7]).toEqual({ time: candles[7].time, value: 2 });
  });

  it("leaves a bar the series skipped empty", () => {
    const dl = chartData();
    const handle = addAligned(
      dl,
      candles.map((c) => ({ time: c.time, value: 1 })),
    );
    const next = [N, N + 1].map((k) => ({ ...candles[0], time: 1000 + k * 60 }));
    for (const c of next) dl.updateCandle(c);
    handle.update({ time: next[1].time, value: 3 });
    const data = dl.getAllSeries()[0].data;
    expect(data).toHaveLength(N + 2);
    expect(data[N]).toEqual({ time: next[0].time, value: null });
    expect(data[N + 1]).toEqual({ time: next[1].time, value: 3 });
  });

  it("replaces an earlier point with the same time, and ignores a time with no point", () => {
    const dl = chartData();
    const handle = addAligned(
      dl,
      candles.map((c) => ({ time: c.time, value: 1 })),
    );
    handle.update({ time: candles[3].time, value: 5 });
    handle.update({ time: candles[3].time + 30, value: 6 });
    const data = dl.getAllSeries()[0].data;
    expect(data).toHaveLength(N);
    expect(data[3]).toEqual({ time: candles[3].time, value: 5 });
    expect(data.map((p) => p.time)).toEqual(candles.map((c) => c.time));
  });
});

describe("maxCandles with a point after the last candle", () => {
  const next = { ...candles[0], time: 1000 + N * 60 };

  function capped() {
    const dl = new DataLayer();
    dl.setMaxCandles(5);
    dl.setCandles(candles);
    return dl;
  }

  it("keeps update()'s series on its bars until the candle arrives, and after", () => {
    const dl = capped();
    const handle = dl.addSeries(
      dl.alignToCandles(candles.map((c) => ({ time: c.time, value: 1 }))),
      { label: "x" },
      "line",
    );
    handle.update({ time: next.time, value: 2 });
    let data = dl.getAllSeries()[0].data;
    expect(data[0].time).toBe(dl.candles[0].time);
    dl.updateCandle(next);
    data = dl.getAllSeries()[0].data;
    expect(data.map((p) => p.time)).toEqual(dl.candles.map((c) => c.time));
  });

  it("keeps setData's series on its bars", () => {
    const dl = capped();
    const handle = dl.addSeries([], { label: "x" }, "line");
    handle.setData([
      ...candles.map((c) => ({ time: c.time, value: 1 })),
      { time: next.time, value: 2 },
    ]);
    const data = dl.getAllSeries()[0].data;
    expect(data[0].time).toBe(dl.candles[0].time);
    expect(data).toHaveLength(6);
  });
});

/** Five bars before the chart's first, then the chart's own. */
const earlier = Array.from({ length: 5 }, (_, i) => ({ ...candles[0], time: 1000 - (5 - i) * 60 }));
const long = [...earlier, ...candles];

describe("plugins with data computed on a longer history than the chart's", () => {
  it("market profile draws each session over the bars with its times", () => {
    // Two sessions: the first 10 bars of `long`, then the last 5.
    const data = long.map((c, k) => ({
      time: c.time,
      value: {
        poc: 100,
        valueAreaHigh: 100,
        valueAreaLow: 100,
        profile: new Map([[100, k < 10 ? k + 1 : k - 9]]),
      },
    }));
    const plugin = createMarketProfile(data);
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    const calls = (ctx.fillRect as unknown as { mock: { calls: number[][] } }).mock.calls;
    // Left edges: chart bar 0 and chart bar 5 (x = i * 10 + 5 - half a bar).
    expect(calls.map((c) => c[0])).toEqual([0, 50]);
  });

  it("trade analysis places a trade at the chart's bars with its times", () => {
    const plugin = createTradeAnalysis(
      [
        {
          entryTime: candles[6].time,
          entryPrice: 100,
          exitTime: candles[8].time,
          exitPrice: 101,
          returnPercent: 1,
        },
      ],
      long,
      { showPnlLabel: false },
    );
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    const xs = (ctx.arc as unknown as { mock: { calls: number[][] } }).mock.calls.map((c) => c[0]);
    expect(xs).toEqual([65, 85]);
  });

  it("trade analysis places a time inside a bar at that bar, and leaves out one off the chart", () => {
    const trade = (entryTime: number, exitTime: number) => ({
      entryTime,
      entryPrice: 100,
      exitTime,
      exitPrice: 101,
      returnPercent: 1,
    });
    const plugin = createTradeAnalysis(
      [
        trade(candles[6].time + 30, candles[N - 1].time + 30),
        trade(earlier[0].time, candles[2].time),
        trade(candles[2].time, candles[N - 1].time + 60),
      ],
      long,
      { showPnlLabel: false },
    );
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    const xs = (ctx.arc as unknown as { mock: { calls: number[][] } }).mock.calls.map((c) => c[0]);
    expect(xs).toEqual([65, 95]);
  });

  it("SMC zones and levels start at the bars with their times", () => {
    const value = (k: number) => ({
      activeOrderBlocks:
        k === long.length - 1
          ? [
              {
                type: "bullish",
                high: 101,
                low: 99,
                startIndex: 12,
                startTime: long[12].time,
                strength: 50,
              },
            ]
          : [],
      bullishBos: k === 11,
      bearishBos: false,
      brokenLevel: k === 11 ? 100 : null,
    });
    const series = long.map((c, k) => ({ time: c.time, value: value(k) }));
    const plugin = createSmcLayer(buildSmcState({ orderBlocks: series, bos: series }));
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    plugin.renderAbove?.(renderCtx(ctx, chartData()), plugin.defaultState);
    // Order block from chart bar 7, BOS level from chart bar 6.
    const fills = (ctx.fillRect as unknown as { mock: { calls: number[][] } }).mock.calls;
    expect(fills[0]?.[0]).toBe(75);
    const moves = (ctx.moveTo as unknown as { mock: { calls: number[][] } }).mock.calls;
    expect(moves.map((c) => c[0])).toEqual([65]);
  });

  it("Andrew's Pitchfork puts anchors with a time at the bars with that time", () => {
    const anchor = (k: number, price: number) => ({ index: k, time: long[k].time, price });
    const plugin = createAndrewsPitchfork(
      { p0: anchor(6, 100), p1: anchor(9, 105), p2: anchor(12, 98) },
      { showLabels: false },
    );
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    const xs = (ctx.arc as unknown as { mock: { calls: number[][] } }).mock.calls.map((c) => c[0]);
    expect(xs).toEqual([15, 45, 75]);
  });

  it("price patterns put key points at the bars with their times", () => {
    const kp = (k: number, price: number, label: string) => ({
      index: k,
      time: long[k].time,
      price,
      label,
    });
    const plugin = createPricePatterns([
      {
        type: "double_top",
        pattern: {
          startTime: long[6].time,
          endTime: long[12].time,
          keyPoints: [kp(6, 101, "First Peak"), kp(9, 99, "Trough"), kp(12, 101, "Second Peak")],
        },
        confidence: 80,
      },
    ]);
    const ctx = mockCtx();
    plugin.render(renderCtx(ctx, chartData()), plugin.defaultState);
    const moves = (ctx.moveTo as unknown as { mock: { calls: number[][] } }).mock.calls;
    const lines = (ctx.lineTo as unknown as { mock: { calls: number[][] } }).mock.calls;
    expect(moves[0][0]).toBe(15);
    expect(lines.slice(0, 2).map((c) => c[0])).toEqual([45, 75]);
  });
});
