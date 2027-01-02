// @vitest-environment happy-dom
/**
 * Everything that means up / down, or win / loss, is drawn in the theme's
 * candle colours. Each case is drawn under the built-in theme and under one
 * with other candle colours; the second must use the first one's styles with
 * only those two colours replaced.
 */

import * as tc from "trendcraft";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { directionRgb } from "../core/color-utils";
import { resolveSeriesColors } from "../core/theme-colors";
import { type CandleData, type ChartInstance, DARK_THEME, type ThemeColors } from "../core/types";
import { registerAll } from "../features";
import {
  connectIndicators,
  connectPricePatterns,
  connectRegimeHeatmap,
  connectSqueezeDots,
  connectTradeAnalysis,
  createChart,
  createSmcLayer,
} from "../index";
import { INDICATOR_PRESETS } from "../integration/indicator-presets";
import { registerTrendCraftPresets } from "../presets";
import { BLUE_ORANGE_DARK_THEME } from "../themes";

let styles: string[] = [];
let frames: FrameRequestCallback[] = [];

beforeAll(() => {
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, prop) => {
      if (prop === "canvas") return null;
      if (prop === "measureText") return (t: string) => ({ width: String(t).length * 6 });
      if (prop === "globalAlpha") return target.globalAlpha ?? 1;
      return () => {};
    },
    set: (target, prop, value) => {
      if (prop === "fillStyle" || prop === "strokeStyle") styles.push(String(value));
      target[prop as string] = value;
      return true;
    },
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  globalThis.requestAnimationFrame = (cb) => frames.push(cb);
  globalThis.cancelAnimationFrame = () => {};
});

const DAY = 86_400_000;
const T0 = Date.UTC(2024, 0, 1);
const candles: CandleData[] = Array.from({ length: 160 }, (_, i) => {
  const mid = (k: number) => 100 + 12 * Math.sin(k / 9) + 5 * Math.sin(k / 3.1);
  const open = mid(i - 1);
  const close = mid(i);
  return {
    time: T0 + i * DAY,
    open,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    close,
    volume: 1000 + (i % 7) * 100,
  };
});
const at = (i: number) => candles[i].time;

const TRADES = [
  [10, 30, 5, "takeProfit"],
  [40, 60, -5, "stopLoss"],
].map(([from, to, pct, exitReason]) => ({
  entryTime: at(from as number),
  entryPrice: 100,
  exitTime: at(to as number),
  exitPrice: 100 + (pct as number),
  returnPercent: pct as number,
  exitReason: exitReason as string,
}));

const pattern = (type: string, from: number, prices: number[]) => ({
  time: at(from + 20),
  type,
  pattern: {
    startTime: at(from),
    endTime: at(from + 20),
    keyPoints: prices.map((price, k) => ({
      time: at(from + k * 10),
      index: from + k * 10,
      price,
      label: `P${k}`,
    })),
    target: 100,
  },
  confidence: 90,
  confirmed: true,
});
const PATTERNS = [
  pattern("double_bottom", 20, [95, 105, 95]),
  pattern("double_top", 80, [105, 95, 105]),
];

const indicator = (key: string) => (chart: ChartInstance) => {
  connectIndicators(chart, { presets: tc.indicatorPresets, candles }).add(key);
};

