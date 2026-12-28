/**
 * The price ranges the preset renderers give their pane.
 */

import { fractals, vsa } from "trendcraft";
import { describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import { RendererRegistry } from "../core/renderer-registry";
import { defaultRegistry } from "../core/series-registry";
import type { ChartInstance, DataPoint, PaneRect, SeriesType } from "../core/types";
import { registerTrendCraftPresets } from "../presets";
import { computePaneRange } from "../renderer/range-calculator";

const candles = Array.from({ length: 60 }, (_, i) => {
  const close = 100 + Math.sin(i / 3) * 10;
  return {
    time: Date.UTC(2024, 0, 1) + i * 86_400_000,
    open: close - 1,
    high: close + 2 + (i % 4),
    low: close - 3,
    close,
    volume: 1000 + (i % 5) * 300,
  };
});

/** The range of a pane of its own that holds only this series. */
function rangeOf(series: unknown): [number, number] {
  const registry = new RendererRegistry();
  const chart = {
    addRule: defaultRegistry.addRule.bind(defaultRegistry),
    addPreset: vi.fn(),
    registerRenderer: registry.registerRenderer.bind(registry),
    registerPrimitive: vi.fn(),
  } as unknown as ChartInstance;
  registerTrendCraftPresets(chart);
  const data = new DataLayer();
  data.addSeries(series as DataPoint<unknown>[], { pane: "own" }, "line" as SeriesType);
  const pane = { id: "own", config: { id: "own", flex: 1 } } as unknown as PaneRect;
  return computePaneRange(pane, 30, 60, candles, data.getSeriesForPane("own"), registry);
}

describe("preset renderers on a pane of their own", () => {
  it("VSA keeps zero, where its bars stand, in view", () => {
    const [min, max] = rangeOf(vsa(candles));
    expect(min).toBe(0);
    expect(max).toBeGreaterThan(1);
  });

  it("Fractals cover the marked prices", () => {
    const series = fractals(candles);
    const prices = series
      .slice(30)
      .flatMap(({ value }) => [value.upPrice, value.downPrice])
      .filter((p): p is number => p !== null);
    expect(prices.length).toBeGreaterThan(2);
    expect(rangeOf(series)).toEqual([Math.min(...prices), Math.max(...prices)]);
  });
});
