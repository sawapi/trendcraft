// @vitest-environment happy-dom
/**
 * Indicators whose output is a state per bar show the state, not only a
 * number: Volume Anomaly colours a flagged bar by its level, Volume Trend
 * puts a downtrend below zero and colours confirmation apart from
 * divergence, VSA colours each volume bar by the side its bar type points
 * to, and Volatility Regime draws the percentile its regime is classified by
 * over a background shaded by regime. The legend names the states and the
 * crosshair readout gives the state of the bar.
 */

import { indicatorPresets } from "trendcraft";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { defaultRegistry } from "../core/series-registry";
import { createChart, DARK_THEME, resolveThemeColor } from "../index";
import { connectIndicators } from "../integration/connect-indicators";
import { INDICATOR_PRESETS } from "../integration/indicator-presets";
import { registerTrendCraftPresets } from "../presets";

type Rect = { fill: string; x: number; y: number; w: number; h: number };
const rects: Rect[] = [];

beforeAll(() => {
  // happy-dom has no canvas: record each fillRect with the fill colour in
  // force when it was made.
  let fill = "#000000";
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "canvas") return null;
        if (prop === "fillStyle" || prop === "strokeStyle") return fill;
        if (prop === "measureText") return () => ({ width: 0 }) as TextMetrics;
        if (prop === "fillRect") {
          return (x: number, y: number, w: number, h: number) => rects.push({ fill, x, y, w, h });
        }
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

const DAY = 86_400_000;

/** Daily candles from per-bar close and volume, each bar's range `range(i)`. */
function bars(
  n: number,
  close: (i: number) => number,
  volume: (i: number) => number,
  range: (i: number) => number = () => 1,
) {
  return Array.from({ length: n }, (_, i) => {
    const c = close(i);
    const o = i === 0 ? c : close(i - 1);
    const r = range(i);
    return {
      time: Date.UTC(2024, 0, 1) + i * DAY,
      open: o,
      high: Math.max(o, c) + r / 2,
      low: Math.min(o, c) - r / 2,
      close: c,
      volume: volume(i),
    };
  });
}

let el: HTMLElement | undefined;
afterEach(() => el?.remove());

function mount(
  candles: ReturnType<typeof bars>,
  id: string,
  series?: Record<string, unknown>,
  params: Record<string, unknown> = {},
) {
  el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 800, height: 400, legend: true });
  registerTrendCraftPresets(chart);
  chart.setCandles(candles);
  const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
  conn.add(id, { ...params, ...(series ? { series } : {}) } as never);
  rects.length = 0;
  (chart as unknown as { _render: () => void })._render();
  return { chart, el };
}

const fills = () => new Set(rects.map((r) => r.fill));
const count = (fill: string) => rects.filter((r) => r.fill === fill).length;
/** A theme colour token as the default dark theme draws it, lower-cased. */
const themed = (token: string) => resolveThemeColor(token, DARK_THEME).toLowerCase();
const legend = (root: HTMLElement) =>
  [...root.querySelectorAll(".tc-legend-btn")].map((b) => b.textContent ?? "").join(" | ");
const frame = () => new Promise((r) => setTimeout(r, 40));

async function readout(
  chart: ReturnType<typeof createChart>,
  root: HTMLElement,
  time: number,
): Promise<string> {
  chart.setCrosshair(time);
  await frame();
  return [...root.querySelectorAll(".tc-info")].map((n) => n.textContent ?? "").join(" | ");
}

