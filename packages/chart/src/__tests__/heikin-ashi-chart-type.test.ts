// @vitest-environment happy-dom
/**
 * The `"heikinAshi"` chart type draws Heikin-Ashi bars in place of the
 * candles. The bars must match TrendCraft's `heikinAshi` for a full history
 * and stay in step while a bar forms and new bars arrive; the readout and
 * the current-price labels and signal arrows follow them, and indicators keep
 * the real candles.
 */

import { heikinAshi, incremental, indicatorPresets } from "trendcraft";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import { checkSignals, checkTrades } from "../core/feature-validation";
import { type FeatureHost, REGISTER_FEATURE } from "../core/features";
import { autoFormatPrice } from "../core/format";
import type { CandleData } from "../core/types";
import { DARK_THEME } from "../core/types";
import { createChart } from "../index";
import { connectIndicators } from "../integration/connect-indicators";
import { registerTrendCraftPresets } from "../presets";
import { heikinAshiBars } from "../renderer/heikin-ashi";
import { currentPriceLabelHeight, renderPriceLine } from "../renderer/overlay-renderer";
import { makeCandle, makePane, makePriceScale, mockCtx } from "./helpers/mock-ctx";

const DAY = 86_400_000;

/** Deterministic random walk with gaps, so the bars have shadows and gaps. */
function walk(n: number, seed = 7): CandleData[] {
  let s = seed;
  const rnd = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  const out: CandleData[] = [];
  let close = 100;
  for (let i = 0; i < n; i++) {
    const open = close + (rnd() - 0.5) * 2;
    close = open + (rnd() - 0.5) * 6;
    const high = Math.max(open, close) + rnd() * 3;
    const low = Math.min(open, close) - rnd() * 3;
    out.push({ time: 1_700_000_000_000 + i * DAY, open, high, low, close, volume: 1000 + i });
  }
  return out;
}

function expectSameBars(actual: readonly CandleData[], expected: readonly CandleData[]): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    for (const k of ["time", "open", "high", "low", "close"] as const) {
      expect(actual[i][k]).toBeCloseTo(expected[i][k], 10);
    }
  }
}

function coreBars(candles: CandleData[]): CandleData[] {
  return heikinAshi(candles).map((p, i) => ({
    ...p.value,
    time: p.time,
    volume: candles[i].volume,
  }));
}

