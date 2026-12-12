import { describe, expect, it, vi } from "vitest";
import type { PrimitiveRenderContext } from "../core/plugin-types";
import type { PriceScale, TimeScale } from "../core/scale";
import type { ChartInstance, PaneRect } from "../core/types";
import { connectSrConfluence, createSrConfluence } from "../plugins/sr-confluence";

const mockCtx = () =>
  ({
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "" as CanvasTextAlign,
    textBaseline: "" as CanvasTextBaseline,
  }) as unknown as CanvasRenderingContext2D;

const mockTs = () =>
  ({ startIndex: 0, endIndex: 50, barSpacing: 8, indexToX: (i: number) => i * 8 + 4 }) as TimeScale;

const mockPs = () => ({ priceToY: (p: number) => 400 - p * 2 }) as PriceScale;

const mockPane = { id: "main", x: 0, y: 0, width: 800, height: 400 } as PaneRect;

const makeCtx = (ctx: CanvasRenderingContext2D) =>
  ({ ctx, pane: mockPane, timeScale: mockTs(), priceScale: mockPs() }) as PrimitiveRenderContext;

describe("createSrConfluence", () => {
  it("returns a valid PrimitivePlugin", () => {
    const plugin = createSrConfluence([]);
    expect(plugin.name).toBe("srConfluence");
    expect(plugin.pane).toBe("main");
    expect(plugin.zOrder).toBe("below");
    expect(plugin.renderAbove).toBeTypeOf("function");
  });

  it("renders zones as filled bands with borders", () => {
    const zones = [
      {
        price: 100,
        low: 98,
        high: 102,
        strength: 80,
        touchCount: 5,
        sourceDiversity: 3,
        sources: ["swing", "pivot", "vwap"],
      },
      {
        price: 120,
        low: 118,
        high: 122,
        strength: 40,
        touchCount: 2,
        sourceDiversity: 1,
        sources: ["swing"],
      },
    ];
    const plugin = createSrConfluence(zones);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);

    expect(ctx.fillRect).toHaveBeenCalledTimes(2);
    expect(ctx.stroke).toHaveBeenCalledTimes(2);
    // The labels go in the pass over the candles, which hide them otherwise.
    expect(ctx.fillText).not.toHaveBeenCalled();

    const above = mockCtx();
    plugin.renderAbove?.(makeCtx(above), plugin.defaultState);
    expect(above.fillText).toHaveBeenCalledTimes(2);
    expect(above.fillRect).not.toHaveBeenCalled();
  });

  it("handles empty zones", () => {
    const plugin = createSrConfluence([]);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });

  it("appends touch count to the strength label when present", () => {
    const zones = [
      {
        price: 100,
        low: 98,
        high: 102,
        strength: 80,
        touchCount: 5,
      },
    ];
    const plugin = createSrConfluence(zones);
    const ctx = mockCtx();
    plugin.renderAbove?.(makeCtx(ctx), plugin.defaultState);

    // "S80 · ×5" — matches the BigBeluga / MTF Confluence convention of
    // surfacing how many times the level has been retested.
    expect(ctx.fillText).toHaveBeenCalledWith("S80 · ×5", expect.any(Number), expect.any(Number));
  });

  it("omits the touch count suffix when touchCount is 0 or absent", () => {
    const zones = [
      { price: 100, low: 98, high: 102, strength: 50 },
      { price: 120, low: 118, high: 122, strength: 60, touchCount: 0 },
    ];
    const plugin = createSrConfluence(zones);
    const ctx = mockCtx();
    plugin.renderAbove?.(makeCtx(ctx), plugin.defaultState);

    expect(ctx.fillText).toHaveBeenCalledWith("S50", expect.any(Number), expect.any(Number));
    expect(ctx.fillText).toHaveBeenCalledWith("S60", expect.any(Number), expect.any(Number));
  });
});

describe("connectSrConfluence", () => {
  it("registers primitive and returns handle", () => {
    const chart = {
      registerPrimitive: vi.fn(),
      removePrimitive: vi.fn(),
    } as unknown as ChartInstance;
    const handle = connectSrConfluence(chart, []);
    expect(chart.registerPrimitive).toHaveBeenCalledOnce();
    expect(typeof handle.remove).toBe("function");
  });

  it("remove() calls chart.removePrimitive", () => {
    const chart = {
      registerPrimitive: vi.fn(),
      removePrimitive: vi.fn(),
    } as unknown as ChartInstance;
    connectSrConfluence(chart, []).remove();
    expect(chart.removePrimitive).toHaveBeenCalledWith("srConfluence");
  });
});
