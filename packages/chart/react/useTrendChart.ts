import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type ChartOptionsTracker, createChartOptionsTracker } from "../src/core/options-tracker";
import type {
  AnyPrimitivePlugin,
  AnySeriesRendererPlugin,
  PrimitivePlugin,
  SeriesRendererPlugin,
} from "../src/core/plugin-types";
import type {
  BacktestResultData,
  CandleData,
  ChartEvent,
  ChartInstance,
  ChartOptions,
  ChartPatternSignal,
  ChartType,
  DataPoint,
  Drawing,
  LayoutConfig,
  SeriesConfig,
  SeriesHandle,
  SignalMarker,
  ThemeColors,
  TimeframeOverlay,
  TradeMarker,
} from "../src/core/types";
import { createChart } from "../src/index";
import {
  CHART_EVENTS,
  type ChartEventProps,
  eventProp,
  wantsEvent,
} from "../src/integration/chart-event-props";
import { applyIndicatorList } from "../src/integration/indicator-list";

/**
 * `useLayoutEffect` is a no-op on the server and React 18 warns about it
 * there; the ref it maintains is only read by browser event handlers, so the
 * passive effect is an adequate stand-in for SSR.
 */
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export type IndicatorInput<T = unknown> = {
  data: DataPoint<T>[];
  config?: SeriesConfig;
};

/** One entry of the `indicators` option. */
type IndicatorEntry = DataPoint<unknown>[] | IndicatorInput;

export type UseTrendChartOptions = {
  /** Candles, or `{ time, value }` points for close-only data */
  candles: CandleData[] | DataPoint<number>[];
  indicators?: (DataPoint<unknown>[] | IndicatorInput)[];
  signals?: SignalMarker[];
  trades?: TradeMarker[];
  drawings?: Drawing[];
  timeframes?: TimeframeOverlay[];
  backtest?: BacktestResultData;
  patterns?: ChartPatternSignal[];
  scores?: DataPoint<number | null>[];
  /**
   * Optional features from `@trendcraft/chart/features` (e.g.
   * `[registerBacktest, registerMarkers]`). `signals`, `trades`, `drawings`,
   * `backtest`, `patterns` and `scores` need theirs. Attached when the chart
   * is created; changing the array later has no effect.
   */
  features?: ((chart: ChartInstance) => void)[];
  plugins?: {
    renderers?: AnySeriesRendererPlugin[];
    primitives?: AnyPrimitivePlugin[];
  };
  chartType?: ChartType;
  layout?: LayoutConfig;
  theme?: "dark" | "light" | ThemeColors;
  options?: Omit<ChartOptions, "theme">;
  fitOnLoad?: boolean;
} & ChartEventProps;

export type UseTrendChartResult = {
  /** Attach to the host element (`<div ref={containerRef} />`) */
  containerRef: RefObject<HTMLDivElement | null>;
  /** `null` before mount, `ChartInstance` after. Suitable for effect deps. */
  chart: ChartInstance | null;
};

/**
 * React hook that creates a chart and keeps it in step with the options.
 *
 * Returns a `containerRef` to attach to a host element and a `chart`
 * state value that is `null` before mount and the live `ChartInstance`
 * after. Put `chart` in your effect dependencies to run imperative work
 * once the chart is ready.
 *
 * @example
 * ```tsx
 * import { useTrendChart } from '@trendcraft/chart/react';
 * import { connectIndicators } from '@trendcraft/chart';
 * import { indicatorPresets } from 'trendcraft';
 *
 * function MyChart() {
 *   const { containerRef, chart } = useTrendChart({ candles, theme: 'dark' });
 *
 *   useEffect(() => {
 *     if (!chart) return;
 *     const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
 *     conn.add('rsi');
 *     return () => conn.disconnect();
 *   }, [chart]);
 *
 *   return <div ref={containerRef} style={{ width: '100%', height: 400 }} />;
 * }
 * ```
 */
