/**
 * CanvasChart — The main chart class and public entry point.
 * Orchestrates data layer, layout, scales, viewport, and rendering.
 */

import { ViewTransition } from "../core/animation";
import { detectCloseOnly, pointToBar } from "../core/close-points";
import { DataLayer, futureOf, type InternalSeries } from "../core/data-layer";
import { safeDevicePixelRatio } from "../core/dpr";
import type { DrawHelper } from "../core/draw-helper";
import {
  type ChartFeatureName,
  type ChartFeatures,
  type DrawingFeature,
  REGISTER_FEATURE,
} from "../core/features";
import { DEFAULT_FONT_FAMILY } from "../core/font";
import { autoFormatPrice, setMonthNames } from "../core/format";
import { type ChartLocale, mergeLocale } from "../core/i18n";
import { DEFAULT_LAYOUT_NO_VOLUME, LayoutEngine } from "../core/layout";
import { optionsEqual } from "../core/options-equal";
import type { PrimitivePlugin, SeriesRendererPlugin } from "../core/plugin-types";
import { onDoubleTap, onTap } from "../core/pointer";
import { resolveRangeDuration } from "../core/range-utils";
import { RendererRegistry } from "../core/renderer-registry";
import { type PriceScale, TimeScale } from "../core/scale";
import { defaultRegistry, type IntrospectionRule } from "../core/series-registry";
import {
  computeDayBoundaryGaps,
  medianBarInterval,
  type ResolvedSessionGapsOptions,
  resolveSessionGapsOptions,
} from "../core/session-gaps";
import {
  invalidateResolvedColors,
  isKnownThemeColorToken,
  isThemeColorToken,
  paletteSlot,
  paletteToken,
  readThemeMode,
  registerChartTheme,
  themePalette,
} from "../core/theme-colors";
import { isValidTimeZone } from "../core/time-zone";
import type {
  CandleData,
  ChartErrorCode,
  ChartErrorPayload,
  ChartEvent,
  ChartEventHandler,
  ChartEventMap,
  ChartInstance,
  ChartOptions,
  DataPoint,
  Drawing,
  DrawingType,
  LayoutConfig,
  PaneConfig,
  PaneRect,
  SeriesActionData,
  SeriesAddedData,
  SeriesConfig,
  SeriesHandle,
  SeriesRemovedData,
  SessionGapsOptions,
  SignalMarker,
  ThemeColors,
  TimeframeOverlay,
  TimeValue,
  TradeMarker,
} from "../core/types";
import { DARK_THEME, LIGHT_THEME } from "../core/types";
import type { ShapeCheck } from "../core/validation";
import { isFiniteOHLC, summarizeIssues } from "../core/validation";
import { type InteractionOptionsUpdate, Viewport } from "../core/viewport";
import { APPLY_WITH_ORIGIN, attachViewportOrigin } from "../core/viewport-origin";
import { INDICATOR_PRESETS, type IndicatorPreset } from "../integration/indicator-presets";
import { metaChannelLabels } from "../integration/meta-line-labels";
import { introspect } from "../integration/series-introspector";
import { ChartAria } from "./chart-aria";
import type { DrawingTool } from "./drawing-tool";
import { heikinAshiBars } from "./heikin-ashi";
import { InfoOverlay } from "./info-overlay";
import { LegendOverlay } from "./legend-overlay";
import { renderPaneTitles } from "./overlay-renderer";
import { renderFrame } from "./render-pipeline";

/** The register function that enables each feature, for the warning. */
const FEATURE_REGISTRARS: Record<ChartFeatureName, string> = {
  drawing: "registerDrawingTools",
  backtest: "registerBacktest",
  markers: "registerMarkers",
  scores: "registerScores",
};

// ============================================
// Default Options
// ============================================

/** Window during which a `dblclick` arriving after a drawing's completing
 *  tap is treated as the same gesture and suppressed. Slightly longer than
 *  the platform double-click threshold (~300 ms) so we don't miss the
 *  trailing event. */
const DRAWING_DOUBLECLICK_GUARD_MS = 400;

/** Squared canvas-local distance under which a `dblclick` is considered the
 *  same gesture as the preceding drawing tap (5px radius — matches the
 *  pointer module's tap threshold). */
const DRAWING_DOUBLECLICK_RADIUS_SQ = 25;

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

const DEFAULT_OPTIONS: Required<
  Pick<ChartOptions, "height" | "priceAxisWidth" | "timeAxisHeight" | "fontSize" | "fontFamily">
> = {
  height: 400,
  priceAxisWidth: 60,
  timeAxisHeight: 32,
  fontSize: 11,
  fontFamily: DEFAULT_FONT_FAMILY,
};

// ============================================
// CanvasChart Class
// ============================================

/**
 * The one place that maps `ChartOptions` fields onto the viewport's interaction
 * settings — used at construction and by `applyOptions`. Absent fields stay
 * `undefined`, which the viewport treats as "leave as is".
 */
function interactionOptionsOf(opts: Partial<ChartOptions>): InteractionOptionsUpdate {
  return {
    scrollSensitivity: opts.scrollSensitivity,
    hotkeys: opts.hotkeys,
    wheelInertia: opts.interaction?.wheelInertia,
    pageScroll: opts.interaction?.pageScroll,
    lockOnLongPress: opts.crosshair?.lockOnLongPress,
  };
}

export class CanvasChart implements ChartInstance {
  private _container: HTMLElement;
  private _canvas: HTMLCanvasElement;
  private _ctx: CanvasRenderingContext2D;
  private _pixelRatio: number;
  /**
   * `true` when the caller pinned `pixelRatio` via constructor options.
   * When pinned, we honor the caller's value and
   * never auto-track `window.devicePixelRatio`. When false, every
   * `_setSize` call re-reads `window.devicePixelRatio` so dragging the
   * window between displays of different DPR (e.g. Retina ↔ external
   * monitor) re-renders the canvas at the correct resolution instead
   * of staying blurry at the original DPR.
   */
  private _pixelRatioPinned: boolean;
  private _theme: ThemeColors;
  private _fontSize: number;
  private _fontFamily: string;
  private _priceFormatter: (price: number) => string;
  /** The caller's own priceFormatter; undefined while they have given none. */
  private _customPriceFormatter: ((price: number) => string) | undefined;
  private _timeFormatter: ((time: number) => string) | undefined;
  /** Last applied layout size — tracked so applyOptions() can compose partial size changes. */
  private _sizeState: {
    width: number;
    height: number;
    priceAxisWidth: number;
    timeAxisHeight: number;
  };

  private _data = new DataLayer();
  private _layout = new LayoutEngine();
  private _timeScale = new TimeScale();
  private _viewport = new Viewport();
  /** Whether addBacktest created the "equity" pane (removeBacktest drops it). */
  private _equityPaneAdded = false;
  private _priceScales = new Map<string, { left: PriceScale; right: PriceScale }>();
  private _infoOverlay: InfoOverlay | null = null;
  private _legendOverlay: LegendOverlay | null = null;
  private _watermark: string | undefined;
  private _showSeriesBadges = false;
  private _seriesBadgeMode: "absolute" | "visible" = "absolute";
  private _chartType: import("../core/types").ChartType;
  /** The volume pane is the default one: the app asked neither for it nor against it. */
  private _defaultVolume = true;
  /** The default volume pane while close-only data hide it. */
  private _heldVolumePane: PaneConfig | undefined;
  private _drawingTool: DrawingTool | null = null;
  /** Optional features attached through `@trendcraft/chart/features`. */
  private _features: ChartFeatures = {};
  /** Features already reported missing, so each warns once per chart. */
  private _missingFeatureWarned = new Set<ChartFeatureName>();
  private _detachDrawTap: (() => void) | null = null;
  private _detachDoubleTap: (() => void) | null = null;
  /**
   * Timestamp + canvas-local position of the most recent tap that *completed*
   * a drawing (the only tap of a one-click tool, or the second tap of a
   * two-click tool). Used to suppress the trailing native `dblclick` that
   * the browser emits after that completing click — by then the drawing
   * tool has already cleared its active state, so the plain `isActive()`
   * guard in the doubleClick path isn't enough.
   *
   * The position match is essential: a time-only guard would drop *any*
   * `doubleClick` that happens shortly after a drawing tap, even when the
   * user intentionally double-clicks elsewhere on the chart.
   */
  private _lastDrawingCompleteAt = 0;
  private _lastDrawingCompletePos: { x: number; y: number } | null = null;

  private _rendererRegistry = new RendererRegistry();
  private _drawHelper: DrawHelper | null = null;