describe("heikinAshiBars", () => {
  it("matches trendcraft's heikinAshi on a full history", () => {
    const candles = walk(300);
    const dl = new DataLayer();
    dl.setCandles(candles);
    expectSameBars(heikinAshiBars(dl.candles), coreBars(candles));
    expect(heikinAshiBars(dl.candles).map((b) => b.volume)).toEqual(candles.map((c) => c.volume));
  });

  it("keeps a forming bar and new bars equal to trendcraft's incremental Heikin-Ashi", () => {
    const candles = walk(60);
    const dl = new DataLayer();
    dl.setCandles(candles.slice(0, 40));
    // Read once so the bars exist before the live updates.
    expect(heikinAshiBars(dl.candles).length).toBe(40);
    const ref = incremental.createHeikinAshi({}, { warmUp: candles.slice(0, 39) });
    let last = candles[39];
    for (const c of candles.slice(40)) {
      // The forming bar: three ticks, each replacing the last candle.
      for (const f of [0.25, 0.6, 1]) {
        const tick = { ...c, close: c.open + (c.close - c.open) * f };
        tick.high = Math.max(c.open, tick.close, f === 1 ? c.high : tick.close);
        tick.low = Math.min(c.open, tick.close, f === 1 ? c.low : tick.close);
        if (f === 0.25) ref.next(last); // the bar before is now final
        dl.updateCandle(tick);
        const expected = ref.peek(tick).value;
        const got = heikinAshiBars(dl.candles)[heikinAshiBars(dl.candles).length - 1];
        expect(got.open).toBeCloseTo(expected.open, 10);
        expect(got.high).toBeCloseTo(expected.high, 10);
        expect(got.low).toBeCloseTo(expected.low, 10);
        expect(got.close).toBeCloseTo(expected.close, 10);
      }
      last = c;
    }
    expectSameBars(heikinAshiBars(dl.candles), coreBars(candles));
  });

  it("rebuilds the bars when the candles are replaced", () => {
    const dl = new DataLayer();
    dl.setCandles(walk(50, 1));
    void heikinAshiBars(dl.candles);
    const next = walk(80, 2);
    dl.setCandles(next);
    expectSameBars(heikinAshiBars(dl.candles), coreBars(next));
  });

  it("gives the bars of the held candles when maxCandles trims, however early they were read", () => {
    const candles = walk(120);
    const run = (readFirst: boolean) => {
      const dl = new DataLayer();
      dl.setMaxCandles(100);
      dl.setCandles(candles.slice(0, 90));
      if (readFirst) void heikinAshiBars(dl.candles);
      for (const c of candles.slice(90)) {
        dl.updateCandle(c);
        if (readFirst) void heikinAshiBars(dl.candles);
      }
      return heikinAshiBars(dl.candles);
    };
    const expected = coreBars(candles.slice(20));
    expectSameBars(run(true), expected);
    expectSameBars(run(false), expected);
  });

  it("follows a last candle edited in place and passed to updateCandle again", () => {
    const candles = walk(20);
    const dl = new DataLayer();
    dl.setCandles(candles);
    void heikinAshiBars(dl.candles);
    const last = dl.candles[19];
    last.close += 5;
    last.high = Math.max(last.high, last.close);
    dl.updateCandle(last);
    expectSameBars(heikinAshiBars(dl.candles), coreBars(dl.candles.slice()));
  });

  it("skips a candle with a non-finite price and continues from the bar before it", () => {
    const candles = walk(10);
    const broken = candles.map((c, i) => (i === 5 ? { ...c, close: Number.NaN } : c));
    const dl = new DataLayer();
    dl.setCandles(broken);
    const ha = heikinAshiBars(dl.candles);
    expect(Number.isFinite(ha[5].close)).toBe(false);
    expect(ha[6].open).toBeCloseTo((ha[4].open + ha[4].close) / 2, 10);
    expect(ha.slice(6).every((b) => Number.isFinite(b.open + b.high + b.low + b.close))).toBe(true);
  });
});

describe("renderPriceLine with Heikin-Ashi bars", () => {
  const paneRects = [makePane("main", 400)];
  const priceScales = new Map([["main", makePriceScale(400, 90, 120)]]);
  const labelTexts = (ctx: CanvasRenderingContext2D) =>
    (ctx.fillText as unknown as { mock: { calls: [string, number, number][] } }).mock.calls;

  it("labels the real close and the Heikin-Ashi close", () => {
    const ctx = mockCtx();
    const candles = [makeCandle(1, 100), makeCandle(2, 110)];
    const ha = [makeCandle(1, 100), { ...makeCandle(2, 104), open: 100 }];
    renderPriceLine(ctx, candles, paneRects, priceScales, DARK_THEME, 11, undefined, undefined, ha);
    const texts = labelTexts(ctx).map(([t]) => t);
    expect(texts).toEqual(["110.00", "104.00"]);
    // The real close keeps the dashed line; only one is drawn.
    expect(ctx.setLineDash).toHaveBeenCalledTimes(2); // on, then off
  });

  it("moves the Heikin-Ashi label off the real one when the closes are close", () => {
    const ctx = mockCtx();
    const candles = [makeCandle(1, 100), makeCandle(2, 110)];
    const ha = [makeCandle(1, 100), makeCandle(2, 110.01)];
    renderPriceLine(ctx, candles, paneRects, priceScales, DARK_THEME, 11, undefined, undefined, ha);
    const [[, , realY], [, , haY]] = labelTexts(ctx);
    expect(Math.abs(haY - realY)).toBeGreaterThanOrEqual(currentPriceLabelHeight(11));
    expect(haY).toBeLessThan(realY); // the higher price stays above
  });

  it("keeps both labels on the price axis, off the pane", () => {
    const ctx = mockCtx();
    const candles = [makeCandle(1, 100), makeCandle(2, 110)];
    const ha = [makeCandle(1, 100), { ...makeCandle(2, 104), open: 100 }];
    renderPriceLine(ctx, candles, paneRects, priceScales, DARK_THEME, 11, undefined, undefined, ha);
    const pane = paneRects[0];
    const rects = [
      ...(ctx.fillRect as unknown as { mock: { calls: number[][] } }).mock.calls,
      ...(ctx.strokeRect as unknown as { mock: { calls: number[][] } }).mock.calls,
    ];
    expect(rects).toHaveLength(3); // two fills, one outline
    for (const [x] of rects) expect(x).toBeGreaterThanOrEqual(pane.x + pane.width);
  });
});

