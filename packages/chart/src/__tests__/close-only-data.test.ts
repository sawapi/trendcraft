// @vitest-environment happy-dom
/**
 * Close-only data: `{ time, value }` points given to `setCandles` and
 * `updateCandle` in place of candles.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { detectCloseOnly, isUpBar, pointToBar } from "../core/close-points";
import type { CandleData, ChartOptions, DataPoint, PaneRect } from "../core/types";
import { createChart } from "../index";

beforeAll(() => {
  // happy-dom has no canvas: a no-op 2D context lets a real chart render.
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "canvas") return null;
        if (prop === "measureText") return () => ({ width: 0 }) as TextMetrics;
        if (prop === "createLinearGradient") return () => ({ addColorStop: () => {} });
        return () => {};
      },
      set: () => true,
    },
  );
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});

const DAY = 86_400_000;
const T0 = Date.UTC(2024, 0, 1);
const points: DataPoint<number>[] = Array.from({ length: 30 }, (_, i) => ({
  time: T0 + i * DAY,
  value: 100 + ((i * 7) % 11),
}));
const candles: CandleData[] = points.map(({ time, value }) => ({
  time,
  open: value - 1,
  high: value + 2,
  low: value - 2,
  close: value,
  volume: 500,
}));

let el: HTMLElement | undefined;
afterEach(() => {
  el?.remove();
  vi.restoreAllMocks();
});

function makeChart(options: ChartOptions = {}) {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 800, height: 500, ...options });
  const inner = chart as unknown as {
    _layout: { paneRects: PaneRect[]; resizePanes(gap: number, delta: number): void };
    _data: { candles: CandleData[] };
  };
  const events: [string, unknown][] = [];
  chart.on("dataFiltered", (d) => events.push(["dataFiltered", d]));
  chart.on("error", (d) => events.push(["error", d.code]));
  return {
    chart,
    inner,
    events,
    panes: () => inner._layout.paneRects.map((p) => p.id),
    bars: () => inner._data.candles,
    type: () => el?.querySelector("canvas")?.getAttribute("aria-label")?.split(" ")[0],
  };
}

describe("close-only helpers", () => {
  it("lets the first entry with a known shape decide", () => {
    expect(detectCloseOnly(points)).toBe(true);
    expect(detectCloseOnly(candles)).toBe(false);
    expect(detectCloseOnly([null, 3, {}, points[0], candles[0]])).toBe(true);
    // A candle that carries a `value` of its own is still a candle.
    expect(detectCloseOnly([{ ...candles[0], value: 1 }])).toBe(false);
    expect(detectCloseOnly([])).toBeUndefined();
  });

  it("colours a flat bar against the previous close", () => {
    const bars = [5, 4, 4, 6].map((value, i) => pointToBar({ time: i, value }));
    expect(bars.map((_, i) => isUpBar(bars, i, true))).toEqual([true, false, true, true]);
    expect(isUpBar(bars, 1, false)).toBe(true);
  });
});

describe("setCandles with { time, value } points", () => {
  it("stores flat bars and draws a line for every bar type", () => {
    const { chart, bars, type } = makeChart();
    chart.setCandles(points);
    const v = points[3].value;
    expect(bars()[3]).toEqual({
      time: points[3].time,
      open: v,
      high: v,
      low: v,
      close: v,
      volume: 0,
    });
    expect(type()).toBe("line");
    for (const t of ["ohlc", "heikinAshi", "candlestick", "line"] as const) {
      chart.setChartType(t);
      expect(type()).toBe("line");
    }
    chart.setChartType("mountain");
    expect(type()).toBe("mountain");
  });

  it("applies the set chart type again once candles replace the points", () => {
    const { chart, type } = makeChart({ chartType: "heikinAshi" });
    chart.setCandles(points);
    expect(type()).toBe("line");
    chart.setCandles(candles);
    expect(type()).toBe("heikinAshi");
  });

  it("drops points with no finite value, and entries of the other kind", () => {
    const { chart, events, bars } = makeChart();
    const bad = { time: T0 + 40 * DAY, value: null } as unknown as DataPoint<number>;
    chart.setCandles([points[0], bad, candles[2], points[3]] as DataPoint<number>[]);
    expect(bars().map((b) => b.time)).toEqual([points[0].time, points[3].time]);
    chart.setCandles([candles[0], points[1], candles[2]] as CandleData[]);
    expect(bars()).toEqual([candles[0], candles[2]]);
    expect(events).toEqual([
      ["dataFiltered", { total: 4, valid: 2, removed: 2 }],
      ["dataFiltered", { total: 3, valid: 2, removed: 1 }],
    ]);
  });

  it("keeps the kind through an empty dataset", () => {
    const { chart, panes } = makeChart();
    chart.setCandles(points);
    chart.setCandles([]);
    expect(panes()).toEqual(["main"]);
  });
});

describe("updateCandle with { time, value } points", () => {
  it("replaces the last point and appends the next", () => {
    const { chart, bars } = makeChart();
    chart.setCandles(points);
    chart.updateCandle({ time: points[29].time, value: 50 });
    chart.updateCandle({ time: points[29].time + DAY, value: 60 });
    expect(bars()).toHaveLength(31);
    expect(
      bars()
        .slice(-2)
        .map((b) => [b.open, b.low, b.close]),
    ).toEqual([
      [50, 50, 50],
      [60, 60, 60],
    ]);
  });

  it("takes the kind from the first bar of an empty chart", () => {
    const { chart, type, panes } = makeChart();
    chart.updateCandle({ time: T0, value: Number.NaN });
    expect(panes()).toEqual(["main", "volume"]);
    chart.updateCandle(points[0]);
    expect(type()).toBe("line");
    expect(panes()).toEqual(["main"]);
  });

  it("rejects the other kind", () => {
    const { chart, events, bars } = makeChart();
    chart.setCandles(points);
    chart.updateCandle({ ...candles[29], time: T0 + 99 * DAY });
    chart.setCandles(candles);
    chart.updateCandle({ time: T0 + 99 * DAY, value: 1 });
    expect(bars()).toEqual(candles);
    expect(events).toEqual([
      ["error", "BAD_CANDLE"],
      ["error", "BAD_CANDLE"],
    ]);
  });
});

describe("the volume pane with close-only data", () => {
  it("goes, and returns to its place and size with candles", () => {
    const { chart, inner, panes } = makeChart();
    chart.setCandles(candles);
    chart.addIndicator(points, { pane: "rsi" });
    inner._layout.resizePanes(0, -60);
    const before = inner._layout.paneRects.map((p) => [p.id, p.height]);
    chart.setCandles(points);
    expect(panes()).toEqual(["main", "rsi"]);
    chart.setCandles(candles);
    expect(inner._layout.paneRects.map((p) => [p.id, p.height])).toEqual(before);
  });

  it.each<[string, ChartOptions, (c: ReturnType<typeof makeChart>["chart"]) => void]>([
    ["volume: true", { volume: true }, () => {}],
    ["applyOptions", {}, (c) => c.applyOptions({ volume: true })],
    ["setShowVolume", {}, (c) => c.setShowVolume(true)],
    [
      "setLayout",
      {},
      (c) =>
        c.setLayout({
          panes: [
            { id: "main", flex: 3 },
            { id: "volume", flex: 1 },
          ],
        }),
    ],
  ])("stays when asked for with %s, before or after the data", (_name, options, ask) => {
    for (const askFirst of [true, false]) {
      const { chart, panes } = makeChart(options);
      if (askFirst) ask(chart);
      chart.setCandles(points);
      if (!askFirst) ask(chart);
      expect(panes()).toEqual(["main", "volume"]);
      chart.setCandles(candles);
      expect(panes()).toEqual(["main", "volume"]);
    }
  });

  it("stays for a series placed in it, added before or after the data", () => {
    for (const addFirst of [true, false]) {
      const { chart, panes } = makeChart();
      const add = () => {
        chart.addIndicator(points, { pane: "rsi" });
        chart.addIndicator(points, { pane: "volume" });
      };
      if (addFirst) add();
      chart.setCandles(points);
      if (!addFirst) add();
      expect(panes()).toEqual(["main", "volume", "rsi"]);
      chart.setCandles(candles);
      expect(panes()).toEqual(["main", "volume", "rsi"]);
    }
  });

  it("comes back to its place when asked for later", () => {
    const { chart, panes } = makeChart();
    chart.setCandles(points);
    chart.addIndicator(points, { pane: "rsi" });
    chart.applyOptions({ volume: true });
    expect(panes()).toEqual(["main", "volume", "rsi"]);
  });

  it.each<[string, ChartOptions, (c: ReturnType<typeof makeChart>["chart"]) => void]>([
    ["volume: false", { volume: false }, () => {}],
    ["setShowVolume(false)", {}, (c) => c.setShowVolume(false)],
    ["a layout without it", {}, (c) => c.setLayout({ panes: [{ id: "main", flex: 1 }] })],
  ])("does not come back with candles after %s", (_name, options, ask) => {
    const { chart, panes } = makeChart(options);
    chart.setCandles(points);
    ask(chart);
    chart.setCandles(candles);
    expect(panes()).toEqual(["main"]);
  });
});
