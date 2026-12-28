import { describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import { DEFAULT_FONT_FAMILY } from "../core/font";
import { DEFAULT_LOCALE } from "../core/i18n";
import { LayoutEngine } from "../core/layout";
import { RendererRegistry } from "../core/renderer-registry";
import { PriceScale, TimeScale } from "../core/scale";
import { DARK_THEME, type SeriesType } from "../core/types";
import { createRegimeHeatmap } from "../plugins/regime-heatmap";
import { createSessionZones } from "../plugins/session-zones";
import { createSmcLayer } from "../plugins/smc-layer";
import { createSrConfluence } from "../plugins/sr-confluence";
import type { RenderContext } from "../renderer/render-pipeline";
import { renderFrame } from "../renderer/render-pipeline";
import { makeCandle, mockCtx } from "./helpers/mock-ctx";

function makeRenderContext(overrides?: Partial<RenderContext>): RenderContext {
  const ctx = mockCtx();
  const data = new DataLayer();
  const layout = new LayoutEngine();
  const timeScale = new TimeScale();
  const rendererRegistry = new RendererRegistry();

  layout.setDimensions(800, 400, 60, 24);
  timeScale.setWidth(740);

  return {
    ctx,
    pixelRatio: 1,
    canvasWidth: 800,
    canvasHeight: 400,
    theme: DARK_THEME,
    fontSize: 11,
    fontFamily: DEFAULT_FONT_FAMILY,
    chartType: "candlestick",
    watermark: undefined,
    priceFormatter: (p: number) => p.toFixed(2),
    timeFormatter: undefined,
    data,
    layout,
    timeScale,
    priceScales: new Map(),
    viewportState: {
      isDragging: false,
      mouseX: 0,
      mouseY: 0,
      activePaneId: null,
      crosshairIndex: null,
    },
    rendererRegistry,
    drawHelper: null,
    emit: vi.fn(),
    locale: DEFAULT_LOCALE,
    features: {},
    ...overrides,
  };
}

describe("renderFrame", () => {
  it("returns RenderResult shape with empty data", () => {
    const rc = makeRenderContext();
    const result = renderFrame(rc);

    expect(result).toHaveProperty("crosshairIndex");
    expect(result).toHaveProperty("paneRects");
    expect(result).toHaveProperty("seriesByPane");
    expect(result).toHaveProperty("drawHelper");
    expect(result.crosshairIndex).toBeNull();
  });

  it("clears canvas with background color", () => {
    const rc = makeRenderContext();
    renderFrame(rc);

    expect(rc.ctx.fillStyle).toBeDefined();
    expect(rc.ctx.fillRect).toHaveBeenCalled();
  });

  it("renders watermark when set", () => {
    const rc = makeRenderContext({ watermark: "TEST" });
    renderFrame(rc);

    expect(rc.ctx.save).toHaveBeenCalled();
    expect(rc.ctx.fillText).toHaveBeenCalledWith("TEST", expect.any(Number), expect.any(Number));
    expect(rc.ctx.restore).toHaveBeenCalled();
  });

  it("renders candles and price axis when data is present", () => {
    const rc = makeRenderContext();
    const candles = Array.from({ length: 20 }, (_, i) =>
      makeCandle(
        1609459200000 + i * 86400000,
        100 + i * 2,
        105 + i * 2,
        95 + i * 2,
        1000 + i * 100,
      ),
    );
    rc.data.setCandles(candles);
    rc.timeScale.setTotalCount(candles.length);
    rc.timeScale.fitContent();

    const result = renderFrame(rc);

    expect(result.paneRects.length).toBeGreaterThan(0);
    // Canvas methods should have been called for rendering
    expect(rc.ctx.beginPath).toHaveBeenCalled();
  });

  it("handles crosshair when active", () => {
    const rc = makeRenderContext({
      viewportState: {
        isDragging: false,
        mouseX: 400,
        mouseY: 200,
        activePaneId: "main",
        crosshairIndex: 5,
      },
    });
    const candles = Array.from({ length: 20 }, (_, i) =>
      makeCandle(1609459200000 + i * 86400000, 100 + i),
    );
    rc.data.setCandles(candles);
    rc.timeScale.setTotalCount(candles.length);
    rc.timeScale.fitContent();

    const result = renderFrame(rc);

    // crosshairMove is now emitted by CanvasChart._render() with change
    // detection, not by the render pipeline. The renderFrame result still
    // carries the resolved index for the host to act on.
    expect(result.crosshairIndex).toBe(5);
  });
});

describe("renderFrame — a renderer that throws", () => {
  it("emits an `error` payload shaped like ChartErrorPayload", () => {
    // It used to emit `{ source, error }`, so `onError(e => e.message)` read
    // undefined for exactly the errors a host most needs to see.
    const rc = makeRenderContext();
    rc.rendererRegistry.registerPrimitive({
      name: "boom",
      pane: "main",
      zOrder: "above",
      defaultState: null,
      render: () => {
        throw new Error("kaboom");
      },
    });
    const candles = Array.from({ length: 20 }, (_, i) =>
      makeCandle(1609459200000 + i * 86400000, 100, 105, 95, 1000),
    );
    rc.data.setCandles(candles);
    rc.timeScale.setTotalCount(candles.length);
    rc.timeScale.fitContent();

    renderFrame(rc);

    expect(rc.emit).toHaveBeenCalledWith("error", {
      message: "primitive:boom threw while rendering: kaboom",
      code: "RENDER_ERROR",
      detail: { source: "primitive:boom", error: expect.any(Error) },
    });
  });

  it("survives a thrown value that cannot be turned into a string", () => {
    // String(Object.create(null)) throws; the payload builder must not, or
    // the rest of the frame is skipped and the error escapes the render loop.
    const rc = makeRenderContext();
    const ran = vi.fn();
    rc.rendererRegistry.registerPrimitive({
      name: "opaque",
      pane: "main",
      zOrder: "below",
      defaultState: null,
      render: () => {
        throw Object.create(null);
      },
    });
    rc.rendererRegistry.registerPrimitive({
      name: "after",
      pane: "main",
      zOrder: "above",
      defaultState: null,
      render: ran,
    });
    rc.data.setCandles(
      Array.from({ length: 20 }, (_, i) =>
        makeCandle(1609459200000 + i * 86400000, 100, 105, 95, 1000),
      ),
    );
    rc.timeScale.setTotalCount(20);
    rc.timeScale.fitContent();

    expect(() => renderFrame(rc)).not.toThrow();
    expect(ran).toHaveBeenCalled();
    expect(rc.emit).toHaveBeenCalledWith("error", {
      message: "primitive:opaque threw while rendering a value that cannot be described",
      code: "RENDER_ERROR",
      detail: { source: "primitive:opaque", error: expect.anything() },
    });
  });
});

describe("renderFrame — errors in a plugin", () => {
  const boom = () => {
    throw new Error("boom");
  };
  const base = { pane: "main", zOrder: "below", defaultState: 1 } as const;

  it("warns in the console once per plugin, and emits every time", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const rc = makeRenderContext();
    rc.rendererRegistry.registerPrimitive({ ...base, name: "a", render: boom });
    rc.rendererRegistry.registerPrimitive({ ...base, name: "b", render: boom });
    for (let i = 0; i < 3; i++) renderFrame(rc);
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      "[@trendcraft/chart] primitive:a threw while rendering: boom",
      "[@trendcraft/chart] primitive:b threw while rendering: boom",
    ]);
    expect(rc.emit).toHaveBeenCalledTimes(6);
    warn.mockRestore();
  });

  it("reports an update hook that throws, and draws with the last state", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const rc = makeRenderContext();
    const render = vi.fn();
    const after = vi.fn();
    rc.rendererRegistry.registerPrimitive({ ...base, name: "a", render, update: boom });
    rc.rendererRegistry.registerPrimitive({ ...base, name: "b", render: after });
    renderFrame(rc);
    expect(render).toHaveBeenCalledWith(expect.anything(), 1);
    expect(after).toHaveBeenCalled();
    expect(rc.emit).toHaveBeenCalledWith(
      "error",
      expect.objectContaining({ code: "RENDER_ERROR", detail: expect.anything() }),
    );
    warn.mockRestore();
  });
});