export function useTrendChart(opts: UseTrendChartOptions): UseTrendChartResult {
  const {
    candles,
    indicators,
    signals,
    trades,
    drawings,
    timeframes,
    backtest,
    patterns,
    scores,
    features,
    plugins,
    chartType,
    layout,
    theme = "dark",
    options,
    fitOnLoad = true,
  } = opts;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [chart, setChart] = useState<ChartInstance | null>(null);
  const optionsTracker = useRef<ChartOptionsTracker | null>(null);

  // Init chart — create on mount, destroy on unmount. `options`/`theme` only
  // feed the initial creation; runtime updates go through dedicated setters.
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional — chart recreation is expensive; runtime changes handled by separate effects
  useEffect(() => {
    if (!containerRef.current) return;
    const instance = createChart(containerRef.current, { ...options, theme });
    for (const register of features ?? []) register(instance);
    optionsTracker.current = createChartOptionsTracker(options);
    setChart(instance);
    return () => {
      instance.destroy();
      setChart(null);
    };
  }, []);

  // Events — subscribed once per chart instance, before any data effect, and
  // dispatched to the *current* callbacks through a ref. Subscribing per
  // callback identity (the previous design, declared after the data effects)
  // meant an event emitted by another effect's cleanup in the same commit —
  // `seriesRemoved` from the indicators cleanup — reached the *previous*
  // render's closure, and `seriesAdded` from the initial indicators reached
  // nobody, because that subscription had not been made yet.
  const callbacks = useRef<ChartEventProps>(opts);
  // Updated in a layout effect, not during render: a render React does not
  // commit (a transition held back by a suspended sibling) must not redirect
  // the events of the chart that is still on screen to its callbacks. Layout
  // effects run before the passive phase, so the ref is current by the time
  // the passive cleanups of the same commit — the indicators cleanup that
  // emits `seriesRemoved` — fire.
  useIsomorphicLayoutEffect(() => {
    callbacks.current = opts;
  });

  // The legend-action events change what the chart draws while subscribed
  // (see wantsEvent), so re-subscribe when their handlers come or go.
  const subscribed = CHART_EVENTS.filter((e) => wantsEvent(e, opts[eventProp(e)])).join();
  useEffect(() => {
    if (!chart) return;
    const offs = subscribed.split(",").map((name) => {
      const e = name as ChartEvent;
      // The prop for `e` holds `e`'s handler (ChartEventProps); the
      // name-indexed read loses that pairing, hence the cast.
      const h = (d: unknown) =>
        (callbacks.current[eventProp(e)] as ((d: unknown) => void) | undefined)?.(d);
      chart.on(e, h);
      return () => chart.off(e, h);
    });
    return () => {
      for (const off of offs) off();
    };
  }, [chart, subscribed]);

  // Options — forward only the fields that changed since the chart consumed
  // them (at creation, or on the previous change). Replaying the whole object
  // would re-dispatch every setter and redraw on every render.
  useEffect(() => {
    if (!chart) return;
    const changed = optionsTracker.current?.diff(options);
    if (changed) chart.applyOptions(changed);
  }, [chart, options]);

  // Candles + fit
  useEffect(() => {
    if (!chart) return;
    chart.setCandles(candles);
    if (fitOnLoad) chart.fitContent();
  }, [chart, candles, fitOnLoad]);

  // Theme
  useEffect(() => {
    chart?.setTheme(theme);
  }, [chart, theme]);

  // Chart type
  useEffect(() => {
    if (chartType) chart?.setChartType(chartType);
  }, [chart, chartType]);

  // Layout
  useEffect(() => {
    if (layout) chart?.setLayout(layout);
  }, [chart, layout]);

  // Indicators. Entries are matched by identity: one still in the list keeps
  // its series (and so its legend visibility and pane position); only the
  // entries that left are removed and the new ones added. A new entry in the
  // place of one that left (a recomputed indicator) takes over its place.
  const indicatorHandles = useRef(new Map<IndicatorEntry, SeriesHandle>());
  const indicatorList = useRef<readonly IndicatorEntry[]>([]);
  const indicatorChart = useRef<ChartInstance | null>(null);
  useEffect(() => {
    const handles = indicatorHandles.current;
    if (indicatorChart.current !== chart) {
      // A new chart instance holds none of the old series
      handles.clear();
      indicatorList.current = [];
      indicatorChart.current = chart;
    }
    if (!chart) return;
    const list = indicators ?? [];
    applyIndicatorList(chart, indicatorList.current, list, handles, (ind) =>
      Array.isArray(ind) ? chart.addIndicator(ind) : chart.addIndicator(ind.data, ind.config),
    );
    indicatorList.current = [...list];
  }, [chart, indicators]);

  // Signals
  const hadSignals = useRef(false);
  useEffect(() => {
    if (!chart) return;
    if (signals) {
      chart.addSignals(signals);
      hadSignals.current = true;
    } else if (hadSignals.current) {
      chart.removeSignals();
      hadSignals.current = false;
    }
  }, [chart, signals]);

  // Trades
  const hadTrades = useRef(false);
  useEffect(() => {
    if (!chart) return;
    if (trades) {
      chart.addTrades(trades);
      hadTrades.current = true;
    } else if (hadTrades.current) {
      chart.removeTrades();
      hadTrades.current = false;
    }
  }, [chart, trades]);

  // Drawings
  useEffect(() => {
    if (!chart || !drawings) return;
    for (const d of drawings) chart.addDrawing(d);
    return () => {
      for (const d of drawings) chart.removeDrawing(d.id);
    };
  }, [chart, drawings]);

  // Timeframes
  useEffect(() => {
    if (!chart || !timeframes) return;
    for (const tf of timeframes) chart.addTimeframe(tf);
    return () => {
      for (const tf of timeframes) chart.removeTimeframe(tf.id);
    };
  }, [chart, timeframes]);

  // Backtest
  const hadBacktest = useRef(false);
  useEffect(() => {
    if (!chart) return;
    if (backtest) {
      chart.addBacktest(backtest);
      hadBacktest.current = true;
    } else if (hadBacktest.current) {
      chart.removeBacktest();
      hadBacktest.current = false;
    }
  }, [chart, backtest]);

  // Patterns
  const hadPatterns = useRef(false);
  useEffect(() => {
    if (!chart) return;
    if (patterns) {
      chart.addPatterns(patterns);
      hadPatterns.current = true;
    } else if (hadPatterns.current) {
      chart.removePatterns();
      hadPatterns.current = false;
    }
  }, [chart, patterns]);

  // Scores
  const hadScores = useRef(false);
  useEffect(() => {
    if (!chart) return;
    if (scores) {
      chart.addScores(scores);
      hadScores.current = true;
    } else if (hadScores.current) {
      chart.removeScores();
      hadScores.current = false;
    }
  }, [chart, scores]);

  // Plugins. The prop wins: every listed renderer is (re-)registered when
  // `plugins` changes, replacing one registered for its type elsewhere;
  // re-registering the same object is a no-op. A renderer this hook
  // registered that is dropped, or replaced by another object of its type,
  // is unregistered (running its destroy), unless other code has taken the
  // type since. For a type listed twice the last one wins.
  const appliedRenderers = useRef<{
    chart: ChartInstance;
    byType: Map<string, SeriesRendererPlugin>;
  } | null>(null);
  useEffect(() => {
    if (!chart) return;
    const byType = new Map<string, SeriesRendererPlugin>(
      (plugins?.renderers ?? []).map((r) => [r.type, r as SeriesRendererPlugin]),
    );
    const applied = appliedRenderers.current;
    if (applied?.chart === chart) {
      for (const [type, plugin] of applied.byType) {
        if (byType.get(type) !== plugin) chart.unregisterRenderer(type, plugin);
      }
    }
    for (const r of byType.values()) chart.registerRenderer(r);
    appliedRenderers.current = { chart, byType };
    const primitives = plugins?.primitives ?? [];
    for (const p of primitives) chart.registerPrimitive(p as PrimitivePlugin);
    return () => {
      for (const p of primitives) chart.removePrimitive(p.name);
    };
  }, [chart, plugins]);

  return { containerRef, chart };
}
