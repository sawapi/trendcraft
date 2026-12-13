import { describe, expect, it } from "vitest";
import { DataLayer } from "../core/data-layer";
import { type CandleData, DARK_THEME, type TimeframeOverlay } from "../core/types";
import { renderTimeframeOverlays } from "../renderer/overlay-renderer";
import { makePane, makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

const DAY = 86_400_000;
// Monday 2024-01-01 UTC.
const MON = Date.UTC(2024, 0, 1);

/** Weekday daily bars for `weeks` full weeks plus `extraDays` of the next. */
function dailyBars(weeks: number, extraDays: number): CandleData[] {
  const out: CandleData[] = [];
  for (let w = 0; w <= weeks; w++) {
    const days = w < weeks ? 5 : extraDays;
    for (let d = 0; d < days; d++) {
      const close = 100 + out.length;
      out.push({
        time: MON + (w * 7 + d) * DAY,
        open: close - 1,
        high: close + 2,
        low: close - 2,
        close,
        volume: 1000,
      });
    }
  }
  return out;
}

function weeklyBars(weeks: number): CandleData[] {
  return Array.from({ length: weeks }, (_, w) => ({
    time: MON + w * 7 * DAY,
    open: 100,
    high: 130,
    low: 95,
    close: 120,
    volume: 5000,
  }));
}

type Rect = [number, number, number, number];
function bodies(ctx: CanvasRenderingContext2D): Rect[] {
  return (ctx.fillRect as unknown as { mock: { calls: Rect[] } }).mock.calls;
}

describe("renderTimeframeOverlays", () => {
  // 4 full weeks (20 bars) and 2 days of week 5: 22 bars.
  const candles = dailyBars(4, 2);
  const overlay: TimeframeOverlay = { id: "w", timeframe: "1W", candles: weeklyBars(5) };
  const paneRects = [makePane("main", 400)];
  const priceScales = new Map([["main", makePriceScale(400, 90, 140)]]);

  function setup() {
    const dl = new DataLayer();
    dl.setCandles(candles);
    const ts = makeTimeScale(candles.length, 800);
    return { dl, ts };
  }

  it("spans each higher-timeframe candle over the bars of its period", () => {
    const { dl, ts } = setup();
    const ctx = mockCtx();
    renderTimeframeOverlays(ctx, [overlay], paneRects, priceScales, dl, DARK_THEME, ts);
    const rects = bodies(ctx);
    expect(rects.length).toBe(5);
    const half = ts.barSpacing / 2;
    for (let w = 0; w < 4; w++) {
      const [x, , width] = rects[w];
      expect(x).toBeCloseTo(ts.indexToX(w * 5) - half, 6);
      expect(x + width).toBeCloseTo(ts.indexToX(w * 5 + 4) + half, 6);
    }
  });

  it("ends the last candle at the last bar instead of a full week ahead", () => {
    const { dl, ts } = setup();
    // Empty slots after the last bar, where the rest of the week would be.
    ts.setRightOffset(5);
    ts.fitContent();
    const ctx = mockCtx();
    renderTimeframeOverlays(ctx, [overlay], paneRects, priceScales, dl, DARK_THEME, ts);
    const [x, , width] = bodies(ctx)[4];
    const half = ts.barSpacing / 2;
    expect(x).toBeCloseTo(ts.indexToX(20) - half, 6);
    expect(x + width).toBeCloseTo(ts.indexToX(21) + half, 6);
  });

  it("moves with the visible range", () => {
    const { dl, ts } = setup();
    ts.setVisibleRange(10, 22);
    const ctx = mockCtx();
    renderTimeframeOverlays(ctx, [overlay], paneRects, priceScales, dl, DARK_THEME, ts);
    const rects = bodies(ctx);
    // Weeks 1 and 2 (bars 0-9) are out of view; weeks 3-5 remain.
    expect(rects.length).toBe(3);
    const half = ts.barSpacing / 2;
    expect(rects[0][0]).toBeCloseTo(ts.indexToX(10) - half, 6);
    expect(rects[0][0] + rects[0][2]).toBeCloseTo(ts.indexToX(14) + half, 6);
  });

  it("keeps the last candle of stale data to its own week", () => {
    const { dl, ts } = setup();
    // Weekly data that stops after week 3; the chart runs two weeks longer.
    const stale: TimeframeOverlay = { id: "w", timeframe: "1W", candles: weeklyBars(3) };
    const ctx = mockCtx();
    renderTimeframeOverlays(ctx, [stale], paneRects, priceScales, dl, DARK_THEME, ts);
    const rects = bodies(ctx);
    expect(rects.length).toBe(3);
    const [x, , width] = rects[2];
    const half = ts.barSpacing / 2;
    expect(x).toBeCloseTo(ts.indexToX(10) - half, 6);
    expect(x + width).toBeCloseTo(ts.indexToX(14) + half, 6);
  });
});