describe("renderFrame — a custom renderer's priceRange", () => {
  /** A frame with one custom series, on a pane of its own unless told otherwise. */
  function frame(
    priceRange: () => [number, number],
    where: { paneId?: string; scaleId?: "left" | "right" } = {},
  ) {
    const rc = makeRenderContext();
    const times = Array.from({ length: 20 }, (_, i) => 1609459200000 + i * 86400000);
    rc.data.setCandles(times.map((t) => makeCandle(t, 100, 105, 95, 1000)));
    rc.timeScale.setTotalCount(20);
    rc.timeScale.fitContent();
    rc.layout.addPane({ id: "own", flex: 1 });
    const paneId = where.paneId ?? "own";
    const data = times.map((time, i) => ({ time, value: 5 + (i % 3) }));
    rc.data.addSeries(data, { pane: paneId, scaleId: where.scaleId }, "custom" as SeriesType);
    const render = vi.fn();
    rc.rendererRegistry.registerRenderer({ type: "custom", render, priceRange });
    renderFrame(rc);
    const scales = rc.priceScales.get(paneId);
    return { rc, render, scale: scales?.[where.scaleId ?? "right"] as PriceScale };
  }
  /** Whether the scale shows about this range: it adds a margin of its own. */
  const shows = (scale: PriceScale, min: number, max: number) => {
    const reference = new PriceScale();
    reference.setDataRange(min, max);
    expect([scale.min, scale.max]).toEqual([reference.min, reference.max]);
  };

  it("sets the range of a pane, on the left scale too", () => {
    shows(frame(() => [1000, 2000]).scale, 1000, 2000);
    shows(frame(() => [1000, 2000], { scaleId: "left" }).scale, 1000, 2000);
  });

  it("widens the main pane's range, and keeps the candles in view", () => {
    shows(frame(() => [100, 200], { paneId: "main" }).scale, 95, 200);
  });

  it("falls back to the values when it throws, and still draws the series", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { rc, render, scale } = frame(() => {
      throw new Error("boom");
    });
    shows(scale, 5, 7);
    expect(render).toHaveBeenCalled();
    expect(rc.emit).toHaveBeenCalledWith(
      "error",
      expect.objectContaining({
        message: expect.stringMatching(/^series:\w+ threw while rendering: boom$/),
      }),
    );
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe("renderFrame — a custom renderer's priceRange that returns nothing", () => {
  it("is reported, and does not stop the frame", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const rc = makeRenderContext();
    rc.data.setCandles([makeCandle(1609459200000, 100, 105, 95, 1000)]);
    rc.data.addSeries([{ time: 1609459200000, value: 100 }], {}, "custom" as SeriesType);
    const render = vi.fn();
    const priceRange = (() => undefined) as unknown as () => [number, number];
    rc.rendererRegistry.registerRenderer({ type: "custom", render, priceRange });
    expect(() => renderFrame(rc)).not.toThrow();
    expect(render).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe("renderFrame — draw order", () => {
  it("draws 'below' primitives before the candles", () => {
    // A 'below' primitive is a background: drawn after the candles, a
    // translucent zone tinted every body it covered.
    const rc = makeRenderContext();
    const log: string[] = [];
    const ctx = rc.ctx as unknown as { fillStyle: string; fillRect: (...a: number[]) => void };
    ctx.fillRect = () => {
      if (ctx.fillStyle === DARK_THEME.upColor || ctx.fillStyle === DARK_THEME.downColor) {
        log.push("candle");
      }
    };
    rc.rendererRegistry.registerPrimitive({
      name: "zone",
      pane: "main",
      zOrder: "below",
      defaultState: null,
      render: () => {
        log.push("below");
      },
    });
    rc.data.setCandles(
      Array.from({ length: 20 }, (_, i) =>
        makeCandle(1609459200000 + i * 86400000, 100 + i, 105 + i, 95 + i, 1000),
      ),
    );
    rc.timeScale.setTotalCount(20);
    rc.timeScale.fitContent();
    renderFrame(rc);

    const firstCandle = log.indexOf("candle");
    expect(firstCandle).toBeGreaterThan(-1);
    expect(log.indexOf("below")).toBeGreaterThan(-1);
    expect(log.indexOf("below")).toBeLessThan(firstCandle);
  });

  // Logs "candle" for each candle body and lets a test log its own marks.
  function orderLog(rc: RenderContext) {
    const log: string[] = [];
    const ctx = rc.ctx as unknown as {
      fillStyle: string;
      fillRect: (...a: number[]) => void;
      fillText: (text: string, x: number, y: number) => void;
    };
    ctx.fillRect = () => {
      if (ctx.fillStyle === DARK_THEME.upColor || ctx.fillStyle === DARK_THEME.downColor) {
        log.push("candle");
      } else if (ctx.fillStyle.startsWith("rgba(")) {
        log.push("fill");
      }
    };
    ctx.fillText = (text: string) => {
      log.push(`text:${text}`);
    };
    rc.data.setCandles(
      Array.from({ length: 20 }, (_, i) =>
        makeCandle(1609459200000 + i * 86400000, 100 + i, 105 + i, 95 + i, 1000),
      ),
    );
    rc.timeScale.setTotalCount(20);
    rc.timeScale.fitContent();
    return log;
  }

  // Index of the 20th candle body; the current-price tag, drawn later in
  // the candle colour, also logs "candle".
  const lastBody = (log: string[]) =>
    log.findIndex((_, i) => log.slice(0, i + 1).filter((e) => e === "candle").length === 20);

  it("draws a 'below' primitive's renderAbove after the candles and the series", () => {
    const rc = makeRenderContext();
    const log = orderLog(rc);
    rc.data.addSeries(
      Array.from({ length: 20 }, (_, i) => ({ time: 1609459200000 + i * 86400000, value: 100 })),
      { pane: "main", type: "line", color: "#123456" },
      "line",
    );
    const ctx = rc.ctx as unknown as { strokeStyle: string; stroke: () => void };
    ctx.stroke = () => {
      if (ctx.strokeStyle === "#123456") log.push("series");
    };
    const update = vi.fn((s: null) => s);
    rc.rendererRegistry.registerPrimitive({
      name: "zone",
      pane: "main",
      zOrder: "below",
      defaultState: null,
      update,
      render: () => {
        log.push("render");
      },
      renderAbove: () => {
        log.push("renderAbove");
      },
    });
    renderFrame(rc);

    expect(log.filter((e) => e === "render")).toHaveLength(1);
    expect(log.filter((e) => e === "renderAbove")).toHaveLength(1);
    expect(log.indexOf("render")).toBeLessThan(log.indexOf("candle"));
    expect(log.indexOf("renderAbove")).toBeGreaterThan(lastBody(log));
    // The line series strokes before the above pass.
    expect(log.indexOf("series")).toBeGreaterThan(-1);
    expect(log.indexOf("renderAbove")).toBeGreaterThan(log.lastIndexOf("series"));
    // State updates once per pane per frame, not again for renderAbove.
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("runs an 'above' primitive's render and renderAbove once each, after the candles", () => {
    const rc = makeRenderContext();
    const log = orderLog(rc);
    rc.rendererRegistry.registerPrimitive({
      name: "note",
      pane: "main",
      zOrder: "above",
      defaultState: null,
      render: () => {
        log.push("render");
      },
      renderAbove: () => {
        log.push("renderAbove");
      },
    });
    renderFrame(rc);

    expect(log.filter((e) => e === "render" || e === "renderAbove")).toEqual([
      "render",
      "renderAbove",
    ]);
    expect(log.indexOf("render")).toBeGreaterThan(lastBody(log));
  });

  it("draws S/R Confluence bands under the candles and their labels over them", () => {
    // Drawn with the bands, the strength labels at the right edge were
    // hidden by the latest bars, the ones nearest the current price.
    const rc = makeRenderContext();
    const log = orderLog(rc);
    rc.rendererRegistry.registerPrimitive(
      createSrConfluence([{ price: 110, low: 108, high: 112, strength: 80, touchCount: 3 }]),
    );
    renderFrame(rc);

    const label = log.indexOf("text:S80 · ×3");
    expect(log.indexOf("fill")).toBeGreaterThan(-1);
    expect(log.indexOf("fill")).toBeLessThan(log.indexOf("candle"));
    expect(label).toBeGreaterThan(lastBody(log));
  });

  it("draws SMC zones under the candles and their labels and markers over them", () => {
    const rc = makeRenderContext();
    const log = orderLog(rc);
    rc.rendererRegistry.registerPrimitive(
      createSmcLayer({
        orderBlocks: [
          {
            type: "bullish",
            high: 112,
            low: 108,
            startIndex: 5,
            endIndex: null,
            strength: 60,
            mitigated: false,
          },
        ],
        fvgZones: [
          {
            type: "bearish",
            high: 118,
            low: 116,
            startIndex: 10,
            endIndex: 15,
            strength: 50,
            mitigated: false,
          },
        ],
        sweepMarkers: [{ type: "bullish", index: 12, price: 106, label: "SSL" }],
        bosLevels: [{ type: "bullish", price: 115, startIndex: 8, endIndex: 14, label: "BOS" }],
      }),
    );
    renderFrame(rc);

    const lastCandle = lastBody(log);
    expect(log.indexOf("fill")).toBeGreaterThan(-1);
    expect(log.indexOf("fill")).toBeLessThan(log.indexOf("candle"));
    for (const text of ["Bull OB", "FVG", "BOS", "SSL"]) {
      expect(log.indexOf(`text:${text}`)).toBeGreaterThan(lastCandle);
    }
  });
  it("draws the Regime Heatmap shading under the candles and its badge over them", () => {
    // Drawn with the shading, the badge in the top-left corner was hidden
    // by any bar that reached the top of the pane.
    const rc = makeRenderContext();
    const log = orderLog(rc);
    rc.rendererRegistry.registerPrimitive(
      createRegimeHeatmap(
        Array.from({ length: 20 }, (_, i) => ({
          time: 1609459200000 + i * 86400000,
          value: { regime: 2, label: "trending-up", confidence: 0.72 },
        })),
      ),
    );
    renderFrame(rc);

    expect(log.indexOf("fill")).toBeGreaterThan(-1);
    expect(log.indexOf("fill")).toBeLessThan(log.indexOf("candle"));
    expect(log.indexOf("text:trending-up · 72%")).toBeGreaterThan(lastBody(log));
  });

  it("draws Session Zones shading under the candles and the zone labels over them", () => {
    const rc = makeRenderContext();
    const log = orderLog(rc);
    rc.rendererRegistry.registerPrimitive(
      createSessionZones(
        Array.from({ length: 20 }, (_, i) => ({
          time: 1609459200000 + i * 86400000,
          value: { zone: i < 10 ? "London Open KZ" : null, inKillZone: i < 10 },
        })),
      ),
    );
    renderFrame(rc);

    expect(log.indexOf("fill")).toBeGreaterThan(-1);
    expect(log.indexOf("fill")).toBeLessThan(log.indexOf("candle"));
    expect(log.indexOf("text:LON")).toBeGreaterThan(lastBody(log));
  });

  it("still runs renderAbove when the same primitive's render throws", () => {
    const rc = makeRenderContext();
    const log = orderLog(rc);
    rc.rendererRegistry.registerPrimitive({
      name: "broken",
      pane: "main",
      zOrder: "above",
      defaultState: null,
      render: () => {
        throw new Error("boom");
      },
      renderAbove: () => {
        log.push("renderAbove");
      },
    });
    renderFrame(rc);

    expect(log).toContain("renderAbove");
    expect(rc.emit).toHaveBeenCalledWith(
      "error",
      expect.objectContaining({ message: "primitive:broken threw while rendering: boom" }),
    );
  });
});
