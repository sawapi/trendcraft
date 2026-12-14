import { marketProfile, type NormalizedCandle } from "trendcraft";
import { describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import type { PrimitiveRenderContext } from "../core/plugin-types";
import type { PriceScale, TimeScale } from "../core/scale";
import type { PaneRect } from "../core/types";
import { createMarketProfile, type MarketProfileSeries } from "../plugins/market-profile";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SPACING = 10;

const mockCtx = () =>
  ({
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    fillText: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 6 })),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "" as CanvasTextAlign,
    textBaseline: "" as CanvasTextBaseline,
  }) as unknown as CanvasRenderingContext2D;

const mockTs = (start: number, end: number, spacing = SPACING) =>
  ({
    startIndex: start,
    endIndex: end,
    barSpacing: spacing,
    indexToX: (i: number) => (i - start) * spacing + spacing / 2,
  }) as TimeScale;

const mockPs = { priceToY: (p: number) => 400 - p * 2 } as PriceScale;
const mockPane = { id: "main", x: 0, y: 0, width: 800, height: 400 } as PaneRect;

const makeCtx = (ctx: CanvasRenderingContext2D, ts: TimeScale) =>
  ({
    ctx,
    pane: mockPane,
    timeScale: ts,
    priceScale: mockPs,
    dataLayer: new DataLayer(),
    fontFamily: "",
  }) as PrimitiveRenderContext;

/** Hourly candles over `days` UTC days, each day drifting up from the last. */
function hourlyCandles(days: number, barsPerDay: number): NormalizedCandle[] {
  const out: NormalizedCandle[] = [];
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < barsPerDay; h++) {
      const mid = 100 + d * 20 + (h % 3);
      out.push({
        time: Date.UTC(2026, 2, 2) + d * DAY + h * HOUR,
        open: mid,
        high: mid + 2,
        low: mid - 2,
        close: mid + 1,
        volume: 1000,
      });
    }
  }
  return out;
}

const series = (candles: NormalizedCandle[]) =>
  marketProfile(candles, { tickSize: 1 }) as unknown as MarketProfileSeries;

/** Rows are the fills whose left edge sits at a session's left edge. */
const fillLefts = (ctx: CanvasRenderingContext2D) =>
  new Set(vi.mocked(ctx.fillRect).mock.calls.map((c) => c[0]));

