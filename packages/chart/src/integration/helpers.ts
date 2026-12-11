/**
 * Shared helpers for indicator integration (connect-indicators).
 */

import type { DataPoint, SeriesConfig } from "../core/types";
import { INDICATOR_PRESETS } from "./indicator-presets";
import { channelColorsWithOwnColor } from "./series-introspector";

// ============================================
// Duck-typed interfaces (no core imports)
// ============================================

/** OHLCV candle shape (duck-typed) */
export type SourceCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

/** Indicator metadata (duck-typed, matches SeriesMeta from core) */
export type PresetMeta = {
  overlay: boolean;
  label: string;
  yRange?: [number, number];
  referenceLines?: number[];
};

/** Factory function type (duck-typed, matches LiveIndicatorFactory from core) */
export type LiveIndicatorFactoryFn = (
  fromState?: unknown,
  history?: readonly SourceCandle[],
) => {
  next(candle: SourceCandle): { value: unknown };
  peek(candle: SourceCandle): { value: unknown };
  getState(): unknown;
  readonly count: number;
  readonly isWarmedUp: boolean;
  /**
   * Values for the bar slots after the last candle (`createIchimoku()`'s
   * cloud ahead); with `candle`, after that candle as a bar still forming.
   */
  future?(candle?: SourceCandle): readonly unknown[];
};

// ============================================
// Helpers
// ============================================

/**
 * Resolve a snapshot value by path.
 *
 * - Simple key (`"rsi14"`) → returns the value as-is (number, object, or null)
 * - Dot-path (`"bb.upper"`) → drills into object and returns the nested scalar
 */
export function resolveValue(snapshot: Record<string, unknown>, path: string): unknown {
  const dot = path.indexOf(".");
  if (dot === -1) {
    const v = snapshot[path];
    return v ?? null;
  }
  const key = path.slice(0, dot);
  const field = path.slice(dot + 1);
  const obj = snapshot[key];
  if (obj == null || typeof obj !== "object") return null;
  const v = (obj as Record<string, unknown>)[field];
  return typeof v === "number" ? v : null;
}

/**
 * Compute back-fill data by running a factory over candle history. The
 * factory is shown the candles first, so a setting that depends on the
 * whole history (Pivot Points' `period: "auto"`) is settled as the batch
 * function settles it.
 */
export function computeBackfill(
  createFactory: (params: Record<string, unknown>) => LiveIndicatorFactoryFn,
  params: Record<string, unknown>,
  candles: readonly SourceCandle[],
): DataPoint<unknown>[] {
  const instance = createFactory(params)(undefined, candles);
  const points: DataPoint<unknown>[] = [];
  for (const candle of candles) {
    points.push({ time: candle.time, value: instance.next(candle).value });
  }
  return points;
}

/** Resolve the snapshot name from a preset */
export function resolveSnapshotName(
  preset: { snapshotName: string | ((params: Record<string, unknown>) => string) },
  params: Record<string, unknown>,
): string {
  return typeof preset.snapshotName === "function"
    ? preset.snapshotName(params)
    : preset.snapshotName;
}

/** Build series config from preset meta + user overrides */
export function buildSeriesConfig(
  meta: PresetMeta,
  snapshotName: string,
  _params: Record<string, unknown>,
  overrides?: SeriesConfig,
  presetId?: string,
): SeriesConfig {
  const chartPreset = presetId ? INDICATOR_PRESETS.get(presetId) : undefined;
  // preset.color may be a palette array. Split it so the chart's auto-color
  // rotation (canvas-chart.addIndicator) can cycle through it per-series.
  const presetColor = chartPreset?.color;
  const presetPalette = Array.isArray(presetColor) ? presetColor : undefined;
  const presetColorString = typeof presetColor === "string" ? presetColor : undefined;
  // Start from the overrides so every SeriesConfig field passes through (a
  // hand-listed whitelist silently dropped `markers`), then set the fields
  // resolved against the preset meta.
  return {
    ...overrides,
    // The indicator's meta knows only price overlay or a pane of its own;
    // the volume pane is the chart's, so the chart preset names it.
    pane:
      overrides?.pane ??
      (chartPreset?.pane === "volume" ? "volume" : meta.overlay ? "main" : snapshotName),
    // A preset keyed by the indicator id (AO) cannot be found again by the
    // shape-based introspection, so its series type and bar colouring are
    // resolved here.
    type: overrides?.type ?? chartPreset?.seriesType,
    histogramColorBy: overrides?.histogramColorBy ?? chartPreset?.histogramColorBy,
    color: overrides?.color ?? presetColorString,
    colorPalette: overrides?.color ? undefined : presetPalette,
    lineWidth: overrides?.lineWidth ?? chartPreset?.lineWidth,
    // Deliberately leave `label` undefined here: the chart's `introspect()`
    // reads the data array's own `__meta.label` (set by `withLabelParams`),
    // which already carries the parametric suffix (e.g. `"SMA(20)"`). If we
    // passed `meta.label` from the static preset meta (`"SMA"`) it would win
    // in the user-config precedence and erase the parametric suffix.
    label: overrides?.label,
    // The chart preset's range and reference lines fill in where the
    // indicator's own meta has none (Roofing Filter's and Returns' zero line).
    yRange: overrides?.yRange ?? meta.yRange ?? chartPreset?.yRange,
    referenceLines: overrides?.referenceLines ?? meta.referenceLines ?? chartPreset?.referenceLines,
    channelColors: channelColorsWithOwnColor(
      overrides?.channelColors,
      overrides?.color,
      chartPreset?.channelColors,
    ),
    channelLabels: overrides?.channelLabels ?? chartPreset?.channelLabels,
  };
}
