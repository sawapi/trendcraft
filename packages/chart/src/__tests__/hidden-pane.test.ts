// @vitest-environment happy-dom
/**
 * A pane whose every series is hidden keeps its place, but not its scale:
 * there is nothing to read against the ticks, the reference lines and the
 * crosshair's value, so they are not drawn. The pane keeps its title, dimmed.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BacktestResultData, PaneRect } from "../core/types";
import { registerBacktest } from "../features";
import type { CandleData, ChartInstance, PrimitivePlugin } from "../index";
import { createChart } from "../index";

type Text = { text: string; x: number; y: number; alpha: number };
let texts: Text[] = [];
/** Endpoints of the dashed and solid horizontal lines drawn */
let rows: { y: number; dashed: boolean }[] = [];

function recordingContext(): CanvasRenderingContext2D {
  let from = { x: 0, y: 0 };
  let dashed = false;
  const state: Record<string, unknown> = { globalAlpha: 1 };
  const calls: Record<string, unknown> = {
    measureText: (t: string) => ({ width: t.length * 6 }),
    fillText: (text: string, x: number, y: number) =>
      texts.push({ text, x, y, alpha: state.globalAlpha as number }),
    setLineDash: (d: number[]) => {
      dashed = d.length > 0;
    },
    moveTo: (x: number, y: number) => {
      from = { x, y };
    },
    lineTo: (x: number, y: number) => {
      if (from.y === y && x - from.x > 500) rows.push({ y, dashed });
    },
  };
  return new Proxy(state, {
    get: (t, prop: string) => calls[prop] ?? t[prop] ?? (() => {}),
    set: (t, prop: string, value) => {
      t[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const candles: CandleData[] = Array.from({ length: 60 }, (_, i) => ({
  time: Date.UTC(2024, 0, 1) + i * 86_400_000,
  open: 100,
  high: 106,
  low: 98,
  close: 101 + (i % 3),
  volume: 1000,
}));
const line = (k: number) => candles.map((c, i) => ({ time: c.time, value: 50 + k * (i % 7) }));

let el: HTMLElement;
let chart: ChartInstance;
type Internals = {
  _layout: { paneRects: PaneRect[] };
  _viewport: { state: Record<string, unknown> };
  _render(): void;
  _composeExportCanvas(): unknown;
};
const internals = () => chart as unknown as Internals;

beforeEach(() => {
  const ctx = recordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ctx) as never);
  el = document.createElement("div");
  document.body.appendChild(el);
  chart = createChart(el, { width: 800, height: 500, legend: true });
  chart.setCandles(candles);
});
afterEach(() => {
  chart.destroy();
  el.remove();
  vi.restoreAllMocks();
});

/** Draw a frame; return what falls inside the pane. */
function drawn(paneId: string) {
  texts = [];
  rows = [];
  internals()._render();
  const pane = internals()._layout.paneRects.find((p) => p.id === paneId) as PaneRect;
  const inside = (y: number) => y >= pane.y && y <= pane.y + pane.height;
  return {
    height: pane.height,
    axis: texts.filter((t) => t.x >= pane.width && inside(t.y)).map((t) => t.text),
    guides: rows.filter((r) => r.dashed && inside(r.y)).length,
    grid: rows.filter((r) => !r.dashed && inside(r.y)).length,
  };
}

const backtest: BacktestResultData = {
  initialCapital: 1000,
  finalCapital: 1060,
  totalReturnPercent: 6,
  tradeCount: 0,
  winRate: 0,
  maxDrawdown: 0,
  sharpeRatio: 0,
  profitFactor: 0,
  trades: [],
  equityCurve: candles.map((_, i) => 1000 + i),
  firstBarTime: candles[0].time as number,
  lastBarTime: candles[59].time as number,
};

/** The dimmed title of a pane, or undefined. */
const dimTitle = () =>
  [...el.querySelectorAll<HTMLElement>("span")].find((s) => s.style.opacity === "0.5")?.textContent;

const rsi = () =>
  chart.addIndicator(line(2), { label: "RSI", pane: "rsi", referenceLines: [52, 60] });

describe("a pane whose series are all hidden", () => {
  it("keeps its height, without ticks, grid rows and reference lines", () => {
    const handle = rsi();
    const before = drawn("rsi");
    expect(before.axis.length).toBeGreaterThan(0);
    expect(before.guides).toBe(2);

    handle.setVisible(false);
    expect(drawn("rsi")).toEqual({ height: before.height, axis: [], guides: 0, grid: 0 });
    handle.setVisible(true);
    expect(drawn("rsi")).toEqual(before);
  });

  it("shows its title dimmed, on the chart and in an exported image", () => {
    const handle = rsi();
    chart.addIndicator(line(3), { label: "Below", pane: "below" });
    drawn("rsi");
    expect(dimTitle()).toBeUndefined();
    handle.setVisible(false);
    drawn("rsi");
    expect(dimTitle()).toBe("RSI");

    texts = [];
    internals()._composeExportCanvas();
    expect(texts.find((t) => t.text === "RSI")?.alpha).toBe(0.5);
    // The titles of other panes are not dimmed.
    expect(texts.find((t) => t.text === "Volume")?.alpha).toBe(1);
    expect(texts.find((t) => t.text === "Below")?.alpha).toBe(1);
  });

  it("has no crosshair value", () => {
    const handle = rsi();
    const pane = () => internals()._layout.paneRects.find((p) => p.id === "rsi") as PaneRect;
    Object.assign(internals()._viewport.state, {
      crosshairIndex: 30,
      activePaneId: "rsi",
      mouseX: 300,
      mouseY: pane().y + 20,
    });
    const shown = drawn("rsi").axis.length;
    handle.setVisible(false);
    expect(shown).toBeGreaterThan(0);
    expect(drawn("rsi").axis).toEqual([]);
  });

  it("does not apply while one series is still shown", () => {
    const first = rsi();
    chart.addIndicator(line(3), { label: "Signal", pane: "rsi" });
    first.setVisible(false);
    const result = drawn("rsi");
    expect(result.axis.length).toBeGreaterThan(0);
    expect(result.guides).toBe(2);
    expect(dimTitle()).toBeUndefined();
  });

  it("does not apply to the price and volume panes", () => {
    const over = chart.addIndicator(line(1), { label: "MA", pane: "main" });
    const volumeMa = chart.addIndicator(line(1), { label: "Vol MA", pane: "volume" });
    over.setVisible(false);
    volumeMa.setVisible(false);
    expect(drawn("main").axis.length).toBeGreaterThan(0);
    expect(drawn("volume").axis.length).toBeGreaterThan(0);
    expect(dimTitle()).toBeUndefined();
  });

  it("drops the reference lines of the left scale too", () => {
    chart.setLayout({
      panes: [
        { id: "main", flex: 3 },
        { id: "dual", flex: 1, leftScale: { referenceLines: [52, 60] } },
      ],
    });
    const handle = chart.addIndicator(line(2), { label: "L", pane: "dual", scaleId: "left" });
    expect(drawn("dual").guides).toBe(2);
    handle.setVisible(false);
    expect(drawn("dual").guides).toBe(0);
  });

  it("does not apply to the equity pane while a backtest draws in it", () => {
    registerBacktest(chart);
    const handle = chart.addIndicator(line(1), { label: "Own", pane: "equity" });
    handle.setVisible(false);
    expect(drawn("equity").axis).toEqual([]);
    chart.addBacktest(backtest);
    expect(drawn("equity").axis.length).toBeGreaterThan(0);
    chart.removeBacktest();
    expect(drawn("equity").axis).toEqual([]);
  });

  it("keeps the scale for a plugin that draws in the pane", () => {
    const handle = rsi();
    handle.setVisible(false);
    const plugin = (pane: string): PrimitivePlugin => ({
      name: `zones-${pane}`,
      pane,
      zOrder: "below",
      defaultState: {},
      render: () => {},
    });
    chart.registerPrimitive(plugin("all"));
    expect(drawn("rsi").axis).toEqual([]);
    chart.registerPrimitive(plugin("rsi"));
    const result = drawn("rsi");
    expect(result.axis.length).toBeGreaterThan(0);
    expect(result.guides).toBe(2);
    expect(dimTitle()).toBe("RSI");
  });
});