describe("Market Profile", () => {
  it("draws its rows under the candles and its levels over them", () => {
    const plugin = createMarketProfile([]);
    expect(plugin.zOrder).toBe("below");
    expect(plugin.renderAbove).toBeTypeOf("function");
  });

  it("draws one profile per session, each starting at its own first bar", () => {
    const data = series(hourlyCandles(3, 6));
    const plugin = createMarketProfile(data);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 18)), plugin.defaultState);

    // Sessions start at bars 0, 6 and 12: left edges 0, 60 and 120
    expect([...fillLefts(ctx)].sort((a, b) => a - b)).toEqual([0, 60, 120]);
  });

  it("puts an earlier session's profile over that session, not over the first bars in view", () => {
    const data = series(hourlyCandles(3, 6));
    const plugin = createMarketProfile(data);
    const ctx = mockCtx();
    // Only the last session is in view, scrolled so its first bar is at index 12
    plugin.render(makeCtx(ctx, mockTs(10, 18)), plugin.defaultState);
    // Bars 10-11 belong to the second session, whose left edge is off to the left
    expect([...fillLefts(ctx)].sort((a, b) => a - b)).toEqual([-40, 20]);
  });

  it("sizes the POC row to 70% of the session's width by default", () => {
    const data = series(hourlyCandles(1, 6));
    const plugin = createMarketProfile(data);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 6)), plugin.defaultState);
    const widths = vi.mocked(ctx.fillRect).mock.calls.map((c) => c[2]);
    expect(Math.max(...widths)).toBeCloseTo(6 * SPACING * 0.7);
  });

  it("draws the POC / VAH / VAL lines across each session over the candles", () => {
    const data = series(hourlyCandles(2, 10));
    const plugin = createMarketProfile(data);
    const below = mockCtx();
    plugin.render(makeCtx(below, mockTs(0, 20)), plugin.defaultState);
    expect(below.stroke).not.toHaveBeenCalled();
    expect(below.fillText).not.toHaveBeenCalled();

    const above = mockCtx();
    plugin.renderAbove?.(makeCtx(above, mockTs(0, 20)), plugin.defaultState);
    const segments = vi
      .mocked(above.moveTo)
      .mock.calls.map((c, i) => [c[0], vi.mocked(above.lineTo).mock.calls[i][0]]);
    // Three levels per session, each spanning that session only
    expect(segments).toHaveLength(6);
    expect(segments.slice(0, 3).every(([x0, x1]) => x0 === 0 && x1 === 100)).toBe(true);
    expect(segments.slice(3).every(([x0, x1]) => x0 === 100 && x1 === 200)).toBe(true);
    expect(above.fillRect).not.toHaveBeenCalled();
  });

  it("labels a session's levels only where the session is wide enough", () => {
    const data = series(hourlyCandles(1, 10));
    const plugin = createMarketProfile(data);

    const wide = mockCtx();
    plugin.renderAbove?.(makeCtx(wide, mockTs(0, 10)), plugin.defaultState);
    const labels = vi.mocked(wide.fillText).mock.calls.map((c) => c[0]);
    expect(labels).toContain("POC");

    const narrow = mockCtx();
    plugin.renderAbove?.(makeCtx(narrow, mockTs(0, 10, 4)), plugin.defaultState);
    expect(narrow.fillText).not.toHaveBeenCalled();
  });

  it("starts a new profile on a daily bar whose range covers the whole previous bar", () => {
    const day = (d: number, low: number, high: number): NormalizedCandle => ({
      time: Date.UTC(2026, 2, 2) + d * DAY,
      open: low,
      high,
      low,
      close: high,
      volume: 1000,
    });
    // The second bar is an outside day: its rows hold the first bar's rows
    const data = series([day(0, 101, 103), day(1, 100, 104), day(2, 110, 112)]);
    const plugin = createMarketProfile(data);
    expect(plugin.defaultState.sessions).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);
  });

  it("follows a fixed-length reset period as well as the daily one", () => {
    const candles = hourlyCandles(1, 12);
    const data = marketProfile(candles, {
      tickSize: 1,
      sessionResetPeriod: 4,
    }) as unknown as MarketProfileSeries;
    expect(createMarketProfile(data).defaultState.sessions).toEqual([
      [0, 3],
      [4, 7],
      [8, 11],
    ]);
  });

  it("keeps a session whole when its second bar shares no row with the first", () => {
    // Each day's second bar gaps away from the first, so the two share no row
    const candles: NormalizedCandle[] = [];
    for (let d = 0; d < 5; d++) {
      for (let h = 0; h < 6; h++) {
        const mid = 100 + d * 20 + (h === 0 ? 0 : 6) + (h % 2);
        candles.push({
          time: Date.UTC(2026, 2, 2) + d * DAY + h * HOUR,
          open: mid,
          high: mid + 1,
          low: mid - 1,
          close: mid,
          volume: 1000,
        });
      }
    }
    expect(createMarketProfile(series(candles)).defaultState.sessions).toEqual([
      [0, 5],
      [6, 11],
      [12, 17],
      [18, 23],
      [24, 29],
    ]);
  });

  it("keeps a session of dojis whole, though each sits on a row of its own", () => {
    const candles: NormalizedCandle[] = [];
    for (let d = 0; d < 5; d++) {
      for (let h = 0; h < 4; h++) {
        const price = 10 + d + h * 0.03;
        candles.push({
          time: Date.UTC(2026, 2, 2) + d * DAY + h * HOUR,
          open: price,
          high: price,
          low: price,
          close: price,
          volume: 1000,
        });
      }
    }
    const data = marketProfile(candles, { tickSize: 0.01 }) as unknown as MarketProfileSeries;
    expect(createMarketProfile(data).defaultState.sessions).toEqual([
      [0, 3],
      [4, 7],
      [8, 11],
      [12, 15],
      [16, 19],
    ]);
  });

  it("follows a fixed-length reset on daily bars that gap away from each other", () => {
    const candles: NormalizedCandle[] = [];
    for (let d = 0; d < 15; d++) {
      // Each session's second bar gaps away from its first; the rest overlap
      const mid = 100 + Math.floor(d / 5) * 50 + (d % 5 === 0 ? 0 : 10) + (d % 2);
      candles.push({
        time: Date.UTC(2026, 2, 2) + d * DAY,
        open: mid,
        high: mid + 2,
        low: mid - 2,
        close: mid + 1,
        volume: 1000,
      });
    }
    const data = marketProfile(candles, {
      tickSize: 1,
      sessionResetPeriod: 5,
    }) as unknown as MarketProfileSeries;
    expect(createMarketProfile(data).defaultState.sessions).toEqual([
      [0, 4],
      [5, 9],
      [10, 14],
    ]);
  });

  it("starts a session at every bar with a one-bar reset period, outside bars included", () => {
    // Bars 1, 4 and 6 are outside bars: their rows hold the previous bar's rows
    const ranges = [
      [101, 103],
      [100, 104],
      [110, 112],
      [120, 122],
      [119, 123],
      [130, 132],
      [129, 133],
    ];
    const candles: NormalizedCandle[] = ranges.map(([low, high], h) => ({
      time: Date.UTC(2026, 2, 2) + h * HOUR,
      open: low,
      high,
      low,
      close: high,
      volume: 1000,
    }));
    const data = marketProfile(candles, {
      tickSize: 1,
      sessionResetPeriod: 1,
    }) as unknown as MarketProfileSeries;
    expect(createMarketProfile(data).defaultState.sessions).toEqual(ranges.map((_, i) => [i, i]));
  });

  it("learns a fixed-length reset period when the first session opens on dojis", () => {
    // Three dojis on rows of their own, then an outside bar that starts the
    // second session; only the third and fourth sessions start where the rows say so
    const ranges = [
      [100, 100],
      [101, 101],
      [102, 102],
      [99, 104],
      [100, 103],
      [100, 103],
      [110, 113],
      [111, 114],
      [111, 114],
      [120, 123],
      [121, 124],
      [121, 124],
    ];
    const candles: NormalizedCandle[] = ranges.map(([low, high], h) => ({
      time: Date.UTC(2026, 2, 2) + h * HOUR,
      open: low,
      high,
      low,
      close: high,
      volume: 1000,
    }));
    const data = marketProfile(candles, {
      tickSize: 1,
      sessionResetPeriod: 3,
    }) as unknown as MarketProfileSeries;
    expect(createMarketProfile(data).defaultState.sessions).toEqual([
      [0, 2],
      [3, 5],
      [6, 8],
      [9, 11],
    ]);
  });

  it("follows a fixed-length reset on a series that starts mid-session", () => {
    const candles: NormalizedCandle[] = [];
    for (let d = 0; d < 15; d++) {
      // Each session's second bar gaps away from its first; the rest overlap
      const mid = 100 + Math.floor(d / 5) * 50 + (d % 5 === 0 ? 0 : 10) + (d % 2);
      candles.push({
        time: Date.UTC(2026, 2, 2) + d * DAY,
        open: mid,
        high: mid + 2,
        low: mid - 2,
        close: mid + 1,
        volume: 1000,
      });
    }
    const data = marketProfile(candles, {
      tickSize: 1,
      sessionResetPeriod: 5,
    }) as unknown as MarketProfileSeries;
    // The first bar is the last of a session that began before the slice
    expect(createMarketProfile(data.slice(4)).defaultState.sessions).toEqual([
      [0, 0],
      [1, 5],
      [6, 10],
    ]);
  });

  it("follows bars added to the series, and a last bar replaced, after it was created", () => {
    const candles = hourlyCandles(3, 6);
    const data = [...series(candles.slice(0, 8))];
    const plugin = createMarketProfile(data);
    expect(plugin.defaultState.sessions).toEqual([
      [0, 5],
      [6, 7],
    ]);

    // The developing session grows, and the next day starts
    const full = series(candles);
    data.push(...full.slice(8, 13));
    let state = plugin.update?.(plugin.defaultState) ?? plugin.defaultState;
    expect(state.sessions).toEqual([
      [0, 5],
      [6, 11],
      [12, 12],
    ]);
    expect(plugin.update?.(state)).toBe(state);

    // A streaming update replaces the last bar in place
    data[12] = full[12];
    state = plugin.update?.(state) ?? state;
    expect(state.sessions).toEqual([
      [0, 5],
      [6, 11],
      [12, 12],
    ]);
    data.push(full[13]);
    state = plugin.update?.(state) ?? state;
    expect(state.sessions.at(-1)).toEqual([12, 13]);
  });

  it("marks no POC or value area on a profile whose rows all have one count", () => {
    const candles: NormalizedCandle[] = [0, 1, 2].map((d) => ({
      time: Date.UTC(2026, 2, 2) + d * DAY,
      open: 100 + d,
      high: 103 + d,
      low: 99 + d,
      close: 102 + d,
      volume: 1000,
    }));
    const plugin = createMarketProfile(series(candles));
    expect(plugin.defaultState.sessions).toHaveLength(3);

    const ctx = mockCtx();
    const fills: string[] = [];
    vi.mocked(ctx.fillRect).mockImplementation(() => {
      fills.push(ctx.fillStyle as string);
    });
    plugin.render(makeCtx(ctx, mockTs(0, 3, 40)), plugin.defaultState);
    expect(fills.length).toBeGreaterThan(0);
    expect(new Set(fills)).toEqual(new Set([plugin.defaultState.options.barColor]));

    const above = mockCtx();
    plugin.renderAbove?.(makeCtx(above, mockTs(0, 3, 40)), plugin.defaultState);
    expect(above.stroke).not.toHaveBeenCalled();
    expect(above.fillText).not.toHaveBeenCalled();
  });

  it("skips bars without a profile", () => {
    const empty = { poc: null, valueAreaHigh: null, valueAreaLow: null, profile: null };
    const data = [
      { time: 0, value: empty },
      { time: 1, value: { poc: 1, valueAreaHigh: 1, valueAreaLow: 1, profile: new Map([[1, 1]]) } },
      { time: 2, value: empty },
    ];
    const plugin = createMarketProfile(data);
    expect(plugin.defaultState.sessions).toEqual([[1, 1]]);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 3)), plugin.defaultState);
    expect(ctx.fillRect).toHaveBeenCalledTimes(1);
  });
});