const CASES: [string, (chart: ChartInstance) => void][] = [
  ...[
    "macd",
    "ppo",
    "klinger",
    "dmi",
    "vortex",
    "aroon",
    "supertrend",
    "swingPoints",
    "sessionBreakout",
    "highest",
    "lowest",
  ].map((key) => [key, indicator(key)] as [string, (chart: ChartInstance) => void]),
  [
    "signals",
    (chart) =>
      chart.addSignals([
        { time: at(50), type: "buy" },
        { time: at(70), type: "sell" },
      ]),
  ],
  ["trades", (chart) => chart.addTrades(TRADES)],
  [
    "backtest",
    (chart) =>
      chart.addBacktest({
        initialCapital: 1000,
        finalCapital: 1000,
        totalReturnPercent: 0,
        tradeCount: 2,
        winRate: 50,
        maxDrawdown: 5,
        sharpeRatio: 1,
        profitFactor: 1,
        drawdownPeriods: [],
        firstBarTime: at(0),
        equityCurve: candles.map((_, i) => 1000 + 50 * Math.sin(i / 10)),
        trades: TRADES,
      } as never),
  ],
  ["patterns", (chart) => chart.addPatterns(PATTERNS as never)],
  ["price patterns", (chart) => void connectPricePatterns(chart, PATTERNS as never)],
  ["trade analysis", (chart) => void connectTradeAnalysis(chart, TRADES as never, candles)],
  [
    "regime heatmap",
    (chart) =>
      void connectRegimeHeatmap(
        chart,
        candles.map((c, i) => ({
          time: c.time,
          value: { regime: i % 3, confidence: 0.5 },
        })) as never,
      ),
  ],
  [
    "squeeze dots",
    (chart) =>
      void connectSqueezeDots(
        chart,
        candles.map((c, i) => ({ time: c.time, value: i % 20 < 10 })),
        candles,
      ),
  ],
  [
    "SMC layer",
    (chart) => {
      const zone = { high: 104, low: 98, strength: 80, mitigated: false };
      const types = ["bullish", "bearish"] as const;
      chart.registerPrimitive(
        createSmcLayer({
          orderBlocks: types.map((type, k) => ({
            ...zone,
            type,
            startIndex: 20 + 60 * k,
            endIndex: 60 + 60 * k,
          })),
          fvgZones: [],
          sweepMarkers: types.map((type, k) => ({
            type,
            index: 30 + k,
            price: 100,
            label: "Sweep",
          })),
          bosLevels: types.map((type, k) => ({
            type,
            startIndex: 40 + k,
            endIndex: null,
            price: 101,
            label: "BOS",
          })),
        }),
      );
    },
  ],
];

let chart: ChartInstance | undefined;
afterEach(() => {
  chart?.destroy();
  chart = undefined;
});

/** Every fill and stroke style set until the chart settles. */
function draw(theme: ThemeColors, add: (chart: ChartInstance) => void): string[] {
  const el = document.createElement("div");
  frames = [];
  const c = createChart(el, { width: 1200, height: 600, theme, volume: false });
  chart = c;
  registerAll(c);
  registerTrendCraftPresets(c);
  c.setCandles(candles);
  add(c);
  c.fitContent();
  styles = [];
  for (let i = 0; i < 40; i++) {
    for (const cb of frames.splice(0)) cb(i * 16);
    if (frames.length === 0) break;
  }
  c.destroy();
  return styles;
}

const [UP, DOWN] = ["#0102f3", "#f40506"];
const OTHER: ThemeColors = {
  ...DARK_THEME,
  upColor: UP,
  upWick: UP,
  downColor: DOWN,
  downWick: DOWN,
};
const followed = (style: string) =>
  style
    .replace("#26a69a", UP)
    .replace("#ef5350", DOWN)
    .replace("38,166,154", "1,2,243")
    .replace("239,83,80", "244,5,6");

describe("direction colours follow the theme", () => {
  // Sets, not lists: the number of frames until the chart settles varies.
  it.each(CASES)("%s", (_name, add) => {
    // Once unrecorded: checking a legend colour the first time sets styles too
    for (const theme of [DARK_THEME, OTHER]) draw(theme, add);
    const builtIn = draw(DARK_THEME, add);
    expect(builtIn.length).toBeGreaterThan(0);
    expect(new Set(draw(OTHER, add))).toEqual(new Set(builtIn.map(followed)));
  });
});

