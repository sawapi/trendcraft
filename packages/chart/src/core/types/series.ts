/**
 * Series configuration and handles
 */

import type { DataPoint } from "./fundamental";

/** Built-in visual series types */
export type BuiltinSeriesType =
  | "line"
  | "area"
  | "histogram"
  | "band"
  | "cloud"
  | "marker"
  | "box"
  | "heatmap";

/** Visual series types (extensible via plugins) */
export type SeriesType = BuiltinSeriesType | (string & {});

export type SeriesConfig = {
  /**
   * Target pane: 'main' (overlay) or a specific pane id. Omit for
   * auto-detection via __meta.
   *
   * `"volume"` draws the series over the volume bars, and the volume scale
   * takes in its values. A chart without a volume pane when the series is
   * added gives it a pane of its own instead. While volume is hidden later
   * (`setShowVolume(false)`), the series is hidden with it and comes back
   * when volume is shown again.
   */
  pane?: "main" | string;
  /** Scale assignment: 'right' (default) or 'left' for dual-scale panes */
  scaleId?: "left" | "right";
  /** Override auto-detected series type */
  type?: SeriesType;
  /** Primary color */
  color?: string;
  /** Line width in pixels (default: 1.5) */
  lineWidth?: number;
  /** Display label */
  label?: string;
  /** Initial visibility (default: true) */
  visible?: boolean;
  /** Max height as fraction of pane (0-1). Expands scale range so data occupies at most this ratio of pane height. Useful for volume overlay. */
  maxHeightRatio?: number;
  /** Fixed Y-axis range for the pane (e.g., [0, 100] for RSI). Applied when a new pane is created. */
  yRange?: [number, number];
  /** Horizontal reference lines (e.g., [30, 70] for RSI). Applied when a new pane is created. */
  referenceLines?: number[];
  /** Per-channel colors for multi-channel series (e.g., { upper: "#2196F3", lower: "#2196F3" } for bands) */
  channelColors?: Record<string, string>;
  /**
   * Legend names for the lines of a multi-line series, keyed like
   * `channelColors` (e.g. `{ longStop: "Long stop", longTP: "Long target" }`).
   * When set, the legend lists each named line with a swatch in the colour
   * the line is drawn in, in this order, after the series label, so a reader
   * can tell the lines apart; the crosshair readout shows these names in
   * place of the keys. Without it the series shows one swatch, the colour of
   * its first line.
   */
  channelLabels?: Record<string, string>;
  /**
   * Palette hint used by the auto-color rotation when `color` is not set.
   * Populated from an indicator preset's `color` field when it's an array.
   * Each new series using this same palette instance picks the next entry
   * (wrapping), so stacking e.g. multiple SMAs produces distinct colors.
   */
  colorPalette?: readonly string[];
  /**
   * Draw a small filled circle at each bar's value on **scalar
   * line series** (i.e. `Series<number>`), making it visually
   * obvious that the underlying data is one value per bar and the
   * line between bars is just linear interpolation. Useful for
   * SMA / EMA / RSI etc. where the exact bar position of a crossing
   * matters more than the line shape.
   *
   * Pass `true` for default styling (radius 2.5 px, filled with the
   * series color), or an object to customize. Markers are skipped
   * when `barSpacing` is too tight to render them legibly (< 5 px).
   *
   * Currently a no-op on multi-channel series (`band`, MACD,
   * Stochastics, etc.) — those would clutter at high marker count
   * and don't share the "where does the line really cross?"
   * ambiguity that motivates this option.
   */
  markers?: boolean | { radius?: number; color?: string };
  /**
   * How a `type: "histogram"` scalar series (`Series<number>`) picks the
   * up or down colour of each bar. Ignored when `color` is set, which
   * fills every bar with that one colour.
   *
   * - `"candle"` (default): the direction of that bar's candle, in the
   *   theme's volume colours. Suits volume-like series.
   * - `"sign"`: up at or above zero, down below it, in the theme's candle
   *   colours.
   * - `"change"`: up when the value is higher than the previous bar's,
   *   down when it is lower, and the previous bar's colour when it is
   *   equal, in the theme's candle colours. This is how the Awesome
   *   Oscillator is read.
   */
  histogramColorBy?: "candle" | "sign" | "change";
};

/** Options for {@link SeriesHandle.update} */
export type SeriesUpdateOptions = {
  /**
   * The series' values for the bar slots after this point, replacing the
   * ones it held: entry `k` belongs `k + 1` bars after the point (the
   * Ichimoku cloud ahead; a streaming `createIchimoku()` gives them from
   * `future()`, or `future(candle)` for a bar still forming). Drawn by
   * cloud series only. An empty list clears them. Without it, a new point
   * takes the first value ahead and the rest keep their place in time.
   */
  future?: readonly unknown[];
};

export type SeriesHandle = {
  /** Unique series id */
  readonly id: string;
  /**
   * Resolved series config (after preset defaults, palette rotation, and
   * introspection). An auto-assigned color reads back as a `"@palette.N"`
   * token; `resolveThemeColor()` turns it into the CSS colour for a theme.
   */
  readonly config: Readonly<SeriesConfig>;
  /**
   * Push a single data point (streaming). Accepts scalar or compound
   * values. The point goes to the bar with its time: it replaces the point
   * the series has at that time, or follows the last point when newer (a
   * candle the series skipped is left empty, so it lands on the candle with
   * its time). A point after the last candle waits for its bar; a newer
   * one there takes its place. A point at an earlier time the series has
   * no point for, or between two candles, is ignored.
   */
  update(point: DataPoint<unknown>, options?: SeriesUpdateOptions): void;
  /**
   * Replace all data. Each point goes to the candle with its time; points
   * after the last candle wait for the bars still to come.
   */
  setData<T>(data: DataPoint<T>[]): void;
  /** Toggle visibility */
  setVisible(visible: boolean): void;
  /** Remove this series from the chart */
  remove(): void;
};
