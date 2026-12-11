// @vitest-environment happy-dom
/**
 * A series placed in the volume pane (`pane: "volume"`) draws over the
 * volume bars, on their scale, so Volume MA can be read against the bars.
 * Without a volume pane it takes a pane of its own; while volume is hidden
 * it is hidden with it.
 */

import { indicatorPresets } from "trendcraft";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DataLayer, type InternalSeries } from "../core/data-layer";
import type { CandleData, ChartInstance, PaneRect } from "../core/types";
import { DARK_THEME } from "../core/types/theme";
import { createChart } from "../index";
import { connectIndicators } from "../integration/connect-indicators";
import { buildSeriesConfig } from "../integration/helpers";
import { registerTrendCraftPresets } from "../presets";
import { InfoOverlay } from "../renderer/info-overlay";
import { renderPaneTitles } from "../renderer/overlay-renderer";
import { computePaneRange } from "../renderer/range-calculator";
import { mockCtx } from "./helpers/mock-ctx";

beforeAll(() => {
  // happy-dom has no canvas: a no-op 2D context lets a real chart render.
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

const candles: CandleData[] = Array.from({ length: 60 }, (_, i) => ({
  time: Date.UTC(2024, 0, 1) + i * 86_400_000,
  open: 100 + (i % 5),
  high: 106 + (i % 5),
  low: 98 + (i % 5),
  close: 101 + ((i * 3) % 7),
  volume: 1_000 + ((i * 37) % 500),
}));

let el: HTMLElement | undefined;
afterEach(() => {
  el?.remove();
  vi.restoreAllMocks();
});

function makeChart(volume = true): ChartInstance {
  el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 800, height: 500, legend: true, volume });
  registerTrendCraftPresets(chart);
  chart.setCandles(candles);
  return chart;
}

/** The ids of the panes the chart lays out. */
function paneIds(chart: ChartInstance): string[] {
  const layout = (chart as unknown as { _layout: { paneRects: PaneRect[] } })._layout;
  return layout.paneRects.map((p) => p.id);
}

function render(chart: ChartInstance): void {
  (chart as unknown as { _render(): void })._render();
}

function legendText(): string {
  return el?.querySelector(".tc-legend")?.textContent ?? "";
}

const pane: PaneRect = {
  id: "volume",
  x: 0,
  y: 0,
  width: 800,
  height: 100,
  config: { id: "volume", flex: 1 },
};

const line = candles.map((c) => ({ time: c.time, value: c.volume }));

describe("Volume MA preset", () => {
  it("draws over the volume bars, with no pane of its own", () => {
    const chart = makeChart();
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
    const handle = conn.add("volumeMa");
    expect(chart.getAllSeries()[0]?.paneId).toBe("volume");
    expect(paneIds(chart)).toEqual(["main", "volume"]);
    // Removing it leaves the volume pane, which belongs to the volume option.
    handle.remove();
    expect(paneIds(chart)).toEqual(["main", "volume"]);
    chart.destroy();
  });

  it("takes the volume placement from the chart preset", () => {
    const meta = { overlay: false, label: "Vol MA" };
    registerTrendCraftPresets(makeChart());
    expect(buildSeriesConfig(meta, "volMa", {}, undefined, "volumeMa").pane).toBe("volume");
    // A placement given by the caller still wins.
    expect(buildSeriesConfig(meta, "volMa", {}, { pane: "main" }, "volumeMa").pane).toBe("main");
  });
});

describe('pane: "volume"', () => {
  it("takes a pane of its own on a chart without volume", () => {
    const chart = makeChart(false);
    chart.addIndicator(line, { pane: "volume", label: "Vol MA" });
    const [info] = chart.getAllSeries();
    expect(info?.paneId).not.toBe("volume");
    // The volume bars stay off.
    expect(paneIds(chart)).toEqual(["main", info?.paneId]);
    chart.destroy();
  });

  it("is hidden with volume and comes back with it", () => {
    const chart = makeChart();
    chart.addIndicator(line, { pane: "volume", label: "Vol MA" });
    render(chart);
    expect(legendText()).toContain("Vol MA");

    chart.setShowVolume(false);
    render(chart);
    expect(paneIds(chart)).toEqual(["main"]);
    expect(legendText()).not.toContain("Vol MA");
    // The series keeps its own visibility for when volume returns.
    expect(chart.getAllSeries()[0]?.visible).toBe(true);

    chart.setShowVolume(true);
    render(chart);
    expect(paneIds(chart)).toEqual(["main", "volume"]);
    expect(chart.getAllSeries()[0]?.paneId).toBe("volume");
    expect(legendText()).toContain("Vol MA");
    chart.destroy();
  });
});

describe("volume pane range", () => {
  const bars: CandleData[] = [
    { time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 100 },
    { time: 2, open: 1, high: 2, low: 0.5, close: 1.5, volume: 80 },
  ];
  const series = (values: number[]): InternalSeries => ({
    id: "s1",
    paneId: "volume",
    scaleId: "right",
    type: "line",
    config: {},
    data: values.map((value, i) => ({ time: i + 1, value })),
    visible: true,
  });

  it("holds the values of a series drawn over the bars", () => {
    expect(computePaneRange(pane, 0, 2, bars, [series([90, 150])])).toEqual([0, 150]);
  });

  it("keeps the bars' range when the series lies inside it", () => {
    expect(computePaneRange(pane, 0, 2, bars, [series([85, 90])])).toEqual([0, 100]);
  });
});

describe("volume pane title", () => {
  const vma = {
    id: "s1",
    paneId: "volume",
    scaleId: "right",
    type: "line",
    config: { label: "Vol MA(20)", color: "#2196F3" },
    data: [{ time: 1000, value: 1_250_000 }],
    visible: true,
  } as InternalSeries;

  it("reads the series value after the volume, in volume notation", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const overlay = new InfoOverlay(container, DARK_THEME);
    const bars = [{ time: 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 2_000_000 }];
    overlay.update(0, bars, [pane], new Map([["volume", [vma]]]));
    const text = (container.textContent ?? "").replace(/\u00a0/g, " ");
    expect(text).toContain("Volume  2.0M  Vol MA(20) 1.3M");
    overlay.update(null, bars, [pane], new Map([["volume", [vma]]]));
    expect(container.textContent).toContain("Vol MA(20)");
    overlay.destroy();
    container.remove();
  });

  it("names the series after the volume title in an exported image", () => {
    const ctx = mockCtx();
    const dl = new DataLayer();
    dl.addSeries(vma.data, { pane: "volume", label: "Vol MA(20)" }, "line");
    renderPaneTitles(ctx, [pane], dl, DARK_THEME, 11);
    const texts = (ctx.fillText as unknown as { mock: { calls: [string][] } }).mock.calls.map(
      ([t]) => t,
    );
    expect(texts).toEqual(["Volume", "Vol MA(20)"]);
  });
});
