// @vitest-environment happy-dom
/**
 * Histogram series are drawn as bars. Only MACD's histogram was: PPO's and
 * Klinger's came out as a third line, and Weis Wave and Gap Analysis, typed
 * histogram, were drawn as lines. Weis Wave bars take the wave's direction,
 * gap-downs stand below zero, and a one-channel histogram keeps zero in its
 * range so the bars can be compared.
 *
 * Weis Wave and Gap Analysis are read by the colour of their bars, so the
 * bars take the theme's candle colours, not the faint volume colours, and
 * their legend and pane label take the up colour the bars are drawn in.
 */

import { beforeAll, describe, expect, it } from "vitest";
import type { DataLayer, InternalSeries } from "../core/data-layer";
import { defaultRegistry, type IntrospectionRule } from "../core/series-registry";
import { DARK_THEME } from "../core/types";
import { createChart } from "../index";
import { registerTrendCraftPresets } from "../presets";
import { computeSeriesRange } from "../renderer/range-calculator";
import { seriesColor } from "../renderer/series-color";
import { dispatchSeries } from "../renderer/series-dispatcher";
import { makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

beforeAll(() => {
  // The TrendCraft rules (PPO, Klinger, Weis Wave, Gap Analysis) go into the
  // shared registry when a chart registers them.
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () =>
    mockCtx();
  const el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 200, height: 200 });
  registerTrendCraftPresets(chart);
  chart.destroy();
  el.remove();
});

function series(values: unknown[], channelColors?: Record<string, string>): InternalSeries {
  return {
    id: "s",
    paneId: "sub",
    scaleId: "right",
    type: "histogram",
    config: { type: "histogram", ...(channelColors ? { channelColors } : {}) },
    data: values.map((value, i) => ({ time: i + 1, value })) as InternalSeries["data"],
    visible: true,
  };
}

const dataLayer = { candles: [] } as unknown as DataLayer;
const priceScale = makePriceScale(400, -10, 10);
const zeroY = priceScale.priceToY(0);

/** Every filled rect, with the colour it was filled in. */
function bars(s: InternalSeries) {
  const ctx = mockCtx();
  let fill = "";
  const out: { color: string; y: number; h: number }[] = [];
  Object.defineProperty(ctx, "fillStyle", {
    set: (v: string) => {
      fill = v;
    },
    get: () => fill,
  });
  (ctx as unknown as { fillRect: (...a: number[]) => void }).fillRect = (_x, y, _w, h) =>
    out.push({ color: fill, y, h });
  dispatchSeries(ctx, s, makeTimeScale(2, 200), priceScale, dataLayer, 200, DARK_THEME);
  return out;
}

const HIST = { histogramUp: "#00ff00", histogramDown: "#ff0000" };

describe("histogram series are drawn as bars", () => {
  it("draws PPO's histogram as bars", () => {
    const s = series(
      [
        { ppo: 1, signal: 0.5, histogram: 0.5 },
        { ppo: 0.2, signal: 0.5, histogram: -0.3 },
      ],
      HIST,
    );
    expect(bars(s).map((b) => b.color)).toEqual(["#00ff00", "#ff0000"]);
  });

  it("draws Klinger's histogram as bars", () => {
    const s = series(
      [
        { kvo: 1, signal: 0.5, histogram: 0.5 },
        { kvo: 0.2, signal: 0.5, histogram: -0.3 },
      ],
      HIST,
    );
    expect(bars(s).map((b) => b.color)).toEqual(["#00ff00", "#ff0000"]);
  });

  it("colours Weis Wave bars by the wave's direction, all above zero", () => {
    const s = series([
      { waveVolume: 5, direction: "up" },
      { waveVolume: 7, direction: "down" },
    ]);
    const drawn = bars(s);
    expect(drawn.map((b) => b.color)).toEqual([DARK_THEME.upColor, DARK_THEME.downColor]);
    for (const b of drawn) expect(b.y + b.h).toBeCloseTo(zeroY);
  });

  it("puts gap-downs below zero", () => {
    const s = series([
      { type: "up", gapPercent: 2, classification: "full", filled: false },
      { type: "down", gapPercent: 3, classification: "full", filled: false },
    ]);
    const [up, down] = bars(s);
    expect(up.y + up.h).toBeCloseTo(zeroY);
    expect(up.color).toBe(DARK_THEME.upColor);
    expect(down.y).toBeCloseTo(zeroY);
    expect(down.color).toBe(DARK_THEME.downColor);
  });

  it("fills every Weis Wave bar with an explicit color", () => {
    const s = series([
      { waveVolume: 5, direction: "up" },
      { waveVolume: 7, direction: "down" },
    ]);
    s.config.color = "#123456";
    expect(bars(s).map((b) => b.color)).toEqual(["#123456", "#123456"]);
  });

  it.each([
    ["Weis Wave", { waveVolume: 5, direction: "up" }],
    ["Gap Analysis", { type: "up", gapPercent: 2, classification: "full", filled: false }],
  ])("gives %s's legend the up colour its bars are drawn in", (_name, value) => {
    const rule = defaultRegistry.detect([{ time: 1, value }]);
    expect(rule?.seriesType).toBe("histogram");
    expect(seriesColor({ type: "histogram" }, DARK_THEME, rule)).toBe(DARK_THEME.upColor);
    expect(seriesColor({ type: "histogram", color: "#123456" }, DARK_THEME, rule)).toBe("#123456");
  });

  it("keeps the volume colour for a plain number histogram's legend", () => {
    const rule = defaultRegistry.detect([{ time: 1, value: 5 }]);
    expect(seriesColor({ type: "histogram" }, DARK_THEME, rule)).toBe(DARK_THEME.volumeUp);
  });

  it("keeps the volume colour for MACD's legend without channel colours", () => {
    const rule = defaultRegistry.detect([
      { time: 1, value: { macd: 1, signal: 0.5, histogram: 0.5 } },
    ]);
    expect(rule?.name).toBe("macd");
    expect(seriesColor({ type: "histogram" }, DARK_THEME, rule)).toBe(DARK_THEME.volumeUp);
  });

  it("keeps the volume colours for a user rule's one-channel histogram", () => {
    const rule: IntrospectionRule = {
      name: "myWave",
      test: (v) => typeof v === "object" && v !== null && "size" in v,
      seriesType: "histogram",
      defaultPane: "sub",
      decompose: (v) => ({ value: (v as { size: number }).size }),
    };
    const s = series([{ size: 5 }, { size: -3 }]);
    s._rule = rule;
    expect(bars(s).map((b) => b.color)).toEqual([DARK_THEME.volumeUp, DARK_THEME.volumeDown]);
    expect(seriesColor({ type: "histogram" }, DARK_THEME, rule)).toBe(DARK_THEME.volumeUp);
  });

  it("keeps zero in a one-channel histogram's range", () => {
    const s = series([
      { waveVolume: 500, direction: "up" },
      { waveVolume: 700, direction: "down" },
    ]);
    expect(computeSeriesRange(s, 0, 2)).toEqual([0, 700]);
  });
});
