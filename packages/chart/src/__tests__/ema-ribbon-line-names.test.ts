// @vitest-environment happy-dom
/**
 * The EMA Ribbon's lines were one legend swatch under "EMA Ribbon" and read
 * as `ema1` … `ema5` under the crosshair, so a reader could not tell which
 * line was which period. The series now names its periods in its label and
 * each line in `__meta.lineLabels`, which the chart takes as the line names.
 */

import { emaRibbon, indicatorPresets } from "trendcraft";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { defaultRegistry } from "../core/series-registry";
import { DARK_THEME } from "../core/types/theme";
import { createChart } from "../index";
import { connectIndicators } from "../integration/connect-indicators";
import { metaChannelLabels } from "../integration/meta-line-labels";
import { registerTrendCraftPresets } from "../presets";

const candles = Array.from({ length: 200 }, (_, i) => {
  const close = 100 + 8 * Math.sin(i / 6) + 3 * Math.sin(i / 2.3) + i * 0.1;
  return {
    time: Date.UTC(2024, 0, 1) + i * 86_400_000,
    open: close - 0.4,
    high: close + 1.5,
    low: close - 1.5,
    close,
    volume: 1000 + i,
  };
});

beforeAll(() => {
  // happy-dom has no canvas; the legend only needs a context that keeps the
  // fill colour it is given.
  let fill = "#000000";
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "canvas") return null;
        if (prop === "fillStyle") return fill;
        if (prop === "measureText") return () => ({ width: 0 }) as TextMetrics;
        return () => {};
      },
      set: (_t, prop, value) => {
        if (prop === "fillStyle" && typeof value === "string") fill = value.toLowerCase();
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});

let el: HTMLElement | undefined;
afterEach(() => el?.remove());

function legend(add: (chart: ReturnType<typeof createChart>) => void): {
  label: string;
  lines: string[];
} {
  el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 800, height: 400, legend: true });
  registerTrendCraftPresets(chart);
  chart.setCandles(candles);
  add(chart);
  const lines = [...el.querySelectorAll(".tc-legend-ch")].map((l) => l.textContent ?? "");
  const button = el.querySelector(".tc-legend-btn");
  const label = (button?.textContent ?? "").slice(0, -lines.join("").length || undefined);
  chart.destroy();
  return { label, lines };
}

describe("EMA Ribbon line names", () => {
  it("names the periods and each line from the preset", () => {
    const { label, lines } = legend((chart) => {
      connectIndicators(chart, { presets: indicatorPresets, candles }).add("emaRibbon");
    });
    expect(label).toBe("EMA Ribbon(8, 13, 21, 34, 55)");
    expect(lines).toEqual(["EMA 8", "EMA 13", "EMA 21", "EMA 34", "EMA 55"]);
  });

  it("follows periods edited in the preset's fields", () => {
    const { label, lines } = legend((chart) => {
      connectIndicators(chart, { presets: indicatorPresets, candles }).add("emaRibbon", {
        period1: 5,
        period3: 20,
      });
    });
    expect(label).toBe("EMA Ribbon(5, 13, 20, 34, 55)");
    expect(lines).toEqual(["EMA 5", "EMA 13", "EMA 20", "EMA 34", "EMA 55"]);
  });

  it("names the lines of a ribbon added directly, shortest period first", () => {
    const { lines } = legend((chart) => {
      chart.addIndicator(emaRibbon(candles, { periods: [20, 5, 10] }));
    });
    expect(lines).toEqual(["EMA 5", "EMA 10", "EMA 20"]);
  });

  it("keeps the caller's own line names", () => {
    const { lines } = legend((chart) => {
      chart.addIndicator(emaRibbon(candles, { periods: [5, 10] }), {
        channelLabels: { ema1: "Fast", ema2: "Slow" },
      });
    });
    expect(lines).toEqual(["Fast", "Slow"]);
  });
});

describe("EMA Ribbon line colours", () => {
  it("gives each line its own colour, none of them a candle colour", () => {
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400, legend: true });
    registerTrendCraftPresets(chart);
    chart.setCandles(candles);
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
    // A series added first moves the ribbon to the next palette colour.
    conn.add("sma");
    conn.add("emaRibbon");
    const colors = [...el.querySelectorAll(".tc-legend-ch .tc-legend-dot")].map(
      (d) => d.getAttribute("style") ?? "",
    );
    chart.destroy();
    expect(colors).toHaveLength(5);
    expect(new Set(colors).size).toBe(5);
    for (const candle of [DARK_THEME.upColor, DARK_THEME.downColor]) {
      expect(colors).not.toContain(`background:${candle.toLowerCase()}`);
    }
  });
});

describe("metaChannelLabels: __meta.lineLabels", () => {
  const data = Object.defineProperty(
    candles.map((c) => ({ time: c.time, value: { upper: c.high, middle: c.close, lower: c.low } })),
    "__meta",
    { value: { overlay: true, label: "Band", lineLabels: ["Top", "Mid", "Bottom"] } },
  );

  it("keys the names by the channels the value splits into, in order", () => {
    expect(metaChannelLabels(data, defaultRegistry.detect(data))).toEqual({
      upper: "Top",
      middle: "Mid",
      lower: "Bottom",
    });
  });

  it("names no line when the names and the lines are not as many", () => {
    const short = Object.defineProperty([...data], "__meta", {
      value: { overlay: true, label: "Band", lineLabels: ["Top", "Mid"] },
    });
    expect(metaChannelLabels(short, defaultRegistry.detect(short))).toBeUndefined();
  });

  it("names the lines of a series added to the chart", () => {
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400, legend: true });
    chart.setCandles(candles);
    chart.addIndicator(data);
    const lines = [...el.querySelectorAll(".tc-legend-ch")].map((l) => l.textContent ?? "");
    chart.destroy();
    expect(lines).toEqual(["Top", "Mid", "Bottom"]);
  });
});