it("marks a trade's entry, a trailing stop and a neutral pattern in the accent colours", () => {
  const marks = (theme: ThemeColors) =>
    draw(theme, (chart) => {
      chart.addTrades(TRADES);
      connectTradeAnalysis(chart, TRADES as never, candles);
      chart.addPatterns([pattern("triangle_symmetrical", 20, [95, 105, 95])] as never);
    });
  expect(marks(DARK_THEME)).toEqual(expect.arrayContaining(["#2196F3", "#FF9800"]));
  const { accent, accentAlt } = BLUE_ORANGE_DARK_THEME.semantic ?? {};
  const blue = marks(BLUE_ORANGE_DARK_THEME);
  expect(blue).toEqual(expect.arrayContaining([accent, accentAlt]));
  expect(blue.filter((c) => /#2196F3|#FF9800|33,150,243/i.test(c))).toEqual([]);
});

it("leaves the Ichimoku cloud unfilled in a colour it cannot read", () => {
  const theme = { ...DARK_THEME, semantic: { cloudUp: "green", cloudDown: "hsl(0 80% 50%)" } };
  const styles = draw(theme, indicator("ichimoku"));
  expect(styles).toContain("transparent");
  expect(styles.join(" ")).not.toMatch(/76,175,80|244,67,54/);
});

it("draws the Ichimoku cloud in the theme's cloud colours", () => {
  const cloud = (theme: ThemeColors) => draw(theme, indicator("ichimoku")).join(" ");
  expect(cloud(DARK_THEME)).toMatch(/rgba\(76,175,80,0.4\)[\s\S]*rgba\(244,67,54,0.4\)/);
  expect(cloud(DARK_THEME)).toContain("rgba(76,175,80,0.15)");
  expect(cloud(DARK_THEME)).toContain("rgba(244,67,54,0.15)");
  const blue = cloud(BLUE_ORANGE_DARK_THEME);
  for (const c of ["63,140,255", "245,166,35"]) {
    expect(blue).toContain(`rgba(${c},0.4)`);
    expect(blue).toContain(`rgba(${c},0.15)`);
  }
  expect(blue).not.toMatch(/76,175,80|244,67,54/);
});

it.each([
  ["orderBlock", { activeOrderBlocks: [{ type: "bullish" }, { type: "bearish" }] }],
  ["fairValueGap", { activeBullishFvgs: [{}], activeBearishFvgs: [{}] }],
])("the %s zones follow the theme", (type, value) => {
  const renderers = new Map<string, { render: (context: unknown, config: unknown) => void }>();
  registerTrendCraftPresets({
    addRule() {},
    addPreset() {},
    registerPrimitive() {},
    registerRenderer: (r: { type: string; render: () => void }) => renderers.set(r.type, r),
  } as never);
  const zone = { high: 2, low: 1, startIndex: 0, filled: false, filledIndex: null };
  const withZones = Object.fromEntries(
    Object.entries(value).map(([k, zones]) => [k, zones.map((z) => ({ ...zone, ...z }))]),
  );
  styles = [];
  renderers.get(type)?.render(
    {
      ctx: document.createElement("canvas").getContext("2d"),
      series: { data: [{ value: withZones }] },
      timeScale: { indexToX: (i: number) => i, startIndex: 0, endIndex: 1 },
      priceScale: { priceToY: (p: number) => p },
      theme: OTHER,
    },
    {},
  );
  expect(styles).toHaveLength(4);
  expect(styles.slice(0, 2).every((s) => s.startsWith("rgba(1,2,243,"))).toBe(true);
  expect(styles.slice(2).every((s) => s.startsWith("rgba(244,5,6,"))).toBe(true);
});

describe("a candle colour that is also another colour of the preset", () => {
  const colors = (channelColors: Record<string, string>, theme: Partial<ThemeColors>) =>
    resolveSeriesColors({ channelColors }, { ...DARK_THEME, ...theme }).channelColors;
  const channels = (name: string) => INDICATOR_PRESETS.get(name)?.channelColors ?? {};

  it("keeps histogram bars in the candle colour when it is the line's", () => {
    expect(colors(channels("macd"), { upColor: "#2196F3" })?.histogramUp).toBe("#2196F3");
  });

  it("keeps both directions in the one colour of a theme that has only one", () => {
    const mono = { upColor: "#888888", downColor: "#888888" };
    expect(colors(channels("supertrend"), mono)).toEqual({
      upperBand: "#888888",
      lowerBand: "#888888",
    });
  });

  it("still keeps a direction line apart from another line", () => {
    expect(colors(channels("dmi"), { downColor: "#FF9800" })?.minusDi).not.toBe("#FF9800");
  });
});

describe("directionRgb", () => {
  it("reads hex and rgb() colours", () => {
    expect(directionRgb({ ...DARK_THEME, upColor: "#12f" }, true)).toBe("17,34,255");
    expect(directionRgb({ ...DARK_THEME, downColor: "rgba(1, 2, 3, 0.5)" }, false)).toBe("1,2,3");
    for (const upColor of ["#1f2f", "#11ff22ff", "rgb(17 255 34)", "rgb(17 255 34 / 50%)"]) {
      expect(directionRgb({ ...DARK_THEME, upColor }, true), upColor).toBe("17,255,34");
    }
    expect(directionRgb({ ...DARK_THEME, upColor: "rgb(0%, 100%, 20%)" }, true)).toBe("0,255,51");
  });

  it("gives the built-in colour for one it cannot read, so a shade is never opaque", () => {
    const named = { ...DARK_THEME, upColor: "green", downColor: "hsl(0 50% 50%)" };
    expect(directionRgb(named, true)).toBe("38,166,154");
    expect(directionRgb(named, false)).toBe("239,83,80");
    expect(directionRgb(undefined, true)).toBe("38,166,154");
  });
});
