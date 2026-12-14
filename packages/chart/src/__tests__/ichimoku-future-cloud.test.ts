// @vitest-environment happy-dom
/**
 * The Ichimoku cloud ahead of the last bar: an `ichimoku()` result carries
 * the Senkou spans of the next `displacement` bars in `future`. The chart
 * draws them in the slots after the last bar, keeps room for them on the
 * right (the larger of `timeScale.rightOffset` and their count), and keeps
 * them in the price range.
 */

import { createLiveCandle, ichimoku, indicatorPresets } from "trendcraft";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import { type CandleData, DARK_THEME } from "../core/types";
import { createChart } from "../index";
import { connectIndicators } from "../integration/connect-indicators";
import { registerTrendCraftPresets } from "../presets";
import { computeSeriesBadges } from "../renderer/overlay-renderer";
import { computeSeriesRange } from "../renderer/range-calculator";
import { getCachedChannels } from "../renderer/series-dispatcher";
import { renderCloud } from "../series/cloud";
import { makePane, makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

beforeAll(() => {
  const noop = () => {};
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "canvas") return null;
        if (prop === "measureText") return () => ({ width: 0 }) as TextMetrics;
        return noop;
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});

/** Daily candles: a rise, then a fall, so the cloud ahead sits low. */
function makeCandles(count: number): CandleData[] {
  return Array.from({ length: count }, (_, i) => {
    const mid = i < count - 40 ? 100 + i * 0.3 : 100 + (count - 40) * 0.3 - (i - count + 40) * 1.5;
    return {
      time: Date.UTC(2024, 0, 1) + i * 86_400_000,
      open: mid,
      high: mid + 1,
      low: mid - 1,
      close: mid + 0.5,
      volume: 1000,
    };
  });
}

function makeChart(rightOffset?: number) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, {
    width: 800,
    height: 400,
    animationDuration: 0,
    ...(rightOffset !== undefined ? { timeScale: { rightOffset } } : {}),
  });
  registerTrendCraftPresets(chart);
  return chart;
}

/** Bar slots in view after the last bar */
function slotsAfterLastBar(chart: ReturnType<typeof createChart>, count: number): number {
  const range = chart.getVisibleLogicalRange();
  if (!range) throw new Error("no logical range");
  return Math.round(range.to - count);
}

describe("room for the cloud ahead", () => {
  const candles = makeCandles(300);

  it("keeps 26 slots after the last bar while Ichimoku is on the chart", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const chart = makeChart();
    chart.setCandles(candles);
    expect(slotsAfterLastBar(chart, 300)).toBe(0);

    const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
    const handle = conn.add("ichimoku");
    expect(slotsAfterLastBar(chart, 300)).toBe(26);

    // Hidden, it draws nothing ahead and keeps no room
    handle.setVisible(false);
    expect(slotsAfterLastBar(chart, 300)).toBe(0);
    handle.setVisible(true);
    expect(slotsAfterLastBar(chart, 300)).toBe(26);

    conn.remove(handle);
    expect(slotsAfterLastBar(chart, 300)).toBe(0);
    chart.destroy();
    vi.restoreAllMocks();
  });

  it("uses the larger of rightOffset and the slots ahead, and restores rightOffset", () => {
    for (const [offset, withCloud] of [
      [5, 26],
      [40, 40],
    ]) {
      const chart = makeChart(offset);
      chart.setCandles(candles);
      const handle = chart.addIndicator(ichimoku(candles));
      expect(slotsAfterLastBar(chart, 300)).toBe(withCloud);
      handle.remove();
      expect(slotsAfterLastBar(chart, 300)).toBe(offset);
      chart.destroy();
    }
  });

  it("follows a custom displacement", () => {
    const chart = makeChart();
    chart.setCandles(candles);
    chart.addIndicator(ichimoku(candles, { displacement: 30 }));
    expect(slotsAfterLastBar(chart, 300)).toBe(30);
    chart.destroy();
  });

  it("leaves a scrolled-back window where it is", () => {
    const chart = makeChart();
    chart.setCandles(candles);
    chart.setVisibleLogicalRange(50, 150);
    chart.addIndicator(ichimoku(candles));
    const range = chart.getVisibleLogicalRange();
    expect(range?.from).toBe(50);
    chart.destroy();
  });
});

