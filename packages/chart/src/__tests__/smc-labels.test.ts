import { describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import type { PrimitiveRenderContext } from "../core/plugin-types";
import type { CandleData, ChartInstance } from "../core/types";
import { buildSmcState } from "../plugins/smc-adapter";
import {
  connectSmcLayer,
  createSmcLayer,
  type SmcLayerOptions,
  type SmcLevel,
  type SmcState,
  type SmcZone,
} from "../plugins/smc-layer";

// 10 px per bar and 2 px per price unit, 100 at y = 200. Text is 5 px a letter.
const X = (index: number, from = 0) => (index - from) * 10 + 5;
const Y = (price: number) => 400 - price * 2;

type Text = { text: string; x: number; y: number; width: number };

function frame(
  plugin: ReturnType<typeof createSmcLayer>,
  { candles = [] as CandleData[], from = 0 } = {},
): { texts: Text[]; strokes: number; fills: number } {
  const texts: Text[] = [];
  const counts = { strokes: 0, fills: 0 };
  const noop = () => {};
  const ctx = {
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    rect: noop,
    clip: noop,
    moveTo: noop,
    lineTo: noop,
    setLineDash: noop,
    fillRect: noop,
    strokeRect: noop,
    fill: () => counts.fills++,
    stroke: () => counts.strokes++,
    measureText: (text: string) => ({ width: text.length * 5 }),
    fillText: (text: string, x: number, y: number) =>
      texts.push({ text, x, y, width: text.length * 5 }),
  } as unknown as CanvasRenderingContext2D;
  const dataLayer = new DataLayer();
  dataLayer.setCandles(candles);
  const context = {
    ctx,
    pane: { id: "main", x: 0, y: 0, width: 500, height: 400 },
    timeScale: {
      startIndex: from,
      endIndex: from + 50,
      barSpacing: 10,
      candleWidth: 6,
      indexToX: (i: number) => X(i, from),
    },
    priceScale: { priceToY: Y },
    dataLayer,
  } as unknown as PrimitiveRenderContext;
  plugin.render(context, plugin.defaultState);
  plugin.renderAbove?.(context, plugin.defaultState);
  return { texts, ...counts };
}

const state = (items: Partial<SmcState>): SmcState => ({
  orderBlocks: [],
  fvgZones: [],
  sweepMarkers: [],
  bosLevels: [],
  ...items,
});
const zone = (item: Partial<SmcZone>): SmcZone => ({
  type: "bullish",
  high: 120,
  low: 100,
  startIndex: 5,
  endIndex: 25,
  strength: 50,
  mitigated: false,
  ...item,
});
const level = (item: Partial<SmcLevel>): SmcLevel => ({
  type: "bullish",
  price: 100,
  startIndex: 5,
  endIndex: 25,
  label: "BOS",
  ...item,
});
const names = (items: Partial<SmcState>, options?: SmcLayerOptions) =>
  frame(createSmcLayer(state(items), options)).texts.map((t) => t.text);

/** Flat candles whose bars fill `low`..`high` at the given indices. */
const bars = (at: (index: number) => [low: number, high: number]) =>
  Array.from({ length: 160 }, (_, i) => {
    const [low, high] = at(i);
    return { time: i * 1000, open: low, high, low, close: high, volume: 1 };
  });

describe("SMC labels", () => {
  it("puts each label at its usual place when there is room", () => {
    const { texts } = frame(
      createSmcLayer(
        state({
          orderBlocks: [zone({})],
          fvgZones: [zone({ high: 170, low: 150 })],
          bosLevels: [level({ price: 50 })],
          sweepMarkers: [
            { type: "bullish", index: 40, price: 60, label: "Sweep" },
            { type: "bearish", index: 40, price: 120, label: "Sweep" },
          ],
        }),
      ),
    );
    const at = Object.fromEntries(texts.map((t) => [t.text, [t.x, t.y]]));
    expect(at).toEqual({
      "Bull OB": [X(5) + 3, Y(120) + 2],
      FVG: [X(25) - 3 - 15, Y(170) + 2],
      BOS: [X(5) + 3, Y(50) - 12],
      SSL: [X(40) - 7.5, Y(60) + 7],
      BSL: [X(40) - 7.5, Y(120) - 7 - 9],
    });
  });

  it("moves a label off the candles, or leaves it out", () => {
    const plugin = createSmcLayer(state({ orderBlocks: [zone({})] }));
    // Bars over the left half of the block, then over all of it.
    const left = frame(plugin, { candles: bars((i) => (i < 15 ? [95, 125] : [10, 20])) });
    expect(left.texts).toHaveLength(1);
    expect(left.texts[0].x).toBeGreaterThan(X(14) + 3);
    expect(frame(plugin, { candles: bars(() => [95, 125]) }).texts).toEqual([]);
  });

  it("moves a label off a level line and a swept-level line", () => {
    const orderBlocks = [zone({})];
    const usual = Y(120) + 2;
    const crossing = Y(117); // 4 px into the label's usual place
    const line = level({ price: 117, startIndex: 0, endIndex: 45, label: "" });
    const sweep = {
      type: "bearish" as const,
      index: 45,
      price: 130,
      label: "Sweep",
      level: 117,
      levelIndex: 0,
    };
    const y = (items: Partial<SmcState>, options?: SmcLayerOptions) =>
      frame(createSmcLayer(state({ orderBlocks, ...items }), options)).texts.find(
        (t) => t.text === "Bull OB",
      )?.y;
    expect(crossing).toBeGreaterThan(usual);
    expect(y({})).toBe(usual);
    expect(y({ bosLevels: [line] })).toBe(Y(100) - 11);
    expect(y({ sweepMarkers: [sweep] })).toBe(Y(100) - 11);
    // No line, nothing to avoid.
    expect(y({ sweepMarkers: [sweep] }, { showSweepLevels: false })).toBe(usual);
  });

  it("keeps the more important label when only one fits", () => {
    // Each takes the only spots there are: one bar wide, 8 px tall.
    const tight = { high: 104, low: 100, startIndex: 10, endIndex: 11 };
    const first = (ob: Partial<SmcZone>, fvg: Partial<SmcZone>, bosLevels: SmcLevel[] = []) =>
      names({
        orderBlocks: [zone({ ...tight, strength: 10, ...ob })],
        fvgZones: [zone({ ...tight, strength: 90, ...fvg })],
        bosLevels,
      })[0];
    const used = { mitigated: true };
    const bos = [level({ price: 104, startIndex: 10, endIndex: 11 })];
    expect(first({}, {}, bos)).toBe("Bull OB");
    expect(first(used, {}, bos)).toBe("BOS");
    expect(first(used, {})).toBe("FVG");
    expect(first(used, used)).toBe("Bull OB ✕");

    // The same block twice over: the stronger one, then the later one.
    const kept = (a: Partial<SmcZone>, b: Partial<SmcZone>) =>
      names({ orderBlocks: [zone({ ...tight, ...a }), zone({ ...tight, type: "bearish", ...b })] });
    expect(kept({ strength: 40 }, { strength: 90 })[0]).toBe("Bear OB");
    expect(kept({ strength: 90 }, { strength: 40 })[0]).toBe("Bull OB");
    expect(kept({ endIndex: 12 }, { startIndex: 11, endIndex: 12 })[0]).toBe("Bear OB");
  });

  it("labels a zone that starts left of the view on the part in view", () => {
    const plugin = createSmcLayer(state({ orderBlocks: [zone({ endIndex: null })] }));
    const width = 35;
    expect(frame(plugin, { from: 100 }).texts[0].x).toBe(3);
    // Bars at both ends: the middle of the view, not of the whole zone.
    const right = bars((i) => (i < 110 || i > 140 ? [95, 125] : [10, 20]));
    expect(
      frame(createSmcLayer(plugin.defaultState), { from: 100, candles: right }).texts[0].x,
    ).toBe((500 - width) / 2);
  });

  it("draws no label for what is out of view, or all but out of it", () => {
    const drawn = (startIndex: number, endIndex: number) =>
      frame(
        createSmcLayer(
          state({
            orderBlocks: [zone({ startIndex, endIndex })],
            fvgZones: [zone({ startIndex, endIndex, high: 170, low: 150 })],
            bosLevels: [level({ startIndex, endIndex, price: 50 })],
          }),
        ),
        { from: 100 },
      ).texts.map((t) => t.text);
    expect(drawn(80, 95)).toEqual([]);
    expect(drawn(155, 170)).toEqual([]);
    expect(drawn(80, 100)).toEqual([]); // 5 px of it left
    expect(drawn(80, 110)).toEqual(["Bull OB", "BOS", "FVG"]);
    expect(drawn(101, 102)).toEqual(["Bull OB", "BOS", "FVG"]); // short, but whole
  });

  it("gives two sweeps on one bar a label each only where both fit", () => {
    const sweep = { type: "bullish" as const, index: 20, label: "Sweep" };
    const { texts } = frame(
      createSmcLayer(
        state({
          sweepMarkers: [
            { ...sweep, price: 100 },
            { ...sweep, price: 102 },
          ],
        }),
      ),
    );
    for (const a of texts) {
      for (const b of texts) {
        if (a === b) continue;
        expect(Math.abs(a.x - b.x) >= a.width || Math.abs(a.y - b.y) >= 9).toBe(true);
      }
    }
    expect(texts.length).toBeGreaterThan(0);
  });

  it("keeps an open gap's label at the right edge of the view", () => {
    // The zone runs to the bar at `endIndex`, whose middle is past the edge.
    const items = { fvgZones: [zone({ endIndex: null })] };
    expect(frame(createSmcLayer(state(items))).texts[0].x).toBe(500 - 3 - 15);
    const all = createSmcLayer(state(items), { labels: "all" });
    expect(frame(all).texts[0].x).toBe(X(50) - 3 - 15);
  });

  it("keeps a moved label where it is while that spot stays free", () => {
    const orderBlocks = [zone({})];
    const plugin = createSmcLayer(state({ orderBlocks }));
    const usual = frame(plugin).texts[0];
    const moved = frame(plugin, { candles: bars((i) => (i < 8 ? [95, 125] : [10, 20])) }).texts[0];
    expect(moved).not.toEqual(usual);
    expect(frame(plugin).texts[0]).toEqual(moved);
    // Another layer has its own memory.
    expect(frame(createSmcLayer(state({ orderBlocks }))).texts[0]).toEqual(usual);
  });

  it("keeps the labels in place across connectSmcLayer's update()", () => {
    const registerPrimitive = vi.fn();
    const chart = { registerPrimitive } as unknown as ChartInstance;
    const orderBlocks = [
      {
        time: 0,
        value: { activeOrderBlocks: [zone({})], mitigatedThisBar: [] },
      },
    ];
    const handle = connectSmcLayer(chart, { orderBlocks });
    const candles = bars((i) => (i < 8 ? [95, 125] : [10, 20]));
    const moved = frame(registerPrimitive.mock.calls[0][0], { candles }).texts;
    handle.update({ orderBlocks });
    expect(frame(registerPrimitive.mock.calls[1][0]).texts).toEqual(moved);
  });

  it("draws one line and one label where a CHoCH is also a BOS", () => {
    const on = (bar: number, down = false) =>
      Array.from({ length: 20 }, (_, i) => ({
        time: i,
        value: {
          bullishBos: i === bar && !down,
          bearishBos: i === bar && down,
          brokenLevel: i === bar ? 100 : null,
        },
      }));
    for (const labels of ["auto", "all"] as const) {
      const draw = (bos: ReturnType<typeof on>, choch: ReturnType<typeof on>) => {
        const { texts, strokes } = frame(
          createSmcLayer(buildSmcState({ bos, choch }), { labels }),
          {
            candles: bars(() => [10, 20]).map((c, i) => ({ ...c, time: i })),
          },
        );
        return [texts.map((t) => t.text).sort(), strokes];
      };
      expect(draw(on(5), on(5))).toEqual([["CHoCH"], 1]);
      // Two breaks: both stay.
      expect(draw(on(5), on(12))).toEqual([["BOS", "CHoCH"], 2]);
      expect(draw(on(5), on(5, true))[1]).toBe(2);
    }
  });

  it('labels: "all" draws every label at its usual place, "none" draws none', () => {
    const items = {
      orderBlocks: [zone({}), zone({ type: "bearish" })],
      bosLevels: [level({})],
      sweepMarkers: [{ type: "bullish" as const, index: 40, price: 60, label: "Sweep" }],
    };
    const covered = { candles: bars(() => [95, 125]) };
    const all = frame(createSmcLayer(state(items), { labels: "all" }), covered);
    expect(all.texts.map((t) => t.text)).toEqual(["Bull OB", "Bear OB", "BOS", "SSL"]);
    expect(all.texts[0].x).toBe(all.texts[1].x);
    expect(all.texts[0].y).toBe(all.texts[1].y);

    const none = frame(createSmcLayer(state(items), { labels: "none" }), covered);
    expect(none.texts).toEqual([]);
    expect([none.strokes, none.fills]).toEqual([1, 1]);
  });
});
