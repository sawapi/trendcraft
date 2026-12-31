import {
  type MaybeRefOrGetter,
  onMounted,
  onUnmounted,
  type Ref,
  ref,
  type ShallowRef,
  shallowRef,
  toValue,
  watch,
} from "vue";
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

export type IndicatorInput<T = unknown> = {
  data: DataPoint<T>[];
  config?: SeriesConfig;
};

/** Option values may be passed as plain values, refs, or getters. */
type Reactive<T> = MaybeRefOrGetter<T>;

export type UseTrendChartOptions = {
  /** Candles, or `{ time, value }` points for close-only data */
  candles: Reactive<CandleData[] | DataPoint<number>[]>;
  indicators?: Reactive<(DataPoint<unknown>[] | IndicatorInput)[] | undefined>;
  signals?: Reactive<SignalMarker[] | undefined>;
  trades?: Reactive<TradeMarker[] | undefined>;
  drawings?: Reactive<Drawing[] | undefined>;
  timeframes?: Reactive<TimeframeOverlay[] | undefined>;
  backtest?: Reactive<BacktestResultData | undefined>;
  patterns?: Reactive<ChartPatternSignal[] | undefined>;
  scores?: Reactive<DataPoint<number | null>[] | undefined>;
  /**
   * Optional features from `@trendcraft/chart/features` (e.g.
   * `[registerBacktest, registerMarkers]`). `signals`, `trades`, `drawings`,
   * `backtest`, `patterns` and `scores` need theirs. Read once, when the
   * chart is created.
   */
  features?: Reactive<((chart: ChartInstance) => void)[] | undefined>;
  plugins?: Reactive<
    | {
        renderers?: AnySeriesRendererPlugin[];
        primitives?: AnyPrimitivePlugin[];
      }
    | undefined
  >;
  chartType?: Reactive<ChartType | undefined>;
  layout?: Reactive<LayoutConfig | undefined>;
  theme?: Reactive<"dark" | "light" | ThemeColors | undefined>;
  /** Chart options — runtime-capable fields (volume, watermark, fontSize, ...) are applied via applyOptions on change */
  options?: Reactive<Omit<ChartOptions, "theme"> | undefined>;
  fitOnLoad?: Reactive<boolean | undefined>;
} & ChartEventProps;

export type UseTrendChartResult = {
  /** Bind to a template element: `<div ref="containerRef" />`. */
  containerRef: Ref<HTMLElement | null>;
  /** `null` before mount, `ChartInstance` after. Shallow ref — do not wrap in `ref()`. */
  chart: ShallowRef<ChartInstance | null>;
};

/**
 * Vue composable that creates a chart and keeps it in step with the options.
 *
 * Returns a `containerRef` to bind to a template element and a `chart`
 * shallow ref that is `null` before mount and the live `ChartInstance`
 * after. Use `watch(chart, ...)` or `watchEffect` to run imperative
 * work once the chart is ready.
 *
 * NOTE: chart is intentionally a `shallowRef` — wrapping a `ChartInstance`
 * in a regular `ref` triggers Vue's deep-reactivity proxy and corrupts
 * the chart's internal state.
 *
 * @example
 * ```vue
 * <script setup>
 * import { useTrendChart } from '@trendcraft/chart/vue';
 * import { connectIndicators } from '@trendcraft/chart';
 * import { indicatorPresets } from 'trendcraft';
 *
 * const { containerRef, chart } = useTrendChart({ candles, theme: 'dark' });
 *
 * watchEffect((onCleanup) => {
 *   if (!chart.value) return;
 *   const conn = connectIndicators(chart.value, { presets: indicatorPresets, candles });
 *   conn.add('rsi');
 *   onCleanup(() => conn.disconnect());
 * });
 * </script>
 *
 * <template>
 *   <div ref="containerRef" style="width: 100%; height: 400px" />
 * </template>
 * ```
 */