describe("the heikinAshi chart type", () => {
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
    (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () =>
      ctx;
  });

  const containers: HTMLElement[] = [];
  afterEach(() => {
    for (const c of containers.splice(0)) c.remove();
  });
  function makeContainer(): HTMLElement {
    const el = document.createElement("div");
    el.style.width = "800px";
    el.style.height = "400px";
    document.body.appendChild(el);
    containers.push(el);
    return el;
  }
  const frame = () => new Promise((r) => setTimeout(r, 40));

  it("shows the Heikin-Ashi open, high, low and close in the readout", async () => {
    const candles = walk(30);
    const el = makeContainer();
    const chart = createChart(el, { chartType: "heikinAshi" });
    chart.setCandles(candles);
    chart.setCrosshair(candles[20].time);
    await frame();
    const text = el.querySelector(".tc-info")?.textContent ?? "";
    const bar = coreBars(candles)[20];
    for (const v of [bar.open, bar.high, bar.low, bar.close]) {
      expect(text).toContain(autoFormatPrice(v));
    }
    chart.setChartType("candlestick");
    await frame();
    const plain = el.querySelector(".tc-info")?.textContent ?? "";
    expect(plain).toContain(autoFormatPrice(candles[20].close));
    chart.destroy();
  });

  it("puts signal arrows at the drawn Heikin-Ashi bar's low and high", async () => {
    const candles = walk(30);
    const el = makeContainer();
    const chart = createChart(el, { chartType: "heikinAshi" });
    const renderSignals = vi.fn();
    (chart as unknown as FeatureHost)[REGISTER_FEATURE]("markers", {
      checkSignals,
      checkTrades,
      renderSignals,
      renderTrades: () => {},
    });
    chart.setCandles(candles);
    chart.addSignals([{ time: candles[20].time, type: "buy" }]);
    await frame();
    const drawnOn = renderSignals.mock.calls.at(-1)?.[2] as CandleData[];
    expectSameBars(drawnOn, coreBars(candles));
    chart.setChartType("candlestick");
    await frame();
    expectSameBars(renderSignals.mock.calls.at(-1)?.[2] as CandleData[], candles);
    chart.destroy();
  });

  it("leaves indicators on the real candles", () => {
    const candles = walk(40);
    const el = makeContainer();
    const chart = createChart(el, { chartType: "heikinAshi" });
    chart.setCandles(candles);
    const added = vi.spyOn(chart, "addIndicator");
    const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
    conn.add("sma", { period: 1 });
    const data = added.mock.calls[0][0] as { value: number | null }[];
    expect(data[39].value).toBeCloseTo(candles[39].close, 10);
    conn.disconnect();
    chart.destroy();
  });
});

describe("heikinAshi() output added as a series", () => {
  it("draws nothing and points to the chart type, once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const added: { type: string; render: (rc: unknown) => void }[] = [];
    registerTrendCraftPresets({
      addRule: () => {},
      addPreset: () => {},
      registerRenderer: (r: { type: string; render: (rc: unknown) => void }) => added.push(r),
      registerPrimitive: () => {},
    } as never);
    const renderer = added.find((r) => r.type === "heikinAshi");
    expect(renderer).toBeDefined();
    const ctx = mockCtx();
    const rc = {
      ctx,
      series: { data: heikinAshi(walk(3)) },
      timeScale: { startIndex: 0, endIndex: 3, barSpacing: 8, indexToX: () => 0 },
      priceScale: { priceToY: () => 0 },
      theme: DARK_THEME,
    };
    renderer?.render(rc);
    renderer?.render(rc);
    const calls = warn.mock.calls.filter(([m]) => String(m).includes("Heikin-Ashi overlay"));
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toContain('setChartType("heikinAshi")');
    expect(ctx.fillRect).not.toHaveBeenCalled();
    expect(ctx.stroke).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
