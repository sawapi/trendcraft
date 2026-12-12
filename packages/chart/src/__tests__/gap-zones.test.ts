// @vitest-environment happy-dom
/**
 * Gap Analysis draws its gaps on the price chart: each gap's price range,
 * from the close before it to the open of the gap bar, as a zone that runs
 * right until the gap is filled (to the chart's right edge while it is
 * open), in the up-candle colour for a gap up and the down-candle colour for
 * a gap down. A Gap Analysis series without any gap says so in its pane.
 */

import { indicatorPresets } from "trendcraft";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createChart } from "../index";
import { connectIndicators } from "../integration/connect-indicators";
import { gapZones } from "../plugins/gap-zones";
import { registerTrendCraftPresets } from "../presets";

type Call = { op: string; args: unknown[]; fill: string };
const calls: Call[] = [];

beforeAll(() => {
  // happy-dom has no canvas: record the calls with the fill colour in force.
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

const DAY = 86_400_000;
const bar = (i: number, open: number, close = open, high?: number, low?: number) => ({
  time: Date.UTC(2024, 0, 1) + i * DAY,
  open,
  high: high ?? Math.max(open, close) + 0.5,
  low: low ?? Math.min(open, close) - 0.5,
  close,
  volume: 1000,
});

/**
 * Flat at 100, a gap up to 105 at bar 10 filled at bar 20 (its low reaches
 * 100 again), then a gap down to 95 at bar 25 that stays open.
 */
const gapped = Array.from({ length: 40 }, (_, i) => {
  if (i < 10) return bar(i, 100);
  if (i < 20) return bar(i, 105);
  if (i === 20) return bar(i, 105, 100);
  if (i < 25) return bar(i, 100);
  return bar(i, 95);
});

const flat = Array.from({ length: 40 }, (_, i) => bar(i, 100));

const gaps = (data: readonly ReturnType<typeof bar>[], minGapPercent?: number) =>
  indicatorPresets.gapAnalysis.compute?.(data as never, { minGapPercent }) ?? [];

/**
 * A Gap Analysis series with a gap up at every bar but the first, built
 * directly: `gapAnalysis` itself checks each open gap on every bar, too slow
 * to run here on tens of thousands of open gaps.
 */
const allGapsUp = (data: readonly ReturnType<typeof bar>[]) =>
  data.map((c, i) => ({
    time: c.time,
    value:
      i === 0
        ? { type: null, gapPercent: 0, classification: null, filled: false }
        : { type: "up", gapPercent: 0.4, classification: "full", filled: false },
  }));

/** Rising every bar, each bar opening above the last close: every bar gaps up and none fills. */
const rising = (n: number) =>
  Array.from({ length: n }, (_, i) => bar(i, 100 + i, 100.5 + i, 100.7 + i, 99.9 + i));

let el: HTMLElement | undefined;
afterEach(() => el?.remove());

type Chart = ReturnType<typeof createChart>;
const render = (chart: Chart) => (chart as unknown as { _render: () => void })._render();

function open(data: typeof gapped, params?: Record<string, unknown>) {
  el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 800, height: 400 });
  registerTrendCraftPresets(chart);
  chart.setCandles(data);
  connectIndicators(chart, { presets: indicatorPresets, candles: data }).add("gapAnalysis", params);
  return chart;
}

/** A chart of `data` with a gap up at every bar ({@link allGapsUp}). */
function openAllGapsUp(data: typeof gapped) {
  el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 800, height: 400 });
  registerTrendCraftPresets(chart);
  chart.setCandles(data);
  const series = chart.addIndicator(allGapsUp(data));
  return { chart, series };
}

function draw(
  data: typeof gapped,
  after?: (chart: Chart) => void,
  params?: Record<string, unknown>,
) {
  const chart = open(data, params);
  after?.(chart);
  calls.length = 0;
  render(chart);
  chart.destroy();
  return calls.slice();
}

const UP_OPEN = "rgba(38,166,154,0.24)";
const UP_FILLED = "rgba(38,166,154,0.12)";
const DOWN_OPEN = "rgba(239,83,80,0.24)";
const DOWN_FILLED = "rgba(239,83,80,0.12)";

function zoneRects(drawn: Call[]) {
  return drawn
    .filter(
      (c) => c.op === "fillRect" && [UP_OPEN, UP_FILLED, DOWN_OPEN, DOWN_FILLED].includes(c.fill),
    )
    .map((c) => {
      const [x, y, w, h] = c.args as number[];
      return { fill: c.fill, x, y, w, h };
    });
}

