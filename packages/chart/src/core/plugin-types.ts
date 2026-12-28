/**
 * Plugin system types for @trendcraft/chart.
 *
 * Two plugin types:
 * - SeriesRendererPlugin: Custom series renderer (data-driven)
 * - PrimitivePlugin: Pane-level overlay/annotation
 *
 * @example
 * ```typescript
 * import { defineSeriesRenderer, definePrimitive } from '@trendcraft/chart';
 *
 * const myRenderer = defineSeriesRenderer({
 *   type: 'renko',
 *   render: ({ ctx, series, timeScale, priceScale }) => { ... },
 * });
 *
 * const myPrimitive = definePrimitive({
 *   name: 'srZones',
 *   pane: 'main',
 *   zOrder: 'below',
 *   defaultState: { zones: [] },
 *   render: ({ ctx, priceScale }, state) => { ... },
 * });
 * ```
 */

import type { DataLayer, InternalSeries } from "./data-layer";
import type { DrawHelper } from "./draw-helper";
import type { PriceScale, TimeScale } from "./scale";
import type { PaneRect, ThemeColors } from "./types";

/** Context passed to custom series renderers */
export type SeriesRenderContext = {
  ctx: CanvasRenderingContext2D;
  series: InternalSeries;
  timeScale: TimeScale;
  priceScale: PriceScale;
  dataLayer: DataLayer;
  paneWidth: number;
  theme: ThemeColors;
  /** Drawing helper — wraps common canvas operations with coordinate conversion */
  draw: DrawHelper;
};

/** Context passed to primitive renderers */
export type PrimitiveRenderContext = {
  ctx: CanvasRenderingContext2D;
  pane: PaneRect;
  timeScale: TimeScale;
  priceScale: PriceScale;
  dataLayer: DataLayer;
  theme: ThemeColors;
  /** Drawing helper — wraps common canvas operations with coordinate conversion */
  draw: DrawHelper;
  /** Chart font family (`ChartOptions.fontFamily`, falls back to system stack) */
  fontFamily: string;
};

/** Custom series renderer plugin */
export type SeriesRendererPlugin<TConfig = unknown> = {
  /** Unique type name (must not collide with built-in types) */
  readonly type: string;
  /** Render the series onto the canvas */
  render: (context: SeriesRenderContext, config: TConfig) => void;
  /**
   * Price range of the bars from `startIndex` up to, not including, `endIndex`,
   * for auto-scaling (optional, falls back to channel decomposition). Called on
   * every frame.
   */
  priceRange?: (series: InternalSeries, startIndex: number, endIndex: number) => [number, number];
  /** Format tooltip value at a given index (optional, falls back to decompose) */
  formatValue?: (series: InternalSeries, index: number) => string | null;
  /** Called once when plugin is registered (optional) */
  init?: () => void;
  /** Called on chart.destroy() (optional) */
  destroy?: () => void;
};

/** Pane primitive plugin */
export type PrimitivePlugin<TState = unknown> = {
  /** Unique name */
  readonly name: string;
  /** Target pane: 'main', a pane id, or 'all' for every pane */
  pane: string;
  /**
   * Render order: 'below' draws before the candles (or volume bars) and the
   * series, for backgrounds; 'above' draws after the series, for annotations.
   */
  zOrder: "below" | "above";
  /** Render the primitive */
  render: (context: PrimitiveRenderContext, state: TState) => void;
  /**
   * Optional second pass drawn with the `'above'` primitives, after the
   * candles and the series, whatever `zOrder` is. Lets a `'below'`
   * background keep its fill under the candles while its labels and
   * markers stay readable on top.
   */
  renderAbove?: (context: PrimitiveRenderContext, state: TState) => void;
  /**
   * Update state, optional. Called before `render` once per frame for each
   * pane the primitive draws in; not again before `renderAbove`.
   */
  update?: (state: TState) => TState;
  /**
   * Initial state. An array or a plain object is shallow-copied at
   * registration; anything else (a Map, a class instance) is used as it is.
   */
  defaultState: TState;
  /** Called on chart.destroy() (optional) */
  destroy?: () => void;
};

/**
 * Type-erased plugin base for framework wrapper props.
 * Only structural fields (no generic render signature) so any
 * SeriesRendererPlugin<T> / PrimitivePlugin<T> is assignable.
 */
export type AnySeriesRendererPlugin = {
  readonly type: string;
  [key: string]: unknown;
};

export type AnyPrimitivePlugin = {
  readonly name: string;
  pane: string;
  zOrder: "below" | "above";
  [key: string]: unknown;
};

/**
 * Type-safe helper to define a custom series renderer plugin.
 * Mirrors trendcraft core's `defineIndicator()` pattern.
 */
export function defineSeriesRenderer<TConfig = unknown>(
  plugin: SeriesRendererPlugin<TConfig>,
): SeriesRendererPlugin<TConfig> {
  return plugin;
}

/**
 * Type-safe helper to define a pane primitive plugin.
 * Mirrors trendcraft core's `defineIndicator()` pattern.
 */
export function definePrimitive<TState = unknown>(
  plugin: PrimitivePlugin<TState>,
): PrimitivePlugin<TState> {
  return plugin;
}
