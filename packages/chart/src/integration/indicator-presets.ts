/**
 * Indicator Presets — Default visual configuration for known TrendCraft indicators.
 *
 * This file maps known introspection rule names to recommended colors,
 * pane placements, labels, and line widths. It is optional: unknown
 * indicators still render via introspection with default styling.
 */

import type { SeriesConfig, SeriesType } from "../core/types";

export type IndicatorPreset = {
  /** Visual series type override */
  seriesType?: SeriesType;
  /**
   * Default pane placement. `"volume"` draws the series in the volume pane,
   * over the bars (see `SeriesConfig.pane`).
   */
  pane?: "main" | "sub" | "volume";
  /**
   * Primary color. Accepts either:
   * - a single string → used as the fixed color for every instance of this
   *   preset (appropriate for single-purpose indicators).
   * - an array of colors → treated as a palette. The first instance uses
   *   `color[0]`, the next `color[1]`, etc., wrapping at the array length.
   *   Useful for catch-all presets (e.g. the `"number"` preset) so that
   *   stacking multiple plain scalar indicators (SMA, RSI, ...) doesn't
   *   collapse into one color.
   */
  color?: string | readonly string[];
  /** Line width */
  lineWidth?: number;
  /** Display label */
  label?: string;
  /** Multi-channel color map (e.g., { upper: '#color', lower: '#color' }) */
  channelColors?: Record<string, string>;
  /** Legend names of the lines (see `SeriesConfig.channelLabels`) */
  channelLabels?: Record<string, string>;
  /** Fixed Y-range for subchart panes */
  yRange?: [number, number];
  /** Reference lines */
  referenceLines?: number[];
  /** Bar colouring for a scalar histogram (see `SeriesConfig.histogramColorBy`) */
  histogramColorBy?: SeriesConfig["histogramColorBy"];
};

/** Preset map keyed by introspection rule name */
export const INDICATOR_PRESETS = new Map<string, IndicatorPreset>([
  // Band types
  [
    "band",
    {
      pane: "main",
      label: "Bollinger Bands",
      // No channelColors: a band takes the series colour (auto-assigned or
      // given) for its lines and fill, so two bands never share one blue.
      lineWidth: 1,
    },
  ],

  // Ichimoku
  [
    "ichimoku",
    {
      pane: "main",
      label: "Ichimoku",
      channelColors: {
        tenkan: "#0496ff",
        kijun: "#d81b60",
        senkouA: "rgba(76,175,80,0.4)",
        senkouB: "rgba(244,67,54,0.4)",
        chikou: "#9c27b0",
      },
      lineWidth: 1,
    },
  ],

  // MACD
  [
    "macd",
    {
      pane: "sub",
      label: "MACD",
      channelColors: {
        macd: "#2196F3",
        signal: "#FF9800",
        histogramUp: "#26a69a",
        histogramDown: "#ef5350",
      },
    },
  ],

  // DMI
  [
    "dmi",
    {
      pane: "sub",
      label: "DMI",
      channelColors: {
        adx: "#FF9800",
        plusDi: "#26a69a",
        minusDi: "#ef5350",
      },
      yRange: [0, 100],
    },
  ],

  // Stochastics
  [
    "oscillator",
    {
      pane: "sub",
      label: "Stochastics",
      channelColors: {
        k: "#2196F3",
        d: "#FF9800",
      },
      yRange: [0, 100],
      referenceLines: [20, 80],
    },
  ],

  // Stochastics (alias for live preset name "stochastics" → rule name "oscillator")
  [
    "stochastics",
    {
      pane: "sub",
      label: "Stochastics",
      channelColors: {
        k: "#2196F3",
        d: "#FF9800",
      },
      yRange: [0, 100],
      referenceLines: [20, 80],
    },
  ],

  // Aroon
  [
    "aroon",
    {
      pane: "sub",
      label: "Aroon",
      channelColors: {
        up: "#26a69a",
        down: "#ef5350",
      },
      yRange: [0, 100],
    },
  ],

  // Supertrend
  [
    "supertrend",
    {
      pane: "main",
      label: "Supertrend",
      channelColors: {
        upperBand: "#ef5350",
        lowerBand: "#26a69a",
      },
    },
  ],

  // Parabolic SAR
  [
    "parabolicSar",
    {
      pane: "main",
      label: "Parabolic SAR",
      color: "#FF9800",
    },
  ],

  // Pivot Points
  [
    "pivotPoints",
    {
      pane: "main",
      label: "Pivot Points",
      // Resistances in the theme's loss colour, supports in its profit
      // colour and the pivot in its neutral colour: the levels read by side
      // and order, and none takes a candle colour.
      channelColors: {
        pivot: "@neutral",
        r1: "@loss",
        r2: "@loss",
        r3: "@loss",
        s1: "@profit",
        s2: "@profit",
        s3: "@profit",
      },
      lineWidth: 1,
    },
  ],

  // HMM Regime
  [
    "hmmRegime",
    {
      pane: "sub",
      label: "Regime",
      color: "#9c27b0",
    },
  ],

  // Simple number (RSI, CCI, ATR, etc.) — default for scalar series. No
  // colour: each instance takes the next free colour of the theme palette,
  // so stacked SMAs / RSIs stay apart and follow a theme switch.
  [
    "number",
    {
      pane: "sub",
      label: "Indicator",
      lineWidth: 1.5,
    },
  ],
]);