describe("Volume Anomaly", () => {
  // Steady volume with one spike at bar 30.
  const candles = bars(
    40,
    (i) => 100 + Math.sin(i / 3),
    (i) => (i === 30 ? 4000 : 1000 + (i % 3) * 10),
  );

  it("draws a flagged bar in the colour of its level", () => {
    const { chart } = mount(candles, "volumeAnomaly");
    expect(fills()).toContain("#d81b60");
    chart.destroy();
  });

  it("keeps the default colour of a level a partial channelColors leaves out", () => {
    const { chart } = mount(candles, "volumeAnomaly", { channelColors: { high: "#00cc01" } });
    expect(fills()).toContain("#d81b60");
    chart.destroy();
  });

  it("leaves out the warm-up bars, which have no average yet", () => {
    mount(candles, "volumeAnomaly").chart.destroy();
    const rule = defaultRegistry.detect([
      {
        time: 1,
        value: { volume: 1, avgVolume: 1, ratio: 1, isAnomaly: false, level: null, zScore: null },
      },
    ]);
    expect(rule?.name).toBe("volumeAnomaly");
    const parts = rule?.decompose({
      volume: 1,
      avgVolume: 1,
      ratio: 1,
      isAnomaly: false,
      level: null,
      zScore: null,
    } as never);
    expect(Object.values(parts ?? {})).toEqual([null]);
  });

  it("draws a threshold line and names the levels in the legend", () => {
    const { chart, el } = mount(candles, "volumeAnomaly");
    expect(INDICATOR_PRESETS.get("volumeAnomaly")?.referenceLines).toEqual([2]);
    expect(legend(el)).toContain("High");
    expect(legend(el)).toContain("Extreme");
    chart.destroy();
  });

  it("gives the bar's ratio and level in the readout", async () => {
    const { chart, el } = mount(candles, "volumeAnomaly");
    const text = await readout(chart, el, candles[30].time);
    expect(text).toMatch(/× average/);
    expect(text).toContain("extreme");
    chart.destroy();
  });
});

describe("Volume Trend", () => {
  // Price falling 1% a bar throughout.
  const falling = (i: number) => 100 * 0.99 ** i;

  it("puts a downtrend below zero", () => {
    mount(
      bars(40, falling, () => 1000),
      "volumeTrend",
    ).chart.destroy();
    const value = {
      priceTrend: "down",
      volumeTrend: "up",
      isConfirmed: true,
      hasDivergence: false,
      confidence: 40,
    };
    const rule = defaultRegistry.detect([{ time: 1, value }]);
    expect(Object.values(rule?.decompose(value as never) ?? {})).toEqual([-40]);
  });

  it("colours confirmation apart from divergence", () => {
    const series = { channelColors: { up: "#00aa01", down: "#00aa02", divergence: "#00aa03" } };
    // Volume rising with the fall confirms it ...
    let drawn = mount(
      bars(40, falling, (i) => 1000 * 1.05 ** i),
      "volumeTrend",
      series,
    );
    expect(fills()).toContain("#00aa02");
    expect(fills()).not.toContain("#00aa03");
    drawn.chart.destroy();
    // ... and volume falling with it diverges.
    drawn = mount(
      bars(40, falling, (i) => 1000 * 0.95 ** i),
      "volumeTrend",
      series,
    );
    expect(fills()).toContain("#00aa03");
    expect(fills()).not.toContain("#00aa02");
    drawn.chart.destroy();
  });

  it("keeps the default colour of a state a partial channelColors leaves out", () => {
    // The candles are drawn in the down colour too, so the bars are counted
    // against the preset's own colours.
    const candles = bars(40, falling, (i) => 1000 * 1.05 ** i);
    mount(candles, "volumeTrend").chart.destroy();
    const preset = count(themed("@down"));
    mount(candles, "volumeTrend", { channelColors: { divergence: "#ffffff" } }).chart.destroy();
    expect(count(themed("@down"))).toBe(preset);
    expect(fills()).not.toContain("#ffffff");
  });

  it("names the states in the legend and the readout", async () => {
    const candles = bars(40, falling, (i) => 1000 * 1.05 ** i);
    const { chart, el } = mount(candles, "volumeTrend");
    expect(legend(el)).toContain("Confirmed down");
    expect(legend(el)).toContain("Divergence");
    expect(await readout(chart, el, candles[35].time)).toContain("down · confirmed");
    chart.destroy();
  });
});

