/**
 * The main ChartInstance interface — the runtime API surface returned by
 * `createChart`.
 */

import type { ChartOptions, ChartType, RangeDuration } from "./config";
import type { Drawing, DrawingType } from "./drawing";
import type { ChartEvent, ChartEventHandler, LogicalRange, VisibleRangeChangeData } from "./event";
import type { CandleData, DataPoint, TimeValue } from "./fundamental";
import type {
  BacktestResultData,
  ChartPatternSignal,
  SeriesInfo,
  SignalMarker,
  TimeframeOverlay,
  TradeMarker,
} from "./integration";
import type { LayoutConfig } from "./pane";
import type { SeriesConfig, SeriesHandle } from "./series";
import type { ThemeColors } from "./theme";

export type ChartInstance = {
  // Data
  /**
   * Replace the chart's price data: candles, or `{ time, value }` points when
   * all you have is a price per time.
   *
   * **Close-only data**: points draw as a line (or `"mountain"`), whatever
   * other `chartType` is set, the readout shows the close alone, and the
   * default volume pane is left out unless a series is placed in it. The set `chartType` applies again once
   * candles replace them. One dataset is one kind: the first entry decides,
   * and entries of the other kind are dropped like invalid candles.
   *
   * **Primitive lifecycle note**: primitives registered via
   * `registerPrimitive` are not removed by `setCandles`. They capture
   * their `(time, price)` coordinates at registration and continue
   * rendering at those coordinates against the new candle dataset.
   * When the new data is unrelated to the previous (different symbol,
   * timeframe, etc.), call `removeAllPrimitives()` first so primitives
   * built from the previous data don't bleed into the new view.
   * That also removes the primitives `registerTrendCraftPresets` adds
   * (the Gap Analysis zones); call it again after `setCandles` to bring
   * them back.
   *
   * Series, indicators, drawings, and the chart's own overlays are
   * managed independently and update automatically.
   */
  setCandles(candles: CandleData[] | DataPoint<number>[]): void;
  /**
   * Append a bar, or replace the last one when the time is the same. Pass the
   * kind of data the chart holds: a candle, or a `{ time, value }` point.
   */
  updateCandle(candle: CandleData | DataPoint<number>): void;
  /** Batch multiple updates into a single render frame.
   *  All mutations inside `fn` are deferred until the batch ends. */
  batchUpdates(fn: () => void): void;

  // Indicators (Series<T> native)
  addIndicator<T>(series: DataPoint<T>[], config?: SeriesConfig): SeriesHandle;

  // Series query
  getAllSeries(): SeriesInfo[];
  getVisibleRange(): VisibleRangeChangeData | null;
  /**
   * Returns the legend row element for `seriesId`, or `null` if no labeled row
   * is currently rendered for it. Useful as a live anchor for popovers/menus
   * triggered from a `seriesEditRequest`/`seriesRemoveRequest` event — the
   * payload's `anchorEl` is detached after a series remove+add cycle, so
   * re-resolving via this method keeps the affordance attached.
   */
  getLegendRow(seriesId: string): HTMLElement | null;

  // Signals & Trades
  addSignals(signals: SignalMarker[]): void;
  addTrades(trades: TradeMarker[]): void;
  /** Clear the signal markers. Does nothing when none are drawn. */
  removeSignals(): void;
  /** Clear the trade markers. Does nothing when none are drawn. */
  removeTrades(): void;

  // Drawings
  addDrawing(drawing: Drawing): void;
  removeDrawing(id: string): void;
  getDrawings(): Drawing[];

  // Drawing tool mode
  setDrawingTool(tool: DrawingType | null): void;

  // Multi-timeframe
  addTimeframe(overlay: TimeframeOverlay): void;
  removeTimeframe(id: string): void;

  // Backtest visualization (trendcraft integration)
  addBacktest(result: BacktestResultData): void;
  /**
   * Clear the backtest: its trade markers, summary and the equity pane that
   * `addBacktest` added. Does nothing when no backtest is drawn.
   */
  removeBacktest(): void;

  // Pattern visualization
  addPatterns(patterns: ChartPatternSignal[]): void;
  /** Clear the pattern outlines. Does nothing when none are drawn. */
  removePatterns(): void;

  // Score heatmap
  addScores(scores: DataPoint<number | null>[]): void;
  /** Clear the score heatmap. Does nothing when none is drawn. */
  removeScores(): void;

  // Layout
  setLayout(layout: LayoutConfig): void;

  // Viewport
  setVisibleRange(start: TimeValue, end: TimeValue): void;
  setVisibleRangeByDuration(duration: RangeDuration): void;
  /**
   * Set the visible range in logical (bar-index) units. Fractional values
   * and values beyond the data range are allowed — this is the way to
   * express empty space past the last bar that the time-based
   * `setVisibleRange` cannot (times after the last bar all resolve to it).
   * Composes with live-edge following: if the last bar is visible, streaming
   * updates preserve the window's distance from the live edge.
   *
   * Logical indices address the current candle array — they are shifted by
   * `maxCandles` trimming and invalidated by `setCandles`. Read-modify-set
   * synchronously (pair with `getVisibleLogicalRange`); never persist them.
   */
  setVisibleLogicalRange(from: number, to: number): void;
  /** Current visible range in logical units (unclamped), or null with no data. */
  getVisibleLogicalRange(): LogicalRange | null;
  fitContent(): void;

  /**
   * Programmatically set or clear the crosshair position by time value.
   * Used by `syncCharts()` to mirror the crosshair across multiple chart instances.
   * Pass `null` to hide the crosshair.
   */
  setCrosshair(time: TimeValue | null): void;

  // Events
  on<E extends ChartEvent>(event: E, handler: ChartEventHandler<E>): void;
  off<E extends ChartEvent>(event: E, handler: ChartEventHandler<E>): void;

  // Theme & Chart Type
  setTheme(theme: "dark" | "light" | ThemeColors): void;
  setChartType(type: ChartType): void;

  // Volume pane visibility
  /** Show or hide the volume pane */
  setShowVolume(show: boolean): void;

  /**
   * Apply a partial options update at runtime.
   *
   * Accepts the same shape as `createChart`'s options, but applies only the
   * provided fields. Use this from reactive wrappers to propagate option
   * changes after chart creation. The creation-only fields (`pixelRatio`,
   * `locale`, `formatInfoOverlay`) are compared against the value in
   * effect: a different value emits a warning via the `error` event and is
   * ignored, the same value (for `formatInfoOverlay`, the same function
   * identity) is silent. Interaction options (`hotkeys`,
   * `interaction.wheelInertia`, `interaction.pageScroll`, `crosshair.lockOnLongPress`,
   * `scrollSensitivity`) apply from the next gesture on.
   */
  applyOptions(options: Partial<ChartOptions>): void;

  // Plugins
  /**
   * Register a custom series renderer plugin. Registering the same plugin
   * object again does nothing; another plugin for a registered `type`
   * replaces it, with a warning, after running the old one's `destroy`.
   */
  registerRenderer<TConfig>(plugin: import("../plugin-types").SeriesRendererPlugin<TConfig>): void;
  /**
   * Remove a series renderer plugin by its `type`, running its `destroy`
   * hook. Series of that type are then drawn as if it had never been
   * registered. Unknown types are ignored. With `plugin`, only that plugin is
   * removed: nothing happens when another one now holds the type.
   */
  unregisterRenderer<TConfig>(
    type: string,
    plugin?: import("../plugin-types").SeriesRendererPlugin<TConfig>,
  ): void;
  /** Register a pane primitive plugin */
  registerPrimitive<TState>(plugin: import("../plugin-types").PrimitivePlugin<TState>): void;
  /** Remove a primitive by name */
  removePrimitive(name: string): void;
  /**
   * Remove every registered primitive in one call. Useful before
   * `setCandles()` swaps in an unrelated dataset (different symbol,
   * timeframe, etc.) — primitives capture their `(time, price)`
   * coordinates at build time and don't auto-invalidate, so they would
   * otherwise keep rendering at coordinates from the previous data.
   *
   * Renderers, series, drawings, and indicators are not affected. The
   * primitives `registerTrendCraftPresets` adds are removed too; call it
   * again to bring them back.
   */
  removeAllPrimitives(): void;

  // Extensibility
  /** Register a custom introspection rule for shape detection */
  addRule(rule: import("../series-registry").IntrospectionRule): void;
  /** Register a visual preset (colors, lineWidth, etc.) for a rule name */
  addPreset(
    name: string,
    preset: import("../../integration/indicator-presets").IndicatorPreset,
  ): void;

  // Export
  toImage(type?: string, quality?: number, timeoutMs?: number): Promise<Blob>;

  // Lifecycle
  resize(width: number, height: number): void;
  destroy(): void;
};