describe("the series' values ahead", () => {
  const candles = makeCandles(120);
  const data = ichimoku(candles);

  function seriesIn(layer: DataLayer) {
    layer.setCandles(candles);
    const handle = layer.addSeries(layer.alignToCandles(data), {}, "cloud", data.future);
    const s = layer.getAllSeries()[0];
    return { handle, s };
  }

  it("extend the Senkou channels past the last bar", () => {
    const { s } = seriesIn(new DataLayer());
    const rule = s._rule;
    if (!rule) throw new Error("no rule");
    const channels = getCachedChannels(s, rule);
    expect(channels.get("senkouA")).toHaveLength(120 + 26);
    expect(channels.get("senkouB")).toHaveLength(120 + 26);
    expect(channels.get("senkouA")?.[120]).toBe(data.future[0].senkouA);
    expect(channels.get("senkouB")?.[145]).toBe(data.future[25].senkouB);
    // Lines that do not reach ahead stop at the last bar
    expect(channels.get("tenkan")).toHaveLength(120);
  });

  it("extend the channels also when the series badges decomposed them first", () => {
    const layer = new DataLayer();
    layer.setCandles(candles);
    layer.addSeries(layer.alignToCandles(data), { label: "Ichimoku" }, "cloud", data.future);
    const s = layer.getAllSeries()[0];
    const rule = s._rule;
    if (!rule) throw new Error("no rule");
    // The badges read the channels before anything else has
    const badges = computeSeriesBadges(
      mockCtx(),
      makePane("main", 400),
      makePriceScale(400, 50, 200),
      [s],
      DARK_THEME,
      11,
      String,
    );
    expect(badges.length).toBeGreaterThan(0);
    const channels = getCachedChannels(s, rule);
    expect(channels.get("senkouA")).toHaveLength(120 + 26);
    expect(channels.get("senkouA")?.[120]).toBe(data.future[0].senkouA);
  });

  it("are counted in the price range of the slots in view", () => {
    const layer = new DataLayer();
    layer.setCandles(candles);
    const flat = { tenkan: 100, kijun: 100, senkouA: 100, senkouB: 100, chikou: null };
    const rows = candles.map((c) => ({ time: c.time, value: flat }));
    const future = [
      { senkouA: 100, senkouB: 100 },
      { senkouA: 90, senkouB: 130 },
    ];
    layer.addSeries(rows, {}, "cloud", future);
    const s = layer.getAllSeries()[0];

    expect(computeSeriesRange(s, 60, 120)).toEqual([100, 100]);
    expect(computeSeriesRange(s, 60, 120, undefined, 121)).toEqual([100, 100]);
    expect(computeSeriesRange(s, 60, 120, undefined, 200)).toEqual([90, 130]);
  });

  it("are replaced by the ones a streaming update passes, and by new data", () => {
    const layer = new DataLayer();
    const { handle } = seriesIn(layer);
    expect(layer.futureSlots()).toBe(26);

    // A new candle and the series' value for it, with the cloud ahead of it
    const more = makeCandles(121);
    const next = more[120];
    const withNext = ichimoku(more);
    layer.updateCandle(next);
    handle.update({ time: next.time, value: withNext[120].value }, { future: withNext.future });
    expect(layer.futureSlots()).toBe(26);
    expect(layer.getAllSeries()[0]._future).toEqual(withNext.future);

    handle.setData(ichimoku([...candles, next]));
    expect(layer.futureSlots()).toBe(26);
    handle.setData(data.slice());
    expect(layer.futureSlots()).toBe(0);
  });

  it("keep their place in time on an update that passes none", () => {
    const layer = new DataLayer();
    const { handle } = seriesIn(layer);
    const next = { ...candles[119], time: candles[119].time + 86_400_000 };
    layer.updateCandle(next);
    handle.update({ time: next.time, value: data[119].value });
    expect(layer.getAllSeries()[0]._future).toEqual(data.future.slice(1));
    expect(layer.futureSlots()).toBe(25);
  });

  it("are ignored on a series that is not a cloud", () => {
    const layer = new DataLayer();
    layer.setCandles(candles);
    const line = Object.assign(
      candles.map((c) => ({ time: c.time, value: c.close })),
      { future: [1, 2, 3] },
    );
    layer.addSeries(line, {}, "line");
    expect(layer.futureSlots()).toBe(0);
  });
});

describe("renderCloud", () => {
  it("draws the cloud ahead in the empty slots after the last bar", () => {
    const candles = makeCandles(120);
    const data = ichimoku(candles);
    const layer = new DataLayer();
    layer.setCandles(candles);
    layer.addSeries(layer.alignToCandles(data), {}, "cloud", data.future);
    const s = layer.getAllSeries()[0];
    if (!s._rule) throw new Error("no rule");

    const ts = makeTimeScale(120, 800);
    ts.setRightOffset(26);
    ts.scrollToEnd();
    const ctx = mockCtx();
    renderCloud(ctx, getCachedChannels(s, s._rule), ts, makePriceScale(400, 50, 200));

    const xs = [
      ...(ctx.lineTo as unknown as { mock: { calls: number[][] } }).mock.calls,
      ...(ctx.moveTo as unknown as { mock: { calls: number[][] } }).mock.calls,
    ].map(([x]) => x);
    expect(Math.max(...xs)).toBeCloseTo(ts.indexToX(145));
    expect(Math.max(...xs)).toBeGreaterThan(ts.indexToX(119));
  });
});

describe("Ichimoku added before the candles", () => {
  it("gets its room once the candles arrive", () => {
    const candles = makeCandles(300);
    const chart = makeChart();
    chart.addIndicator(ichimoku(candles));
    chart.setCandles(candles);
    expect(slotsAfterLastBar(chart, 300)).toBe(26);
    chart.destroy();
  });
});

describe("Ichimoku in live mode", () => {
  it("keeps the whole cloud ahead as bars stream, matching the batch values", () => {
    const candles = makeCandles(200);
    const hist = candles.slice(0, 160);
    const live = createLiveCandle({});
    for (const c of hist) live.addCandle(c);

    const chart = makeChart();
    const conn = connectIndicators(chart, { presets: indicatorPresets, live });
    conn.add("ichimoku");
    const cloud = () => {
      const s = (chart as unknown as { _data: DataLayer })._data.getAllSeries()[0];
      return s._future;
    };
    expect(cloud()).toEqual(ichimoku(hist).future);

    for (let i = 160; i < 200; i++) {
      const done = candles.slice(0, i);
      // The bar while it forms, with a high it does not keep
      const forming = { ...candles[i], high: candles[i].high + 20 };
      live.addCandle(forming, { partial: true });
      expect(cloud()).toEqual(ichimoku([...done, forming]).future);
      expect(slotsAfterLastBar(chart, i + 1)).toBe(26);

      live.addCandle(candles[i]);
      expect(cloud()).toEqual(ichimoku([...done, candles[i]]).future);
      expect(slotsAfterLastBar(chart, i + 1)).toBe(26);
    }
    conn.disconnect();
    chart.destroy();
  });
});
