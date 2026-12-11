// @vitest-environment happy-dom
/**
 * The Linear Regression Channel in live mode: it is one straight line over
 * the last `period` bars, so every completed bar moves the whole channel onto
 * the new last `period` bars. It has no incremental form, so the connection
 * recomputes it from the candles on each completed bar. It is drawn in its
 * own colour, apart from the Linear Regression Band beside it.
 */

import { createLiveCandle, indicatorPresets, linearRegression } from "trendcraft";
import { beforeAll, describe, expect, it } from "vitest";
import type { DataLayer } from "../core/data-layer";
import type { CandleData } from "../core/types";
import { createChart } from "../index";
import { connectIndicators } from "../integration/connect-indicators";
import { registerTrendCraftPresets } from "../presets";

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

/** Daily candles that rise, then fall, so the fitted slope changes sign. */
function makeCandles(count: number): CandleData[] {
  return Array.from({ length: count }, (_, i) => {
    const mid = i < 40 ? 100 + i * 0.8 + Math.sin(i) : 132 - (i - 40) * 1.2 + Math.cos(i);
    return {
      time: Date.UTC(2024, 0, 1) + i * 86_400_000,
      open: mid - 0.3,
      high: mid + 1,
      low: mid - 1,
      close: mid,
      volume: 1000,
    };
  });
}

type Channel = { upper: number | null; middle: number | null; lower: number | null };

function makeChart() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 800, height: 400, animationDuration: 0 });
  registerTrendCraftPresets(chart);
  return chart;
}

function seriesOf(chart: ReturnType<typeof createChart>) {
  return (chart as unknown as { _data: DataLayer })._data.getAllSeries();
}

describe("Linear Regression Channel in live mode", () => {
  it("moves onto the new last period bars after each completed bar", () => {
    const period = 20;
    const candles = makeCandles(60);
    const live = createLiveCandle({});
    for (const c of candles.slice(0, 30)) live.addCandle(c);

    const chart = makeChart();
    const conn = connectIndicators(chart, { presets: indicatorPresets, live });
    conn.add("linearRegressionChannel", { period });
    const channel = () => seriesOf(chart)[0].data as { time: number; value: Channel }[];

    for (let len = 31; len <= candles.length; len++) {
      live.addCandle(candles[len - 1]);
      const data = channel();
      expect(data).toHaveLength(len);

      const fit = linearRegression(candles.slice(0, len), { period, stdDev: 2 })[len - 1].value;
      if (!fit) throw new Error("no fit");
      const start = len - period;
      // Nothing before the last `period` bars, including the bar the
      // channel began on before this one completed.
      expect(data[start - 1].value.middle).toBeNull();
      // One straight line through the new window, ending on the new bar's fit
      expect(data[start].value.middle).toBeCloseTo(fit.intercept, 8);
      expect(data[len - 1].value.middle).toBeCloseTo(fit.value, 8);
      expect(data[len - 1].value.upper).toBeCloseTo(fit.upper, 8);
      expect(data[len - 1].value.lower).toBeCloseTo(fit.lower, 8);
      const mid = start + 7;
      expect(data[mid].value.middle).toBeCloseTo(fit.intercept + fit.slope * 7, 8);
    }
    conn.disconnect();
    chart.destroy();
  });

  it("is drawn in its own colour, apart from the band", () => {
    const live = createLiveCandle({});
    for (const c of makeCandles(60)) live.addCandle(c);
    const chart = makeChart();
    const conn = connectIndicators(chart, { presets: indicatorPresets, live });
    conn.add("linearRegression");
    conn.add("linearRegressionChannel", { period: 20 });
    const [band, channel] = seriesOf(chart);
    expect(band.config.color?.toLowerCase()).toBe("#ff5722");
    expect(channel.config.color?.toLowerCase()).toBe("#2962ff");
    conn.disconnect();
    chart.destroy();
  });
});
