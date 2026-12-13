// @vitest-environment happy-dom
/**
 * Live mode keeps the bars a live source has not completed out of the
 * connection's history. A replay knows every candle up front; when they are
 * all passed as `candles`, indicators computed from the history must still
 * see only the bars played so far.
 */

import { createLiveCandle, indicatorPresets } from "trendcraft";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { DataLayer } from "../core/data-layer";
import type { CandleData } from "../core/types";
import { createChart } from "../index";
import { connectIndicators, type LiveSource } from "../integration/connect-indicators";
import type { SourceCandle } from "../integration/helpers";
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

/** Daily candles that swing by several percent, so zigzag has pivots. */
function makeCandles(count: number): CandleData[] {
  return Array.from({ length: count }, (_, i) => {
    const mid = 100 + 12 * Math.sin(i / 9) + 4 * Math.sin(i / 2.3);
    return {
      time: Date.UTC(2024, 0, 1) + i * 86_400_000,
      open: mid - 0.4,
      high: mid + 1.5,
      low: mid - 1.5,
      close: mid + 0.4,
      volume: 1000 + i,
    };
  });
}

function makeChart() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const chart = createChart(el, { width: 800, height: 400, animationDuration: 0 });
  registerTrendCraftPresets(chart);
  return chart;
}

function seriesData(chart: ReturnType<typeof createChart>, label: RegExp) {
  const data = (chart as unknown as { _data: DataLayer })._data;
  const s = data.getAllSeries().find((x) => label.test(x.config.label ?? ""));
  if (!s) throw new Error(`no series ${label}`);
  return s.data;
}

describe("connectIndicators with a replay's full candle array", () => {
  const candles = makeCandles(200);
  const SEED = 120;

  function connectReplay() {
    const live = createLiveCandle({});
    for (const c of candles.slice(0, SEED)) live.addCandle(c);
    const chart = makeChart();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // Every candle passed, as the replay example used to do.
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles, live });
    const warned = warn.mock.calls.length;
    warn.mockRestore();
    conn.add("zigzag");
    conn.add("highest");
    return { live, chart, conn, warned };
  }

  it("computes zigzag from the played bars only", () => {
    const { live, chart } = connectReplay();
    for (const c of candles.slice(SEED, SEED + 3)) live.addCandle(c);
    const played = candles.slice(0, SEED + 3);
    const preset = indicatorPresets.zigzag;
    const expected = preset.compute?.(played, preset.defaultParams) ?? [];
    const data = seriesData(chart, /zigzag/i);
    expect(data.map((p) => p.value)).toEqual(expected.map((p) => p.value));
  });

  it("keeps the history in time order and as long as the chart", () => {
    const { live, chart } = connectReplay();
    for (const c of candles.slice(SEED, SEED + 3)) live.addCandle(c);
    const data = seriesData(chart, /highest/i);
    expect(data).toHaveLength(SEED + 3);
    for (let i = 1; i < data.length; i++) expect(data[i].time).toBeGreaterThan(data[i - 1].time);
  });

  it("warns that the candles after the source's last completed one were left out", () => {
    expect(connectReplay().warned).toBe(1);
  });
});

describe("connectIndicators history order", () => {
  it("replaces an older completed candle by time and leaves out one it does not hold", () => {
    const candles = makeCandles(10);
    const handlers: {
      complete?: (p: { candle: SourceCandle; snapshot: Record<string, unknown> }) => void;
    } = {};
    const source = {
      completedCandles: candles,
      candle: null,
      snapshot: {},
      on(event: string, cb: never) {
        if (event === "candleComplete") handlers.complete = cb;
        return () => {};
      },
    } as unknown as LiveSource;
    let seen: number[] = [];
    const presets = {
      probe: {
        meta: { overlay: true, label: "Probe" },
        defaultParams: {},
        snapshotName: "probe",
        compute: (cs: SourceCandle[]) => {
          seen = cs.map((c) => c.time);
          return cs.map((c) => ({ time: c.time, value: c.close }));
        },
      },
    };
    const conn = connectIndicators(makeChart(), { presets, live: source });
    conn.add("probe");
    const times = candles.map((c) => c.time);

    // A correction of bar 5, after bar 9 completed.
    handlers.complete?.({ candle: { ...candles[5], close: 1 }, snapshot: {} });
    expect(seen).toEqual(times);

    // A bar between 5 and 6 the history never had.
    handlers.complete?.({ candle: { ...candles[5], time: candles[5].time + 1000 }, snapshot: {} });
    expect(seen).toEqual(times);
  });
});

describe("connectIndicators history from a host's own candles", () => {
  function probeSource(completed: SourceCandle[], forming: SourceCandle | null) {
    return {
      completedCandles: completed,
      candle: forming,
      snapshot: {},
      on() {
        return () => {};
      },
    } as unknown as LiveSource;
  }

  function connectProbe(
    source: LiveSource,
    candles: SourceCandle[],
    initHistory?: boolean,
  ): { seen: number[]; warned: number } {
    let seen: number[] = [];
    const presets = {
      probe: {
        meta: { overlay: true, label: "Probe" },
        defaultParams: {},
        snapshotName: "probe",
        compute: (cs: SourceCandle[]) => {
          seen = cs.map((c) => c.time);
          return cs.map((c) => ({ time: c.time, value: c.close }));
        },
      },
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const conn = connectIndicators(makeChart(), { presets, candles, live: source, initHistory });
    conn.add("probe");
    const warned = warn.mock.calls.length;
    warn.mockRestore();
    return { seen, warned };
  }

  it("keeps the host's candles when the source lags behind them", () => {
    const candles = makeCandles(100);
    // The source has completed bars 0-89; the REST history runs to 99.
    const { seen, warned } = connectProbe(probeSource(candles.slice(0, 90), null), candles, false);
    expect(seen).toEqual(candles.map((c) => c.time));
    expect(warned).toBe(0);
  });

  it("keeps the forming bar a history includes, without a warning", () => {
    const candles = makeCandles(100);
    // REST history 0-99, where 99 is the bar the source is still forming.
    const { seen, warned } = connectProbe(probeSource(candles.slice(0, 99), candles[99]), candles);
    expect(seen).toEqual(candles.map((c) => c.time));
    expect(warned).toBe(0);
  });
});
