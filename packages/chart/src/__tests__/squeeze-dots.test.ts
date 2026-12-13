import { describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import type { PrimitiveRenderContext } from "../core/plugin-types";
import type { PriceScale, TimeScale } from "../core/scale";
import type { PaneRect, ThemeColors } from "../core/types";
import { createSqueezeDots } from "../plugins/squeeze-dots";

function mockCtx() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    fillRect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    setLineDash: vi.fn(),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D;
}

const mockTimeScale = {
  startIndex: 0,
  endIndex: 50,
  barSpacing: 8,
  indexToX: (i: number) => i * 8 + 4,
} as TimeScale;

const mockPriceScale = { priceToY: (p: number) => 400 - p * 2 } as PriceScale;

const mockPane = { id: "main", x: 0, y: 0, width: 800, height: 400 } as PaneRect;
const mockTheme = { text: "#fff", textSecondary: "#888" } as ThemeColors;

function makeCtx(ctx: CanvasRenderingContext2D): PrimitiveRenderContext {
  return {
    ctx,
    pane: mockPane,
    timeScale: mockTimeScale,
    priceScale: mockPriceScale,
    theme: mockTheme,
    dataLayer: chartData,
  } as PrimitiveRenderContext;
}

const candles = Array.from({ length: 30 }, (_, i) => ({ time: 1000 + i }));
const chartData = new DataLayer();
chartData.setCandles(
  candles.map((c) => ({ time: c.time, open: 1, high: 1, low: 1, close: 1, volume: 0 })),
);

describe("createSqueezeDots", () => {
  it("returns a primitive plugin with correct identity", () => {
    const plugin = createSqueezeDots([], candles);
    expect(plugin.name).toBe("squeezeDots");
    expect(plugin.pane).toBe("main");
    expect(plugin.zOrder).toBe("above");
  });

  it("renders nothing when no signals are present", () => {
    const plugin = createSqueezeDots([], candles);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    expect(ctx.arc).not.toHaveBeenCalled();
  });

  /** The colour of every arc drawn, in drawing order, with its x */
  function dots(ctx: CanvasRenderingContext2D, fills: string[]) {
    const calls = (ctx.arc as unknown as { mock: { calls: number[][] } }).mock.calls;
    return calls.map((c, k) => ({ index: (c[0] - 4) / 8, color: fills[k] }));
  }

  /** A mock context that records the fill colour at each arc */
  function recordingCtx() {
    const ctx = mockCtx();
    const fills: string[] = [];
    (ctx.arc as unknown as { mockImplementation: (f: () => void) => void }).mockImplementation(
      () => {
        fills.push(ctx.fillStyle as string);
      },
    );
    return { ctx, fills };
  }

  const RED = "rgba(239,83,80,1)";
  const GREEN = "rgba(38,166,154,1)";

  it("draws a red dot per squeeze bar and one green dot where the state turns off", () => {
    // Per-bar state: on for bars 5-7, off before and after.
    const state = candles.map((c, i) => ({ time: c.time, value: i >= 5 && i <= 7 }));
    const plugin = createSqueezeDots(state, candles);
    const { ctx, fills } = recordingCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    // Carter's TTM convention is small circular dots, not bars.
    expect(ctx.fillRect).not.toHaveBeenCalled();
    expect(dots(ctx, fills)).toEqual([
      { index: 5, color: RED },
      { index: 6, color: RED },
      { index: 7, color: RED },
      { index: 8, color: GREEN },
    ]);
  });

  it("draws no release inside a squeeze that is reported every few bars", () => {
    // `bollingerSqueeze()` reports a squeeze once and then again every 5
    // bars while it lasts; the bars between are still in the squeeze, so
    // none of them is a release.
    const signals = [5, 10, 15, 20].map((i) => ({
      time: candles[i].time,
      type: "squeeze" as const,
    }));
    const plugin = createSqueezeDots(signals, candles);
    const { ctx, fills } = recordingCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    const drawn = dots(ctx, fills);
    expect(drawn.filter((d) => d.color === GREEN)).toEqual([]);
    expect(drawn.map((d) => d.index)).toEqual([5, 10, 15, 20]);
  });

  it("draws no release after a state the input leaves unknown", () => {
    // On at bars 5-6, nothing said about bar 7 (e.g. a gap in the state).
    const state = [5, 6].map((i) => ({ time: candles[i].time, value: true }));
    const plugin = createSqueezeDots(state, candles);
    const { ctx, fills } = recordingCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    expect(dots(ctx, fills).filter((d) => d.color === GREEN)).toEqual([]);
  });

  it("does not emit a release dot when the squeeze runs to the last candle", () => {
    const lastIdx = candles.length - 1;
    const signals = [{ time: candles[lastIdx].time, value: true }];
    const plugin = createSqueezeDots(signals, candles);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    // 1 squeeze dot, no release dot.
    expect(ctx.arc).toHaveBeenCalledTimes(1);
  });

  it("respects showRail option", () => {
    const signals = [{ time: 1005, type: "squeeze" as const }];
    const plugin = createSqueezeDots(signals, candles, { showRail: false });
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    expect(ctx.setLineDash).not.toHaveBeenCalled();
  });

  it("keeps the dot's bottom edge `offsetFromBottom` away from the pane bottom", () => {
    // Documented contract: `offsetFromBottom` is the distance from the pane
    // bottom to the *bottom of the marker*, not its center. The dot must be
    // lifted by `radius` so the full circle stays inside the gap.
    const offsetFromBottom = 12;
    const radius = 4;
    const signals = [{ time: 1005, type: "squeeze" as const }];
    const plugin = createSqueezeDots(signals, candles, { offsetFromBottom, radius });
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);

    const arcCalls = (ctx.arc as unknown as { mock: { calls: number[][] } }).mock.calls;
    const dotCenterY = arcCalls[0][1];
    const expectedCenterY = mockPane.y + mockPane.height - offsetFromBottom - radius;
    expect(dotCenterY).toBe(expectedCenterY);
  });
});
