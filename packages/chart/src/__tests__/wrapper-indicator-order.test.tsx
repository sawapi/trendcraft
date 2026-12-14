// @vitest-environment happy-dom
/**
 * React and Vue wrappers: an indicator entry replaced by a recomputed one
 * (a new array in the same place of the list) takes over the place of the
 * entry it replaces: its series and legend row, and its sub-pane with that
 * pane's height. Nothing else moves.
 */

import { cleanup, render } from "@testing-library/react";
import { mount } from "@vue/test-utils";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { defineComponent, h, nextTick, shallowRef } from "vue";
import {
  type IndicatorInput,
  useTrendChart as useReactTrendChart,
} from "../../react/useTrendChart";
import { useTrendChart as useVueTrendChart } from "../../vue/useTrendChart";
import type { ChartInstance, DataPoint } from "../core/types";
import { registerBacktest } from "../features/backtest";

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

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

const candles = [1, 2, 3].map((t) => ({
  time: t * 1000,
  open: 10,
  high: 12,
  low: 9,
  close: 11,
  volume: 100,
}));

type Entry = DataPoint<unknown>[] | IndicatorInput;

function entry(label: string, value: number, pane?: string): IndicatorInput {
  return {
    data: candles.map((c) => ({ time: c.time, value })),
    config: { label, ...(pane ? { pane } : {}) },
  };
}

function seriesLabels(chart: ChartInstance): string[] {
  return chart.getAllSeries().map((s) => s.label);
}

function legendLabels(host: Element): string[] {
  return [...host.querySelectorAll(".tc-legend-btn")].map((b) => b.textContent ?? "");
}

/** Label of the series in each pane, in pane order (sub-panes only) */
function subPaneLabels(chart: ChartInstance): string[] {
  const panes = (chart as unknown as { _layout: { config: { panes: { id: string }[] } } })._layout
    .config.panes;
  const series = chart.getAllSeries();
  return panes
    .filter((p) => p.id.startsWith("sub_"))
    .map((p) => series.find((s) => s.paneId === p.id)?.label ?? "?");
}

/** The three lists each case steps through, and the order each must show */
function cases() {
  const sma = entry("SMA", 11, "main");
  const rsi = entry("RSI", 50, "sub");
  const macd = entry("MACD", 1, "sub");
  const sma2 = entry("SMA", 12, "main");
  const rsi2 = entry("RSI", 55, "sub");
  return {
    initial: [sma, rsi, macd],
    replaceFirst: [sma2, rsi, macd],
    replaceMiddle: [sma2, rsi2, macd],
  };
}

describe("React useTrendChart: a replaced indicator keeps its place", () => {
  function Harness({
    indicators,
    onChart,
  }: {
    indicators: Entry[];
    onChart: (c: ChartInstance) => void;
  }) {
    const { containerRef, chart } = useReactTrendChart({
      candles,
      indicators,
      options: { legend: true },
    });
    if (chart) onChart(chart);
    return <div ref={containerRef} style={{ width: "800px", height: "400px" }} />;
  }

  it("keeps series, legend and sub-pane order", () => {
    const { initial, replaceFirst, replaceMiddle } = cases();
    let chart: ChartInstance | null = null;
    const onChart = (c: ChartInstance) => {
      chart = c;
    };
    const { container, rerender } = render(<Harness indicators={initial} onChart={onChart} />);
    if (!chart) throw new Error("no chart");
    const c = chart as ChartInstance;
    expect(seriesLabels(c)).toEqual(["SMA", "RSI", "MACD"]);
    const kept = c.getAllSeries()[2].id;

    rerender(<Harness indicators={replaceFirst} onChart={onChart} />);
    expect(seriesLabels(c)).toEqual(["SMA", "RSI", "MACD"]);
    expect(legendLabels(container)).toEqual(["SMA", "RSI", "MACD"]);

    rerender(<Harness indicators={replaceMiddle} onChart={onChart} />);
    expect(seriesLabels(c)).toEqual(["SMA", "RSI", "MACD"]);
    expect(legendLabels(container)).toEqual(["SMA", "RSI", "MACD"]);
    expect(subPaneLabels(c)).toEqual(["RSI", "MACD"]);
    // The entry that never changed kept its series
    expect(c.getAllSeries()[2].id).toBe(kept);
  });
});