describe("gap zones", () => {
  it("spans each gap from the bar before it to the bar that fills it", () => {
    const zones = gapZones(gapped, gaps(gapped));
    expect(zones).toEqual([
      { side: "up", startIndex: 9, endIndex: 20, top: 105, bottom: 100, filled: true },
      { side: "down", startIndex: 24, endIndex: 39, top: 100, bottom: 95, filled: false },
    ]);
  });

  it("draws a filled gap up in the up colour and an open gap down in the down colour", () => {
    const rects = zoneRects(draw(gapped));
    expect(rects.map((r) => r.fill)).toEqual([UP_FILLED, DOWN_OPEN]);
    const [up, down] = rects;
    // The gap up (100 → 105) sits above the gap down (95 → 100), canvas y
    // growing downward, and the two meet at 100.
    expect(up.y + up.h).toBeCloseTo(down.y, 6);
    expect(up.h).toBeCloseTo(down.h, 6);
    // The filled gap stops at its fill bar, 11 bars on; the open one runs on
    // to the right edge, past the last bar (15 bars on).
    expect(down.w).toBeGreaterThan((up.w / 11) * 15);
  });

  it("closes an open gap once a new bar fills it", () => {
    const rects = zoneRects(
      draw(gapped, (chart) => chart.updateCandle(bar(40, 95, 99, 100.2, 94.5))),
    );
    expect(rects.map((r) => r.fill)).toEqual([UP_FILLED, DOWN_FILLED]);
  });

  it("says so when the series has no gaps", () => {
    const drawn = draw(flat);
    expect(zoneRects(drawn)).toEqual([]);
    expect(drawn.some((c) => c.op === "fillText" && c.args[0] === "No gaps found")).toBe(true);
    expect(draw(gapped).some((c) => c.op === "fillText" && c.args[0] === "No gaps found")).toBe(
      false,
    );
  });

  it("finds the same zones in one pass as by scanning each gap forward", () => {
    // Random walk with frequent gaps both ways, many of them filled later.
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let close = 100;
    const data = Array.from({ length: 600 }, (_, i) => {
      const open = close + (rnd() - 0.5) * 6;
      close = open + (rnd() - 0.5) * 4;
      return bar(i, open, close, Math.max(open, close) + rnd(), Math.min(open, close) - rnd());
    });
    const series = gaps(data, 0);
    const expected = series.flatMap((point, i) => {
      const side = (point.value as { type: "up" | "down" | null }).type;
      if (!side || i < 1) return [];
      const level = data[i - 1].close;
      let end = i;
      while (
        end < data.length &&
        !(side === "up" ? data[end].low <= level : data[end].high >= level)
      )
        end++;
      const filled = end < data.length;
      return [
        {
          side,
          startIndex: i - 1,
          endIndex: filled ? end : data.length - 1,
          top: Math.max(level, data[i].open),
          bottom: Math.min(level, data[i].open),
          filled,
        },
      ];
    });
    expect(expected.some((z) => z.filled)).toBe(true);
    expect(expected.some((z) => !z.filled)).toBe(true);
    expect(gapZones(data, series)).toEqual(expected);
  });

  it("takes in 50,000 bars of open gaps in a single pass", () => {
    const data = rising(50_000);
    const series = allGapsUp(data);
    const t0 = performance.now();
    const zones = gapZones(data, series);
    const ms = performance.now() - t0;
    expect(zones).toHaveLength(49_999);
    expect(zones.every((z) => !z.filled)).toBe(true);
    // Scanning each open gap forward to the end took seconds here.
    expect(ms).toBeLessThan(1000);
  });

  it("draws only the latest 20 open gaps", () => {
    const rects = zoneRects(draw(rising(2000), undefined, { minGapPercent: 0 }));
    expect(rects).toHaveLength(20);
    expect(rects.every((r) => r.fill === UP_OPEN)).toBe(true);
  });

  it("on a live tick, reads only the new bars, not the whole history again", () => {
    // Count the lows read from the candles: the fill rule reads each bar's
    // low (gaps up) or high (gaps down).
    let lowReads = 0;
    const counted = rising(50_000).map((c) => {
      const { low, ...rest } = c;
      return Object.defineProperty(rest, "low", {
        enumerable: true,
        get: () => {
          lowReads++;
          return low;
        },
      }) as typeof c;
    });
    const { chart, series } = openAllGapsUp(counted);
    render(chart);
    expect(lowReads).toBeGreaterThan(50_000);
    lowReads = 0;
    for (let i = 0; i < 5; i++) {
      const last = counted.length + i;
      chart.updateCandle(bar(last, 100 + last, 100.5 + last, 100.7 + last, 99.9 + last));
      series.update({
        time: bar(last, 0).time,
        value: { type: "up", gapPercent: 0.4, classification: "full", filled: false },
      });
      render(chart);
    }
    chart.destroy();
    // The visible bars are read to draw them; the history is not swept again.
    expect(lowReads).toBeLessThan(5000);
  });

  it("follows a live bar that fills a gap and then moves back out of it", () => {
    const chart = open(gapped);
    render(chart);
    const fills = () => {
      calls.length = 0;
      render(chart);
      return zoneRects(calls).map((r) => r.fill);
    };
    chart.updateCandle(bar(40, 95, 99, 100.2, 94.5));
    expect(fills()).toEqual([UP_FILLED, DOWN_FILLED]);
    // The same bar, updated: its high is now under the close before the gap.
    chart.updateCandle(bar(40, 95, 96, 96.5, 94.5));
    expect(fills()).toEqual([UP_FILLED, DOWN_OPEN]);
    chart.updateCandle(bar(41, 96, 99, 100.1, 95.5));
    expect(fills()).toEqual([UP_FILLED, DOWN_FILLED]);
    chart.destroy();
  });

  it("starts over when the series gets new data", () => {
    const data = rising(100);
    const { chart, series } = openAllGapsUp(data);
    render(chart);
    // The same bars, now with no gap at all (as with a larger minimum gap).
    series.setData(gaps(data, 50));
    calls.length = 0;
    render(chart);
    chart.destroy();
    expect(zoneRects(calls)).toEqual([]);
  });
});
