import { describe, expect, it, vi } from "vitest";
import type { PrimitiveRenderContext } from "../core/plugin-types";
import type { PriceScale, TimeScale } from "../core/scale";
import type { ChartInstance, PaneRect, ThemeColors } from "../core/types";
import { connectSmcLayer, createSmcLayer, type SmcState } from "../plugins/smc-layer";

const EMPTY_STATE: SmcState = {
  orderBlocks: [],
  fvgZones: [],
  sweepMarkers: [],
  bosLevels: [],
};

function mockCtx() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fillText: vi.fn(),
    setLineDash: vi.fn(),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "" as CanvasTextAlign,
    textBaseline: "" as CanvasTextBaseline,
  } as unknown as CanvasRenderingContext2D;
}

function mockTimeScale(startIndex = 0, endIndex = 50) {
  return {
    startIndex,
    endIndex,
    barSpacing: 8,
    indexToX: (i: number) => i * 8 + 4,
  } as TimeScale;
}

function mockPriceScale() {
  return {
    priceToY: (price: number) => 400 - price * 2,
  } as PriceScale;
}

const mockPane = { id: "main", x: 0, y: 0, width: 800, height: 400 } as PaneRect;
const mockTheme = { text: "#fff", textSecondary: "#888" } as ThemeColors;

function makeRenderContext(ctx: CanvasRenderingContext2D) {
  return {
    ctx,
    pane: mockPane,
    timeScale: mockTimeScale(),
    priceScale: mockPriceScale(),
    theme: mockTheme,
  } as PrimitiveRenderContext;
}

// Both passes of one frame: fills under the candles, then the rest over them.
function drawAll(plugin: ReturnType<typeof createSmcLayer>, ctx: CanvasRenderingContext2D) {
  plugin.render(makeRenderContext(ctx), plugin.defaultState);
  plugin.renderAbove?.(makeRenderContext(ctx), plugin.defaultState);
}

