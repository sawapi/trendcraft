// @vitest-environment happy-dom
/**
 * Fractal markers point the way of the swing they mark: an up fractal (a
 * swing high) is an up-pointing triangle above the bar in the up-candle
 * colour ("@up"), a down fractal (a swing low) a down-pointing triangle below
 * it in the down-candle colour ("@down"). The legend names both, each with
 * its own colour.
 */

import { indicatorPresets } from "trendcraft";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { DARK_THEME } from "../core/types";
import { createChart } from "../index";
import { connectIndicators } from "../integration/connect-indicators";
import { registerTrendCraftPresets } from "../presets";

type Call = { op: string; args: unknown[]; fill: string };
const calls: Call[] = [];

beforeAll(() => {
  // happy-dom has no canvas: record the path calls with the fill colour in
  // force when each was made.
  let fill = "#000000";
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "canvas") return null;
        if (prop === "fillStyle" || prop === "strokeStyle") return fill;
        if (prop === "measureText") return () => ({ width: 0 }) as TextMetrics;
        return (...args: unknown[]) => {
          calls.push({ op: String(prop), args, fill });
        };
      },
      set: (_t, prop, value) => {
        if (prop === "fillStyle" && typeof value === "string") fill = value.toLowerCase();
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});

/** Deterministic daily candles */
const candles = (() => {
  let s = 11;
  const rand = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
  let close = 100;
  return Array.from({ length: 120 }, (_, i) => {
    const open = close;
    close = Math.max(1, close + (rand() - 0.5) * 4);
    return {
      time: Date.UTC(2024, 0, 1) + i * 86_400_000,
      open,
      high: Math.max(open, close) + rand() * 2,
      low: Math.min(open, close) - rand() * 2,
      close,
      volume: 1000,
    };
  });
})();

type Triangle = { fill: string; apexY: number; baseY: number };

/** Filled triangles drawn as moveTo(apex) → lineTo → lineTo → closePath → fill */
function triangles(): Triangle[] {
  const out: Triangle[] = [];
  for (let k = 0; k + 4 < calls.length; k++) {
    const [m, a, b, c, f] = calls.slice(k, k + 5);
    if (m.op !== "moveTo" || a.op !== "lineTo" || b.op !== "lineTo") continue;
    if (c.op !== "closePath" || f.op !== "fill") continue;
    const [ax, ay] = m.args as number[];
    const [lx, ly] = a.args as number[];
    const [rx, ry] = b.args as number[];
    // A marker triangle: apex centred over a level base.
    if (ly !== ry || Math.abs(ax - (lx + rx) / 2) > 1e-9) continue;
    out.push({ fill: f.fill, apexY: ay, baseY: ly });
  }
  return out;
}

let el: HTMLElement | undefined;
afterEach(() => el?.remove());

function mount() {
  el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 800, height: 400, legend: true });
  registerTrendCraftPresets(chart);
  chart.setCandles(candles);
  const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
  conn.add("fractals");
  calls.length = 0;
  (chart as unknown as { _render: () => void })._render();
  return { chart, el };
}

describe("fractal markers", () => {
  /**
   * 21 bars whose highs peak once at bar 10 and whose lows rise throughout
   * (one up fractal, no down fractal), or the mirror image (one down
   * fractal, no up fractal).
   */
  function oneFractal(kind: "up" | "down") {
    return Array.from({ length: 21 }, (_, i) => {
      const peak = 20 - Math.abs(i - 10);
      const mid = kind === "up" ? 100 + peak : 100 - peak;
      const drift = kind === "up" ? i * 0.01 : -i * 0.01;
      const high = kind === "up" ? mid + 1 : 102 + drift;
      const low = kind === "up" ? 90 + drift : mid - 1;
      return {
        time: Date.UTC(2024, 0, 1) + i * 86_400_000,
        open: (high + low) / 2,
        high,
        low,
        close: (high + low) / 2,
        volume: 1000,
      };
    });
  }

  function drawOnly(data: typeof candles) {
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400 });
    registerTrendCraftPresets(chart);
    chart.setCandles(data);
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles: data });
    conn.add("fractals");
    calls.length = 0;
    (chart as unknown as { _render: () => void })._render();
    chart.destroy();
    return triangles();
  }

  it("draws an up fractal as a green triangle pointing up", () => {
    const drawn = drawOnly(oneFractal("up"));
    expect(drawn).toHaveLength(1);
    expect(drawn[0].fill).toBe("#26a69a");
    // Canvas y grows downward: an up-pointing apex sits above its base.
    expect(drawn[0].apexY).toBeLessThan(drawn[0].baseY);
  });

  it("draws a down fractal as a red triangle pointing down", () => {
    const drawn = drawOnly(oneFractal("down"));
    expect(drawn).toHaveLength(1);
    expect(drawn[0].fill).toBe("#ef5350");
    expect(drawn[0].apexY).toBeGreaterThan(drawn[0].baseY);
  });

  it("names both fractals in the legend, each with its own colour", () => {
    const { chart, el } = mount();
    const row = el.querySelector(".tc-legend-btn");
    expect(row?.textContent).toContain("Up fractal");
    expect(row?.textContent).toContain("Down fractal");
    const dots = [...(row?.querySelectorAll(".tc-legend-dot") ?? [])].map(
      (d) => d.getAttribute("style") ?? "",
    );
    expect(dots).toHaveLength(2);
    expect(dots[0]).toContain("#26a69a");
    expect(dots[1]).toContain("#ef5350");
    chart.destroy();
  });

  it("follows the theme's candle colours, in the triangles and the legend", () => {
    el = document.createElement("div");
    document.body.appendChild(el);
    const theme = { ...DARK_THEME, upColor: "#2962ff", downColor: "#ff6d00" };
    const chart = createChart(el, { width: 800, height: 400, legend: true, theme });
    registerTrendCraftPresets(chart);
    chart.setCandles(candles);
    connectIndicators(chart, { presets: indicatorPresets, candles }).add("fractals");
    calls.length = 0;
    (chart as unknown as { _render: () => void })._render();
    const fills = new Set(triangles().map((t) => t.fill));
    const dots = [...el.querySelectorAll(".tc-legend-btn .tc-legend-dot")].map(
      (d) => d.getAttribute("style") ?? "",
    );
    chart.destroy();
    expect(fills).toEqual(new Set(["#2962ff", "#ff6d00"]));
    expect(dots).toHaveLength(2);
    expect(dots[0]).toContain("#2962ff");
    expect(dots[1]).toContain("#ff6d00");
  });

  it("draws the triangles in colours the series is given", () => {
    el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400 });
    registerTrendCraftPresets(chart);
    chart.setCandles(candles);
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
    conn.add("fractals", {
      series: { channelColors: { upPrice: "#0000ff", downPrice: "#ff00ff" } },
    } as never);
    calls.length = 0;
    (chart as unknown as { _render: () => void })._render();
    const fills = new Set(triangles().map((t) => t.fill));
    expect(fills).toEqual(new Set(["#0000ff", "#ff00ff"]));
    chart.destroy();
  });
});
