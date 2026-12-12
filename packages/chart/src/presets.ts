/**
 * TrendCraft Presets — Opt-in introspection rules and visual configuration
 * for TrendCraft-specific indicator shapes.
 *
 * Generic shapes (band, macd, oscillator, number, etc.) are handled by
 * the chart core. These presets add support for TrendCraft-specific output
 * formats like Klinger {kvo, signal, histogram}, Connors RSI {crsi, ...}, etc.
 *
 * @example
 * ```ts
 * import { createChart } from "@trendcraft/chart";
 * import { registerTrendCraftPresets } from "@trendcraft/chart/presets";
 * import { klinger } from "trendcraft";
 *
 * const chart = createChart(el, { theme: "dark" });
 * registerTrendCraftPresets(chart);
 * chart.addIndicator(klinger(candles)); // Now auto-detected & rendered
 * ```
 */

import type { IntrospectionRule } from "./core/series-registry";
import type { ChartInstance } from "./core/types";
import type { IndicatorPreset } from "./integration/indicator-presets";
import { regimePercentile, STATE_COLORS, STATE_RENDERERS } from "./integration/state-renderers";
import { createGapZones } from "./plugins/gap-zones";

// ============================================
// Helpers
// ============================================

function hasKeys(value: unknown, keys: string[]): value is Record<string, number | null> {
  if (typeof value !== "object" || value === null) return false;
  return keys.every((k) => k in value);
}

// ============================================
// TrendCraft-specific Introspection Rules
// ============================================

