// @vitest-environment happy-dom
/**
 * A legend swatch shows the colour the series is drawn in. Multi-line series
 * (bands, MACD, Ichimoku, DMI, …) carry `channelColors` and no `color`; their
 * swatch used to fall back to the theme text colour, a white or black dot that
 * matched none of their lines.
 */

import { indicatorPresets } from "trendcraft";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { InternalSeries } from "../core/data-layer";
import { DARK_THEME, LIGHT_THEME } from "../core/types/theme";
import { createChart, resolveThemeColor } from "../index";
import { connectIndicators } from "../integration/connect-indicators";
import { registerTrendCraftPresets } from "../presets";

beforeAll(() => {
  // happy-dom has no canvas. `fillStyle` keeps what it is given, so the
  // legend's colour sanitiser (a canvas round-trip) lets colours through
  // instead of blanking every swatch.
  const noop = () => {};
  let fill = "#000000";
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "canvas") return null;
        if (prop === "fillStyle") return fill;
        if (prop === "measureText") return () => ({ width: 0 }) as TextMetrics;
        return noop;
      },
      set: (_t, prop, value) => {
        if (prop === "fillStyle" && typeof value === "string") fill = value.toLowerCase();
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});

/** Deterministic daily candles with enough history for every preset */
const candles = (() => {
  let s = 7;
  const rand = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
  let close = 100;
  return Array.from({ length: 400 }, (_, i) => {
    const open = close;
    close = Math.max(1, close + (rand() - 0.5) * 4);
    return {
      time: Date.UTC(2024, 0, 1) + i * 86_400_000,
      open,
      high: Math.max(open, close) + rand() * 2,
      low: Math.min(open, close) - rand() * 2,
      close,
      volume: 1000 + Math.round(rand() * 1000),
    };
  });
})();

let el: HTMLElement | undefined;
afterEach(() => el?.remove());

function swatches(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".tc-legend-dot")].map(
    (d) => d.getAttribute("style") ?? "",
  );
}

describe("legend swatch colour", () => {
  const ids = Object.keys(indicatorPresets);

  it.each(ids)("%s is not drawn in the theme text colour", (id) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400, legend: true });
    registerTrendCraftPresets(chart);
    chart.setCandles(candles);
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
    conn.add(id);
    const styles = swatches(el);
    expect(styles.length, id).toBeGreaterThan(0);
    for (const style of styles) {
      expect(style, `${id}: ${style}`).toMatch(/background:\S/);
      expect(style, `${id}: ${style}`).not.toContain(`background:${DARK_THEME.text.toLowerCase()}`);
    }
    conn.disconnect();
    chart.destroy();
    vi.restoreAllMocks();
  });

  it("uses the first channel colour of a multi-line series, in either theme", () => {
    for (const theme of ["dark", "light"] as const) {
      el = document.createElement("div");
      document.body.appendChild(el);
      const chart = createChart(el, { width: 800, height: 400, legend: true, theme });
      chart.setCandles(candles);
      chart.addIndicator(
        candles.map((c) => ({
          time: c.time,
          value: { upper: c.high, middle: c.close, lower: c.low },
        })),
        { label: "Band", channelColors: { upper: "#123456", middle: "#abcdef", lower: "#123456" } },
      );
      const text = theme === "dark" ? DARK_THEME.text : LIGHT_THEME.text;
      const [style] = swatches(el);
      expect(style).toContain("background:#123456");
      expect(style).not.toContain(`background:${text.toLowerCase()}`);
      chart.destroy();
      el.remove();
    }
  });

  it("lists each named line of a series with its own swatch and name", () => {
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400, legend: true });
    chart.setCandles(candles);
    chart.addIndicator(
      candles.map((c) => ({ time: c.time, value: { highest: c.high, lowest: c.low } })),
      {
        label: "Range",
        channelColors: { highest: "#123456", lowest: "#abcdef" },
        channelLabels: { lowest: "Low", highest: "High" },
      },
    );
    const lines = [...el.querySelectorAll(".tc-legend-ch")];
    expect(lines.map((l) => l.textContent)).toEqual(["Low", "High"]);
    expect(lines.map((l) => l.querySelector(".tc-legend-dot")?.getAttribute("style"))).toEqual([
      "background:#abcdef",
      "background:#123456",
    ]);
    expect(el.querySelector(".tc-legend-btn")?.textContent).toBe("RangeLowHigh");
    chart.destroy();
  });

  it("names the lines in the toggle's accessible name", () => {
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400, legend: true });
    chart.setCandles(candles);
    chart.addIndicator(
      candles.map((c) => ({ time: c.time, value: { highest: c.high, lowest: c.low } })),
      { label: "Range", channelLabels: { highest: "High", lowest: "Low" } },
    );
    // The aria-label replaces the button text for screen readers.
    expect(el.querySelector(".tc-legend-btn")?.getAttribute("aria-label")).toBe(
      "Toggle Range (High, Low) visibility",
    );
    chart.destroy();
  });
});