describe("Vue useTrendChart: a replaced indicator keeps its place", () => {
  it("keeps series, legend and sub-pane order", async () => {
    const { initial, replaceFirst, replaceMiddle } = cases();
    const list = shallowRef<Entry[]>(initial);
    let chart: ChartInstance | null = null;
    const Harness = defineComponent({
      setup() {
        const r = useVueTrendChart({ candles, indicators: list, options: { legend: true } });
        return () => {
          if (r.chart.value) chart = r.chart.value;
          return h("div", { ref: r.containerRef, style: { width: "800px", height: "400px" } });
        };
      },
    });
    const wrapper = mount(Harness, { attachTo: document.body });
    await nextTick();
    if (!chart) throw new Error("no chart");
    const c = chart as ChartInstance;
    expect(seriesLabels(c)).toEqual(["SMA", "RSI", "MACD"]);
    const kept = c.getAllSeries()[2].id;

    list.value = replaceFirst;
    await nextTick();
    expect(seriesLabels(c)).toEqual(["SMA", "RSI", "MACD"]);
    expect(legendLabels(wrapper.element)).toEqual(["SMA", "RSI", "MACD"]);

    list.value = replaceMiddle;
    await nextTick();
    expect(seriesLabels(c)).toEqual(["SMA", "RSI", "MACD"]);
    expect(legendLabels(wrapper.element)).toEqual(["SMA", "RSI", "MACD"]);
    expect(subPaneLabels(c)).toEqual(["RSI", "MACD"]);
    expect(c.getAllSeries()[2].id).toBe(kept);
    wrapper.unmount();
  });
});

describe("React useTrendChart: nothing but the replaced entry moves", () => {
  const backtest = {
    initialCapital: 1000,
    finalCapital: 1100,
    totalReturn: 10,
    totalReturnPercent: 10,
    tradeCount: 0,
    winRate: 0,
    maxDrawdown: 0,
    sharpeRatio: 0,
    profitFactor: 0,
    avgHoldingDays: 0,
    trades: [],
    equityCurve: candles.map((c, i) => ({ time: c.time, equity: 1000 + i })),
  } as never;

  type Pane = { id: string; flex: number };
  const panesOf = (c: ChartInstance) =>
    (c as unknown as { _layout: { config: { panes: Pane[] } } })._layout.config.panes;
  /** Each pane as "label:flex", by the label of its first series */
  function paneLayout(c: ChartInstance): string[] {
    const series = c.getAllSeries();
    return panesOf(c).map((p) => {
      const s = series.find((x) => x.paneId === p.id);
      return `${s?.label ?? p.id}:${p.flex}`;
    });
  }
  const paneOf = (c: ChartInstance, label: string) =>
    panesOf(c).find((p) => p.id === c.getAllSeries().find((s) => s.label === label)?.paneId);

  function Harness({
    indicators,
    onChart,
  }: {
    indicators: Entry[];
    onChart: (c: ChartInstance) => void;
  }) {
    const { containerRef, chart } = useReactTrendChart({
      candles,
      indicators,
      backtest,
      features: [registerBacktest],
      options: { legend: true },
    });
    if (chart) onChart(chart);
    return <div ref={containerRef} style={{ width: "800px", height: "400px" }} />;
  }

  function setup(initial: Entry[]) {
    let chart: ChartInstance | null = null;
    const onChart = (c: ChartInstance) => {
      chart = c;
    };
    const r = render(<Harness indicators={initial} onChart={onChart} />);
    if (!chart) throw new Error("no chart");
    return {
      c: chart as ChartInstance,
      rerender: (list: Entry[]) => r.rerender(<Harness indicators={list} onChart={onChart} />),
    };
  }

  it("keeps the other panes, the equity pane and their heights", () => {
    const a = entry("A", 50, "sub");
    const b = entry("B", 1, "sub");
    const { c, rerender } = setup([a, b]);
    const before = paneLayout(c);
    expect(before.slice(-3).map((p) => p.split(":")[0])).toEqual(["A", "B", "equity"]);
    // The user resizes both indicator panes
    const paneA = paneOf(c, "A");
    const paneB = paneOf(c, "B");
    if (!paneA || !paneB) throw new Error("no pane");
    paneA.flex = 1.5;
    paneB.flex = 2;
    const after = paneLayout(c);

    rerender([entry("A", 51, "sub"), b]);
    expect(paneLayout(c)).toEqual(after);
    expect(seriesLabels(c).filter((l) => l === "A" || l === "B")).toEqual(["A", "B"]);
  });

  it("leaves series added through the chart where they are", () => {
    const a = entry("A", 50, "sub");
    const b = entry("B", 1, "sub");
    const { c, rerender } = setup([a, b]);
    c.addIndicator(entry("User", 1).data, { label: "User", pane: "sub" });
    const panes = paneLayout(c);
    const order = seriesLabels(c);

    rerender([a, entry("B", 2, "sub")]);
    expect(seriesLabels(c)).toEqual(order);
    expect(paneLayout(c)).toEqual(panes);
  });

  it("adds an inserted entry at the end, as before", () => {
    const a = entry("A", 50, "sub");
    const b = entry("B", 1, "sub");
    const { c, rerender } = setup([a, b]);
    rerender([a, entry("X", 9, "sub"), b]);
    expect(seriesLabels(c).filter((l) => l !== "Equity")).toEqual(
      expect.arrayContaining(["A", "B", "X"]),
    );
    const labels = seriesLabels(c);
    expect(labels.indexOf("X")).toBeGreaterThan(labels.indexOf("B"));
  });
});
