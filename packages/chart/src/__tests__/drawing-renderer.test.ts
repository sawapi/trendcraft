import { describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import type {
  ArrowDrawing,
  ChannelDrawing,
  FibExtensionDrawing,
  FibRetracementDrawing,
  HLineDrawing,
  HRayDrawing,
  RayDrawing,
  RectangleDrawing,
  TextLabelDrawing,
  TrendLineDrawing,
  VLineDrawing,
} from "../core/types";
import { DARK_THEME } from "../core/types";
import { DEFAULT_FIB_EXTENSION_LEVELS } from "../integration/drawing-helpers";
import { renderDrawings } from "../renderer/drawing-renderer";
import { makeCandle, makePane, makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

const theme = DARK_THEME;

function setup() {
  const ctx = mockCtx();
  const dl = new DataLayer();
  const candles = [makeCandle(1000, 100), makeCandle(2000, 110), makeCandle(3000, 105)];
  dl.setCandles(candles);
  const ts = makeTimeScale(3, 800);
  const ps = makePriceScale(400, 80, 120);
  const paneRects = [makePane("main", 400)];
  const priceScales = new Map([["main", ps]]);
  return { ctx, dl, ts, ps, paneRects, priceScales };
}

describe("renderDrawings", () => {
  it("returns early for empty drawings", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    renderDrawings(ctx, [], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.save).not.toHaveBeenCalled();
  });

  it("returns early when main pane is missing", () => {
    const { ctx, ts, dl } = setup();
    const priceScales = new Map([["main", makePriceScale()]]);
    renderDrawings(
      ctx,
      [{ id: "1", type: "hline", price: 100 } as HLineDrawing],
      [makePane("rsi")],
      priceScales,
      ts,
      dl,
      theme,
      11,
    );
    expect(ctx.save).not.toHaveBeenCalled();
  });

  it("renders hline drawing", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const hline: HLineDrawing = { id: "1", type: "hline", price: 105 };
    renderDrawings(ctx, [hline], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.setLineDash).toHaveBeenCalledWith([6, 3]);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalled(); // price label
  });

  it("renders trendline drawing", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const trendline: TrendLineDrawing = {
      id: "2",
      type: "trendline",
      startTime: 1000,
      startPrice: 100,
      endTime: 3000,
      endPrice: 110,
    };
    renderDrawings(ctx, [trendline], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalledTimes(2); // two endpoints
  });

  it("renders fibonacci retracement", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const fib: FibRetracementDrawing = {
      id: "3",
      type: "fibRetracement",
      startTime: 1000,
      startPrice: 100,
      endTime: 3000,
      endPrice: 120,
    };
    renderDrawings(ctx, [fib], paneRects, priceScales, ts, dl, theme, 11);
    // 7 default fib levels = 7 horizontal lines + labels
    expect(ctx.fillText).toHaveBeenCalled();
    expect(ctx.stroke).toHaveBeenCalled();
  });

  // The level line ran through the middle of its own label.
  it("puts each fibonacci label clear of its line, inside the pane", () => {
    const { ctx, paneRects, priceScales, ts, dl, ps } = setup();
    const top = ps.yToPrice(3);
    const fib: FibRetracementDrawing = {
      id: "fib-label",
      type: "fibRetracement",
      startTime: 1000,
      startPrice: 90,
      endTime: 3000,
      endPrice: top,
      levels: [0, 0.5],
    };
    const baselines: string[] = [];
    vi.mocked(ctx.fillText).mockImplementation(() => {
      baselines.push(ctx.textBaseline);
    });
    renderDrawings(ctx, [fib], paneRects, priceScales, ts, dl, theme, 11);
    expect(baselines).toEqual(["bottom", "bottom"]);
    const [atTop, middle] = vi.mocked(ctx.fillText).mock.calls.map(([, , y]) => y);
    expect(middle).toBeCloseTo(ps.priceToY((90 + top) / 2) - 2);
    // No room above a line at the pane's top edge: under it
    expect(atTop - 11).toBeGreaterThan(3);
  });

  it("renders ray drawing (extends to pane edge, start dot only)", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const ray: RayDrawing = {
      id: "4",
      type: "ray",
      startTime: 1000,
      startPrice: 100,
      endTime: 3000,
      endPrice: 110,
    };
    renderDrawings(ctx, [ray], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalledTimes(1); // start point only
  });

  it("renders hray drawing (dashed line from anchor)", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const hray: HRayDrawing = { id: "5", type: "hray", time: 1000, price: 105 };
    renderDrawings(ctx, [hray], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.setLineDash).toHaveBeenCalledWith([6, 3]);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalledTimes(1); // anchor dot
  });

  it("renders vline drawing (vertical dashed line)", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const vline: VLineDrawing = { id: "6", type: "vline", time: 2000 };
    renderDrawings(ctx, [vline], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.setLineDash).toHaveBeenCalledWith([6, 3]);
    expect(ctx.stroke).toHaveBeenCalled();
  });

  it("renders rectangle drawing (fill + border)", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const rect: RectangleDrawing = {
      id: "7",
      type: "rectangle",
      startTime: 1000,
      startPrice: 100,
      endTime: 3000,
      endPrice: 115,
    };
    renderDrawings(ctx, [rect], paneRects, priceScales, ts, dl, theme, 11);
    // fillRect for clipping bg + rectangle fill, strokeRect for border
    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.strokeRect).toHaveBeenCalled();
  });

  it("renders channel drawing (fill + two lines)", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const ch: ChannelDrawing = {
      id: "8",
      type: "channel",
      startTime: 1000,
      startPrice: 100,
      endTime: 3000,
      endPrice: 110,
      channelWidth: 5,
    };
    renderDrawings(ctx, [ch], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.fill).toHaveBeenCalled(); // channel fill
    // Two stroke calls for two parallel lines
    expect(ctx.stroke).toHaveBeenCalled();
  });

  it("renders fibExtension drawing (lines + labels)", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const ext: FibExtensionDrawing = {
      id: "9",
      type: "fibExtension",
      startTime: 1000,
      startPrice: 100,
      endTime: 3000,
      endPrice: 120,
    };
    renderDrawings(ctx, [ext], paneRects, priceScales, ts, dl, theme, 11);
    // Default levels → labels + lines
    expect(ctx.fillText).toHaveBeenCalled();
    expect(ctx.stroke).toHaveBeenCalled();
  });

  describe("fibExtension levels", () => {
    type Call = unknown[];
    const calls = (fn: unknown): Call[] => (fn as { mock: { calls: Call[] } }).mock.calls;
    const labelCall = (ctx: CanvasRenderingContext2D, pct: string) =>
      calls(ctx.fillText).find((c) => String(c[0]).startsWith(pct));

    it("measures each level from C by the A → B move", () => {
      const { ctx, paneRects, priceScales, ts, dl, ps } = setup();
      const ext: FibExtensionDrawing = {
        id: "ext-c",
        type: "fibExtension",
        startTime: 1000,
        startPrice: 90,
        endTime: 2000,
        endPrice: 100,
        pointCTime: 3000,
        pointCPrice: 95,
        levels: [0, 1, 1.618],
      };
      renderDrawings(ctx, [ext], paneRects, priceScales, ts, dl, theme, 11);
      // C + ratio × (B − A): 95, 105, 111.18 — not A + ratio × (B − A).
      expect(labelCall(ctx, "0.0%")?.[2]).toBeCloseTo(ps.priceToY(95) - 2);
      expect(labelCall(ctx, "100.0%")?.[2]).toBeCloseTo(ps.priceToY(105) - 2);
      expect(labelCall(ctx, "161.8%")?.[2]).toBeCloseTo(ps.priceToY(111.18) - 2);
    });

    it("starts the level lines and labels at C and runs them to the right edge", () => {
      const { ctx, paneRects, priceScales, ts, dl, ps } = setup();
      const ext: FibExtensionDrawing = {
        id: "ext-x",
        type: "fibExtension",
        startTime: 1000,
        startPrice: 90,
        endTime: 2000,
        endPrice: 100,
        pointCTime: 3000,
        pointCPrice: 95,
        levels: [1],
      };
      renderDrawings(ctx, [ext], paneRects, priceScales, ts, dl, theme, 11);
      const xC = ts.indexToX(2);
      const yLevel = Math.round(ps.priceToY(105)) + 0.5;
      expect(ctx.moveTo).toHaveBeenCalledWith(xC, yLevel);
      expect(ctx.lineTo).toHaveBeenCalledWith(800, yLevel);
      expect(ctx.moveTo).not.toHaveBeenCalledWith(0, yLevel);
      expect(labelCall(ctx, "100.0%")?.[1]).toBe(xC + 4);
    });

    it("keeps the labels inside the pane when C is near the right edge", () => {
      const { ctx, paneRects, priceScales, ts, dl } = setup();
      // A label wider than the room right of C, so starting at C would run
      // into the price axis.
      (ctx.measureText as unknown as { mockReturnValue: (v: unknown) => void }).mockReturnValue({
        width: 700,
      });
      const ext: FibExtensionDrawing = {
        id: "ext-edge",
        type: "fibExtension",
        startTime: 1000,
        startPrice: 91,
        endTime: 2000,
        endPrice: 101,
        pointCTime: 3000,
        pointCPrice: 96,
        levels: [1.272],
      };
      renderDrawings(ctx, [ext], paneRects, priceScales, ts, dl, theme, 11);
      const xC = ts.indexToX(2);
      expect(xC + 4 + 700).toBeGreaterThan(800);
      expect(labelCall(ctx, "127.2%")?.[1]).toBe(800 - 700 - 4);
    });

    it("gives a ratio without a color of its own a color no other level uses", () => {
      const { ctx, paneRects, priceScales, ts, dl } = setup();
      const colorByLabel = new Map<string, string>();
      (
        ctx.fillText as unknown as { mockImplementation: (f: (t: string) => void) => void }
      ).mockImplementation((text: string) => {
        colorByLabel.set(text.split("%")[0], String(ctx.fillStyle));
      });
      const ext: FibExtensionDrawing = {
        id: "ext-custom",
        type: "fibExtension",
        startTime: 1000,
        startPrice: 100,
        endTime: 2000,
        endPrice: 110,
        levels: [0, 0.236, 0.382, 1, 1.272, 1.5, 3.618],
      };
      renderDrawings(ctx, [ext], paneRects, priceScales, ts, dl, theme, 11);
      const colors = [...colorByLabel.values()];
      expect(colors).toHaveLength(7);
      // 0 and 1 share the anchor grey; every other level has its own color.
      expect(colorByLabel.get("0.0")).toBe(colorByLabel.get("100.0"));
      expect(new Set(colors).size).toBe(6);
    });

    it("keeps a listed ratio's color whatever other levels are drawn", () => {
      const colorOf = (levels: number[]) => {
        const { ctx, paneRects, priceScales, ts, dl } = setup();
        let color = "";
        (
          ctx.fillText as unknown as { mockImplementation: (f: (t: string) => void) => void }
        ).mockImplementation((text: string) => {
          if (text.startsWith("161.8%")) color = String(ctx.fillStyle);
        });
        const ext: FibExtensionDrawing = {
          id: "ext-keep",
          type: "fibExtension",
          startTime: 1000,
          startPrice: 100,
          endTime: 2000,
          endPrice: 110,
          levels,
        };
        renderDrawings(ctx, [ext], paneRects, priceScales, ts, dl, theme, 11);
        return color;
      };
      expect(colorOf([1.618])).toBe(colorOf([0, 0.5, 1, 1.618, 4.236]));
    });

    it("uses A as C when no C is given", () => {
      const { ctx, paneRects, priceScales, ts, dl, ps } = setup();
      const ext: FibExtensionDrawing = {
        id: "ext-ab",
        type: "fibExtension",
        startTime: 2000,
        startPrice: 90,
        endTime: 3000,
        endPrice: 100,
        levels: [1.618],
      };
      renderDrawings(ctx, [ext], paneRects, priceScales, ts, dl, theme, 11);
      const yLevel = Math.round(ps.priceToY(106.18)) + 0.5;
      expect(ctx.moveTo).toHaveBeenCalledWith(ts.indexToX(1), yLevel);
    });

    it("draws the shared default levels when the drawing has none", () => {
      const { ctx, paneRects, priceScales, ts, dl } = setup();
      const ext: FibExtensionDrawing = {
        id: "ext-default",
        type: "fibExtension",
        startTime: 1000,
        startPrice: 100,
        endTime: 2000,
        endPrice: 110,
      };
      renderDrawings(ctx, [ext], paneRects, priceScales, ts, dl, theme, 11);
      const pcts = calls(ctx.fillText).map((c) => String(c[0]).split("%")[0]);
      expect(pcts).toEqual(DEFAULT_FIB_EXTENSION_LEVELS.map((l) => (l * 100).toFixed(1)));
    });
  });

  it("renders textLabel drawing", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const label: TextLabelDrawing = {
      id: "10",
      type: "textLabel",
      time: 2000,
      price: 105,
      text: "Support",
      backgroundColor: "rgba(0,0,0,0.5)",
    };
    renderDrawings(ctx, [label], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.fillText).toHaveBeenCalled();
    expect(ctx.fillRect).toHaveBeenCalled(); // background
  });

  it("renders arrow drawing (line + arrowhead)", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();
    const arrow: ArrowDrawing = {
      id: "11",
      type: "arrow",
      startTime: 1000,
      startPrice: 100,
      endTime: 3000,
      endPrice: 110,
    };
    renderDrawings(ctx, [arrow], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.stroke).toHaveBeenCalled(); // line
    expect(ctx.fill).toHaveBeenCalled(); // arrowhead triangle
  });

  it("clamps textLabel fontSize to [8, 200] (no crash on extreme values)", () => {
    const { ctx, paneRects, priceScales, ts, dl } = setup();

    // Extremely large fontSize — should not crash
    const huge: TextLabelDrawing = {
      id: "12",
      type: "textLabel",
      time: 2000,
      price: 105,
      text: "Huge",
      fontSize: 999999,
    };
    renderDrawings(ctx, [huge], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.fillText).toHaveBeenCalled();

    // Negative fontSize — should not crash
    const tiny: TextLabelDrawing = {
      id: "13",
      type: "textLabel",
      time: 2000,
      price: 105,
      text: "Tiny",
      fontSize: -10,
    };
    renderDrawings(ctx, [tiny], paneRects, priceScales, ts, dl, theme, 11);
    expect(ctx.fillText).toHaveBeenCalled();
  });
});