  private _rafId: number | null = null;
  private _needsRender = true;
  /** Data version and volume pane the legend rows were last built for */
  private _legendKey = -1;
  private _destroyed = false;
  private _batching = false;
  /** endDistanceVirtual captured when a batched update first requests live-follow */
  private _batchFollowFromEndDistance: number | null = null;
  private _detachViewport: (() => void) | null = null;
  private _resizeObserver: ResizeObserver | null = null;
  private _aria: ChartAria | null = null;
  private _transition = new ViewTransition();
  private _animationDuration: number;
  private _locale: ChartLocale;
  /** Raw creation value, kept so applyOptions can tell a re-supplied value from a change. */
  private _formatInfoOverlay: ChartOptions["formatInfoOverlay"];
  private _showInfoOverlay: boolean;
  private _crosshairOpts: import("../core/types").CrosshairOptions;
  private _sessionGapsOpts: ResolvedSessionGapsOptions;
  /**
   * The `timeScale.rightOffset` option. The time scale's offset is this or,
   * when larger, the slots a series' values ahead need (the Ichimoku cloud).
   */
  private _userRightOffset = 0;
  private _overlaysHidden = false;
  private _overlaySavedVisibility: Map<string, boolean> | null = null;
  // Last emitted logical range for change-detection — the public
  // `visibleRangeChange` event fires when either window edge moves by more
  // than ~0.25px (in bars: 0.25 / barSpacing). Fractional resting positions
  // are the norm since the logical-range API, so an integer-floored compare
  // would silently swallow sub-bar movement (up to a full screen at narrow
  // logical ranges).
  private _lastEmittedLogical: { from: number; to: number } | null = null;
  // Provenance staged for the next _animateToRange call (see viewport-origin).
  // Cleared synchronously around the setter — it must never leak into a
  // later, unrelated mutation.
  private _nextRangeOrigin: import("../core/viewport-origin").ViewportOrigin | null = null;
  // Last crosshair index that was emitted via crosshairMove, kept so user
  // interaction only fires the event on real changes. Only user-driven
  // transitions go through _maybeEmitCrosshair(); programmatic setCrosshair()
  // updates state silently, so no pending-echo tracking is needed.
  private _lastCrosshairIndex: number | null | undefined = undefined;
  // True while a programmatic range animation (setVisibleRange, fitContent,
  // setVisibleRangeByDuration) is in flight. Gates visibleRangeChange emission
  // so viewport sync between mismatched timeframes doesn't oscillate forever
  // on the per-frame range tween.
  private _animatingRange = false;
  /**
   * Per-palette counters so that a preset's own palette (an array `color`
   * on a custom preset) rotates independently of other presets' palettes.
   * Keyed by the palette array identity so the same array always resolves
   * to the same counter.
   */
  private _paletteIndices = new WeakMap<readonly string[], number>();
  /** Palette length the `"@palette.N"` slots were last laid out for. */
  private _paletteLength = 0;
  /** The last theme warned about for an unreadable background. */
  private _warnedTheme: ThemeColors | undefined;

  // Event listeners
  // Handlers of different events share one map; on() and _emit() pair each
  // event with its own payload type (ChartEventMap), so the erased element
  // type is never observed.
  private _listeners = new Map<ChartEvent, Set<(data: never) => void>>();

  private _emit<E extends ChartEvent>(event: E, data: ChartEventMap[E]): void {
    const handlers = this._listeners.get(event) as Set<ChartEventHandler<E>> | undefined;
    if (handlers) {
      for (const h of handlers) h(data);
    }
  }

  /**
   * Wire a freshly created LegendOverlay to the chart's mutation/event surface.
   * Toggle is handled internally (chart owns visibility); edit/remove are
   * forwarded to host listeners as `seriesEditRequest` / `seriesRemoveRequest`
   * so the host can run its own indicator pipeline. The chart never removes a
   * series in response to the legend ✕ — that would orphan host-side state.
   */
  private _wireLegend(legend: LegendOverlay): void {
    this._legendKey = -1;
    if (this._infoOverlay) legend.avoid(this._infoOverlay.mainElement);
    legend.setOnToggle((seriesId, visible) => {
      const series = this._data.getAllSeries().find((s) => s.id === seriesId);
      if (series) {
        series.visible = visible;
        this._legendKey = -1;
        this._needsRender = true;
        // A hidden cloud keeps no room ahead of the last bar
        this._syncRightOffset();
      }
    });
    // Edit / remove affordances are wired lazily from `on()` so the legend
    // only renders ⚙ / ✕ when the host has actually subscribed.
    this._syncLegendActions(legend);
  }

  private _syncLegendActions(legend: LegendOverlay = this._legendOverlay as LegendOverlay): void {
    if (!legend) return;
    legend.setOnEdit(
      this._hasListener("seriesEditRequest")
        ? (seriesId, anchorEl) =>
            this._emit("seriesEditRequest", { seriesId, anchorEl } satisfies SeriesActionData)
        : null,
    );
    legend.setOnRemove(
      this._hasListener("seriesRemoveRequest")
        ? (seriesId, anchorEl) =>
            this._emit("seriesRemoveRequest", { seriesId, anchorEl } satisfies SeriesActionData)
        : null,
    );
  }

  private _hasListener(event: ChartEvent): boolean {
    const set = this._listeners.get(event);
    return !!set && set.size > 0;
  }

  getLegendRow(seriesId: string): HTMLElement | null {
    return this._legendOverlay?.getRowAnchor(seriesId) ?? null;
  }

  /**
   * Fire `crosshairMove` when the user's interaction has moved the snapped
   * index relative to the last emit. Called synchronously from the viewport's
   * onUpdate hook (mouse/wheel/keyboard) so syncCharts can propagate to peers
   * inside the same tick. Programmatic `setCrosshair()` bypasses this path
   * entirely and never emits — no echo to worry about.
   */
  private _maybeEmitCrosshair(): void {
    const idx = this._viewport.state.crosshairIndex;
    const candle = idx === null ? undefined : this._data.candles[idx];
    // Every index over the empty margin (past the last bar or before the
    // first) is one state, -1, so moving across it emits once.
    const key = idx === null || candle ? idx : -1;
    if (key === this._lastCrosshairIndex) return;
    this._lastCrosshairIndex = key;
    if (!candle) {
      this._emit("crosshairMove", {
        time: null,
        index: null,
        ohlcv: null,
        // Never null here, so this stays distinct from leaving the data area
        // even with the pointer over no pane (the time axis, or touch).
        paneId: idx === null ? null : (this._viewport.state.activePaneId ?? "main"),
      });
      return;
    }
    this._emit("crosshairMove", {
      time: candle.time,
      index: idx,
      ohlcv: {
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        volume: candle.volume,
      },
      paneId: this._viewport.state.activePaneId,
    });
  }

  /**
   * Emit a warning via console and the `error` event. The optional `code`
   * tags the payload with a stable {@link ChartErrorCode} so observers can
   * react without parsing the message string.
   */
  private _warn(message: string, detail?: unknown, code?: ChartErrorCode): void {
    const payload: ChartErrorPayload = code ? { message, code, detail } : { message, detail };
    if (typeof console !== "undefined") {
      console.warn(`[@trendcraft/chart] ${message}`, detail ?? "");
    }
    this._emit("error", payload);
  }

  /**
   * Map `ChartOptions` onto the viewport's interaction settings, warning
   * about what the viewport will ignore. Shared by the constructor and
   * `applyOptions`, so both paths report a bad value the same way.
   */
  private _interactionOptions(
    method: string,
    opts: Partial<ChartOptions>,
  ): InteractionOptionsUpdate {
    // The viewport ignores a non-finite sensitivity; it must not pass silently.
    if (opts.scrollSensitivity !== undefined && !Number.isFinite(opts.scrollSensitivity)) {
      this._warn(
        `${method}: scrollSensitivity must be a finite number; ignored`,
        { scrollSensitivity: opts.scrollSensitivity },
        "INVALID_OPTION",
      );
    }
    return interactionOptionsOf(opts);
  }

  // Auto-generated pane counter
  private _autoSubchartId = 0;

