// @vitest-environment happy-dom
/**
 * A streamed indicator continues the line drawn from the connection's
 * history. The live source may keep fewer completed bars than that history
 * (`maxHistory`), so the indicator's live instance is warmed up from the
 * same history as the back-fill, not from what the source still holds.
 */

import { createLiveCandle, indicatorPresets, obv } from "trendcraft";
import { beforeAll, describe, expect, it } from "vitest";
import type { DataLayer } from "../core/data-layer";
import type { CandleData } from "../core/types";
import { createChart } from "../index";
import { connectIndicators, type IndicatorPresetEntry } from "../integration/connect-indicators";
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

/** Daily candles that rise and fall, with volume that varies by bar. */
function makeCandles(count: number): CandleData[] {
  return Array.from({ length: count }, (_, i) => {
    const mid = 100 + 12 * Math.sin(i / 9) + 4 * Math.sin(i / 2.3);
    const up = Math.sin(i * 1.7) > 0;
    return {
      time: Date.UTC(2024, 0, 1) + i * 86_400_000,
      open: up ? mid - 0.4 : mid + 0.4,
      high: mid + 1.5,
      low: mid - 1.5,
      close: up ? mid + 0.4 : mid - 0.4,
      volume: 1000 + ((i * 37) % 200),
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

describe("connectIndicators after the live source has trimmed its history", () => {
  const candles = makeCandles(160);
  const SEED = 120;
  const MAX = 40;

  /** A source that has dropped all but its last 40 completed bars. */
  function connect() {
    const live = createLiveCandle({ maxHistory: MAX });
    for (const c of candles.slice(0, SEED)) live.addCandle(c);
    expect(live.completedCandles).toHaveLength(MAX);
    const chart = makeChart();
    const conn = connectIndicators(chart, {
      presets: indicatorPresets,
      candles: candles.slice(0, SEED),
      live,
    });
    return { live, chart, conn };
  }

  it("continues OBV from the drawn line, not from the bars the source kept", () => {
    const { live, chart, conn } = connect();
    conn.add("obv");
    for (const c of candles.slice(SEED, SEED + 5)) live.addCandle(c);

    const expected = obv(candles.slice(0, SEED + 5));
    const data = seriesData(chart, /OBV/);
    for (let k = SEED - 1; k < SEED + 5; k++) {
      const point = data.find((p) => p.time === candles[k].time);
      expect(point?.value).toBe(expected[k].value);
    }
  });

  it("gives a value for a period longer than the bars the source kept", () => {
    const { live, chart, conn } = connect();
    conn.add("sma", { period: 60 });
    live.addCandle(candles[SEED]);

    const data = seriesData(chart, /SMA/);
    const last = data.find((p) => p.time === candles[SEED].time);
    const closes = candles.slice(SEED - 59, SEED + 1).map((c) => c.close);
    const mean = closes.reduce((a, b) => a + b, 0) / closes.length;
    expect(last?.value).toBeCloseTo(mean, 9);
  });
});

describe("connectIndicators in live mode after add() throws", () => {
  const candles = makeCandles(80);

  it("leaves nothing on the live source, so the name can be used again", () => {
    const live = createLiveCandle({});
    for (const c of candles.slice(0, 60)) live.addCandle(c);
    const chart = makeChart();
    const conn = connectIndicators(chart, { presets: indicatorPresets, live });

    // The batch MACD refuses a fast period above the slow one; the streaming
    // one does not.
    const refused = { snapshotName: "macd", fastPeriod: 30, slowPeriod: 26 };
    expect(() => conn.add("macd", refused)).toThrow(/fast/i);
    live.addCandle(candles[60]);
    expect(live.snapshot).not.toHaveProperty("macd");
    expect(conn.list()).toHaveLength(0);

    conn.add("macd", { snapshotName: "macd" });
    live.addCandle(candles[61]);
    expect(live.snapshot).toHaveProperty("macd");
    expect(seriesData(chart, /MACD/).at(-1)?.time).toBe(candles[61].time);
  });
});

describe("connectIndicators warm-up bounds", () => {
  const candles = makeCandles(130);

  it("does not warm up on bars a lagging source has not reached (initHistory: false)", () => {
    // The source knows 100 bars as warm-up history; the chart has 120.
    const live = createLiveCandle({ history: candles.slice(0, 100) });
    const chart = makeChart();
    chart.setCandles(candles.slice(0, 120));
    const conn = connectIndicators(chart, {
      presets: indicatorPresets,
      candles: candles.slice(0, 120),
      live,
      initHistory: false,
    });
    conn.add("obv");
    live.addCandle(candles[100]);
    const point = seriesData(chart, /OBV/).find((p) => p.time === candles[100].time);
    expect(point?.value).toBe(obv(candles.slice(0, 101))[100].value);
  });

  it("warms up a factory that ignores its state on the history", () => {
    const sma = indicatorPresets.sma as IndicatorPresetEntry;
    const custom: IndicatorPresetEntry = {
      ...sma,
      createFactory: (params) => {
        const make = sma.createFactory?.(params);
        if (!make) throw new Error("no factory");
        return (_state, history) => make(undefined, history);
      },
    };
    const live = createLiveCandle({ maxHistory: 40 });
    for (const c of candles.slice(0, 120)) live.addCandle(c);
    const chart = makeChart();
    const conn = connectIndicators(chart, {
      presets: { custom },
      candles: candles.slice(0, 120),
      live,
    });
    conn.add("custom", { period: 5 });
    live.addCandle(candles[120]);
    const point = seriesData(chart, /SMA/).find((p) => p.time === candles[120].time);
    const closes = candles.slice(116, 121).map((c) => c.close);
    expect(point?.value).toBeCloseTo(closes.reduce((a, b) => a + b, 0) / 5, 9);
  });

  it("does not warm up twice a factory whose state is undefined", () => {
    // The value is the number of bars the instance has taken in.
    const counting: IndicatorPresetEntry = {
      meta: { label: "Count", overlay: false },
      defaultParams: {},
      snapshotName: "count",
      createFactory: () => () => {
        let n = 0;
        return {
          next: () => ({ value: ++n }),
          peek: () => ({ value: n + 1 }),
          getState: () => undefined,
          get count() {
            return n;
          },
          get isWarmedUp() {
            return true;
          },
        };
      },
    };
    const live = createLiveCandle({});
    for (const c of candles.slice(0, 100)) live.addCandle(c);
    const chart = makeChart();
    const conn = connectIndicators(chart, {
      presets: { counting },
      candles: candles.slice(0, 100),
      live,
    });
    conn.add("counting");
    live.addCandle(candles[100]);
    const point = seriesData(chart, /Count/).find((p) => p.time === candles[100].time);
    expect(point?.value).toBe(101);
  });

  it("includes a bar the source completed before the connection heard of it", () => {
    const live = createLiveCandle({});
    for (const c of candles.slice(0, 100)) live.addCandle(c);
    const chart = makeChart();
    let conn: ReturnType<typeof connectIndicators> | null = null;
    let added = false;
    // Registered before the connection's own listener, so it runs first.
    live.on("candleComplete", () => {
      if (conn && !added) {
        added = true;
        conn.add("obv");
      }
    });
    conn = connectIndicators(chart, {
      presets: indicatorPresets,
      candles: candles.slice(0, 100),
      live,
    });
    live.addCandle(candles[100]);
    live.addCandle(candles[101]);
    const point = seriesData(chart, /OBV/).find((p) => p.time === candles[101].time);
    expect(point?.value).toBe(obv(candles.slice(0, 102))[101].value);
  });
});

/**
 * The live instance is restored from the state of one warmed up on the
 * history, so every streaming preset must come back from its own state:
 * restored after 80 bars, it gives the same values as the one it was taken
 * from for the bars after.
 */
describe("streaming presets restored from their state", () => {
  const candles = makeCandles(140) as SourceCandle[];
  const SPLIT = 80;
  const entries = Object.entries(indicatorPresets as Record<string, IndicatorPresetEntry>).filter(
    ([, p]) => p.createFactory,
  );

  it("covers the streaming presets", () => {
    expect(entries.length).toBeGreaterThan(50);
  });

  it.each(entries)("%s", (_id, preset) => {
    const factory = preset.createFactory?.(preset.defaultParams);
    if (!factory) throw new Error("no factory");
    const head = candles.slice(0, SPLIT);
    const original = factory(undefined, head);
    for (const c of head) original.next(c);
    // A copy, so the two instances share nothing.
    const restored = factory(structuredClone(original.getState()));
    // The count tells add() the state was taken up.
    expect(restored.count).toBe(original.count);
    for (const c of candles.slice(SPLIT)) {
      expect(restored.next(c).value).toEqual(original.next(c).value);
    }
  });
});
