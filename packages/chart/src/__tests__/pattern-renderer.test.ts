import { describe, expect, it, type vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import { DARK_THEME } from "../core/types";
import { type ChartPatternSignal, renderPatterns } from "../renderer/pattern-renderer";
import { makeCandle, makePane, makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

function dl(): DataLayer {
  const d = new DataLayer();
  d.setCandles(Array.from({ length: 30 }, (_, i) => makeCandle(i * 60_000, 100 + i)));
  return d;
}

function pat(overrides: Partial<ChartPatternSignal> = {}): ChartPatternSignal {
  return {
    time: 0,
    type: "double_top",
    pattern: {
      startTime: 0,
      endTime: 600_000,
      keyPoints: [
        { time: 60_000, index: 1, price: 110, label: "A" },
        { time: 180_000, index: 3, price: 120, label: "B" },
        { time: 300_000, index: 5, price: 115, label: "C" },
      ],
    },
    confidence: 85,
    confirmed: true,
    ...overrides,
  };
}

describe("renderPatterns", () => {
  const panes = [makePane("main", 300)];
  const ts = makeTimeScale(30, 800);
  const ps = makePriceScale(300, 90, 130);
  const priceScales = new Map([["main", ps]]);

  it("no-ops on empty array", () => {
    const ctx = mockCtx();
    renderPatterns(ctx, [], panes, priceScales, ts, dl(), DARK_THEME, 11);
    expect(ctx.save).not.toHaveBeenCalled();
  });

  it("no-op without main pane", () => {
    const ctx = mockCtx();
    renderPatterns(ctx, [pat()], [makePane("other")], priceScales, ts, dl(), DARK_THEME, 11);
    expect(ctx.stroke).not.toHaveBeenCalled();
  });

  it("no-op without main price scale", () => {
    const ctx = mockCtx();
    renderPatterns(ctx, [pat()], panes, new Map(), ts, dl(), DARK_THEME, 11);
    expect(ctx.stroke).not.toHaveBeenCalled();
  });

  it("skips patterns with fewer than 2 key points", () => {
    const ctx = mockCtx();
    renderPatterns(
      ctx,
      [
        pat({
          pattern: {
            startTime: 0,
            endTime: 60_000,
            keyPoints: [{ time: 0, index: 0, price: 100, label: "X" }],
          },
        }),
      ],
      panes,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
      11,
    );
    // save/restore still happens; but no stroke for outline
    expect(ctx.stroke).not.toHaveBeenCalled();
  });

  it("draws bullish pattern with green color", () => {
    const ctx = mockCtx();
    const strokes: string[] = [];
    Object.defineProperty(ctx, "strokeStyle", {
      set(v: string) {
        strokes.push(v);
      },
      get() {
        return "";
      },
    });
    renderPatterns(
      ctx,
      [pat({ type: "inverse_head_and_shoulders" })],
      panes,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
      11,
    );
    expect(strokes).toContain("#26a69a");
  });

  it("draws bearish pattern with red color", () => {
    const ctx = mockCtx();
    const strokes: string[] = [];
    Object.defineProperty(ctx, "strokeStyle", {
      set(v: string) {
        strokes.push(v);
      },
      get() {
        return "";
      },
    });
    renderPatterns(
      ctx,
      [pat({ type: "double_top" })],
      panes,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
      11,
    );
    expect(strokes).toContain("#ef5350");
  });

  it("draws neutral pattern with orange color", () => {
    const ctx = mockCtx();
    const strokes: string[] = [];
    Object.defineProperty(ctx, "strokeStyle", {
      set(v: string) {
        strokes.push(v);
      },
      get() {
        return "";
      },
    });
    renderPatterns(
      ctx,
      [pat({ type: "symmetrical_triangle" })],
      panes,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
      11,
    );
    expect(strokes).toContain("#FF9800");
  });

  it.each([
    ["bullish_flag", "bullish"],
    ["ascending_triangle", "bullish"],
    ["double_bottom", "bullish"],
    ["falling_wedge", "bullish"],
    ["descending_triangle", "bearish"],
    ["rising_wedge", "bearish"],
    ["bear_pennant", "bearish"],
  ])("classifies %s as %s", (type, expected) => {
    const ctx = mockCtx();
    const strokes: string[] = [];
    Object.defineProperty(ctx, "strokeStyle", {
      set(v: string) {
        strokes.push(v);
      },
      get() {
        return "";
      },
    });
    renderPatterns(ctx, [pat({ type })], panes, priceScales, ts, dl(), DARK_THEME, 11);
    const expectedColor = expected === "bullish" ? "#26a69a" : "#ef5350";
    expect(strokes).toContain(expectedColor);
  });

  it("draws neckline when present", () => {
    const ctx = mockCtx();
    const dashes: number[][] = [];
    (ctx.setLineDash as ReturnType<typeof vi.fn>).mockImplementation((d: number[]) => {
      dashes.push([...d]);
    });
    renderPatterns(
      ctx,
      [
        pat({
          pattern: {
            ...pat().pattern,
            neckline: { startPrice: 110, endPrice: 112, slope: 0.01, currentPrice: 111 },
          },
        }),
      ],
      panes,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
      11,
    );
    expect(dashes).toEqual(expect.arrayContaining([[6, 3]]));
  });

  it("draws a sloped neckline through both troughs", () => {
    const ctx = mockCtx();
    let dash: number[] = [];
    (ctx.setLineDash as ReturnType<typeof vi.fn>).mockImplementation((d: number[]) => {
      dash = d;
    });
    const neckline: [number, number][] = [];
    const record = (x: number, y: number) => {
      if (dash.length === 2 && dash[0] === 6) neckline.push([x, y]);
    };
    (ctx.moveTo as ReturnType<typeof vi.fn>).mockImplementation(record);
    (ctx.lineTo as ReturnType<typeof vi.fn>).mockImplementation(record);
    // Troughs at 100 (bar 4) and 94 (bar 10): one point lower per bar, so
    // the line is at 90 under the right shoulder (bar 14).
    renderPatterns(
      ctx,
      [
        pat({
          type: "head_and_shoulders",
          pattern: {
            startTime: 2 * 60_000,
            endTime: 14 * 60_000,
            keyPoints: [
              { time: 2 * 60_000, index: 2, price: 110, label: "Left Shoulder" },
              { time: 4 * 60_000, index: 4, price: 100, label: "Left Trough" },
              { time: 7 * 60_000, index: 7, price: 125, label: "Head" },
              { time: 10 * 60_000, index: 10, price: 94, label: "Right Trough" },
              { time: 14 * 60_000, index: 14, price: 108, label: "Right Shoulder" },
            ],
            neckline: { startPrice: 100, endPrice: 94, slope: -1, currentPrice: 90 },
          },
        }),
      ],
      panes,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
      11,
    );
    expect(neckline).toHaveLength(2);
    const [a, b] = neckline;
    const yAt = (x: number) => a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    expect(yAt(ts.indexToX(4))).toBeCloseTo(ps.priceToY(100), 6);
    expect(yAt(ts.indexToX(10))).toBeCloseTo(ps.priceToY(94), 6);
  });

  it("draws target line and label when target present", () => {
    const ctx = mockCtx();
    const texts: string[] = [];
    (ctx.fillText as ReturnType<typeof vi.fn>).mockImplementation((t: string) => {
      texts.push(t);
    });
    renderPatterns(
      ctx,
      [pat({ pattern: { ...pat().pattern, target: 130 } })],
      panes,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
      11,
    );
    expect(texts.some((t) => t.startsWith("T:"))).toBe(true);
  });

  it("includes pattern name and confidence in label", () => {
    const ctx = mockCtx();
    const texts: string[] = [];
    (ctx.fillText as ReturnType<typeof vi.fn>).mockImplementation((t: string) => {
      texts.push(t);
    });
    renderPatterns(
      ctx,
      [pat({ type: "head_and_shoulders", confidence: 72 })],
      panes,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
      11,
    );
    expect(texts.some((t) => t.includes("head and shoulders") && t.includes("72%"))).toBe(true);
  });
});
