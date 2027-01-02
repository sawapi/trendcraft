import { describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import { DARK_THEME } from "../core/types";
import {
  type BacktestResultData,
  renderBacktestSummary,
  renderBacktestTrades,
} from "../renderer/backtest-renderer";
import { makeCandle, makePane, makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

function dl(): DataLayer {
  const d = new DataLayer();
  d.setCandles(Array.from({ length: 20 }, (_, i) => makeCandle(i * 60_000, 100 + i)));
  return d;
}

function baseResult(trades: BacktestResultData["trades"] = []): BacktestResultData {
  return {
    initialCapital: 10_000,
    finalCapital: 11_000,
    totalReturnPercent: 10,
    tradeCount: trades.length,
    winRate: 60,
    maxDrawdown: 5,
    sharpeRatio: 1.2,
    profitFactor: 1.8,
    trades,
    drawdownPeriods: [],
  };
}

describe("renderBacktestTrades", () => {
  const paneRects = [makePane("main", 300)];
  const ts = makeTimeScale(20, 800);
  const ps = makePriceScale(300, 90, 130);
  const priceScales = new Map([["main", ps]]);

  it("no-op when main pane missing", () => {
    const ctx = mockCtx();
    renderBacktestTrades(
      ctx,
      baseResult([
        { entryTime: 0, entryPrice: 100, exitTime: 60_000, exitPrice: 110, returnPercent: 10 },
      ]),
      [makePane("other", 300)],
      priceScales,
      ts,
      dl(),
      DARK_THEME,
    );
    expect(ctx.arc).not.toHaveBeenCalled();
  });

  it("no-op when main price scale missing", () => {
    const ctx = mockCtx();
    renderBacktestTrades(
      ctx,
      baseResult([
        { entryTime: 0, entryPrice: 100, exitTime: 60_000, exitPrice: 110, returnPercent: 10 },
      ]),
      paneRects,
      new Map(),
      ts,
      dl(),
      DARK_THEME,
    );
    expect(ctx.arc).not.toHaveBeenCalled();
  });

  it("renders winning trade with green shading", () => {
    const ctx = mockCtx();
    const shadeAlpha: number[] = [];
    vi.mocked(ctx.fillRect).mockImplementation(() => void shadeAlpha.push(ctx.globalAlpha));
    const fills: string[] = [];
    Object.defineProperty(ctx, "fillStyle", {
      set(v: string) {
        fills.push(v);
      },
      get() {
        return "";
      },
    });
    renderBacktestTrades(
      ctx,
      baseResult([
        {
          entryTime: 0,
          entryPrice: 100,
          exitTime: 600_000,
          exitPrice: 110,
          returnPercent: 10,
          exitReason: "takeProfit",
        },
      ]),
      paneRects,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
    );
    // The shading comes first, faint enough to leave the candles readable
    expect(fills[0]).toBe(DARK_THEME.upColor);
    expect(shadeAlpha).toEqual([0.06]);
    expect(ctx.arc).toHaveBeenCalledTimes(1); // entry (the exit is a diamond)
    expect(ctx.fill).toHaveBeenCalledTimes(2);
  });

  it("renders losing trade with red shading", () => {
    const ctx = mockCtx();
    const shadeAlpha: number[] = [];
    vi.mocked(ctx.fillRect).mockImplementation(() => void shadeAlpha.push(ctx.globalAlpha));
    const fills: string[] = [];
    Object.defineProperty(ctx, "fillStyle", {
      set(v: string) {
        fills.push(v);
      },
      get() {
        return "";
      },
    });
    renderBacktestTrades(
      ctx,
      baseResult([
        {
          entryTime: 0,
          entryPrice: 100,
          exitTime: 600_000,
          exitPrice: 95,
          returnPercent: -5,
          exitReason: "stopLoss",
        },
      ]),
      paneRects,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
    );
    // The shading comes first, faint enough to leave the candles readable
    expect(fills[0]).toBe(DARK_THEME.downColor);
    expect(shadeAlpha).toEqual([0.06]);
  });

  it("falls back on unknown exitReason to default grey", () => {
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
    renderBacktestTrades(
      ctx,
      baseResult([
        {
          entryTime: 0,
          entryPrice: 100,
          exitTime: 600_000,
          exitPrice: 110,
          returnPercent: 10,
          exitReason: "mysterious",
        },
      ]),
      paneRects,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
    );
    expect(strokes.some((c) => c.startsWith("#787b86"))).toBe(true);
  });

  it("uses signal color when exitReason is undefined", () => {
    const ctx = mockCtx();
    const fills: string[] = [];
    Object.defineProperty(ctx, "fillStyle", {
      set(v: string) {
        fills.push(v);
      },
      get() {
        return "";
      },
    });
    renderBacktestTrades(
      ctx,
      baseResult([
        { entryTime: 0, entryPrice: 100, exitTime: 600_000, exitPrice: 110, returnPercent: 10 },
      ]),
      paneRects,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
    );
    // fills: holding shade, entry marker, exit marker
    expect(fills.at(-1)).toBe("#e040fb");
  });

  it("draws a time exit and an end-of-data exit in grey", () => {
    for (const exitReason of ["timeExit", "endOfData"]) {
      const ctx = mockCtx();
      const fills: string[] = [];
      Object.defineProperty(ctx, "fillStyle", {
        set(v: string) {
          fills.push(v);
        },
        get() {
          return "";
        },
      });
      renderBacktestTrades(
        ctx,
        baseResult([
          {
            entryTime: 0,
            entryPrice: 100,
            exitTime: 600_000,
            exitPrice: 110,
            returnPercent: 10,
            exitReason,
          },
        ]),
        paneRects,
        priceScales,
        ts,
        dl(),
        DARK_THEME,
      );
      expect(fills.at(-1)).toBe("#787b86");
    }
  });

  // A signal exit was drawn in the entry marker's blue, so the two ends of a
  // trade could not be told apart.
  it("draws a signal exit in a different colour and shape from the entry", () => {
    const ctx = mockCtx();
    const fills: string[] = [];
    Object.defineProperty(ctx, "fillStyle", {
      set(v: string) {
        fills.push(v);
      },
      get() {
        return "";
      },
    });
    renderBacktestTrades(
      ctx,
      baseResult([
        {
          entryTime: 0,
          entryPrice: 100,
          exitTime: 600_000,
          exitPrice: 110,
          returnPercent: 10,
          exitReason: "signal",
        },
      ]),
      paneRects,
      priceScales,
      ts,
      dl(),
      DARK_THEME,
    );
    const [, entry, exit] = fills;
    expect(entry).toBe("#2196F3");
    expect(exit).not.toBe(entry);
    // A circle for the entry, a diamond for the exit
    expect(ctx.arc).toHaveBeenCalledTimes(1);
    expect(ctx.fill).toHaveBeenCalledTimes(2);
    expect(ctx.lineTo).toHaveBeenCalledTimes(4); // three diamond edges + the link line
  });
});

describe("renderBacktestSummary", () => {
  // On a 375px phone the one-line summary ran past the equity pane into the
  // price axis; items that do not fit go to the next line.
  it("wraps items that would run past maxWidth", () => {
    const ctx = mockCtx(); // measureText → 40 px, so each item is 80 px wide
    renderBacktestSummary(
      ctx,
      baseResult(),
      0,
      0,
      DARK_THEME,
      11,
      undefined,
      undefined,
      undefined,
      200,
    );
    const calls = (ctx.fillText as unknown as { mock: { calls: [string, number, number][] } }).mock
      .calls;
    const values = calls.filter((_, i) => i % 2 === 1); // label, value, label, value, …
    for (const [, x] of values) expect(x + 40).toBeLessThanOrEqual(196);
    expect(new Set(calls.map(([, , y]) => y)).size).toBeGreaterThan(1);
  });

  it("keeps one line when there is room", () => {
    const ctx = mockCtx();
    renderBacktestSummary(ctx, baseResult(), 0, 0, DARK_THEME, 11);
    const calls = (ctx.fillText as unknown as { mock: { calls: [string, number, number][] } }).mock
      .calls;
    expect(new Set(calls.map(([, , y]) => y)).size).toBe(1);
  });

  it("uses upColor for positive return, downColor for negative", () => {
    const ctx = mockCtx();
    const fills: string[] = [];
    Object.defineProperty(ctx, "fillStyle", {
      set(v: string) {
        fills.push(v);
      },
      get() {
        return "";
      },
    });
    renderBacktestSummary(ctx, baseResult(), 0, 0, DARK_THEME, 11);
    expect(fills).toContain(DARK_THEME.upColor);

    const ctx2 = mockCtx();
    const fills2: string[] = [];
    Object.defineProperty(ctx2, "fillStyle", {
      set(v: string) {
        fills2.push(v);
      },
      get() {
        return "";
      },
    });
    renderBacktestSummary(ctx2, { ...baseResult(), totalReturnPercent: -3 }, 0, 0, DARK_THEME, 11);
    expect(fills2).toContain(DARK_THEME.downColor);
  });

  it("uses locale labels when provided", () => {
    const ctx = mockCtx();
    const texts: string[] = [];
    (ctx.fillText as ReturnType<typeof vi.fn>).mockImplementation((t: string) => {
      texts.push(t);
    });
    renderBacktestSummary(ctx, baseResult(), 0, 0, DARK_THEME, 11, {
      return_: "R",
      win: "W",
      sharpe: "S",
      maxDD: "DD",
      pf: "PF",
      trades: "T",
    } as never);
    expect(texts.some((t) => t.startsWith("R:"))).toBe(true);
    expect(texts.some((t) => t.startsWith("W:"))).toBe(true);
  });
});

describe("renderBacktestSummary profit factor", () => {
  const drawn = (profitFactor: number | null): string[] => {
    const ctx = mockCtx();
    const texts: string[] = [];
    (ctx.fillText as ReturnType<typeof vi.fn>).mockImplementation((t: string) => texts.push(t));
    renderBacktestSummary(
      ctx,
      { ...baseResult(), profitFactor: profitFactor as number },
      0,
      0,
      DARK_THEME,
      11,
    );
    return texts;
  };

  it("draws a no-loss profit factor as ∞, also after a JSON round trip", () => {
    // TrendCraft reports a run with no losing trade as Infinity; JSON turns it into null.
    expect(drawn(Number.POSITIVE_INFINITY)).toContain("∞");
    expect(drawn(null)).toContain("∞");
  });

  it("still draws a finite profit factor to 2 decimals", () => {
    expect(drawn(1.8)).toContain("1.80");
  });

  // A NaN Sharpe ratio becomes null in JSON; it threw and stopped the chart.
  it.each([null, undefined, Number.NaN])("draws a Sharpe ratio of %s as —", (sharpeRatio) => {
    const ctx = mockCtx();
    const result = { ...baseResult(), sharpeRatio: sharpeRatio as number };
    renderBacktestSummary(ctx, result, 0, 0, DARK_THEME, 11);
    expect(vi.mocked(ctx.fillText).mock.calls.map(([text]) => text)).toContain("—");
  });
});
