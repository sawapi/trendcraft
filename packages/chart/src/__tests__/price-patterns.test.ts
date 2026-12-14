import { describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import type { PrimitiveRenderContext } from "../core/plugin-types";
import type { PriceScale, TimeScale } from "../core/scale";
import type { PaneRect, ThemeColors } from "../core/types";
import {
  createPricePatterns,
  filterPricePatterns,
  type PricePatternSignal,
} from "../plugins/price-patterns";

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
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 30 }) as TextMetrics),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textBaseline: "",
    textAlign: "",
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
    dataLayer: new DataLayer(),
    theme: mockTheme,
  } as PrimitiveRenderContext;
}

function makeSignal(overrides: Partial<PricePatternSignal> = {}): PricePatternSignal {
  return {
    type: "double_bottom",
    confidence: 80,
    pattern: {
      startTime: 1000,
      endTime: 2000,
      keyPoints: [
        { index: 5, price: 100, label: "First Trough" },
        { index: 15, price: 110, label: "Pull-back Peak" },
        { index: 25, price: 100, label: "Second Trough" },
      ],
      neckline: { startPrice: 110, endPrice: 110, currentPrice: 110 },
      target: 120,
    },
    ...overrides,
  };
}

describe("createPricePatterns", () => {
  it("returns a primitive plugin with stable identity", () => {
    const plugin = createPricePatterns([]);
    expect(plugin.name).toBe("trendcraft-price-patterns");
    expect(plugin.pane).toBe("main");
    expect(plugin.zOrder).toBe("above");
  });

  it("renders nothing when no signals are present", () => {
    const plugin = createPricePatterns([]);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    // Pane clip still fires (it always runs), but no fill / stroke happens.
    expect(ctx.fill).not.toHaveBeenCalled();
    expect(ctx.stroke).not.toHaveBeenCalled();
  });

  it("draws zigzag + neckline + body shading + target for an in-range pattern", () => {
    const plugin = createPricePatterns([makeSignal()]);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    expect(ctx.stroke).toHaveBeenCalled(); // zigzag + neckline + target line
    expect(ctx.fill).toHaveBeenCalled(); // body shading + label pills
    expect(ctx.setLineDash).toHaveBeenCalledWith([5, 4]);
    expect(ctx.setLineDash).toHaveBeenCalledWith([3, 3]);
  });

  it("filters patterns below the minConfidence threshold", () => {
    const low = makeSignal({ confidence: 20 });
    const plugin = createPricePatterns([low], { minConfidence: 60 });
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    expect(ctx.stroke).not.toHaveBeenCalled();
  });

  it("dedups overlapping patterns by keeping the higher-confidence one", () => {
    const a = makeSignal({ confidence: 70 });
    const b = makeSignal({ confidence: 90 });
    const plugin = createPricePatterns([a, b]);
    expect(plugin.defaultState.renders).toHaveLength(1);
    expect(plugin.defaultState.renders[0].signal.confidence).toBe(90);
  });

  it("classifies bearish PatternType values with direction='bear'", () => {
    const top = makeSignal({ type: "double_top" });
    const plugin = createPricePatterns([top]);
    expect(plugin.defaultState.renders[0].direction).toBe("bear");
  });

  it("classifies every documented bullish PatternType with direction='bull'", () => {
    const bullishTypes = [
      "double_bottom",
      "inverse_head_shoulders",
      "cup_handle",
      "triangle_ascending",
      "falling_wedge",
      "bull_flag",
      "bull_pennant",
      "gartley_bullish",
      "butterfly_bullish",
      "bat_bullish",
      "crab_bullish",
      "shark_bullish",
    ];
    for (const type of bullishTypes) {
      const plugin = createPricePatterns([makeSignal({ type })]);
      expect(plugin.defaultState.renders[0].direction, `${type} should be bull`).toBe("bull");
    }
  });

  it("classifies every documented bearish PatternType with direction='bear'", () => {
    const bearishTypes = [
      "double_top",
      "head_shoulders",
      "triangle_descending",
      "rising_wedge",
      "bear_flag",
      "bear_pennant",
      "gartley_bearish",
      "butterfly_bearish",
      "bat_bearish",
      "crab_bearish",
      "shark_bearish",
    ];
    for (const type of bearishTypes) {
      const plugin = createPricePatterns([makeSignal({ type })]);
      expect(plugin.defaultState.renders[0].direction, `${type} should be bear`).toBe("bear");
    }
  });

  it("classifies direction-neutral PatternType values with direction='neutral'", () => {
    // Without the neutral track, ambiguous-breakout types would fall
    // through to the bearish palette. Channels (ascending/descending/
    // horizontal) and symmetric triangles describe the *envelope* shape
    // but commit no breakout direction, so they should render neutral
    // until a host explicitly classifies them via `bullishTypes` /
    // `bearishTypes`.
    const neutralTypes = [
      "triangle_symmetrical",
      "channel_horizontal",
      "channel_ascending",
      "channel_descending",
    ];
    for (const type of neutralTypes) {
      const plugin = createPricePatterns([makeSignal({ type })]);
      expect(plugin.defaultState.renders[0].direction, `${type} should be neutral`).toBe("neutral");
    }
  });

  it("respects bullishTypes override", () => {
    const top = makeSignal({ type: "custom_bull" });
    const plugin = createPricePatterns([top], { bullishTypes: ["custom_bull"] });
    expect(plugin.defaultState.renders[0].direction).toBe("bull");
  });

  it("respects bearishTypes override", () => {
    const sig = makeSignal({ type: "custom_bear" });
    const plugin = createPricePatterns([sig], { bearishTypes: ["custom_bear"] });
    expect(plugin.defaultState.renders[0].direction).toBe("bear");
  });

  it("skips a pattern entirely when its key points fall outside the visible range", () => {
    const offscreen = makeSignal({
      pattern: {
        startTime: 1000,
        endTime: 2000,
        keyPoints: [
          { index: 100, price: 100, label: "First Trough" },
          { index: 110, price: 110, label: "Second Trough" },
        ],
      },
    });
    const plugin = createPricePatterns([offscreen]);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    expect(ctx.stroke).not.toHaveBeenCalled();
  });

  it("filterPricePatterns matches the internal filter so callers can pre-check", () => {
    // Three signals: one below the default 60 confidence floor, two above
    // but with overlapping envelopes — only the higher-confidence one of
    // the two should survive, plus zero from the low-confidence one.
    const lowConf = makeSignal({ confidence: 30 });
    const a = makeSignal({ confidence: 75 });
    const b = makeSignal({ confidence: 90 });
    const out = filterPricePatterns([lowConf, a, b]);
    expect(out).toHaveLength(1);
    expect(out[0].confidence).toBe(90);
  });

  it("filterPricePatterns honors maxPatterns", () => {
    const sigs = Array.from({ length: 5 }, (_, i) =>
      makeSignal({
        confidence: 70 + i,
        pattern: {
          startTime: i * 10000,
          endTime: i * 10000 + 100,
          keyPoints: [{ index: i, price: 100, label: "First Trough" }],
        },
      }),
    );
    expect(filterPricePatterns(sigs, { maxPatterns: 3 })).toHaveLength(3);
  });

  it("suppresses an anchor label when overridden to null", () => {
    const plugin = createPricePatterns([makeSignal()], {
      anchorLabels: { "First Trough": null },
    });
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    // fillText runs once per visible label; without the suppressed "First Trough"
    // we have "Bottom 2" + "Target".
    const calls = (ctx.fillText as unknown as { mock: { calls: unknown[] } }).mock.calls;
    expect(calls.length).toBe(2);
  });
});