describe("VSA", () => {
  // A walk whose volume and range swing, so bars of every side turn up.
  const candles = bars(
    120,
    (i) => 100 + 6 * Math.sin(i / 5) + 2 * Math.sin(i * 1.7),
    (i) => 1000 * (1 + 0.9 * Math.sin(i * 2.3)),
    (i) => 1 + 0.8 * Math.sin(i * 1.1),
  );
  const series = {
    channelColors: {
      spread: "#2196f3",
      strength: "#00bb01",
      weakness: "#00bb02",
      climax: "#00bb03",
    },
  };

  it("colours each volume bar by the side its bar type points to", () => {
    const { chart } = mount(candles, "vsa", series);
    expect(fills()).toContain("#00bb01");
    expect(fills()).toContain("#00bb02");
    chart.destroy();
  });

  it("keeps the default colour of a side a partial channelColors leaves out", () => {
    // The candles are drawn in the candle colours too, so the bars are
    // counted against the preset's own colours.
    mount(candles, "vsa").chart.destroy();
    const preset = [count(themed("@up")), count(themed("@down")), count(themed("@neutral"))];
    mount(candles, "vsa", { channelColors: { spread: "#2196f3" } }).chart.destroy();
    expect([count(themed("@up")), count(themed("@down")), count(themed("@neutral"))]).toEqual(
      preset,
    );
  });

  it("leaves out the warm-up bars, which have no volume average or ATR yet", async () => {
    // Few enough bars that all are in view.
    const short = candles.slice(0, 40);
    const own = { channelColors: { ...series.channelColors, normal: "#00bb04" } };
    const { chart, el } = mount(short, "vsa", own);
    const drawn = ["#00bb01", "#00bb02", "#00bb03", "#00bb04"].reduce((n, c) => n + count(c), 0);
    // A 20-bar volume average starts at bar 19.
    expect(drawn).toBe(short.length - 19);
    const early = await readout(chart, el, short[5].time);
    expect(early).not.toMatch(/volume \d|spread \d/);
    expect(await readout(chart, el, short[19].time)).toMatch(/volume \d/);
    chart.destroy();
  });

  it("names the spread line and the sides in the legend", () => {
    const { chart, el } = mount(candles, "vsa");
    const text = legend(el);
    for (const name of ["Spread", "Strength", "Weakness"]) expect(text).toContain(name);
    chart.destroy();
  });

  it("gives the bar type in the readout", async () => {
    const { chart, el } = mount(candles, "vsa");
    const text = await readout(chart, el, candles[60].time);
    expect(text).toMatch(/spread \d/);
    expect(text).toMatch(/volume \d/);
    chart.destroy();
  });
});

describe("Volatility Regime", () => {
  // Quiet for 140 bars, then the range widens sharply: an extreme regime.
  const candles = bars(
    160,
    (i) => 100 + Math.sin(i / 4) * (i < 140 ? 0.5 : 6),
    () => 1000,
    (i) => (i < 140 ? 0.5 : 8),
  );

  it("plots the percentile the regime is classified by", () => {
    mount(candles, "volatilityRegime").chart.destroy();
    const value = {
      regime: "normal",
      atrPercentile: 80,
      bandwidthPercentile: 40,
      historicalVol: null,
      atr: 1,
      bandwidth: 1,
      confidence: 0.6,
    };
    const rule = defaultRegistry.detect([{ time: 1, value }]);
    expect(rule?.name).toBe("volatilityRegime");
    expect(Object.values(rule?.decompose(value as never) ?? {})).toEqual([60]);
  });

  it("shades the pane by regime, with the thresholds as reference lines", () => {
    const { chart } = mount(candles, "volatilityRegime");
    // Extreme (#D81B60) at 0.16 alpha.
    const shade = rects.filter((r) => r.fill === "rgba(216,27,96,0.16)");
    expect(shade.length).toBeGreaterThan(0);
    expect(INDICATOR_PRESETS.get("volatilityRegime")?.referenceLines).toEqual([25, 75, 95]);
    expect(INDICATOR_PRESETS.get("volatilityRegime")?.yRange).toEqual([0, 100]);
    chart.destroy();
  });

  it("keeps the default colour of a regime a partial channelColors leaves out", () => {
    const { chart } = mount(candles, "volatilityRegime", {
      channelColors: { percentile: "#123456" },
    });
    expect(rects.some((r) => r.fill === "rgba(216,27,96,0.16)")).toBe(true);
    chart.destroy();
  });

  it("names the percentile line and the regimes in the readout and the legend", async () => {
    const { chart, el } = mount(candles, "volatilityRegime");
    expect(legend(el)).toContain("Percentile");
    expect(legend(el)).toContain("Extreme");
    expect(await readout(chart, el, candles[150].time)).toContain("extreme");
    chart.destroy();
  });
});