describe("createSmcLayer", () => {
  it("returns a valid PrimitivePlugin", () => {
    const plugin = createSmcLayer(EMPTY_STATE);
    expect(plugin.name).toBe("smcLayer");
    expect(plugin.pane).toBe("main");
    expect(plugin.zOrder).toBe("below");
  });

  it("draws the zones in render and their labels, levels and markers in renderAbove", () => {
    // render runs under the candles; anything a bar could hide goes on top.
    const plugin = createSmcLayer({
      orderBlocks: [
        {
          type: "bullish",
          high: 110,
          low: 100,
          startIndex: 5,
          endIndex: 10,
          strength: 80,
          mitigated: false,
        },
      ],
      fvgZones: [
        {
          type: "bearish",
          high: 125,
          low: 120,
          startIndex: 3,
          endIndex: 8,
          strength: 60,
          mitigated: false,
        },
      ],
      sweepMarkers: [{ type: "bullish", index: 10, price: 95, label: "Sweep" }],
      bosLevels: [{ type: "bullish", price: 120, startIndex: 15, endIndex: null, label: "BOS" }],
    });
    const below = mockCtx();
    plugin.render(makeRenderContext(below), plugin.defaultState);
    expect(below.fillRect).toHaveBeenCalledTimes(2);
    expect(below.strokeRect).toHaveBeenCalledTimes(2);
    expect(below.fillText).not.toHaveBeenCalled();
    expect(below.stroke).not.toHaveBeenCalled();
    expect(below.fill).not.toHaveBeenCalled();

    const above = mockCtx();
    plugin.renderAbove?.(makeRenderContext(above), plugin.defaultState);
    expect(above.fillRect).not.toHaveBeenCalled();
    expect(above.strokeRect).not.toHaveBeenCalled();
    expect(above.fillText).toHaveBeenCalledTimes(4);
    expect(above.stroke).toHaveBeenCalled();
    expect(above.fill).toHaveBeenCalled();
  });

  it("renders nothing for empty state", () => {
    const plugin = createSmcLayer(EMPTY_STATE);
    const ctx = mockCtx();
    plugin.render(makeRenderContext(ctx), EMPTY_STATE);

    expect(ctx.fillRect).not.toHaveBeenCalled();
    expect(ctx.strokeRect).not.toHaveBeenCalled();
  });

  it("renders order blocks as filled rectangles with a BB / OB label", () => {
    const state: SmcState = {
      ...EMPTY_STATE,
      orderBlocks: [
        {
          type: "bullish",
          high: 110,
          low: 100,
          startIndex: 5,
          endIndex: null,
          strength: 80,
          mitigated: false,
        },
        {
          type: "bearish",
          high: 130,
          low: 120,
          startIndex: 8,
          endIndex: null,
          strength: 60,
          mitigated: false,
        },
      ],
    };
    const plugin = createSmcLayer(state);
    const ctx = mockCtx();

    drawAll(plugin, ctx);

    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.strokeRect).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledWith("Bull OB", expect.any(Number), expect.any(Number));
    expect(ctx.fillText).toHaveBeenCalledWith("Bear OB", expect.any(Number), expect.any(Number));
  });

  it("annotates a mitigated order block with the strikethrough tag", () => {
    const state: SmcState = {
      ...EMPTY_STATE,
      orderBlocks: [
        {
          type: "bullish",
          high: 110,
          low: 100,
          startIndex: 5,
          endIndex: 10,
          strength: 80,
          mitigated: true,
        },
      ],
    };
    const plugin = createSmcLayer(state);
    const ctx = mockCtx();

    drawAll(plugin, ctx);

    expect(ctx.fillText).toHaveBeenCalledWith("Bull OB ✕", expect.any(Number), expect.any(Number));
  });

  it("renders mitigated OB with lower alpha", () => {
    const state: SmcState = {
      ...EMPTY_STATE,
      orderBlocks: [
        {
          type: "bullish",
          high: 110,
          low: 100,
          startIndex: 5,
          endIndex: 10,
          strength: 80,
          mitigated: true,
        },
      ],
    };
    const plugin = createSmcLayer(state);
    const ctx = mockCtx();

    const fillStyles: string[] = [];
    Object.defineProperty(ctx, "fillStyle", {
      set(v: string) {
        fillStyles.push(v);
      },
      get() {
        return "";
      },
    });

    drawAll(plugin, ctx);

    // Mitigated alpha = 0.05
    const obFill = fillStyles.find((s) => s.includes("38,166,154"));
    expect(obFill).toBeDefined();
    expect(obFill).toContain("0.05");
  });

  it("renders FVG zones with dashed border and an FVG label", () => {
    const state: SmcState = {
      ...EMPTY_STATE,
      fvgZones: [
        {
          type: "bullish",
          high: 105,
          low: 100,
          startIndex: 3,
          endIndex: null,
          strength: 60,
          mitigated: false,
        },
      ],
    };
    const plugin = createSmcLayer(state);
    const ctx = mockCtx();

    drawAll(plugin, ctx);

    expect(ctx.setLineDash).toHaveBeenCalledWith([4, 3]);
    expect(ctx.strokeRect).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledWith("FVG", expect.any(Number), expect.any(Number));
  });

  it("renders sweep markers as triangles with BSL / SSL labels", () => {
    const state: SmcState = {
      ...EMPTY_STATE,
      sweepMarkers: [
        // bullish sweep = swept *sell-side* liquidity → SSL
        { type: "bullish", index: 10, price: 95, label: "Sweep" },
        // bearish sweep = swept *buy-side* liquidity → BSL
        { type: "bearish", index: 12, price: 130, label: "Sweep" },
      ],
    };
    const plugin = createSmcLayer(state);
    const ctx = mockCtx();

    drawAll(plugin, ctx);

    expect(ctx.moveTo).toHaveBeenCalled();
    expect(ctx.fill).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledWith("SSL", expect.any(Number), expect.any(Number));
    expect(ctx.fillText).toHaveBeenCalledWith("BSL", expect.any(Number), expect.any(Number));
  });

  it("renders BOS levels as dashed lines with labels", () => {
    const state: SmcState = {
      ...EMPTY_STATE,
      bosLevels: [{ type: "bullish", price: 120, startIndex: 15, endIndex: null, label: "BOS" }],
    };
    const plugin = createSmcLayer(state);
    const ctx = mockCtx();

    drawAll(plugin, ctx);

    expect(ctx.setLineDash).toHaveBeenCalledWith([6, 4]);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledWith("BOS", expect.any(Number), expect.any(Number));
  });
});

describe("connectSmcLayer", () => {
  it("registers primitive and returns handle", () => {
    const chart = {
      registerPrimitive: vi.fn(),
      removePrimitive: vi.fn(),
    } as unknown as ChartInstance;

    const handle = connectSmcLayer(chart, {});

    expect(chart.registerPrimitive).toHaveBeenCalledOnce();
    expect(typeof handle.update).toBe("function");
    expect(typeof handle.remove).toBe("function");
  });

  it("remove() calls chart.removePrimitive", () => {
    const chart = {
      registerPrimitive: vi.fn(),
      removePrimitive: vi.fn(),
    } as unknown as ChartInstance;

    const handle = connectSmcLayer(chart, {});
    handle.remove();

    expect(chart.removePrimitive).toHaveBeenCalledWith("smcLayer");
  });

  it("update() re-registers primitive with new data", () => {
    const chart = {
      registerPrimitive: vi.fn(),
      removePrimitive: vi.fn(),
    } as unknown as ChartInstance;

    const handle = connectSmcLayer(chart, {});
    handle.update({ bos: [] });

    expect(chart.registerPrimitive).toHaveBeenCalledTimes(2);
  });
});