const TRENDCRAFT_RULES: IntrospectionRule[] = [
  // EMA Ribbon (values array + bullish/expanding flags)
  {
    name: "emaRibbon",
    test: (v) =>
      hasKeys(v, ["values", "bullish"]) && Array.isArray((v as Record<string, unknown>).values),
    seriesType: "line",
    defaultPane: "main",
    decompose: (v) => {
      const vals = v.values as (number | null)[];
      const result: Record<string, number | null> = {};
      for (let i = 0; i < vals.length; i++) {
        result[`ema${i + 1}`] = vals[i];
      }
      return result;
    },
  },

  // PPO (ppo + signal + histogram — MACD-like)
  {
    name: "ppo",
    test: (v) => hasKeys(v, ["ppo", "signal", "histogram"]),
    seriesType: "histogram",
    defaultPane: "sub",
    decompose: (v) => ({ ppo: v.ppo, signal: v.signal, histogram: v.histogram }),
  },

  // Connors RSI (crsi + 3 components)
  {
    name: "connorsRsi",
    test: (v) => hasKeys(v, ["crsi", "streakRsi", "rocPercentile"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({ value: v.crsi }),
  },

  // Vortex (viPlus + viMinus)
  {
    name: "vortex",
    test: (v) => hasKeys(v, ["viPlus", "viMinus"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({ viPlus: v.viPlus, viMinus: v.viMinus }),
  },

  // TRIX (trix + signal)
  {
    name: "trix",
    test: (v) => hasKeys(v, ["trix", "signal"]) && !hasKeys(v, ["histogram"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({ trix: v.trix, signal: v.signal }),
  },

  // TSI (tsi + signal)
  {
    name: "tsi",
    test: (v) => hasKeys(v, ["tsi", "signal"]) && !hasKeys(v, ["histogram"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({ tsi: v.tsi, signal: v.signal }),
  },

  // KST (kst + signal)
  {
    name: "kst",
    test: (v) => hasKeys(v, ["kst", "signal"]) && !hasKeys(v, ["histogram"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({ kst: v.kst, signal: v.signal }),
  },

  // Elder's Force Index (canonical short / long pair)
  {
    name: "elderForceIndex",
    test: (v) => hasKeys(v, ["short", "long"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({ short: v.short, long: v.long }),
  },

  // ATR Stops (long/short stop + TP levels)
  {
    name: "atrStops",
    test: (v) => hasKeys(v, ["longStopLevel", "shortStopLevel", "longTakeProfitLevel"]),
    seriesType: "line",
    defaultPane: "main",
    decompose: (v) => ({
      longStop: v.longStopLevel,
      shortStop: v.shortStopLevel,
      longTP: v.longTakeProfitLevel,
      shortTP: v.shortTakeProfitLevel,
    }),
  },

  // Fractals (up/down fractal price markers)
  {
    name: "fractals",
    test: (v) => hasKeys(v, ["upFractal", "downFractal", "upPrice", "downPrice"]),
    seriesType: "marker",
    defaultPane: "main",
    decompose: (v) => ({ upPrice: v.upPrice, downPrice: v.downPrice }),
  },

  // Gap Analysis (gap percentage)
  {
    name: "gapAnalysis",
    test: (v) => hasKeys(v, ["gapPercent", "classification", "filled"]),
    seriesType: "histogram",
    defaultPane: "sub",
    // Gap-downs below zero, so the two directions read apart.
    decompose: (v) => {
      const pct = v.gapPercent;
      const down = (v as Record<string, unknown>).type === "down";
      return { value: pct !== null && down ? -pct : pct };
    },
  },

  // Opening Range Breakout (high/low levels)
  {
    name: "openingRange",
    test: (v) => hasKeys(v, ["high", "low", "breakout"]) && !hasKeys(v, ["open"]),
    seriesType: "line",
    defaultPane: "main",
    decompose: (v) => ({ high: v.high, low: v.low }),
  },

  // Fair Value Gap — rendered as box zones on main chart
  {
    name: "fairValueGap",
    test: (v) => hasKeys(v, ["newBullishFvg", "activeBullishFvgs"]),
    seriesType: "box",
    defaultPane: "main",
    decompose: () => ({}),
  },

  // VSA (spread + volume relative analysis). Drawn by its own renderer:
  // volume bars coloured by bar type, spread as a line.
  {
    name: "vsa",
    test: (v) => hasKeys(v, ["barType", "spreadRelative", "volumeRelative"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({ spread: v.spreadRelative, volume: v.volumeRelative }),
  },

  // VWAP band (vwap + upper + lower, no "middle")
  {
    name: "vwapBand",
    test: (v) => hasKeys(v, ["vwap", "upper", "lower"]),
    seriesType: "band",
    defaultPane: "main",
    decompose: (v) => ({ upper: v.upper, middle: v.vwap, lower: v.lower }),
  },

  // Klinger (kvo + signal + histogram)
  {
    name: "klinger",
    test: (v) => hasKeys(v, ["kvo", "signal", "histogram"]),
    seriesType: "histogram",
    defaultPane: "sub",
    decompose: (v) => ({ kvo: v.kvo, signal: v.signal, histogram: v.histogram }),
  },

  // Volume Anomaly (ratio, isAnomaly, zScore). Drawn by its own renderer:
  // ratio bars, a flagged bar in the colour of its level. The warm-up bars
  // (no level yet) report a ratio of 1 that was never measured, so they
  // carry none.
  {
    name: "volumeAnomaly",
    test: (v) => hasKeys(v, ["ratio", "isAnomaly"]),
    seriesType: "histogram",
    defaultPane: "sub",
    decompose: (v) => ({
      ratio: (v as Record<string, unknown>).level == null ? null : v.ratio,
    }),
  },

  // Weis Wave (waveVolume + direction)
  {
    name: "weisWave",
    test: (v) => hasKeys(v, ["waveVolume", "direction"]),
    seriesType: "histogram",
    defaultPane: "sub",
    decompose: (v) => ({ value: v.waveVolume }),
  },

  // Volume Trend (confidence score). Drawn by its own renderer: confidence
  // above zero in a price uptrend and below it in a downtrend, coloured by
  // whether volume confirms or diverges.
  {
    name: "volumeTrend",
    test: (v) => hasKeys(v, ["isConfirmed", "hasDivergence", "confidence"]),
    seriesType: "histogram",
    defaultPane: "sub",
    decompose: (v) => ({
      confidence:
        (v as Record<string, unknown>).priceTrend === "down" ? -(v.confidence ?? 0) : v.confidence,
    }),
  },

  // Single VWAP (anchored VWAP with no bands)
  {
    name: "singleVwap",
    test: (v) => hasKeys(v, ["vwap"]) && !hasKeys(v, ["upper"]),
    seriesType: "line",
    defaultPane: "main",
    decompose: (v) => ({ value: v.vwap }),
  },

  // CVD with Signal ({cvd, signal} without histogram)
  {
    name: "cvdSignal",
    test: (v) =>
      hasKeys(v, ["cvd", "signal"]) && !hasKeys(v, ["histogram"]) && !hasKeys(v, ["kvo"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({ cvd: v.cvd, signal: v.signal }),
  },

  // Adaptive RSI ({rsi, effectivePeriod, volatilityPercentile})
  {
    name: "adaptiveRsi",
    test: (v) => hasKeys(v, ["rsi", "effectivePeriod", "volatilityPercentile"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({ value: v.rsi }),
  },

  // Adaptive MA ({value, efficiencyRatio, smoothingConstant})
  {
    name: "adaptiveMa",
    test: (v) => hasKeys(v, ["efficiencyRatio", "smoothingConstant"]),
    seriesType: "line",
    defaultPane: "main",
    decompose: (v) => ({ value: v.value }),
  },

  // Heikin-Ashi ({open, high, low, close, trend}) — distinguish from candles by trend key
  {
    name: "heikinAshi",
    test: (v) => hasKeys(v, ["open", "high", "low", "close", "trend"]),
    seriesType: "line",
    defaultPane: "main",
    // Decompose unused — heikinAshi renderer reads s.data directly
    decompose: () => ({}),
  },

  // Swing Points ({isSwingHigh, isSwingLow, swingHighPrice, swingLowPrice})
  {
    name: "swingPoints",
    test: (v) => hasKeys(v, ["isSwingHigh", "isSwingLow", "swingHighPrice"]),
    seriesType: "line",
    defaultPane: "main",
    decompose: (v) => ({ high: v.swingHighPrice, low: v.swingLowPrice }),
  },

  // Zigzag ({point, price, changePercent})
  {
    name: "zigzag",
    test: (v) => hasKeys(v, ["point", "price", "changePercent"]),
    seriesType: "line",
    defaultPane: "main",
    decompose: (v) => ({ value: v.price }),
  },

  // Session Breakout ({fromSession, breakout, rangeHigh, rangeLow})
  {
    name: "sessionBreakout",
    test: (v) => hasKeys(v, ["fromSession", "rangeHigh", "rangeLow"]),
    seriesType: "line",
    defaultPane: "main",
    decompose: (v) => ({ high: v.rangeHigh, low: v.rangeLow }),
  },

  // Order Block ({newOrderBlock, activeOrderBlocks}) — box zones like FVG
  {
    name: "orderBlock",
    test: (v) => hasKeys(v, ["newOrderBlock", "activeOrderBlocks"]),
    seriesType: "box",
    defaultPane: "main",
    decompose: () => ({}),
  },

  // Liquidity Sweep ({isSweep, recentSweeps})
  {
    name: "liquiditySweep",
    test: (v) => hasKeys(v, ["isSweep", "recentSweeps"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({
      value: Array.isArray(v.recentSweeps) ? v.recentSweeps.length : 0,
    }),
  },

  // Volatility Regime ({regime, atrPercentile, bandwidthPercentile}). The
  // regime is classified by the average of the two percentiles, so that is
  // the line; its own renderer shades the pane by regime under it.
  {
    name: "volatilityRegime",
    test: (v) => hasKeys(v, ["regime", "atrPercentile", "bandwidthPercentile"]),
    seriesType: "line",
    defaultPane: "sub",
    decompose: (v) => ({
      percentile: regimePercentile(v as Parameters<typeof regimePercentile>[0]),
    }),
  },
];

// ============================================
// TrendCraft-specific Visual Presets
// ============================================

const TRENDCRAFT_PRESETS: [string, IndicatorPreset][] = [
  [
    "atrStops",
    {
      pane: "main",
      label: "ATR Stops",
      // Stops are loss-side levels and targets profit-side ones, on either
      // side of the trade; the long side takes the full shade and the short
      // side the soft one. Semantic colours stay apart from the candles and
      // follow the theme.
      channelColors: {
        longStop: "@loss",
        shortStop: "@lossSoft",
        longTP: "@profit",
        shortTP: "@profitSoft",
      },
      channelLabels: {
        longStop: "Long stop",
        shortStop: "Short stop",
        longTP: "Long target",
        shortTP: "Short target",
      },
      lineWidth: 1,
    },
  ],
  [
    "fractals",
    {
      pane: "main",
      label: "Fractals",
      // An up fractal (a swing high) is an up-pointing triangle above the
      // bar in the up-candle colour, a down fractal (a swing low) a
      // down-pointing triangle below it in the down-candle colour, so shape,
      // place and colour all say the same thing. Theme tokens, so the
      // triangles follow the theme's candle colours. The legend names both.
      channelColors: { upPrice: "@up", downPrice: "@down" },
      channelLabels: { upPrice: "Up fractal", downPrice: "Down fractal" },
    },
  ],
  [
    "vsa",
    {
      pane: "sub",
      label: "VSA",
      // Volume bars take the side their bar type points to: signs of
      // strength in the up-candle colour, signs of weakness in the
      // down-candle colour, a climax or absorption (high effort, side still
      // open) in the neutral colour; a normal bar stays faint. Spread is the
      // line over them. 1 is the average of both.
      channelColors: { ...STATE_COLORS.vsa },
      channelLabels: {
        spread: "Spread",
        strength: "Strength",
        weakness: "Weakness",
        climax: "Climax / absorption",
      },
      referenceLines: [1],
    },
  ],
  [
    "volumeAnomaly",
    {
      pane: "sub",
      label: "Volume Anomaly",
      // Volume over its average as bars, a flagged bar in the colour of its
      // level and the rest faint. The line at 2 is the default "high"
      // threshold; a bar may also be flagged by its z-score below it.
      channelColors: { ...STATE_COLORS.volumeAnomaly },
      channelLabels: { high: "High", extreme: "Extreme" },
      referenceLines: [2],
    },
  ],
  [
    "volumeTrend",
    {
      pane: "sub",
      label: "Volume Trend",
      // Confidence above zero in a price uptrend, below it in a downtrend:
      // in the candle colours where volume confirms the trend, in the
      // neutral colour where it diverges.
      channelColors: { ...STATE_COLORS.volumeTrend },
      channelLabels: { up: "Confirmed up", down: "Confirmed down", divergence: "Divergence" },
      yRange: [-100, 100],
      referenceLines: [0],
    },
  ],
  [
    "volatilityRegime",
    {
      pane: "sub",
      label: "Volatility Regime",
      // The percentile the regime is classified by, over a background
      // shaded by regime ("normal" left clear), with the default
      // thresholds: low at 25 or below, high from 75, extreme from 95.
      channelColors: { ...STATE_COLORS.volatilityRegime },
      channelLabels: {
        percentile: "Percentile",
        low: "Low",
        high: "High",
        extreme: "Extreme",
      },
      yRange: [0, 100],
      referenceLines: [25, 75, 95],
    },
  ],
  [
    "ppo",
    {
      pane: "sub",
      label: "PPO",
      channelColors: {
        ppo: "#2196F3",
        signal: "#FF9800",
        histogramUp: "#26a69a",
        histogramDown: "#ef5350",
      },
    },
  ],
  [
    "connorsRsi",
    {
      pane: "sub",
      label: "Connors RSI",
      color: "#2196F3",
      yRange: [0, 100],
      referenceLines: [10, 90],
    },
  ],
  [
    "vortex",
    {
      pane: "sub",
      label: "Vortex",
      channelColors: { viPlus: "#26a69a", viMinus: "#ef5350" },
    },
  ],
  [
    "trix",
    {
      pane: "sub",
      label: "TRIX",
      channelColors: { trix: "#2196F3", signal: "#FF9800" },
      referenceLines: [0],
    },
  ],
  [
    "tsi",
    {
      pane: "sub",
      label: "TSI",
      channelColors: { tsi: "#2196F3", signal: "#FF9800" },
      referenceLines: [0],
    },
  ],
  [
    "kst",
    {
      pane: "sub",
      label: "KST",
      channelColors: { kst: "#2196F3", signal: "#FF9800" },
      referenceLines: [0],
    },
  ],
  [
    "elderForceIndex",
    {
      pane: "sub",
      label: "Force Index",
      // Short = entry timing (lighter / faster), Long = trend bias (deeper /
      // slower). Same orange palette as the other dual-line momentum
      // oscillators so the canonical pairing reads consistently.
      channelColors: { short: "#FF9800", long: "#673ab7" },
      referenceLines: [0],
    },
  ],
  [
    "klinger",
    {
      pane: "sub",
      label: "Klinger",
      channelColors: {
        kvo: "#2196F3",
        signal: "#FF9800",
        histogramUp: "#26a69a",
        histogramDown: "#ef5350",
      },
    },
  ],
  // ---- Single-value indicator colors (keyed by indicator ID for connectIndicators) ----

  // Momentum
  ["rsi", { color: "#FF9800" }],
  ["cci", { color: "#e91e63" }],
  ["roc", { color: "#9c27b0" }],
  ["williamsR", { color: "#673ab7" }],
  ["cmo", { color: "#ff5722" }],
  ["adxr", { color: "#ff9800" }],
  ["imi", { color: "#f44336" }],
  ["hurst", { color: "#795548" }],
  ["stc", { color: "#607d8b" }],
  ["ao", { seriesType: "histogram", histogramColorBy: "change" }],
  ["bop", { color: "#8bc34a" }],
  ["qstick", { color: "#3f51b5" }],
  ["coppock", { color: "#009688" }],
  ["massIndex", { color: "#795548" }],
  ["dpo", { color: "#607d8b" }],
  ["ultimateOscillator", { color: "#e91e63" }],

  // Volatility
  ["atr", { color: "#ff5722" }],
  ["choppiness", { color: "#9c27b0" }],
  ["hv", { color: "#607d8b" }],
  ["garmanKlass", { color: "#795548" }],
  ["ulcer", { color: "#e91e63" }],

  // Volume
  ["obv", { color: "#26a69a" }],
  ["cmf", { color: "#00bcd4" }],
  ["mfi", { color: "#ff9800" }],
  ["adl", { color: "#8bc34a" }],
  // elderForceIndex is now a dual-channel value `{ short, long }` — see
  // the channelColors entry above. The legacy single-color preset is no
  // longer applicable.
  ["pvt", { color: "#009688" }],
  ["nvi", { color: "#3f51b5" }],
  ["cvd", { color: "#e91e63" }],
  ["emv", { color: "#ff5722" }],

  // Moving Averages — no fixed preset color. Multiple instances of the same
  // MA (e.g. SMA 5/20/60 as a ribbon) rely on the chart's auto-cycle palette
  // so each instance gets a distinct color. Users can always override via
  // SeriesConfig.color when they want a specific palette.

  // Adaptive
  ["adaptiveRsi", { color: "#ff9800" }],
  ["adaptiveMa", { color: "#00bcd4" }],
  ["adaptiveStochastics", { color: "#9c27b0" }],

  // Additional Volatility
  ["standardDeviation", { color: "#795548" }],
  ["ewmaVol", { color: "#607d8b" }],

  // Additional Trend
  ["linearRegression", { color: "#ff5722" }],
  // The straight channel is often drawn beside the band, so it takes a blue
  // well apart from the band's orange and from the candles, with 3:1
  // contrast on both built-in themes.
  ["linearRegressionChannel", { color: "#2962FF" }],

  // Additional Volume
  // Drawn over the volume bars, on their scale, so each bar can be read
  // against its average. Blue, so the line stands apart from the up / down
  // colours of the bars it is drawn on.
  ["volumeMa", { pane: "volume", color: "#2196F3" }],
  ["cvdWithSignal", { channelColors: { cvd: "#2196F3", signal: "#FF9800" } }],
  // Additional Momentum
  ["fastStochastics", { color: "#2196F3" }],
  ["slowStochastics", { color: "#FF9800" }],

  // Additional Price
  ["heikinAshi", { color: "#8bc34a" }],
  ["swingPoints", { channelColors: { high: "#ef5350", low: "#26a69a" } }],
  ["zigzag", { color: "#FF9800" }],

  // Session
  ["sessionBreakout", { channelColors: { high: "#ef5350", low: "#26a69a" } }],

  // SMC
  ["liquiditySweep", { color: "#e91e63" }],

  // Filter (Ehlers)
  ["superSmoother", { pane: "main", color: "#4dd0e1", lineWidth: 1.5 }],
  ["roofingFilter", { pane: "sub", color: "#4dd0e1", referenceLines: [0] }],

  // Price utilities
  ["highest", { pane: "main", color: "#ef5350", lineWidth: 1 }],
  ["lowest", { pane: "main", color: "#26a69a", lineWidth: 1 }],
  ["returns", { pane: "sub", color: "#9575cd", referenceLines: [0] }],
  ["cumulativeReturns", { pane: "sub", color: "#7986cb" }],
  ["medianPrice", { pane: "main", color: "#ffb74d", lineWidth: 1 }],
  ["typicalPrice", { pane: "main", color: "#ba68c8", lineWidth: 1 }],
  ["weightedClose", { pane: "main", color: "#f06292", lineWidth: 1 }],

  // Volatility (additional)
  ["atrPercent", { pane: "sub", color: "#ff8a65" }],
];

// ============================================
// Public API
// ============================================

/**
 * Register TrendCraft-specific introspection rules and visual presets.
 *
 * Call once after creating a chart to enable auto-detection and optimized
 * rendering of all TrendCraft indicator shapes.
 *
 * Without this, the chart still renders generic shapes (band, macd, oscillator,
 * number, etc.) but TrendCraft-specific shapes (klinger, connorsRsi, vsa, etc.)
 * won't be auto-detected.
 *
 * It also registers the `gapAnalysisZones` primitive, which draws the gaps
 * of every visible Gap Analysis series on the price chart.
 */
export function registerTrendCraftPresets(chart: ChartInstance): void {
  for (const rule of TRENDCRAFT_RULES) {
    chart.addRule(rule);
  }
  for (const [name, preset] of TRENDCRAFT_PRESETS) {
    chart.addPreset(name, preset);
  }
  // Register custom renderers for TrendCraft-specific visualizations
  for (const renderer of [...TRENDCRAFT_RENDERERS, ...STATE_RENDERERS]) {
    chart.registerRenderer(renderer);
  }
  // Gap Analysis plots its gaps in its own pane; their price ranges are
  // drawn on the price chart as well.
  chart.registerPrimitive(createGapZones());
}

// ============================================
// TrendCraft Custom Renderers
// ============================================

import type { SeriesRenderContext, SeriesRendererPlugin } from "./core/plugin-types";
import { defineSeriesRenderer } from "./core/plugin-types";

let haOverlayWarned = false;

const TRENDCRAFT_RENDERERS: SeriesRendererPlugin[] = [
  // FVG Zone Renderer
  defineSeriesRenderer({
    type: "fairValueGap",
    render: ({ ctx, series, timeScale, priceScale }: SeriesRenderContext) => {
      const data = series.data as { value: unknown }[];
      const lastIdx = Math.min(timeScale.endIndex - 1, data.length - 1);
      if (lastIdx < 0) return;
      const val = data[lastIdx]?.value as {
        activeBullishFvgs?: {
          high: number;
          low: number;
          startIndex: number;
          filled: boolean;
          filledIndex: number | null;
        }[];
        activeBearishFvgs?: {
          high: number;
          low: number;
          startIndex: number;
          filled: boolean;
          filledIndex: number | null;
        }[];
      } | null;
      if (!val) return;
      const allZones = [
        ...(val.activeBullishFvgs ?? []).map((z) => ({ ...z, type: "bullish" as const })),
        ...(val.activeBearishFvgs ?? []).map((z) => ({ ...z, type: "bearish" as const })),
      ];
      for (const zone of allZones) {
        const startX = timeScale.indexToX(zone.startIndex);
        const endX = timeScale.indexToX(
          zone.filled && zone.filledIndex != null ? zone.filledIndex : timeScale.endIndex,
        );
        const topY = priceScale.priceToY(zone.high);
        const bottomY = priceScale.priceToY(zone.low);
        const rgb = zone.type === "bullish" ? "38,166,154" : "239,83,80";
        const fillA = zone.filled ? 0.08 : 0.18;
        const borderA = zone.filled ? 0.25 : 0.6;
        ctx.fillStyle = `rgba(${rgb},${fillA})`;
        ctx.fillRect(startX, topY, endX - startX, bottomY - topY);
        ctx.strokeStyle = `rgba(${rgb},${borderA})`;
        ctx.lineWidth = 1;
        if (zone.filled) ctx.setLineDash([4, 3]);
        ctx.strokeRect(startX, topY, endX - startX, bottomY - topY);
        if (zone.filled) ctx.setLineDash([]);
      }
    },
    priceRange: () => [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
  }),

  // Order Block Zone Renderer
  defineSeriesRenderer({
    type: "orderBlock",
    render: ({ ctx, series, timeScale, priceScale }: SeriesRenderContext) => {
      const data = series.data as { value: unknown }[];
      const lastIdx = Math.min(timeScale.endIndex - 1, data.length - 1);
      if (lastIdx < 0) return;
      const val = data[lastIdx]?.value as {
        activeOrderBlocks?: {
          type: "bullish" | "bearish";
          high: number;
          low: number;
          startIndex: number;
        }[];
      } | null;
      if (!val?.activeOrderBlocks) return;
      for (const ob of val.activeOrderBlocks) {
        const startX = timeScale.indexToX(ob.startIndex);
        const endX = timeScale.indexToX(timeScale.endIndex);
        const topY = priceScale.priceToY(ob.high);
        const bottomY = priceScale.priceToY(ob.low);
        const rgb = ob.type === "bullish" ? "38,166,154" : "239,83,80";
        ctx.fillStyle = `rgba(${rgb},0.12)`;
        ctx.fillRect(startX, topY, endX - startX, bottomY - topY);
        ctx.strokeStyle = `rgba(${rgb},0.5)`;
        ctx.lineWidth = 1;
        ctx.strokeRect(startX, topY, endX - startX, bottomY - topY);
      }
    },
    priceRange: () => [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
  }),

  // Fractal ▲▼ Markers: ▲ above an up fractal's high, ▼ below a down
  // fractal's low, in the series' channel colours.
  defineSeriesRenderer({
    type: "fractals",
    render: ({ ctx, series, timeScale, priceScale, theme }: SeriesRenderContext, config) => {
      const data = series.data as { value: unknown }[];
      const colors = (config as { channelColors?: Record<string, string> }).channelColors;
      const upColor = colors?.upPrice ?? theme.upColor;
      const downColor = colors?.downPrice ?? theme.downColor;
      const start = timeScale.startIndex;
      const end = timeScale.endIndex;
      const size = 5;
      const offset = 8;
      // `dir` -1 points the apex up, 1 points it down.
      const triangle = (x: number, y: number, dir: number, color: string) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, y + dir * size);
        ctx.lineTo(x - size, y - dir * size);
        ctx.lineTo(x + size, y - dir * size);
        ctx.closePath();
        ctx.fill();
      };
      for (let i = start; i < end && i < data.length; i++) {
        const v = data[i]?.value as { upPrice?: number | null; downPrice?: number | null } | null;
        if (!v) continue;
        const x = timeScale.indexToX(i);
        if (v.upPrice != null) triangle(x, priceScale.priceToY(v.upPrice) - offset, -1, upColor);
        if (v.downPrice != null) {
          triangle(x, priceScale.priceToY(v.downPrice) + offset, 1, downColor);
        }
      }
    },
    priceRange: () => [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
  }),

  // Heikin-Ashi Candle Overlay — deprecated, to be removed in 0.9.0. Drawn
  // over the candles it hid half of them and mixed their colours; the
  // `"heikinAshi"` chart type draws the bars in place of the candles.
  defineSeriesRenderer({
    type: "heikinAshi",
    render: ({ ctx, series, timeScale, priceScale, theme }: SeriesRenderContext) => {
      if (!haOverlayWarned && typeof console !== "undefined") {
        haOverlayWarned = true;
        console.warn(
          '[@trendcraft/chart] The Heikin-Ashi overlay is deprecated and will be removed in 0.9.0. Use the chart type instead: chartType: "heikinAshi" or chart.setChartType("heikinAshi").',
        );
      }
      const data = series.data as { value: unknown }[];
      const start = timeScale.startIndex;
      const end = timeScale.endIndex;
      const bodyWidth = Math.max(1, timeScale.barSpacing * 0.6);
      const halfBody = bodyWidth / 2;
      const upColor = theme?.upColor ?? "#26a69a";
      const downColor = theme?.downColor ?? "#ef5350";
      ctx.save();
      ctx.globalAlpha = 0.5;
      for (let i = start; i < end && i < data.length; i++) {
        const v = data[i]?.value as {
          open?: number;
          high?: number;
          low?: number;
          close?: number;
        } | null;
        if (!v?.open || !v.high || !v.low || !v.close) continue;
        const x = timeScale.indexToX(i);
        const oY = priceScale.priceToY(v.open);
        const cY = priceScale.priceToY(v.close);
        const hY = priceScale.priceToY(v.high);
        const lY = priceScale.priceToY(v.low);
        const color = v.close >= v.open ? upColor : downColor;
        const bodyTop = Math.min(oY, cY);
        const bodyH = Math.max(1, Math.abs(oY - cY));
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, hY);
        ctx.lineTo(x, lY);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.fillRect(x - halfBody, bodyTop, bodyWidth, bodyH);
      }
      ctx.restore();
    },
    priceRange: () => [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
  }),
];