describe("ATR Stops legend", () => {
  function atrStopsLegend(theme: "dark" | "light"): {
    names: string[];
    colors: (string | null | undefined)[];
  } {
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400, legend: true, theme });
    registerTrendCraftPresets(chart);
    chart.setCandles(candles);
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
    conn.add("atrStops");
    const lines = [...el.querySelectorAll(".tc-legend-ch")];
    const out = {
      names: lines.map((l) => l.textContent ?? ""),
      colors: lines.map((l) => l.querySelector(".tc-legend-dot")?.getAttribute("style")),
    };
    conn.disconnect();
    chart.destroy();
    el.remove();
    return out;
  }

  it.each(["dark", "light"] as const)(
    "names each line, stops in the loss colours and targets in the profit colours (%s)",
    (mode) => {
      const theme = mode === "dark" ? DARK_THEME : LIGHT_THEME;
      const { names, colors } = atrStopsLegend(mode);
      expect(names).toEqual(["Long stop", "Short stop", "Long target", "Short target"]);
      expect(colors).toEqual(
        ["@loss", "@lossSoft", "@profit", "@profitSoft"].map(
          (t) => `background:${resolveThemeColor(t, theme).toLowerCase()}`,
        ),
      );
    },
  );

  it("gives each swatch the colour its line is drawn in when only some lines have colours", () => {
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400, legend: true });
    registerTrendCraftPresets(chart);
    chart.setCandles(candles);
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
    conn.add("atrStops", { series: { channelColors: { longStop: "#ff0000" } } });
    const swatches = [...el.querySelectorAll(".tc-legend-ch .tc-legend-dot")].map((d) =>
      d.getAttribute("style"),
    );
    (chart as unknown as { _render: () => void })._render();
    const internal = chart as unknown as {
      _data: { getAllSeries: () => InternalSeries[] };
    };
    const drawn = internal._data
      .getAllSeries()
      .find((s) => s.config.channelLabels?.longStop)?._lineColors;
    expect(drawn?.size).toBe(4);
    const order = ["longStop", "shortStop", "longTP", "shortTP"];
    expect(swatches).toEqual(order.map((k) => `background:${drawn?.get(k)?.toLowerCase()}`));
    expect(swatches[0]).toBe("background:#ff0000");
    expect(new Set(swatches).size).toBe(4);
    conn.disconnect();
    chart.destroy();
  });

  it("recolours the line swatches when the theme changes", () => {
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400, legend: true, theme: "dark" });
    registerTrendCraftPresets(chart);
    chart.setCandles(candles);
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
    conn.add("atrStops");
    chart.setTheme("light");
    const first = el.querySelector(".tc-legend-ch .tc-legend-dot")?.getAttribute("style");
    expect(first).toBe(`background:${resolveThemeColor("@loss", LIGHT_THEME).toLowerCase()}`);
    conn.disconnect();
    chart.destroy();
  });
});

describe("Weis Wave and Gap Analysis legend", () => {
  it.each(["weisWave", "gapAnalysis"])(
    "gives %s's swatch the up candle colour its bars are drawn in",
    (id) => {
      el = document.createElement("div");
      document.body.appendChild(el);
      const chart = createChart(el, { width: 800, height: 400, legend: true });
      registerTrendCraftPresets(chart);
      chart.setCandles(candles);
      const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
      conn.add(id);
      expect(swatches(el)).toContain(`background:${DARK_THEME.upColor.toLowerCase()}`);
      expect(swatches(el)).not.toContain(`background:${DARK_THEME.volumeUp.toLowerCase()}`);
      conn.disconnect();
      chart.destroy();
    },
  );
});