// ---- Head-and-shoulders geometry and confirmation styling ----

type Pt = [number, number];
type Op = { kind: "stroke" | "fill"; style: string; alpha: number; dash: number[]; path: Pt[] };

/** A context that records each stroked / filled path with the state it was drawn in. */
function recordingCtx() {
  const ops: Op[] = [];
  let path: Pt[] = [];
  let dash: number[] = [];
  const saved: number[] = [];
  const ctx = {
    ...mockCtx(),
    globalAlpha: 1,
    beginPath: () => {
      path = [];
    },
    moveTo: (x: number, y: number) => path.push([x, y]),
    lineTo: (x: number, y: number) => path.push([x, y]),
    setLineDash: (d: number[]) => {
      dash = d;
    },
    save() {
      saved.push(this.globalAlpha);
    },
    restore() {
      this.globalAlpha = saved.pop() ?? 1;
    },
    stroke() {
      ops.push({
        kind: "stroke",
        style: String(this.strokeStyle),
        alpha: this.globalAlpha,
        dash,
        path,
      });
    },
    fill() {
      ops.push({
        kind: "fill",
        style: String(this.fillStyle),
        alpha: this.globalAlpha,
        dash,
        path,
      });
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

const X = (i: number) => i * 8 + 4;
const Y = (p: number) => 400 - p * 2;
/** y on the straight line through a and b at x. */
const lineY = (a: Pt, b: Pt, x: number) => a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);

// Troughs at 100 (bar 10) and 94 (bar 30): a neckline sloping down.
function hsSignal(overrides: Partial<PricePatternSignal> = {}): PricePatternSignal {
  return {
    type: "head_shoulders",
    confidence: 80,
    confirmed: false,
    pattern: {
      startTime: 5 * 100,
      endTime: 36 * 100,
      keyPoints: [
        { index: 5, price: 112, label: "Left Shoulder" },
        { index: 10, price: 100, label: "Left Trough" },
        { index: 20, price: 125, label: "Head" },
        { index: 30, price: 94, label: "Right Trough" },
        { index: 36, price: 111, label: "Right Shoulder" },
      ],
      neckline: { startPrice: 100, endPrice: 94, currentPrice: 92.2 },
      target: 60,
    },
    ...overrides,
  };
}

function renderHs(signal: PricePatternSignal, timeScale: TimeScale = mockTimeScale) {
  const plugin = createPricePatterns([signal]);
  const { ctx, ops } = recordingCtx();
  plugin.render(
    {
      ...makeCtx(ctx),
      timeScale,
      // Bar i has time i * 100.
      dataLayer: { candles: [], indexAtTime: (t: number) => Math.round(t / 100) },
    } as unknown as PrimitiveRenderContext,
    plugin.defaultState,
  );
  const strokes = ops.filter((o) => o.kind === "stroke");
  return {
    ops,
    zigzag: strokes[0],
    neckline: strokes.find((o) => o.style.endsWith(",0.85)")) as Op,
    projector: strokes.find((o) => o.style.endsWith(",0.9)")) as Op,
    body: ops.find((o) => o.kind === "fill") as Op,
  };
}

describe("createPricePatterns — head and shoulders", () => {
  const leftTrough: Pt = [X(10), Y(100)];
  const rightTrough: Pt = [X(30), Y(94)];

  it("draws the neckline through both troughs", () => {
    const { neckline } = renderHs(hsSignal());
    const [a, b] = neckline.path;
    expect(lineY(a, b, leftTrough[0])).toBeCloseTo(leftTrough[1], 6);
    expect(lineY(a, b, rightTrough[0])).toBeCloseTo(rightTrough[1], 6);
    // From the left shoulder to the right shoulder while unconfirmed.
    expect(a[0]).toBe(X(5));
    expect(b[0]).toBe(X(36));
  });

  it("draws an inverse pattern's neckline through both peaks", () => {
    const { neckline } = renderHs(
      hsSignal({
        type: "inverse_head_shoulders",
        pattern: {
          startTime: 500,
          endTime: 3600,
          keyPoints: [
            { index: 5, price: 88, label: "Left Shoulder" },
            { index: 10, price: 100, label: "Left Peak" },
            { index: 20, price: 75, label: "Head" },
            { index: 30, price: 106, label: "Right Peak" },
            { index: 36, price: 89, label: "Right Shoulder" },
          ],
          neckline: { startPrice: 100, endPrice: 106, currentPrice: 107.8 },
          target: 140,
        },
      }),
    );
    const [a, b] = neckline.path;
    expect(lineY(a, b, X(10))).toBeCloseTo(Y(100), 6);
    expect(lineY(a, b, X(30))).toBeCloseTo(Y(106), 6);
  });

  it("closes the body shading along the neckline", () => {
    const { body } = renderHs(hsSignal());
    const first = body.path[0];
    const last = body.path[body.path.length - 1];
    expect(lineY(leftTrough, rightTrough, first[0])).toBeCloseTo(first[1], 6);
    expect(lineY(leftTrough, rightTrough, last[0])).toBeCloseTo(last[1], 6);
  });

  it("extends a confirmed neckline to the breakout and projects the target from there", () => {
    const { neckline, projector } = renderHs(hsSignal({ confirmed: true, breakoutTime: 40 * 100 }));
    const end = neckline.path[1];
    expect(end[0]).toBe(X(40));
    expect(lineY(leftTrough, rightTrough, end[0])).toBeCloseTo(end[1], 6);
    // The measured move starts on the neckline at the breakout bar.
    expect(projector.path[0][0]).toBeCloseTo(end[0], 6);
    expect(projector.path[0][1]).toBeCloseTo(end[1], 6);
    expect(projector.path[1][1]).toBe(Y(60));
  });

  it("starts an unconfirmed pattern's projector on the neckline, not on the shoulder", () => {
    const { neckline, projector } = renderHs(hsSignal({ breakoutTime: 40 * 100 }));
    // No breakout yet: the neckline stops at the right shoulder.
    expect(neckline.path[1][0]).toBe(X(36));
    expect(projector.path[0][1]).toBeCloseTo(neckline.path[1][1], 6);
  });

  it("fades an unconfirmed pattern's lines, keeping labels legible", () => {
    const { ops, zigzag, neckline, projector, body } = renderHs(hsSignal());
    // The zigzag stays solid so it never reads as the dashed neckline.
    expect(zigzag.dash).toEqual([]);
    expect(neckline.dash).toEqual([5, 4]);
    for (const o of [zigzag, neckline, projector, body]) expect(o.alpha).toBe(0.5);
    const pills = ops.filter((o) => o.kind === "fill" && o.style.endsWith(",0.92)"));
    expect(pills.length).toBeGreaterThan(0);
    for (const o of pills) expect(o.alpha).toBe(1);
  });

  it("draws a confirmed pattern solid and at full opacity", () => {
    const { ops, zigzag } = renderHs(hsSignal({ confirmed: true }));
    expect(zigzag.dash).toEqual([]);
    for (const o of ops) expect(o.alpha).toBe(1);
  });

  it("keeps a confirmed pattern in view while only its neckline to the breakout is", () => {
    const signal = hsSignal({ confirmed: true, breakoutTime: 45 * 100 });
    // The view starts after the right shoulder (bar 36), before the breakout.
    const { neckline } = renderHs(signal, { ...mockTimeScale, startIndex: 40 } as TimeScale);
    expect(neckline.path[1][0]).toBe(X(45));
    // An unconfirmed one ends at the right shoulder, so it is culled.
    const { ops } = renderHs(hsSignal({ breakoutTime: 45 * 100 }), {
      ...mockTimeScale,
      startIndex: 40,
    } as TimeScale);
    expect(ops).toEqual([]);
  });

  it("falls back to the detector's neckline prices when the troughs are not named", () => {
    const { neckline, projector } = renderHs(
      hsSignal({
        confirmed: true,
        breakoutTime: 40 * 100,
        pattern: {
          startTime: 500,
          endTime: 3600,
          keyPoints: [
            { index: 5, price: 112, label: "Left Shoulder" },
            { index: 20, price: 125, label: "Head" },
            { index: 36, price: 111, label: "Right Shoulder" },
          ],
          neckline: { startPrice: 100, endPrice: 94, currentPrice: 94 },
          target: 60,
        },
      }),
    );
    // From the first to the last extreme at the detector's start and end
    // prices, with no extension to the breakout.
    expect(neckline.path).toEqual([
      [X(5), Y(100)],
      [X(36), Y(94)],
    ]);
    // The projector starts at the last extreme.
    expect(projector.path[0]).toEqual([X(36), Y(111)]);
  });
});

describe("createPricePatterns — double top / bottom", () => {
  const geometry = (o: Op) => ({ kind: o.kind, style: o.style, dash: o.dash, path: o.path });

  it.each(["double_bottom", "double_top"])("draws a %s on its horizontal neckline", (type) => {
    const { zigzag, neckline, projector, body } = renderHs(
      makeSignal({ type, confirmed: true, breakoutTime: 40 * 100 }),
    );
    expect(zigzag.dash).toEqual([]);
    expect(zigzag.path).toEqual([
      [X(5), Y(100)],
      [X(15), Y(110)],
      [X(25), Y(100)],
    ]);
    // Neckline from the first to the last extreme, not extended to the breakout.
    expect(neckline.path).toEqual([
      [X(5), Y(110)],
      [X(25), Y(110)],
    ]);
    expect(body.path[0]).toEqual([X(5), Y(110)]);
    expect(body.path[body.path.length - 1]).toEqual([X(25), Y(110)]);
    // The projector starts at the last extreme.
    expect(projector.path).toEqual([
      [X(25), Y(100)],
      [X(25), Y(120)],
    ]);
  });

  it("draws the same shapes when unconfirmed, only faded", () => {
    const confirmed = renderHs(makeSignal({ confirmed: true })).ops;
    const legacy = renderHs(makeSignal()).ops;
    const unconfirmed = renderHs(makeSignal({ confirmed: false })).ops;
    expect(legacy).toEqual(confirmed);
    expect(unconfirmed.map(geometry)).toEqual(confirmed.map(geometry));
    const pill = (o: Op) => o.kind === "fill" && o.style.endsWith(",0.92)");
    for (const o of unconfirmed) expect(o.alpha).toBe(pill(o) ? 1 : 0.5);
  });
});