export function useTrendChart(opts: UseTrendChartOptions): UseTrendChartResult {
  const containerRef = ref<HTMLElement | null>(null);
  const chart = shallowRef<ChartInstance | null>(null);

  // Track indicator handles across re-applies so we can release them
  // Indicators matched by identity across updates (see applyIndicators)
  const indicatorHandles = new Map<DataPoint<unknown>[] | IndicatorInput, SeriesHandle>();
  let appliedIndicators: readonly (DataPoint<unknown>[] | IndicatorInput)[] = [];
  // Track drawings/timeframes applied per watch so cleanup removes the right ones
  let appliedDrawingIds: string[] = [];
  let appliedTimeframeIds: string[] = [];
  let appliedPrimitiveNames: string[] = [];
  let appliedRenderers = new Map<string, SeriesRendererPlugin>();
  let optionsTracker: ChartOptionsTracker | null = null;

  onMounted(() => {
    if (!containerRef.value) return;
    const initialOptions = toValue(opts.options);
    const instance = createChart(containerRef.value, {
      ...initialOptions,
      theme: toValue(opts.theme) ?? "dark",
    });
    optionsTracker = createChartOptionsTracker(initialOptions);
    for (const register of toValue(opts.features) ?? []) register(instance);

    // Subscribe events unconditionally and read the callback at dispatch
    // time, so a callback supplied after mount is honoured and the
    // registration count never depends on which callbacks were passed —
    // except the legend-action events, which show the legend's ⚙ / ✕ while
    // subscribed and so need a handler at mount (see wantsEvent).
    for (const e of CHART_EVENTS) {
      if (!wantsEvent(e, opts[eventProp(e)])) continue;
      // The prop for `e` holds `e`'s handler (ChartEventProps); the
      // name-indexed read loses that pairing, hence the cast.
      instance.on(e, (d) => (opts[eventProp(e)] as ((d: unknown) => void) | undefined)?.(d));
    }

    // Seed initial state synchronously so first render sees data
    instance.setCandles(toValue(opts.candles));
    if (toValue(opts.fitOnLoad) ?? true) instance.fitContent();
    applyIndicators(instance, toValue(opts.indicators));
    applyDrawings(instance, toValue(opts.drawings));
    applyTimeframes(instance, toValue(opts.timeframes));
    applyPlugins(instance, toValue(opts.plugins));
    const sigs = toValue(opts.signals);
    if (sigs) instance.addSignals(sigs);
    const tds = toValue(opts.trades);
    if (tds) instance.addTrades(tds);
    const bt = toValue(opts.backtest);
    if (bt) instance.addBacktest(bt);
    const pats = toValue(opts.patterns);
    if (pats) instance.addPatterns(pats);
    const scr = toValue(opts.scores);
    if (scr) instance.addScores(scr);
    const lay = toValue(opts.layout);
    if (lay) instance.setLayout(lay);
    const ct = toValue(opts.chartType);
    if (ct) instance.setChartType(ct);

    chart.value = instance;
  });

  onUnmounted(() => {
    chart.value?.destroy();
    chart.value = null;
    indicatorHandles.clear();
    appliedIndicators = [];
    appliedDrawingIds = [];
    appliedTimeframeIds = [];
    appliedPrimitiveNames = [];
    appliedRenderers = new Map();
  });

  // Reactive bindings — only fire after mount because `chart.value` is null until then.
  // Options are forwarded as a diff against what the chart last consumed:
  // replaying the whole object would re-dispatch every setter and redraw on
  // every change.
  watch(
    () => toValue(opts.options),
    (val) => {
      const changed = optionsTracker?.diff(val);
      if (changed) chart.value?.applyOptions(changed);
    },
    { deep: true },
  );

  watch(
    () => toValue(opts.candles),
    (val) => {
      const c = chart.value;
      if (!c) return;
      c.setCandles(val);
      if (toValue(opts.fitOnLoad) ?? true) c.fitContent();
    },
  );

  watch(
    () => toValue(opts.theme),
    (val) => {
      if (val) chart.value?.setTheme(val);
    },
  );

  watch(
    () => toValue(opts.chartType),
    (val) => {
      if (val) chart.value?.setChartType(val);
    },
  );

  watch(
    () => toValue(opts.layout),
    (val) => {
      if (val) chart.value?.setLayout(val);
    },
  );

  watch(
    () => toValue(opts.indicators),
    (val) => {
      const c = chart.value;
      if (!c) return;
      applyIndicators(c, val);
    },
  );

  watch(
    () => toValue(opts.signals),
    (val, old) => {
      if (val) chart.value?.addSignals(val);
      else if (old) chart.value?.removeSignals();
    },
  );

  watch(
    () => toValue(opts.trades),
    (val, old) => {
      if (val) chart.value?.addTrades(val);
      else if (old) chart.value?.removeTrades();
    },
  );

  watch(
    () => toValue(opts.drawings),
    (val) => {
      const c = chart.value;
      if (!c) return;
      applyDrawings(c, val);
    },
  );

  watch(
    () => toValue(opts.timeframes),
    (val) => {
      const c = chart.value;
      if (!c) return;
      applyTimeframes(c, val);
    },
  );

  watch(
    () => toValue(opts.backtest),
    (val, old) => {
      if (val) chart.value?.addBacktest(val);
      else if (old) chart.value?.removeBacktest();
    },
  );

  watch(
    () => toValue(opts.patterns),
    (val: ChartPatternSignal[] | undefined, old: ChartPatternSignal[] | undefined) => {
      if (val) chart.value?.addPatterns(val);
      else if (old) chart.value?.removePatterns();
    },
  );

  watch(
    () => toValue(opts.scores),
    (val: DataPoint<number | null>[] | undefined, old: DataPoint<number | null>[] | undefined) => {
      if (val) chart.value?.addScores(val);
      else if (old) chart.value?.removeScores();
    },
  );

  watch(
    () => toValue(opts.plugins),
    (
      val: { renderers?: AnySeriesRendererPlugin[]; primitives?: AnyPrimitivePlugin[] } | undefined,
    ) => {
      const c = chart.value;
      if (!c) return;
      applyPlugins(c, val);
    },
  );

  // An entry still in the list keeps its series (and so its legend
  // visibility and pane position); only the entries that left are removed
  // and the new ones added. A new entry in the place of one that left (a
  // recomputed indicator) takes over its place.
  function applyIndicators(
    c: ChartInstance,
    list: (DataPoint<unknown>[] | IndicatorInput)[] | undefined,
  ) {
    const next = list ?? [];
    applyIndicatorList(c, appliedIndicators, next, indicatorHandles, (ind) =>
      Array.isArray(ind) ? c.addIndicator(ind) : c.addIndicator(ind.data, ind.config),
    );
    appliedIndicators = [...next];
  }

  function applyDrawings(c: ChartInstance, list: Drawing[] | undefined) {
    for (const id of appliedDrawingIds) c.removeDrawing(id);
    appliedDrawingIds = [];
    if (list) {
      for (const d of list) {
        c.addDrawing(d);
        appliedDrawingIds.push(d.id);
      }
    }
  }

  function applyTimeframes(c: ChartInstance, list: TimeframeOverlay[] | undefined) {
    for (const id of appliedTimeframeIds) c.removeTimeframe(id);
    appliedTimeframeIds = [];
    if (list) {
      for (const tf of list) {
        c.addTimeframe(tf);
        appliedTimeframeIds.push(tf.id);
      }
    }
  }

  function applyPlugins(
    c: ChartInstance,
    val:
      | {
          renderers?: AnySeriesRendererPlugin[];
          primitives?: AnyPrimitivePlugin[];
        }
      | undefined,
  ) {
    for (const name of appliedPrimitiveNames) c.removePrimitive(name);
    appliedPrimitiveNames = [];
    // The prop wins: every listed renderer is (re-)registered when `plugins`
    // changes, replacing one registered for its type elsewhere; re-registering
    // the same object is a no-op. A renderer registered here that is dropped,
    // or replaced by another object of its type, is unregistered (running its
    // destroy), unless other code has taken the type since. For a type listed
    // twice the last one wins.
    const byType = new Map<string, SeriesRendererPlugin>(
      (val?.renderers ?? []).map((r) => [r.type, r as SeriesRendererPlugin]),
    );
    for (const [type, plugin] of appliedRenderers) {
      if (byType.get(type) !== plugin) c.unregisterRenderer(type, plugin);
    }
    appliedRenderers = byType;
    if (!val) return;
    for (const r of byType.values()) c.registerRenderer(r);
    for (const p of val.primitives ?? []) {
      c.registerPrimitive(p as PrimitivePlugin);
      appliedPrimitiveNames.push(p.name);
    }
  }

  return { containerRef, chart };
}