  constructor(container: HTMLElement, options?: ChartOptions) {
    if (typeof document === "undefined") {
      throw new Error(
        "@trendcraft/chart: CanvasChart requires a browser environment (document is not defined). " +
          "Use @trendcraft/chart/headless for server-side usage.",
      );
    }

    this._container = container;
    if (options?.maxCandles) this._data.setMaxCandles(options.maxCandles);
    this._fontSize = options?.fontSize ?? DEFAULT_OPTIONS.fontSize;
    this._fontFamily = options?.fontFamily ?? DEFAULT_OPTIONS.fontFamily;
    this._priceFormatter = options?.priceFormatter ?? autoFormatPrice;
    this._customPriceFormatter = options?.priceFormatter;
    this._timeFormatter = options?.timeFormatter;
    if (options?.timeZone !== undefined) this._setTimeZoneOption(options.timeZone);
    this._animationDuration = options?.animationDuration ?? 300;
    // lockOnLongPress is not kept here: the viewport owns it (see interactionOptionsOf).
    this._crosshairOpts = {
      mode: options?.crosshair?.mode ?? "normal",
      snapThreshold: options?.crosshair?.snapThreshold ?? 12,
    };
    this._sessionGapsOpts = this._resolveSessionGaps(options?.timeScale?.sessionGaps);
    if (options?.timeScale?.rightOffset !== undefined) {
      this._setRightOffsetOption(options.timeScale.rightOffset);
    }
    this._locale = mergeLocale(options?.locale);
    setMonthNames(this._locale.months);
    this._pixelRatioPinned = options?.pixelRatio !== undefined;
    this._pixelRatio = this._pixelRatioPinned
      ? (options?.pixelRatio as number)
      : safeDevicePixelRatio();

    // Resolve theme
    if (typeof options?.theme === "object") {
      this._theme = options.theme;
    } else {
      this._theme = options?.theme === "light" ? LIGHT_THEME : DARK_THEME;
    }
    this._themeChanged();
    registerChartTheme(this, () => this._theme);

    // Create canvas
    this._canvas = document.createElement("canvas");
    this._canvas.style.display = "block";
    this._canvas.style.width = "100%";
    this._canvas.style.height = "100%";
    this._canvas.style.cursor = "crosshair";
    this._canvas.style.touchAction = "none"; // the viewport changes it for `pageScroll`
    this._canvas.style.userSelect = "none";

    // Accessibility
    this._aria = new ChartAria(container, this._locale);
    this._aria.initCanvas(this._canvas);
    this._updateAriaLabel();

    container.style.position = "relative";

    container.appendChild(this._canvas);

    const ctx = this._canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context not available");
    this._ctx = ctx;

    // Initial sizing
    const width = options?.width ?? container.clientWidth;
    const height = options?.height ?? DEFAULT_OPTIONS.height;
    this._sizeState = {
      width,
      height,
      priceAxisWidth: options?.priceAxisWidth ?? DEFAULT_OPTIONS.priceAxisWidth,
      timeAxisHeight: options?.timeAxisHeight ?? DEFAULT_OPTIONS.timeAxisHeight,
    };
    this._setSize(
      this._sizeState.width,
      this._sizeState.height,
      this._sizeState.priceAxisWidth,
      this._sizeState.timeAxisHeight,
    );

    // Data change listener
    this._data.setOnChange(() => {
      this._needsRender = true;
      this._syncRightOffset();
    });

    // Forward data layer warnings
    this._data.setOnWarn((msg) => this._warn(msg));

    // Mirror of `seriesAdded`: every removal path (SeriesHandle.remove(),
    // connectIndicators teardown, legend-driven host removal) funnels
    // through the data layer, so this single hook covers them all.
    this._data.setOnSeriesRemoved((id) => {
      this._emit("seriesRemoved", { id } satisfies SeriesRemovedData);
      this._updateAriaLabel();
    });

    // Auto-remove empty panes when last series is removed
    this._data.setOnPaneEmpty((paneId) => {
      // A backtest still draws its equity curve here: keep the pane, and let
      // removeBacktest drop it later as the backtest's own.
      if (paneId === "equity" && this._data.backtestResult) {
        this._equityPaneAdded = true;
        return;
      }
      // The volume pane is the volume option's, not its series'.
      if (paneId === "volume") return;
      if (this._layout.removePane(paneId)) {
        this._priceScales.delete(paneId);
        this._needsRender = true;
      }
    });

    // Viewport interaction — two channels:
    // - onViewportMutation fires only for USER viewport gestures (pan /
    //   zoom / scrollbar / viewport keys / inertia frames) and cancels any
    //   running range transition. Clear the `_animatingRange` flag too:
    //   ViewTransition.cancel() nulls the onDone callback, so without this
    //   reset the flag would stay true forever and silently swallow every
    //   subsequent visibleRangeChange emit.
    // - onUpdate fires for anything needing a repaint (crosshair hover,
    //   pane resize, drawing preview…). It must NOT cancel the transition:
    //   a mere hover during a programmatic range animation would otherwise
    //   kill the animation and its exactly-once completion emit — leaving
    //   sync peers with a stuck pending expectation, and re-emitting the
    //   abandoned mid-flight range as token-less fresh input.
    this._viewport.setOnViewportMutation(() => {
      this._transition.cancel();
      this._animatingRange = false;
    });
    this._viewport.setOnUpdate(() => {
      this._needsRender = true;
      // Emit crosshairMove synchronously from the interaction event rather
      // than from the render that comes on the next rAF. Letting sync fan
      // out immediately means the peer chart's setCrosshair() runs in the
      // same synchronous tick, so both charts' next rAF paints share the
      // same frame — no visible 1-frame lag on the mirrored crosshair.
      this._maybeEmitCrosshair();
    });
    const interaction = this._interactionOptions("createChart", options ?? {});
    this._detachViewport = this._viewport.attach(
      this._canvas,
      this._timeScale,
      () => this._layout.paneRects as PaneRect[],
      () =>
        this._layout.scrollbarHeight > 0
          ? {
              x: 0,
              y: this._layout.scrollbarY,
              width: this._layout.dataAreaWidth,
              height: this._layout.scrollbarHeight,
            }
          : null,
      (y) => this._layout.gapAtY(y),
      (gapIdx, delta) => {
        const prevHeight = this._layout.paneRects[gapIdx]?.height;
        this._layout.resizePanes(gapIdx, delta);
        // paneResize fires per pointer-move during a divider drag (the drag
        // handler streams deltas as the pointer moves — there is no separate
        // "drag end" callback at this level). Payload identifies the pane
        // above the dragged divider and its new height in CSS px; skipped
        // when the drag was clamped away (height unchanged).
        const rect = this._layout.paneRects[gapIdx];
        if (rect && rect.height !== prevHeight) {
          this._emit("paneResize", { paneId: rect.id, height: rect.height });
        }
        this._needsRender = true;
      },
      interaction.scrollSensitivity,
      {
        ...interaction,
        onAction: (action) => this._handleHotkeyAction(action),
        isDrawingActive: () => this._drawingTool?.isActive() ?? false,
      },
    );

    // Auto-resize
    if (typeof ResizeObserver !== "undefined" && !options?.width) {
      this._resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            this._setSize(width, height);
            this._needsRender = true;
          }
        }
      });
      this._resizeObserver.observe(container);
    }

    // Info overlay (DOM-based OHLCV + indicator values)
    this._formatInfoOverlay = options?.formatInfoOverlay;
    this._showInfoOverlay = options?.infoOverlay !== false;
    this._infoOverlay = new InfoOverlay(
      container,
      this._theme,
      this._priceFormatter,
      this._formatInfoOverlay,
      this._locale,
      this._fontFamily,
    );
    this._infoOverlay.setRendererRegistry(this._rendererRegistry);

    // Legend overlay
    if (options?.legend !== false) {
      this._legendOverlay = new LegendOverlay(
        container,
        this._theme,
        this._locale,
        this._fontFamily,
      );
      this._wireLegend(this._legendOverlay);
    }

    // Watermark
    this._watermark = options?.watermark;
    this._showSeriesBadges = options?.showSeriesBadges === true;
    this._seriesBadgeMode = options?.seriesBadgeMode ?? "absolute";
    this._chartType = options?.chartType ?? "candlestick";

    // Volume pane visibility
    this._defaultVolume = options?.volume === undefined;
    if (options?.volume === false) {
      this._layout.setLayout(DEFAULT_LAYOUT_NO_VOLUME);
    }

    // Interactive drawing: unified mouse + touch tap handler. The drawing
    // tool itself is created when the drawing feature is registered.
    this._detachDrawTap = onTap(this._canvas, (pos) => {
      // Drawing mode owns every tap while engaged — even taps it can't place
      // (volume pane, outside data range) must NOT fall through to the
      // generic `click` event, or hosts watching for Replay anchors / marker
      // placement will fire spuriously while the user is drawing.
      if (this._drawingTool?.isActive()) {
        this._drawingTool.handleTap(pos);
        // If the tap *completed* the drawing (one-click tools complete on
        // their only tap; two-click tools complete on the second tap) the
        // tool transitions back to inactive. Stamp the position so the
        // browser-paired `dblclick` arriving at the same spot can be
        // suppressed without affecting double-clicks elsewhere.
        // No tool is left when a listener destroyed the chart.
        if (this._drawingTool?.isActive() === false) {
          this._lastDrawingCompleteAt = nowMs();
          this._lastDrawingCompletePos = { x: pos.x, y: pos.y };
          this._canvas.style.cursor = "crosshair";
        }
        return;
      }
      const idx = this._timeScale.xToIndex(pos.x);
      const candles = this._data.candles;
      const inRange = idx >= 0 && idx < candles.length;
      this._emit("click", {
        x: pos.x,
        y: pos.y,
        index: inRange ? idx : null,
        time: inRange ? candles[idx].time : null,
        shiftKey: pos.shiftKey,
        altKey: pos.altKey,
        metaKey: pos.metaKey,
        ctrlKey: pos.ctrlKey,
      });
    });
    this._detachDoubleTap = onDoubleTap(this._canvas, (pos) => {
      // Drawing tool swallows double-taps for symmetry with `onTap` — a
      // double-tap that lands inside an active drawing session shouldn't
      // also drive Replay anchors or other host-side handlers.
      if (this._drawingTool?.isActive()) return;
      // Two-click drawings (trendline, ray, rectangle, channel, fib...) and
      // one-click drawings dispatched via a fast double-click both clear
      // `_activeTool` on the completion click before the browser fires the
      // matching `dblclick`. Suppress only when the dblclick is the same
      // gesture — i.e. close in time AND position to the drawing's
      // completing tap. A pure time guard would drop unrelated double-
      // clicks elsewhere on the chart.
      if (this._lastDrawingCompletePos) {
        const dt = nowMs() - this._lastDrawingCompleteAt;
        if (dt < DRAWING_DOUBLECLICK_GUARD_MS) {
          const dx = pos.x - this._lastDrawingCompletePos.x;
          const dy = pos.y - this._lastDrawingCompletePos.y;
          if (dx * dx + dy * dy <= DRAWING_DOUBLECLICK_RADIUS_SQ) return;
        }
      }
      const idx = this._timeScale.xToIndex(pos.x);
      const candles = this._data.candles;
      const inRange = idx >= 0 && idx < candles.length;
      this._emit("doubleClick", {
        x: pos.x,
        y: pos.y,
        index: inRange ? idx : null,
        time: inRange ? candles[idx].time : null,
        shiftKey: pos.shiftKey,
        altKey: pos.altKey,
        metaKey: pos.metaKey,
        ctrlKey: pos.ctrlKey,
      });
    });

    // Start render loop
    this._renderLoop();
  }

  // ---- Public API: Data ----

  /** Bring back the default volume pane that close-only data took out. */
  private _restoreVolumePane(): void {
    if (this._heldVolumePane) this._layout.addPane(this._heldVolumePane, 1);
    this._heldVolumePane = undefined;
  }

  /**
   * Close-only data have no volume, so the default volume pane goes and
   * returns with it, unless a series is drawn there.
   */
  private _setCloseOnly(closeOnly: boolean): void {
    if (closeOnly === this._data.closeOnly) return;
    this._data.closeOnly = closeOnly;
    if (!closeOnly) {
      this._restoreVolumePane();
    } else if (this._defaultVolume && !this._data.hasSeriesInPane("volume")) {
      this._heldVolumePane = this._layout.getPane("volume");
      this._layout.removePane("volume");
      this._priceScales.delete("volume");
    }
    this._updateAriaLabel();
  }

  setCandles(input: CandleData[] | DataPoint<number>[]): void {
    if (!Array.isArray(input)) {
      this._warn("setCandles: expected an array", typeof input, "INVALID_INPUT");
      return;
    }
    this._setCloseOnly(detectCloseOnly(input) ?? this._data.closeOnly);
    const closeOnly = this._data.closeOnly;
    const candles = closeOnly ? input.map(pointToBar) : (input as CandleData[]);
    // Filter invalid candles (NaN, missing fields)
    const valid = candles.filter(
      (c) =>
        c &&
        typeof c.time === "number" &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        Number.isFinite(c.volume),
    );
    const removed = candles.length - valid.length;
    this._data.setCandles(valid);
    this._timeScale.setTotalCount(this._data.candleCount);
    this._applySessionGaps();
    this._timeScale.scrollToEnd();
    // A full data replacement invalidates any follow baseline captured by
    // earlier updates in the same batch — scrollToEnd above is the fresh
    // authoritative position; later appends re-capture a valid baseline.
    this._batchFollowFromEndDistance = null;
    this._needsRender = true;
    if (removed > 0) {
      this._emit("dataFiltered", { total: candles.length, valid: valid.length, removed });
      console.warn(
        `[@trendcraft/chart] ${removed} invalid candle(s) filtered from ${candles.length} total. ${closeOnly ? "Close-only points must have finite numeric time and value" : "Candles must have finite numeric time, open, high, low, close, and volume"} fields.`,
      );
    }
    this._updateAriaLabel();
  }

  updateCandle(input: CandleData | DataPoint<number>): void {
    // The first bar of an empty chart decides the kind of data
    const closeOnly =
      (this._data.candleCount === 0 ? detectCloseOnly([input]) : undefined) ?? this._data.closeOnly;
    const candle = closeOnly ? pointToBar(input) : (input as CandleData);
    if (
      !candle ||
      typeof candle.time !== "number" ||
      // The same price rule setCandles applies: a bar with a non-finite
      // high or low is rejected rather than stored.
      !isFiniteOHLC(candle)
    ) {
      this._warn("updateCandle: invalid candle data ignored", input, "BAD_CANDLE");
      return;
    }
    this._setCloseOnly(closeOnly);
    // Auto-follow: if the window reached (or nearly reached) the last bar
    // before the update, keep following by re-establishing the viewer's
    // distance from the live edge after the append. A scrollToEnd snap here
    // would override any custom viewport (a wider margin set via the public
    // API, or a viewer panned partway back) on every tick; preserving the
    // end distance moves a pinned viewer exactly as the snap did.
    const wasAtEnd = this._barsOffLiveEdge() <= 1;
    const prevCount = this._data.candleCount;
    const prevEndDistance = this._timeScale.endDistanceVirtual;

    this._data.updateCandle(candle);
    const newCount = this._data.candleCount;
    this._timeScale.setTotalCount(newCount);

    // If a new bar was appended (count grew) and we had a virtual/time layout,
    // `setTotalCount` cleared it to avoid stale arrays. Re-apply so streaming
    // charts keep their session-gap layout and two-row time axis.
    if (newCount !== prevCount && this._sessionGapsOpts.mode !== "off") {
      this._applySessionGaps();
    }

    if (wasAtEnd) {
      if (this._batching) {
        this._batchFollowFromEndDistance ??= prevEndDistance;
      } else {
        this._timeScale.followLiveEdge(prevEndDistance);
      }
    }
    this._needsRender = true;
  }

  /**
   * How many bars the window end sits short of the last bar (0 = the last
   * bar is inside the window; endIndex is exclusive and clamped to the
   * candle count, so this never goes negative at the live edge).
   */
  private _barsOffLiveEdge(): number {
    return this._data.candleCount - this._timeScale.endIndex;
  }

  batchUpdates(fn: () => void): void {
    this._batching = true;
    this._batchFollowFromEndDistance = null;
    try {
      fn();
    } finally {
      this._batching = false;
      if (this._batchFollowFromEndDistance !== null) {
        this._timeScale.followLiveEdge(this._batchFollowFromEndDistance);
        this._batchFollowFromEndDistance = null;
      }
      this._needsRender = true;
    }
  }

  // ---- Public API: Indicators ----

  addIndicator<T>(series: DataPoint<T>[], config?: SeriesConfig): SeriesHandle {
    if (!Array.isArray(series)) {
      this._warn("addIndicator: expected an array", typeof series, "INVALID_INPUT");
      return {
        id: "",
        config: {},
        update: () => {},
        setData: () => {},
        setVisible: () => {},
        remove: () => {},
      };
    }
    if (series.length === 0) {
      this._warn(
        "addIndicator: empty series array — indicator will not be visible",
        undefined,
        "EMPTY_INPUT",
      );
    }

    // Introspect the series
    const result = introspect(series, config);
    // Line names the series carries in `__meta.lineLabels`, when neither the
    // caller nor a preset names its lines.
    result.config.channelLabels ??= metaChannelLabels(series, result.rule);

    // Auto-assign color if not explicitly set. Prefer the first palette entry
    // not already in use by another live series — this keeps the
    // remove→re-add (e.g. param-change) cycle stable so the same indicator
    // usually comes back with the same color. Fall back to the per-palette
    // counter when every palette entry is taken.
    // A histogram with no colour is drawn in the theme's up / down volume
    // colours, so it takes no palette colour either.
    if (
      !result.config.color &&
      !result.config.channelColors &&
      result.config.type !== "histogram"
    ) {
      const presetPalette = result.config.colorPalette;
      if (presetPalette && presetPalette.length > 0) {
        const usedColors = new Set<string>();
        for (const s of this._data.getAllSeries()) {
          if (s.config.color) usedColors.add(s.config.color);
        }
        const freeColor = presetPalette.find((c) => !usedColors.has(c));
        if (freeColor) {
          result.config.color = freeColor;
        } else {
          const idx = this._paletteIndices.get(presetPalette) ?? 0;
          result.config.color = presetPalette[idx % presetPalette.length];
          this._paletteIndices.set(presetPalette, idx + 1);
        }
      } else {
        // A "@palette.N" token, so the colour follows the theme. Take the
        // lowest slot no live series has; reusing a freed slot keeps the
        // remove→re-add (param change) cycle on the same colour.
        result.config.color = paletteToken(this._freePaletteSlot());
      }
    }

    // Resolve pane. A chart without a volume pane gives a volume-pane series
    // a pane of its own: adding the volume pane would bring the bars back.
    let paneId = result.pane;
    if (paneId === "volume") this._restoreVolumePane();
    if (paneId === "volume" && !this._layout.hasPane("volume")) paneId = "sub";
    if (paneId === "sub") {
      // Auto-generate a new subchart pane
      paneId = `sub_${this._autoSubchartId++}`;
      const paneConfig: PaneConfig = {
        id: paneId,
        flex: 1,
        yRange: result.yRange,
        referenceLines: result.referenceLines,
      };
      this._layout.addPane(paneConfig);
    } else if (paneId !== "main" && !this._layout.hasPane(paneId)) {
      this._layout.addPane({
        id: paneId,
        flex: 1,
        yRange: result.yRange,
        referenceLines: result.referenceLines,
      });
    }

    const markers = result.config.markers;
    const markerColor = typeof markers === "object" ? markers.color : undefined;
    for (const c of [
      result.config.color,
      markerColor,
      ...Object.values(result.config.channelColors ?? {}),
    ]) {
      if (isThemeColorToken(c) && !isKnownThemeColorToken(c)) {
        this._warn(
          `addIndicator: unknown colour token "${c}"; drawn in the theme text colour`,
          undefined,
          "INVALID_OPTION",
        );
      }
    }

    // Align series data to candle indices for efficient rendering
    const aligned = this._data.alignToCandles(series);

    // The aligned copy drops the array's own properties, so the values
    // ahead of the last point (`future`) come from the original.
    const handle = this._data.addSeries(
      aligned,
      { ...result.config, pane: paneId },
      result.seriesType,
      futureOf(series),
    );
    this._needsRender = true;
    // The introspector always resolves a label; `?? ""` mirrors getAllSeries()
    // for the type, which keeps `label` optional on SeriesConfig.
    this._emit("seriesAdded", {
      id: handle.id,
      label: result.config.label ?? "",
    } satisfies SeriesAddedData);
    this._legendOverlay?.update(this._legendSeries());
    this._updateAriaLabel();
    return handle;
  }

  // ---- Public API: Signals & Trades ----

  /**
   * Apply a {@link ShapeCheck} result. Returns the validated array on success
   * (warning about any per-element issues), or `null` on top-level rejection.
   */
  private _applyCheck<T>(method: string, raw: unknown, check: ShapeCheck<T>): T[] | null {
    if (!check.ok) {
      this._warn(`${method}: ${check.reason}`, raw, "INVALID_INPUT");
      return null;
    }
    if (check.issues && check.issues.length > 0) {
      this._warn(
        `${method}: ${check.issues.length} ${check.issues.length === 1 ? "entry" : "entries"} rejected`,
        summarizeIssues(check.issues),
        "INVALID_SHAPE",
      );
    }
    return check.value;
  }

  addSignals(signals: SignalMarker[]): void {
    const markers = this._feature("markers", "addSignals");
    if (!markers) return;
    const value = this._applyCheck("addSignals", signals, markers.checkSignals(signals));
    if (value === null) return;
    this._data.setSignals(value);
    this._needsRender = true;
  }

  addTrades(trades: TradeMarker[]): void {
    const markers = this._feature("markers", "addTrades");
    if (!markers) return;
    const value = this._applyCheck("addTrades", trades, markers.checkTrades(trades));
    if (value === null) return;
    this._data.setTrades(value);
    this._needsRender = true;
  }

  removeSignals(): void {
    if (this._data.signals.length === 0) return;
    this._data.setSignals([]);
    this._needsRender = true;
  }

  removeTrades(): void {
    if (this._data.trades.length === 0) return;
    this._data.setTrades([]);
    this._needsRender = true;
  }

  // ---- Optional features ----

  /**
   * Attach a feature from `@trendcraft/chart/features`. Called by the
   * register functions, not by applications.
   *
   * @internal
   */
  [REGISTER_FEATURE]<K extends ChartFeatureName>(
    name: K,
    feature: NonNullable<ChartFeatures[K]>,
  ): void {
    if (this._destroyed) return;
    this._features[name] = feature;
    if (name === "drawing" && this._drawingTool === null) {
      this._drawingTool = (feature as DrawingFeature).createTool({
        getCandles: () => this._data.candles,
        getTimeScale: () => this._timeScale,
        getLayout: () => this._layout,
        getPriceScales: () => this._priceScales,
        getViewportState: () => this._viewport.state,
        addDrawing: (d) => this.addDrawing(d),
        emit: (event, data) => this._emit(event, data),
        requestRender: () => {
          this._needsRender = true;
        },
        locale: this._locale,
      });
    }
    this._needsRender = true;
  }

  /**
   * The registered feature, or null after warning once per chart that the
   * method needs it.
   */
  private _feature<K extends ChartFeatureName>(name: K, method: string): ChartFeatures[K] | null {
    const feature = this._features[name];
    if (feature) return feature;
    if (!this._missingFeatureWarned.has(name)) {
      this._missingFeatureWarned.add(name);
      this._warn(
        `${method}: the "${name}" feature is not registered; call ${FEATURE_REGISTRARS[name]}(chart) from "@trendcraft/chart/features" first`,
        undefined,
        "FEATURE_NOT_REGISTERED",
      );
    }
    return null;
  }

  // ---- Public API: Drawings ----

  addDrawing(drawing: Drawing): void {
    if (!this._feature("drawing", "addDrawing")) return;
    this._data.addDrawing(drawing);
    this._needsRender = true;
  }

  removeDrawing(id: string): void {
    this._data.removeDrawing(id);
    this._needsRender = true;
  }

  getDrawings(): Drawing[] {
    return this._data.getDrawings();
  }

  setDrawingTool(tool: DrawingType | null): void {
    if (tool !== null && !this._feature("drawing", "setDrawingTool")) return;
    this._drawingTool?.setTool(tool);
    this._canvas.style.cursor = this._drawingTool?.isActive() ? "cell" : "crosshair";
    this._needsRender = true;
  }

  /**
   * Route a hotkey dispatch from the viewport. `"cancel"` clears the active
   * drawing tool; `"toggleOverlays"` hides/restores every series' visibility
   * (used by Ctrl+Alt+H for a "blank chart" view); otherwise the
   * action names a drawing tool to activate.
   */
  private _handleHotkeyAction(action: import("../core/types").HotkeyAction): boolean {
    if (action === "cancel") {
      this.setDrawingTool(null);
      return true;
    }
    if (action === "toggleOverlays") {
      this._toggleAllOverlays();
      return true;
    }
    // A drawing hotkey without the drawing feature does nothing, silently:
    // the keystroke is the end user's, not a mistake by the host app.
    if (!this._features.drawing) return false;
    this.setDrawingTool(action);
    return true;
  }

  private _toggleAllOverlays(): void {
    const series = this._data.getAllSeries();
    if (!this._overlaysHidden) {
      // Snapshot current visibility so a second toggle restores the exact state.
      this._overlaySavedVisibility = new Map(series.map((s) => [s.id, s.visible]));
      for (const s of series) s.visible = false;
      this._overlaysHidden = true;
    } else {
      const saved = this._overlaySavedVisibility;
      for (const s of series) s.visible = saved?.get(s.id) ?? true;
      this._overlaySavedVisibility = null;
      this._overlaysHidden = false;
    }
    this._legendOverlay?.update(this._legendSeries());
    this._needsRender = true;
    this._syncRightOffset();
  }

  // ---- Public API: Multi-timeframe ----

  addTimeframe(overlay: TimeframeOverlay): void {
    this._data.addTimeframe(overlay);
    this._needsRender = true;
  }

  removeTimeframe(id: string): void {
    this._data.removeTimeframe(id);
    this._needsRender = true;
  }

  // ---- Public API: Backtest Visualization ----

  addBacktest(result: import("../core/types").BacktestResultData): void {
    const backtest = this._feature("backtest", "addBacktest");
    if (!backtest) return;
    const check = backtest.check(result);
    if (!check.ok) {
      this._warn(`addBacktest: ${check.reason}`, result, "INVALID_INPUT");
      return;
    }
    this._data.setBacktestResult(result);
    // Add equity curve subchart pane
    if (!this._layout.hasPane("equity")) {
      this._layout.addPane({ id: "equity", flex: 0.8 });
      this._equityPaneAdded = true;
    }
    this._needsRender = true;
  }

  removeBacktest(): void {
    if (!this._data.backtestResult) return;
    this._data.setBacktestResult(null);
    // Drop the equity pane only if addBacktest added it and no series moved in
    if (this._equityPaneAdded && !this._data.hasSeriesInPane("equity")) {
      if (this._layout.removePane("equity")) this._priceScales.delete("equity");
    }
    this._equityPaneAdded = false;
    this._needsRender = true;
  }

  addPatterns(patterns: import("../core/types").ChartPatternSignal[]): void {
    if (!this._feature("backtest", "addPatterns")) return;
    this._data.setPatterns(patterns);
    this._needsRender = true;
  }

  addScores(scores: import("../core/types").DataPoint<number | null>[]): void {
    if (!this._feature("scores", "addScores")) return;
    this._data.setScores(scores);
    this._needsRender = true;
  }

  removePatterns(): void {
    if (this._data.patterns.length === 0) return;
    this._data.setPatterns([]);
    this._needsRender = true;
  }

  removeScores(): void {
    if (this._data.scores.length === 0) return;
    this._data.setScores([]);
    this._needsRender = true;
  }

  // ---- Public API: Layout ----

  setLayout(layout: LayoutConfig): void {
    if (layout.panes.some((p) => p.yScale === "percent" || p.leftScale?.mode === "percent")) {
      this._warn('setLayout: scale mode "percent" is not implemented and renders as "linear"');
    }
    this._layout.setLayout(layout);
    this._defaultVolume = false;
    this._heldVolumePane = undefined;
    // The app's layout now owns the pane list: an "equity" pane it lists is
    // its own, and one it leaves out is already gone.
    this._equityPaneAdded = false;
    this._needsRender = true;
  }

  // ---- Public API: Viewport ----

  setVisibleRange(start: TimeValue, end: TimeValue): void {
    const startIdx = this._data.indexAtTime(start);
    const endIdx = this._data.indexAtTime(end);
    this._animateToRange(() => this._timeScale.setVisibleRange(startIdx, endIdx));
  }

  setVisibleLogicalRange(from: number, to: number): void {
    if (
      typeof from !== "number" ||
      typeof to !== "number" ||
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      to <= from
    ) {
      this._warn(
        "setVisibleLogicalRange: expected finite numbers with to > from, ignoring",
        { from, to },
        "INVALID_INPUT",
      );
      return;
    }
    this._animateToRange(() => this._timeScale.setVisibleLogicalRange(from, to));
  }

  getVisibleLogicalRange(): import("../core/types").LogicalRange | null {
    if (this._data.candleCount === 0) return null;
    return this._timeScale.getVisibleLogicalRange();
  }

  setVisibleRangeByDuration(duration: import("../core/types").RangeDuration): void {
    const candles = this._data.candles;
    if (candles.length === 0) return;

    const lastTime = candles[candles.length - 1].time;
    const startTime = resolveRangeDuration(duration, lastTime, this._timeScale.timeZone);
    if (startTime === null) {
      this.fitContent();
      return;
    }
    // End at the live edge including the configured right offset — routing
    // through the time-based setVisibleRange would saturate at the last bar
    // and silently drop the margin.
    const startIdx = this._data.indexAtTime(startTime);
    this._animateToRange(() => this._timeScale.setVisibleRangeToEnd(startIdx));
  }

  fitContent(): void {
    this._animateToRange(() => this._timeScale.fitContent());
  }

  /** Validate and apply the `timeZone` option ("" = the UTC default). */
  private _setTimeZoneOption(timeZone: string): void {
    if (timeZone !== "" && (typeof timeZone !== "string" || !isValidTimeZone(timeZone))) {
      this._warn("timeZone: expected an IANA time zone name, ignoring", timeZone, "INVALID_OPTION");
      return;
    }
    this._timeScale.timeZone = timeZone || undefined;
  }

  /** Resolve `timeScale.sessionGaps`, dropping an unknown `timeZone` with a warning. */
  private _resolveSessionGaps(
    input: boolean | SessionGapsOptions | undefined,
  ): ResolvedSessionGapsOptions {
    const tz = typeof input === "object" ? input.timeZone : undefined;
    if (tz !== undefined && tz !== "" && (typeof tz !== "string" || !isValidTimeZone(tz))) {
      this._warn(
        "sessionGaps.timeZone: expected an IANA time zone name, ignoring",
        tz,
        "INVALID_OPTION",
      );
      return resolveSessionGapsOptions({ ...(input as SessionGapsOptions), timeZone: undefined });
    }
    return resolveSessionGapsOptions(input);
  }

  /** Validate and apply the `timeScale.rightOffset` option.
   *  Returns false when the value was rejected (warn + keep previous). */
  private _setRightOffsetOption(offset: number): boolean {
    if (typeof offset !== "number" || !Number.isFinite(offset) || offset < 0) {
      this._warn(
        "timeScale.rightOffset: expected a finite number >= 0, ignoring",
        offset,
        "INVALID_INPUT",
      );
      return false;
    }
    this._userRightOffset = offset;
    this._timeScale.setRightOffset(Math.max(offset, this._data.futureSlots()));
    return true;
  }

  /**
   * Keep room after the last bar for the values series plot ahead of it:
   * the time scale's right offset is the larger of the option and those
   * slots, so the room comes with such a series and goes with it. A chart
   * showing the live edge (or all its bars) moves to show the new room.
   */
  private _syncRightOffset(): void {
    const offset = Math.max(this._userRightOffset, this._data.futureSlots());
    const ts = this._timeScale;
    if (offset === ts.rightOffset) return;
    // Mid-mutation (candles changed, time scale not updated yet), only set
    // the offset: the caller positions the window right after.
    const settled = ts.totalCount === this._data.candleCount && ts.totalCount > 0;
    const free = settled && !ts.hasViewportGrant;
    // Fitted to its content (`fitContent` sizes the window to the bars plus
    // the offset): fit again, rather than push bars off the left. A short
    // series in a wide window is not fitted, and only scrolls.
    const wasFit =
      free &&
      ts.visibleCount >= ts.totalCount &&
      ts.visibleCount <= Math.ceil(ts.totalCount + ts.rightOffset) + 1;
    const atEnd = free && this._barsOffLiveEdge() <= 0;
    ts.setRightOffset(offset);
    if (wasFit) ts.fitContent();
    else if (atEnd) ts.scrollToEnd();
  }

  setCrosshair(time: TimeValue | null): void {
    this._viewport.setCrosshairByIndex(
      time === null ? null : this._data.indexAtTime(time),
      this._timeScale,
    );
    // Programmatic changes never emit crosshairMove (emission is driven by
    // user interaction in _maybeEmitCrosshair), so external drivers don't
    // echo back through any listener chain.
    this._needsRender = true;
  }

  /**
   * Run a programmatic viewport mutation with provenance: the token is
   * staged for the `_animateToRange` inside `apply()` and cleared
   * synchronously, so it cannot leak into a later, unrelated mutation.
   * Internal surface (non-exported Symbol) used by syncCharts.
   */
  [APPLY_WITH_ORIGIN](
    origin: import("../core/viewport-origin").ViewportOrigin,
    apply: () => void,
  ): void {
    this._nextRangeOrigin = origin;
    try {
      apply();
    } finally {
      this._nextRangeOrigin = null;
    }
  }

  /** Animate from current viewport state to the state produced by `applyTarget()` */
  private _animateToRange(applyTarget: () => void): void {
    this._transition.cancel();
    // Consume any staged provenance into this animation's completion
    // closure. A cancelled animation drops its onDone without firing, so
    // the token dies with it — it can never stamp a later mutation.
    const origin = this._nextRangeOrigin;
    this._nextRangeOrigin = null;

    // Raw (fractional) start indices: flooring here would truncate a
    // fractional logical-range target to the previous whole bar.
    const fromStart = this._timeScale.rawStartIndex;
    const fromSpacing = this._timeScale.barSpacing;

    // Apply target state to get the destination values
    applyTarget();
    const toStart = this._timeScale.rawStartIndex;
    const toSpacing = this._timeScale.barSpacing;

    // Restore original state before animating
    this._timeScale.setImmediate(fromStart, fromSpacing);

    this._animatingRange = true;
    this._transition.animate(
      fromStart,
      fromSpacing,
      toStart,
      toSpacing,
      this._timeScale.width,
      this._animationDuration,
      (startIndex, barSpacing) => {
        this._timeScale.setImmediate(startIndex, barSpacing);
        this._needsRender = true;
      },
      () => {
        this._animatingRange = false;
        this._needsRender = true;
        // Exactly-once completion emit with the final state (and the
        // provenance token, when this mutation was sync-forwarded).
        this._maybeEmitVisibleRange({ force: true, origin });
      },
    );
  }

  // ---- Public API: Events ----

  on<E extends ChartEvent>(event: E, handler: ChartEventHandler<E>): void {
    let set = this._listeners.get(event);
    if (!set) {
      set = new Set();
      this._listeners.set(event, set);
    }
    const wasEmpty = set.size === 0;
    set.add(handler);
    if (wasEmpty && (event === "seriesEditRequest" || event === "seriesRemoveRequest")) {
      this._syncLegendActions();
    }
  }

  off<E extends ChartEvent>(event: E, handler: ChartEventHandler<E>): void {
    const set = this._listeners.get(event);
    if (!set) return;
    const removed = set.delete(handler);
    if (
      removed &&
      set.size === 0 &&
      (event === "seriesEditRequest" || event === "seriesRemoveRequest")
    ) {
      this._syncLegendActions();
    }
  }

  // ---- Public API: Theme ----

  setTheme(theme: "dark" | "light" | ThemeColors): void {
    if (typeof theme === "object") {
      this._theme = theme;
    } else {
      this._theme = theme === "light" ? LIGHT_THEME : DARK_THEME;
    }
    this._themeChanged();
    this._infoOverlay?.setTheme(this._theme);
    this._legendOverlay?.setTheme(this._theme);
    this._needsRender = true;
  }

  /**
   * Bookkeeping after the theme is set: warn once when the built-in colours
   * cannot tell whether the theme is dark or light, and lay the
   * `"@palette.N"` slots out again when the palette length changed.
   */
  private _themeChanged(): void {
    invalidateResolvedColors();
    const theme = this._theme;
    if (theme !== this._warnedTheme && !readThemeMode(theme)) {
      this._warnedTheme = theme;
      this._warn(
        `theme background "${theme.background}" is not an opaque colour; using the dark built-in colours. Set theme.mode to choose.`,
        undefined,
        "INVALID_OPTION",
      );
    }
    const length = themePalette(theme).length;
    if (this._paletteLength !== 0 && length !== this._paletteLength) {
      this._relayoutPaletteSlots(length);
    }
    this._paletteLength = length;
  }

  /**
   * After a switch to a palette of another length, two `"@palette.N"`
   * series can land on one colour (`N % length`). Keep every series whose
   * colour is still its own, and move each one that now shares a colour
   * with an earlier series to the lowest free slot. With more such series
   * than colours, the rest keep their slots.
   */
  private _relayoutPaletteSlots(length: number): void {
    const taken = new Set<number>();
    const clashing: InternalSeries[] = [];
    for (const s of this._data.getAllSeries()) {
      const slot = paletteSlot(s.config.color);
      if (slot === undefined) continue;
      const at = slot % length;
      if (taken.has(at)) clashing.push(s);
      else taken.add(at);
    }
    for (const s of clashing) {
      let free = -1;
      for (let i = 0; i < length; i++) {
        if (!taken.has(i)) {
          free = i;
          break;
        }
      }
      if (free < 0) break;
      taken.add(free);
      s.config.color = paletteToken(free);
    }
  }

  /**
   * The slot for a new `"@palette.N"` series: the lowest one whose colour
   * (`N % length` of the current palette) no live series has. With every
   * colour taken, the lowest slot number no series holds.
   */
  private _freePaletteSlot(): number {
    const length = themePalette(this._theme).length;
    const usedColors = new Set<number>();
    const usedSlots = new Set<number>();
    for (const s of this._data.getAllSeries()) {
      const slot = paletteSlot(s.config.color);
      if (slot === undefined) continue;
      usedSlots.add(slot);
      usedColors.add(slot % length);
    }
    for (let n = 0; n < length; n++) if (!usedColors.has(n)) return n;
    let n = 0;
    while (usedSlots.has(n)) n++;
    return n;
  }

  /** The type on screen: close-only data have no bars to draw, so a bar type gives the line. */
  private _drawnType(): import("../core/types").ChartType {
    return this._data.closeOnly && this._chartType !== "mountain" ? "line" : this._chartType;
  }

  setChartType(type: import("../core/types").ChartType): void {
    this._chartType = type;
    this._needsRender = true;
    this._updateAriaLabel();
  }

  /**
   * The series the legend lists: all but those in the volume pane while
   * volume is hidden, which are hidden with it.
   */
  private _legendSeries(): InternalSeries[] {
    const volume = this._layout.hasPane("volume");
    return this._data.getAllSeries().filter((s) => volume || s.paneId !== "volume");
  }

  setShowVolume(show: boolean): void {
    this._defaultVolume = false;
    this._restoreVolumePane();
    if (show && !this._layout.hasPane("volume")) {
      this._layout.addPane({ id: "volume", flex: 0.7 });
    } else if (!show && this._layout.hasPane("volume")) {
      this._layout.removePane("volume");
      this._priceScales.delete("volume");
    }
    this._needsRender = true;
  }

  /**
   * Apply a partial options update at runtime.
   *
   * Every provided field is routed to its internal setter; re-supplying a
   * value that is already in effect is harmless. Fields not listed in `opts`
   * are left alone.
   *
   * Runtime-capable fields: theme, chartType, volume, fontSize, fontFamily,
   * watermark, showSeriesBadges, seriesBadgeMode, animationDuration,
   * maxCandles, legend, infoOverlay, priceFormatter, timeFormatter, timeZone,
   * width, height, priceAxisWidth, timeAxisHeight, crosshair, hotkeys, interaction,
   * scrollSensitivity, timeScale.sessionGaps, timeScale.rightOffset.
   *
   * Creation-only fields — pixelRatio, locale, formatInfoOverlay — cannot be
   * changed after construction. They are compared against the value in
   * effect: a different value emits a warning via the `error` event and is
   * ignored; the same value (for `formatInfoOverlay`, the same function
   * identity) is silent, so a wrapper may replay its whole options object.
   */
  applyOptions(opts: Partial<ChartOptions>): void {
    if (opts.theme !== undefined) this.setTheme(opts.theme);
    if (opts.chartType !== undefined) this.setChartType(opts.chartType);
    if (opts.volume !== undefined) this.setShowVolume(opts.volume);

    if (opts.fontSize !== undefined) {
      this._fontSize = opts.fontSize;
      this._needsRender = true;
    }
    if (opts.fontFamily !== undefined) {
      this._fontFamily = opts.fontFamily || DEFAULT_OPTIONS.fontFamily;
      this._infoOverlay?.setFontFamily(this._fontFamily);
      this._legendOverlay?.setFontFamily(this._fontFamily);
      this._needsRender = true;
    }
    if (opts.watermark !== undefined) {
      this._watermark = opts.watermark;
      this._needsRender = true;
    }
    if (opts.showSeriesBadges !== undefined) {
      this._showSeriesBadges = opts.showSeriesBadges === true;
      this._needsRender = true;
    }
    if (opts.seriesBadgeMode !== undefined) {
      this._seriesBadgeMode = opts.seriesBadgeMode;
      this._needsRender = true;
    }
    if (opts.animationDuration !== undefined) {
      this._animationDuration = opts.animationDuration;
    }
    if (opts.maxCandles !== undefined) {
      this._data.setMaxCandles(opts.maxCandles);
    }
    if (opts.priceFormatter !== undefined) {
      this._priceFormatter = opts.priceFormatter;
      this._customPriceFormatter = opts.priceFormatter;
      this._needsRender = true;
    }
    if (opts.timeFormatter !== undefined) {
      this._timeFormatter = opts.timeFormatter;
      this._needsRender = true;
    }
    if (opts.timeZone !== undefined) {
      this._setTimeZoneOption(opts.timeZone);
      // Day-boundary gaps follow the chart's zone unless they have their own.
      if (this._sessionGapsOpts.mode === "dayBoundary" && !this._sessionGapsOpts.timeZone) {
        this._applySessionGaps();
      }
      this._needsRender = true;
    }

    if (opts.crosshair !== undefined) {
      this._crosshairOpts = {
        mode: opts.crosshair.mode ?? this._crosshairOpts.mode,
        snapThreshold: opts.crosshair.snapThreshold ?? this._crosshairOpts.snapThreshold,
      };
      this._needsRender = true;
    }

    // Interaction settings live in the viewport; the handlers read them per
    // event, so these take effect from the next gesture on. Absent fields
    // are skipped by the setter.
    this._viewport.setInteractionOptions(this._interactionOptions("applyOptions", opts));

    if (opts.timeScale !== undefined) {
      if (opts.timeScale.sessionGaps !== undefined) {
        this._sessionGapsOpts = this._resolveSessionGaps(opts.timeScale.sessionGaps);
        this._applySessionGaps();
        this._needsRender = true;
      }
      if (opts.timeScale.rightOffset !== undefined) {
        // Re-scroll immediately when the last bar is visible so the new
        // margin shows right away, not only on the next new bar. A rejected
        // value must not move the viewport (it was "ignored"), and neither
        // must an option update while an explicit logical-range viewport is
        // active — the grant owns the position; the new offset applies once
        // the grant is released (scrollToEnd / fitContent / time range).
        const atEnd = this._barsOffLiveEdge() <= 0 && !this._timeScale.hasViewportGrant;
        if (this._setRightOffsetOption(opts.timeScale.rightOffset)) {
          if (atEnd) this._timeScale.scrollToEnd();
          this._needsRender = true;
        }
      }
    }

    // Legend overlay — create/destroy
    if (opts.legend !== undefined) {
      if (opts.legend === false && this._legendOverlay) {
        this._legendOverlay.destroy();
        this._legendOverlay = null;
        // An option refused above may have had a listener destroy the chart.
      } else if (opts.legend !== false && !this._legendOverlay && !this._destroyed) {
        this._legendOverlay = new LegendOverlay(
          this._container,
          this._theme,
          this._locale,
          this._fontFamily,
        );
        this._wireLegend(this._legendOverlay);
      }
      this._needsRender = true;
    }

    if (opts.infoOverlay !== undefined) {
      this._showInfoOverlay = opts.infoOverlay !== false;
      this._needsRender = true;
    }

    // Size — compose partial width/height/axis changes against stored state
    if (
      opts.width !== undefined ||
      opts.height !== undefined ||
      opts.priceAxisWidth !== undefined ||
      opts.timeAxisHeight !== undefined
    ) {
      this._setSize(
        opts.width ?? this._sizeState.width,
        opts.height ?? this._sizeState.height,
        opts.priceAxisWidth ?? this._sizeState.priceAxisWidth,
        opts.timeAxisHeight ?? this._sizeState.timeAxisHeight,
      );
      this._needsRender = true;
    }

    // Creation-only — these bind to sub-components at construction. Warn only
    // when the value differs from the one in effect, so replaying an unchanged
    // options object (a wrapper re-render, a settings panel) stays silent.
    const unsupported: (keyof ChartOptions)[] = [];
    if (
      opts.pixelRatio !== undefined &&
      !Object.is(opts.pixelRatio, this._pixelRatioPinned ? this._pixelRatio : undefined)
    ) {
      unsupported.push("pixelRatio");
    }
    if (opts.locale !== undefined && !this._localeMatches(opts.locale)) unsupported.push("locale");
    if (
      opts.formatInfoOverlay !== undefined &&
      opts.formatInfoOverlay !== this._formatInfoOverlay
    ) {
      unsupported.push("formatInfoOverlay");
    }
    if (unsupported.length > 0) {
      this._warn(
        `applyOptions: [${unsupported.join(", ")}] cannot be changed at runtime; re-create the chart to update them`,
      );
    }
  }

  /** True when every provided (non-undefined) locale field equals the one in effect. */
  private _localeMatches(partial: Partial<ChartLocale>): boolean {
    const live = this._locale as unknown as Record<string, unknown>;
    // `?? {}`: an untyped caller may pass null, which createChart also accepts.
    return Object.entries(partial ?? {}).every(
      ([k, v]) => v === undefined || optionsEqual(v, live[k]),
    );
  }

  // ---- Public API: Series Query ----

  getAllSeries(): import("../core/types").SeriesInfo[] {
    return this._data.getAllSeries().map((s) => ({
      id: s.id,
      paneId: s.paneId,
      type: s.type,
      label: s.config.label ?? "",
      visible: s.visible,
    }));
  }

  getVisibleRange(): import("../core/types").VisibleRangeChangeData | null {
    const candles = this._data.candles;
    if (candles.length === 0) return null;
    // The four legacy fields are documented as clamped to the data range —
    // for a beyond-data viewport an unclamped index would read a missing
    // candle and report epoch-0 times (sending time-based sync targets to
    // bar 0). The unclamped truth lives in logicalRange.
    const lastIdx = candles.length - 1;
    const startIdx = Math.max(0, Math.min(this._timeScale.startIndex, lastIdx));
    const endIdx = Math.max(startIdx, Math.min(this._timeScale.endIndex, lastIdx));
    return {
      startTime: candles[startIdx].time,
      endTime: candles[endIdx].time,
      startIndex: startIdx,
      endIndex: endIdx,
      logicalRange: this._timeScale.getVisibleLogicalRange(),
    };
  }

  // ---- Public API: Plugins ----

  registerRenderer<TConfig>(plugin: SeriesRendererPlugin<TConfig>): void {
    this._rendererRegistry.registerRenderer(plugin);
    this._needsRender = true;
  }

  unregisterRenderer<TConfig>(type: string, plugin?: SeriesRendererPlugin<TConfig>): void {
    this._rendererRegistry.unregisterRenderer(type, plugin);
    this._needsRender = true;
  }

  registerPrimitive<TState>(plugin: PrimitivePlugin<TState>): void {
    this._rendererRegistry.registerPrimitive(plugin);
    this._needsRender = true;
  }

  removePrimitive(name: string): void {
    this._rendererRegistry.removePrimitive(name);
    this._needsRender = true;
  }

  removeAllPrimitives(): void {
    this._rendererRegistry.removeAllPrimitives();
    this._needsRender = true;
  }

  // ---- Public API: Extensibility ----

  addRule(rule: IntrospectionRule): void {
    defaultRegistry.addRule(rule);
  }

  addPreset(name: string, preset: IndicatorPreset): void {
    INDICATOR_PRESETS.set(name, preset);
  }

  // ---- Public API: Export ----

  async toImage(type = "image/png", quality = 1, timeoutMs = 0): Promise<Blob> {
    // Force a synchronous render
    this._render();

    // Composite pane titles onto an offscreen canvas so the on-screen DOM
    // InfoOverlay (which is not captured by toBlob) does not leave exports
    // without sub-pane labels. The on-screen canvas is never mutated.
    const exportCanvas = this._composeExportCanvas();

    return new Promise((resolve, reject) => {
      let settled = false;
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              if (!settled) {
                settled = true;
                reject(new Error("toImage() timed out"));
              }
            }, timeoutMs)
          : undefined;

      exportCanvas.toBlob(
        (blob) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);

          if (!blob || blob.size === 0) {
            reject(new Error("Failed to export chart image: empty or null blob"));
          } else {
            resolve(blob);
          }
        },
        type,
        quality,
      );
    });
  }

  /**
   * Build an offscreen canvas containing the current frame plus Canvas-drawn
   * pane titles. Used by toImage() to embed labels that are normally rendered
   * via the DOM InfoOverlay and therefore excluded from toBlob captures.
   */
  private _composeExportCanvas(): HTMLCanvasElement {
    const src = this._canvas;
    const off = document.createElement("canvas");
    off.width = src.width;
    off.height = src.height;
    const ctx = off.getContext("2d");
    if (!ctx) return src;

    ctx.drawImage(src, 0, 0);
    ctx.setTransform(this._pixelRatio, 0, 0, this._pixelRatio, 0, 0);
    renderPaneTitles(
      ctx,
      this._layout.paneRects,
      this._data,
      this._theme,
      this._fontSize,
      this._locale,
      this._fontFamily,
    );
    return off;
  }

  // ---- Public API: Lifecycle ----

  resize(width: number, height: number): void {
    this._setSize(width, height);
    this._needsRender = true;
  }

  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    if (this._rafId !== null) cancelAnimationFrame(this._rafId);
    this._transition.cancel();
    this._detachViewport?.();
    this._resizeObserver?.disconnect();
    this._infoOverlay?.destroy();
    this._legendOverlay?.destroy();
    this._rendererRegistry.destroyAll();
    this._detachDrawTap?.();
    this._detachDoubleTap?.();
    this._drawingTool?.reset();
    this._drawingTool = null;
    this._canvas.remove();
    this._aria?.destroy();
    this._aria = null;

    // Release retained references to prevent memory leaks
    this._priceScales.clear();
    this._listeners.clear();
    this._drawHelper = null;
    this._rafId = null;
  }

  // ---- Internal: Sizing ----

  private _setSize(
    width: number,
    height: number,
    priceAxisWidth?: number,
    timeAxisHeight?: number,
  ): void {
    // Guard against zero/negative dimensions to prevent Infinity in layout math
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    // Re-read `window.devicePixelRatio` on every resize so dragging the
    // window between displays of different DPR (e.g. moving from a
    // 1× external monitor to a 2× Retina screen) re-renders at the
    // correct resolution instead of staying blurry at the original
    // construction-time DPR. Honor an explicit `options.pixelRatio`
    // override by leaving `_pixelRatio` untouched when pinned.
    if (!this._pixelRatioPinned) {
      this._pixelRatio = safeDevicePixelRatio();
    }
    const pr = this._pixelRatio;
    // A canvas has whole pixels: 902 CSS px at 1.25 is 1127.5. Shown at the
    // full 902 px, its 1127 would be stretched over 1128 on the screen and
    // blur, so it is shown at the size those pixels have. The 0.1 is for
    // rounding: browsers keep sizes in 1/64 px, and a container that takes
    // its size from the canvas must not lose a pixel on every resize.
    const pw = Math.max(1, Math.floor(w * pr + 0.1));
    const ph = Math.max(1, Math.floor(h * pr + 0.1));
    this._canvas.width = pw;
    this._canvas.height = ph;
    this._canvas.style.width = `${pw / pr}px`;
    this._canvas.style.height = `${ph / pr}px`;
    this._ctx.scale(pr, pr);

    this._layout.setDimensions(w, h, priceAxisWidth, timeAxisHeight);

    // Emit `resize` only when the applied CSS-px size actually changed —
    // DPR-only updates and repeated same-size calls (e.g. a ResizeObserver
    // tick after applyOptions already applied the size) stay silent. The
    // constructor's initial sizing pre-seeds `_sizeState`, so it never emits.
    const sizeChanged = w !== this._sizeState?.width || h !== this._sizeState?.height;

    // Keep last-applied size so applyOptions() can compose partial changes
    this._sizeState = {
      width: w,
      height: h,
      priceAxisWidth:
        priceAxisWidth ?? this._sizeState?.priceAxisWidth ?? DEFAULT_OPTIONS.priceAxisWidth,
      timeAxisHeight:
        timeAxisHeight ?? this._sizeState?.timeAxisHeight ?? DEFAULT_OPTIONS.timeAxisHeight,
    };
    // "All data visible" also matches a deliberately wide logical-range
    // viewport; auto-refitting would silently destroy the granted range
    // (fitContent releases the grant), so only refit when none is active.
    const wasFit =
      this._timeScale.visibleCount >= this._timeScale.totalCount &&
      !this._timeScale.hasViewportGrant;
    this._timeScale.setWidth(this._layout.dataAreaWidth);
    // Re-fit if all data was visible before resize
    if (wasFit && this._timeScale.totalCount > 0) {
      this._timeScale.fitContent();
    }

    if (sizeChanged) {
      this._emit("resize", { width: w, height: h });
    }
  }

  // ---- Internal: Render Loop ----

  private _renderLoop = (): void => {
    if (this._destroyed) return;
    if (this._needsRender) {
      this._needsRender = false;
      this._render();
    }
    if (this._destroyed) return;
    this._rafId = requestAnimationFrame(this._renderLoop);
  };

  private _render(): void {
    const result = renderFrame({
      ctx: this._ctx,
      pixelRatio: this._pixelRatio,
      canvasWidth: this._canvas.width,
      canvasHeight: this._canvas.height,
      theme: this._theme,
      fontSize: this._fontSize,
      fontFamily: this._fontFamily,
      chartType: this._drawnType(),
      watermark: this._watermark,
      showSeriesBadges: this._showSeriesBadges,
      seriesBadgeMode: this._seriesBadgeMode,
      priceFormatter: this._priceFormatter,
      axisPriceFormatter: this._customPriceFormatter,
      timeFormatter: this._timeFormatter,
      data: this._data,
      layout: this._layout,
      timeScale: this._timeScale,
      priceScales: this._priceScales,
      viewportState: this._viewport.state,
      rendererRegistry: this._rendererRegistry,
      drawHelper: this._drawHelper,
      emit: (event, data) => this._emit(event, data),
      drawingPreview: this._drawingTool?.buildPreview(),
      features: this._features,
      locale: this._locale,
      crosshair: this._crosshairOpts,
    });

    // An `error` listener may have destroyed the chart during the frame; the
    // overlays below would put their elements back into the page.
    if (this._destroyed) return;

    // Cache drawHelper for reuse
    this._drawHelper = result.drawHelper;

    // Update DOM overlays. With Heikin-Ashi the readout gives the values of
    // the bars on screen; crosshairMove events keep the real candle.
    const shown =
      this._drawnType() === "heikinAshi" ? heikinAshiBars(this._data.candles) : this._data.candles;
    this._infoOverlay?.update(
      // Without an index it shows the pane titles alone
      this._showInfoOverlay ? result.crosshairIndex : null,
      shown,
      result.paneRects,
      result.seriesByPane,
      result.hiddenByPane,
      this._data.closeOnly,
    );
    // The legend rows change only with the series (any change to them bumps
    // the data version) or the volume pane; the theme rebuilds them itself.
    const legendKey = this._data.version * 2 + (this._layout.hasPane("volume") ? 1 : 0);
    if (legendKey !== this._legendKey) {
      this._legendKey = legendKey;
      this._legendOverlay?.update(this._legendSeries());
    }

    // Debounced aria-live announcement for crosshair data
    this._aria?.updateLive(
      result.crosshairIndex,
      shown,
      this._priceFormatter,
      this._data.closeOnly,
    );

    // crosshairMove is emitted from the interaction callback rather than
    // here, so mirrored charts pick up the change inside the same rAF tick
    // and repaint without a one-frame lag. See _maybeEmitCrosshair().

    // Emit visibleRangeChange on actual movement (single emission owner).
    // Suppressed while `_animatingRange` is true so programmatic tweens
    // don't flood listeners per frame; the animation's onDone force-emits
    // the final state exactly once instead.
    this._maybeEmitVisibleRange();
  }

  /**
   * Single owner of `visibleRangeChange` emission.
   *
   * - Change detection compares the logical range with a ~0.25px-per-edge
   *   threshold (converted to bars at the current spacing), so fractional
   *   movement emits and float noise doesn't.
   * - `force` bypasses both the animation gate and the change check —
   *   used by the animation's completion so a programmatic range set emits
   *   its final state exactly once even when it short-circuits (same-value
   *   target), which sync provenance consumers rely on.
   * - `origin` provenance is attached to the payload under a non-exported
   *   Symbol (see core/viewport-origin.ts); the public payload is unchanged.
   */
  private _maybeEmitVisibleRange(
    opts: {
      force?: boolean;
      origin?: import("../core/viewport-origin").ViewportOrigin | null;
    } = {},
  ): void {
    if (this._animatingRange && !opts.force) return;
    if (this._data.candleCount === 0) return;
    const logical = this._timeScale.getVisibleLogicalRange();
    if (!opts.force) {
      const last = this._lastEmittedLogical;
      const thresholdBars = 0.25 / Math.max(0.1, this._timeScale.barSpacing);
      const changed =
        !last ||
        Math.abs(logical.from - last.from) > thresholdBars ||
        Math.abs(logical.to - last.to) > thresholdBars;
      if (!changed) return;
    }
    const range = this.getVisibleRange();
    if (!range) return;
    this._lastEmittedLogical = { from: logical.from, to: logical.to };
    if (opts.origin) attachViewportOrigin(range, opts.origin);
    this._emit("visibleRangeChange", range);
  }

  private _updateAriaLabel(): void {
    this._aria?.updateLabel(
      this._canvas,
      this._drawnType(),
      this._data.candleCount,
      this._data.getAllSeries().length,
    );
  }

  /**
   * Recompute and apply the time-scale layout (virtual coords + session gaps)
   * based on the currently-loaded candles and the resolved `sessionGaps`
   * options. Called automatically after `setCandles`.
   *
   * - `mode: "timeGap"` (default): time-proportional layout via
   *   `setTimeProportional` — bars sit at their wall-clock positions within a
   *   session and session breaks compress to `sizeBars` bar-widths.
   * - `mode: "dayBoundary"`: fixed gap at each calendar-day change via
   *   `setGapsBefore` (no time-proportional within-session spacing). The day
   *   is read in `sessionGaps.timeZone`, else the chart's `timeZone`.
   * - `mode: "off"`: disable virtual coords (index-based layout).
   */
  private _applySessionGaps(): void {
    const opts = this._sessionGapsOpts;
    if (opts.mode === "off") {
      this._timeScale.clearGaps();
      return;
    }
    const candles = this._data.candles;
    if (candles.length < 3) {
      this._timeScale.clearGaps();
      return;
    }
    const median = medianBarInterval(candles);
    if (median > opts.intradayThresholdMs) {
      this._timeScale.clearGaps();
      return;
    }
    if (opts.mode === "timeGap") {
      // Time-proportional layout. Threshold for compressing a large delta:
      // explicit gapThresholdMs wins; otherwise 4h (well above any intra-session
      // gap like a 1h lunch break, well below overnight).
      const threshold = opts.gapThresholdMs > 0 ? opts.gapThresholdMs : 4 * 60 * 60 * 1000;
      const times: number[] = new Array(candles.length);
      for (let i = 0; i < candles.length; i++) times[i] = candles[i].time;
      this._timeScale.setTimeProportional(times, {
        medianMs: median,
        sessionThresholdMs: threshold,
        sessionGapBars: opts.sizeBars,
      });
      return;
    }
    this._timeScale.setGapsBefore(computeDayBoundaryGaps(candles, opts, this._timeScale.timeZone));
  }
}
