/**
 * Unified Indicator Connection
 *
 * Connects indicators to a chart instance in both static and live modes.
 * Uses duck-typed presets (from trendcraft's `indicatorPresets`) so the
 * chart package has zero dependency on trendcraft core.
 *
 * @example
 * ```ts
 * import { createChart, connectIndicators, defineIndicator } from "@trendcraft/chart";
 * import { indicatorPresets } from "trendcraft";
 *
 * // Static mode
 * const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
 * conn.add("rsi");
 * conn.add("sma", { period: 5 });
 * conn.add("sma", { period: 20 });
 * conn.add("sma", { period: 60 });
 *
 * // Live mode
 * const conn = connectIndicators(chart, { presets: indicatorPresets, candles, live: source });
 * conn.add("rsi");  // backfill + live streaming
 *
 * // Pre-defined specs (reusable across connections)
 * const sma5 = defineIndicator("sma", { period: 5 });
 * conn.add(sma5);
 *
 * // Individual and bulk removal
 * conn.remove("sma_close_5"); // remove just one instance (snapshotName match)
 * conn.remove("sma");         // remove all remaining sma instances (preset id fallback)
 *
 * conn.disconnect();
 * ```
 */

import { chartTheme, resolveThemeColor } from "../core/theme-colors";
import type { ChartInstance, DataPoint, SeriesConfig, SeriesHandle } from "../core/types";
import {
  buildSeriesConfig,
  computeBackfill,
  type LiveIndicatorFactoryFn,
  type PresetMeta,
  resolveSnapshotName,
  resolveValue,
  type SourceCandle,
} from "./helpers";

// ============================================
// Duck-typed Interfaces
// ============================================

/** Unified indicator preset (duck-typed, matches IndicatorPreset from core) */
export type IndicatorPresetEntry = {
  meta: PresetMeta;
  defaultParams: Record<string, unknown>;
  snapshotName: string | ((params: Record<string, unknown>) => string);
  /** Batch computation for static mode */
  compute?: (candles: SourceCandle[], params: Record<string, unknown>) => DataPoint<unknown>[];
  /**
   * Incremental factory for live streaming. In live mode `add()` warms an
   * instance up on the connection's history and passes its `getState()` to
   * the live source, which makes the live instance from that state; a
   * factory that ignores the state (its instance's `count` is not the warmed
   * one's) gets an
   * instance warmed up on the same bars instead.
   */
  createFactory?: (params: Record<string, unknown>) => LiveIndicatorFactoryFn;
  /**
   * Behavior in live mode for presets that have `compute` but no `createFactory`
   * ("batch-only").
   *
   * - **`true` (default)**: connection auto-recomputes on every `candleComplete`
   *   against its connection-owned canonical history (built once from
   *   `options.candles + liveSource.completedCandles` and extended on each
   *   subsequent `candleComplete`). Manual `conn.recompute(custom)` calls
   *   replace that history permanently — new bars append onto the host's
   *   custom window rather than reverting to the seed view.
   *
   * - **`false`**: connection skips auto-recompute. The preset stays at its
   *   seed-time value (or whatever `recompute()` last produced) until the
   *   host calls `conn.recompute(...)` again. Use this for batch presets
   *   whose recompute is too heavy to run per bar (e.g. HMM regimes on long
   *   histories).
   *
   * Has no effect on presets with a `createFactory` — those always stream
   * incrementally regardless of this flag.
   */
  liveRecompute?: boolean;
};

/** Duck-typed LiveCandle-compatible data source */
export type LiveSource = {
  readonly completedCandles: readonly SourceCandle[];
  readonly candle: SourceCandle | null;
  readonly snapshot: Record<string, unknown>;
  on(
    event: "tick",
    cb: (payload: {
      candle: SourceCandle;
      snapshot: Record<string, unknown>;
      isNewCandle: boolean;
    }) => void,
  ): () => void;
  on(
    event: "candleComplete",
    cb: (payload: { candle: SourceCandle; snapshot: Record<string, unknown> }) => void,
  ): () => void;
  addIndicator?(name: string, factory: LiveIndicatorFactoryFn, state?: unknown): void;
  removeIndicator?(name: string): void;
};

// ============================================
// Public Types
// ============================================

/** Options for connectIndicators */
export type ConnectIndicatorsOptions = {
  /** Indicator preset registry (e.g., `indicatorPresets` from trendcraft) */
  presets?: Record<string, IndicatorPresetEntry>;
  /**
   * Candle data for static computation and backfill. In live mode with
   * `initHistory` (the default), the candles after the live source's latest
   * one (forming, else last completed) are left out: the chart does not
   * have those bars yet (a replay's queue, for one), and indicators must
   * not see them. With `initHistory: false` all are kept.
   */
  candles?: readonly SourceCandle[];
  /** Live data source — when provided, enables streaming mode */
  live?: LiveSource;
  /** Initialize chart with live source history on connect (default: true, only for live mode) */
  initHistory?: boolean;
};

/**
 * Options accepted by `add()`.
 *
 * - `series`: visual overrides (color, pane, lineWidth, etc.)
 * - `snapshotName`: explicit instance id. When supplied, this is used verbatim
 *   and collisions throw (caller asked for this exact name and must own it).
 *   When omitted, the preset's derived name is used as a base and the library
 *   auto-suffixes with `#2`, `#3`, … on collision so multiple instances of the
 *   same preset can coexist without boilerplate.
 * - Any other key is treated as a parameter override for the preset.
 */
export type AddIndicatorOptions = {
  series?: SeriesConfig;
  snapshotName?: string;
  [paramKey: string]: unknown;
};

/**
 * Pre-defined indicator specification. A plain object (no runtime behavior) that
 * pairs a preset id with its options, so the same config can be reused across
 * multiple `add()` calls or connections.
 */
export type IndicatorSpec = {
  readonly presetId: string;
  readonly options?: AddIndicatorOptions;
};

/** Handle returned from `add()`. Represents a single mounted indicator instance. */
export type IndicatorHandle = {
  /** The resolved snapshot name (also the key used by LiveCandle and this connection) */
  readonly snapshotName: string;
  /** The preset id this instance was created from */
  readonly presetId: string;
  /** Effective parameters (defaultParams merged with overrides) */
  readonly params: Readonly<Record<string, unknown>>;
  /**
   * The line colour as a CSS colour, for the chart's current theme: the
   * colour given, or the palette colour the chart assigned. It follows a
   * theme switch. `undefined` when the indicator uses `channelColors`
   * (multi-channel series) or when no colour has been resolved yet.
   *
   * To keep an instance's colour across a remove+add (params change), pass
   * {@link IndicatorHandle.colorSpec} as the new instance's `color`, not this
   * value: a CSS colour stays fixed when the theme changes, while
   * `colorSpec` keeps following it.
   */
  readonly color: string | undefined;
  /**
   * The line colour as the series holds it: a CSS colour or a theme colour
   * token such as `"@palette.2"` or `"@loss"`. Pass it as `color` to give a
   * re-added instance the same colour, following the theme.
   */
  readonly colorSpec: string | undefined;
  /** Underlying chart series handle. Escape hatch for advanced use cases. */
  readonly series: SeriesHandle;
  /** True once this instance has been removed */
  readonly removed: boolean;
  /** Toggle visibility */
  setVisible(visible: boolean): void;
  /** Remove this instance. Idempotent — calling a second time is a no-op. */
  remove(): void;
};

/** Handle for managing an indicator connection */
export type IndicatorConnection = {
  /** Add an indicator using a pre-defined spec */
  add(spec: IndicatorSpec): IndicatorHandle;
  /** Add an indicator by preset id, with optional parameter and series overrides */
  add(presetId: string, options?: AddIndicatorOptions): IndicatorHandle;

  /**
   * Remove indicator(s). Accepts:
   * - an `IndicatorHandle` → removes that instance
   * - a snapshot name (e.g. `"sma_close_5"`) → removes that single instance
   * - a preset id (e.g. `"sma"`) with no matching snapshot name → removes all instances of that preset
   */
  remove(target: string | IndicatorHandle): void;

  /** All currently active indicator handles */
  list(): ReadonlyArray<IndicatorHandle>;
  /** Handles for all instances of a given preset */
  listByPreset(presetId: string): ReadonlyArray<IndicatorHandle>;
  /** Look up a single handle by snapshot name */
  get(snapshotName: string): IndicatorHandle | undefined;

  /**
   * Recompute all indicators with new candle data.
   *
   * Replaces the connection-owned canonical history with `candles`, then
   * fires `setData(compute(candles))` on every active indicator. In live
   * mode, subsequent `candleComplete` events append onto this new history
   * — the override is permanent, not a one-shot.
   */
  recompute(candles: readonly SourceCandle[]): void;
  /** Disconnect: remove all indicators and unsubscribe events */
  disconnect(): void;
  /** Whether the connection is still active */
  readonly connected: boolean;
  /** Connection mode: "static" or "live" */
  readonly mode: "static" | "live";
};

// ============================================
// Helpers
// ============================================

/**
 * Build a reusable indicator spec. The returned object is just `{ presetId, options }`;
 * this helper exists for readability and type inference.
 */
export function defineIndicator(presetId: string, options?: AddIndicatorOptions): IndicatorSpec {
  return { presetId, options };
}

/** Iterative Levenshtein distance (single-row DP). */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[b.length];
}

/**
 * Suggest the closest registered preset id for an unknown `id`, using ONLY the
 * passed registry's own keys + metadata — no external alias table — so it works
 * for any duck-typed `presets` registry without coupling the chart to core.
 *
 * Two passes:
 * 1. Normalized match (lowercase, alphanumerics only) against each preset's key,
 *    display `name`, or `meta.label`. Catches alias-style names — e.g. the
 *    descriptive `"bollingerBands"` resolves to the `"bb"` key (name "Bollinger
 *    Bands"), which an edit-distance check would miss.
 * 2. Smallest Levenshtein distance against the keys, within a small threshold.
 *    Catches typos — e.g. `"rsii"` → `"rsi"`.
 */
function suggestPresetId(
  id: string,
  presets: Record<string, IndicatorPresetEntry>,
): string | undefined {
  const normalize = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const target = normalize(id);
  if (target === "") return undefined;
  const keys = Object.keys(presets);

  // Pass 1: normalized match on key / display name / label.
  for (const key of keys) {
    const preset = presets[key];
    const name = (preset as { name?: unknown }).name;
    if (
      normalize(key) === target ||
      (typeof name === "string" && normalize(name) === target) ||
      (typeof preset?.meta?.label === "string" && normalize(preset.meta.label) === target)
    ) {
      return key;
    }
  }

  // Pass 2: closest key by edit distance, gated by a small typo threshold.
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const key of keys) {
    const distance = levenshtein(target, normalize(key));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = key;
    }
  }
  const threshold = Math.max(2, Math.floor(target.length / 4));
  return bestDistance <= threshold ? best : undefined;
}

// ============================================
// Internal Types
// ============================================

type ActiveEntry = {
  /** Underlying chart series handle */
  series: SeriesHandle;
  presetId: string;
  params: Record<string, unknown>;
  snapshotName: string;
  /** True when preset has no createFactory (static-only even in live mode) */
  staticOnly: boolean;
  /** User-facing wrapper, lazily assigned after creation */
  handle: IndicatorHandle;
  /** The primary colour as the series holds it (CSS colour or theme token) */
  color: string | undefined;
  removed: boolean;
  /** The streaming instance the live source made for this entry, if any */
  stream?: { instance?: ReturnType<LiveIndicatorFactoryFn> };
};

/**
 * The colour a mounted series holds now. A theme switch to a palette of
 * another length can move a series to another `"@palette.N"` slot, so this
 * reads the live config, falling back to the colour at creation.
 */
function colorSpecOf(entry: ActiveEntry): string | undefined {
  return entry.series.config?.color ?? entry.color;
}

// ============================================
// Main Function
// ============================================

/**
 * Connect indicators to a chart instance.
 *
 * Supports two modes:
 * - **Static**: Provide `candles` — indicators are batch-computed and rendered
 * - **Live**: Provide `candles` + `live` — indicators stream in real-time
 *
 * @param chart - A ChartInstance (from createChart)
 * @param options - Presets, candle data, and optional live source
 * @returns An IndicatorConnection for managing the lifecycle
 */
export function connectIndicators(
  chart: ChartInstance,
  options: ConnectIndicatorsOptions,
): IndicatorConnection {
  let _connected = true;
  const presets = options.presets ?? {};
  const initialCandles = options.candles ?? [];
  const liveSource = options.live ?? null;
  const mode = liveSource ? ("live" as const) : ("static" as const);
  /** Keyed by snapshotName (single source of truth, matches LiveCandle's indicator map) */
  const active = new Map<string, ActiveEntry>();
  /**
   * Connection-owned canonical view of the candle history. All paths read
   * from here:
   * - `add()` backfill
   * - `recomputeBatchOnlyIndicators()` on candleComplete
   * - `recompute(custom)` (replace)
   *
   * In live mode, seeded once at construction by `mergeByTime(options.candles,
   * liveSource.completedCandles)` (deduplicated by `time`, with completedCandles
   * winning on conflict), without the candles the chart does not have yet
   * (see {@link liveHistory}). Each subsequent `candleComplete` event appends the
   * incoming candle (or replaces the entry with its `time`) — we do
   * NOT re-read `liveSource.completedCandles`, so source-side trimming
   * (`maxHistory`) cannot retroactively shrink our long-lookback view.
   *
   * In static mode, just a copy of `options.candles`. `recompute(custom)`
   * replaces the entire array.
   */
  const _runningHistory: SourceCandle[] = liveSource
    ? liveHistory(initialCandles, liveSource, options.initHistory !== false)
    : [...initialCandles];

  // Unsub handles for live events
  let unsubTick: (() => void) | null = null;
  let unsubComplete: (() => void) | null = null;

  function assertConnected(): void {
    if (!_connected) {
      throw new Error("IndicatorConnection is disconnected");
    }
  }

  // ------ Compute helpers ------

  function computeData(
    preset: IndicatorPresetEntry,
    params: Record<string, unknown>,
    candles: readonly SourceCandle[],
  ): DataPoint<unknown>[] {
    if (preset.compute) {
      return preset.compute(candles as SourceCandle[], params) as DataPoint<unknown>[];
    }
    if (preset.createFactory) {
      return computeBackfill(preset.createFactory, params, candles);
    }
    return [];
  }

  /**
   * A streaming instance's state after the completed bars of the
   * connection's history, the bars the back-fill is drawn from, with its
   * `count` and those bars. The live source may keep fewer bars
   * (`maxHistory`); warmed up on those alone, a cumulative indicator (OBV)
   * would jump where the live values meet the drawn line, and one with a
   * longer lookback would stay empty. `undefined` when the source has no
   * bar yet (how far it has got is unknown) or there is no history: the
   * source then warms the instance up itself.
   */
  function warmUp(factory: LiveIndicatorFactoryFn) {
    if (!liveSource) return undefined;
    // Up to the source's last completed bar: the bar still forming, and
    // bars the source has not reached (initHistory: false), are next. A
    // bar the source has just completed may not be in the history yet.
    const forming = liveSource.candle?.time;
    const completed = liveSource.completedCandles;
    const lastDone = completed[completed.length - 1]?.time;
    if (forming === undefined && lastDone === undefined) return undefined;
    const done = mergeByTime(_runningHistory, completed).filter((c) =>
      forming !== undefined ? c.time < forming : c.time <= (lastDone as number),
    );
    if (done.length === 0) return undefined;
    const instance = factory(undefined, done);
    for (const candle of done) instance.next(candle);
    return { state: instance.getState(), count: instance.count, done };
  }

  // ------ Live event handlers ------

  function updateLiveIndicators(snapshot: Record<string, unknown>, candle: SourceCandle): void {
    for (const entry of active.values()) {
      if (entry.staticOnly) continue;
      const value = resolveValue(snapshot, entry.snapshotName);
      const future = futureAhead(entry.stream, candle);
      entry.series.update({ time: candle.time, value }, future ? { future } : undefined);
    }
  }

  /**
   * The values ahead of `candle` from a streaming instance that has them
   * (the Ichimoku cloud ahead), so the series keeps all of them as bars
   * arrive. A completed candle is in the instance's state already; a bar
   * still forming is looked at without changing it.
   */
  function futureAhead(
    stream: ActiveEntry["stream"],
    candle: SourceCandle,
  ): readonly unknown[] | undefined {
    const instance = stream?.instance;
    if (typeof instance?.future !== "function") return undefined;
    const completed = _runningHistory[_runningHistory.length - 1]?.time === candle.time;
    return completed ? instance.future() : instance.future(candle);
  }

  /**
   * Recompute batch-only indicators (no `createFactory`) on candleComplete.
   * Without this pass, presets that only ship `compute` would freeze at the
   * seed boundary in live mode — `updateLiveIndicators` skips them by design
   * because they don't expose a per-bar streaming value.
   *
   * Reads the connection-owned `_runningHistory`, which already includes
   * the bar that just fired this event (the candleComplete handler appends
   * before invoking us). Hosts that opt out via `liveRecompute: false`
   * stay frozen at their last `setData` value.
   */
  function recomputeBatchOnlyIndicators(): void {
    if (!liveSource) return;
    for (const entry of active.values()) {
      if (!entry.staticOnly) continue;
      const preset = presets[entry.presetId];
      if (!preset?.compute) continue;
      if (preset.liveRecompute === false) continue;
      const newData = computeData(preset, entry.params, _runningHistory);
      entry.series.setData(newData);
    }
  }

  // Initialize live subscriptions
  if (liveSource) {
    if (options.initHistory !== false) {
      chart.setCandles(liveSource.completedCandles as import("../core/types").CandleData[]);
      if (liveSource.candle) {
        chart.updateCandle(liveSource.candle as import("../core/types").CandleData);
      }
    }

    unsubTick = liveSource.on("tick", ({ candle, snapshot }) => {
      try {
        chart.updateCandle(candle as import("../core/types").CandleData);
        updateLiveIndicators(snapshot, candle);
      } catch (e) {
        console.error("[@trendcraft/chart] connect-indicators tick error:", e);
      }
    });

    unsubComplete = liveSource.on("candleComplete", ({ candle, snapshot }) => {
      // Update the connection-owned canonical history first so both the
      // streaming path (factory-driven) and batch recompute see the new bar.
      // Append, or replace the last entry on `time` collision (handles
      // re-emit / correction without duplicating).
      appendOrReplaceByTime(_runningHistory, candle);

      try {
        updateLiveIndicators(snapshot, candle);
      } catch (e) {
        console.error("[@trendcraft/chart] connect-indicators candleComplete error:", e);
      }
      try {
        recomputeBatchOnlyIndicators();
      } catch (e) {
        console.error("[@trendcraft/chart] connect-indicators batch recompute error:", e);
      }
    });
  }

  // ------ Internal mutation helpers ------

  function removeEntry(entry: ActiveEntry): void {
    if (entry.removed) return;
    entry.removed = true;
    entry.series.remove();
    if (!entry.staticOnly && liveSource?.removeIndicator) {
      liveSource.removeIndicator(entry.snapshotName);
    }
    active.delete(entry.snapshotName);
  }

  function createHandle(entry: ActiveEntry): IndicatorHandle {
    return {
      get snapshotName() {
        return entry.snapshotName;
      },
      get presetId() {
        return entry.presetId;
      },
      get params() {
        return entry.params;
      },
      get series() {
        return entry.series;
      },
      get color() {
        const spec = colorSpecOf(entry);
        if (!spec) return undefined;
        const theme = chartTheme(chart);
        return theme ? resolveThemeColor(spec, theme) : spec;
      },
      get colorSpec() {
        return colorSpecOf(entry);
      },
      get removed() {
        return entry.removed;
      },
      setVisible(visible: boolean) {
        if (!entry.removed) entry.series.setVisible(visible);
      },
      remove() {
        removeEntry(entry);
      },
    };
  }

  // ------ Public API ------

  function add(
    specOrId: string | IndicatorSpec,
    maybeOptions?: AddIndicatorOptions,
  ): IndicatorHandle {
    assertConnected();

    // Normalize overloaded arguments
    const presetId = typeof specOrId === "string" ? specOrId : specOrId.presetId;
    const options = typeof specOrId === "string" ? maybeOptions : specOrId.options;

    const preset = presets[presetId];
    if (!preset) {
      const keys = Object.keys(presets);
      if (keys.length === 0) {
        throw new Error(
          `Unknown indicator preset: "${presetId}". No presets are registered — pass them via connectIndicators({ presets: indicatorPresets }).`,
        );
      }
      const suggestion = suggestPresetId(presetId, presets);
      throw new Error(
        suggestion
          ? `Unknown indicator preset: "${presetId}". Did you mean "${suggestion}"? (${keys.length} presets registered)`
          : `Unknown indicator preset: "${presetId}". No close match among ${keys.length} registered presets (e.g. ${keys
              .slice(0, 5)
              .map((k) => `"${k}"`)
              .join(
                ", ",
              )}). Preset ids are the keys of the registry passed to connectIndicators({ presets }).`,
      );
    }

    // Split series / snapshotName override from param overrides
    const {
      series: seriesOverrides,
      snapshotName: userSnapshotName,
      ...paramOverrides
    } = options ?? {};
    const params = { ...preset.defaultParams, ...paramOverrides };
    const baseSnapshotName = userSnapshotName ?? resolveSnapshotName(preset, params);

    // Identity policy:
    // - Explicit `userSnapshotName`: caller asked for this exact id, so a
    //   collision is a caller bug. Throw with a clear migration hint.
    // - Derived (preset-default) name: collisions are normal when the host
    //   wants multiple instances of the same preset (different colors, fast/
    //   slow pairs at the same period, etc.). Auto-suffix with `#2`, `#3`,
    //   … so the boilerplate isn't pushed onto every host.
    let snapshotName = baseSnapshotName;
    if (active.has(snapshotName)) {
      if (userSnapshotName !== undefined) {
        const existing = active.get(snapshotName);
        throw new Error(
          `Indicator snapshotName "${snapshotName}" is already added (preset="${existing?.presetId}"). The id was set explicitly via { snapshotName: ... } so it must be unique — pick a different value, or remove the existing one first.`,
        );
      }
      let suffix = 2;
      while (active.has(`${baseSnapshotName}#${suffix}`)) suffix++;
      snapshotName = `${baseSnapshotName}#${suffix}`;
    }

    // Determine if this indicator can stream
    const canStream = mode === "live" && !!preset.createFactory;
    const staticOnly = mode === "live" && !preset.createFactory;

    // Compute initial data (backfill) from the connection-owned canonical
    // view. In live mode this was already deduplicated against the live
    // source's seed at construction; in static mode it's `options.candles`
    // (or whatever the host last passed to `recompute()`). Done before the
    // registration below: a preset may refuse its params here by throwing,
    // and the live source must not keep an indicator that was never added.
    const historyData =
      _runningHistory.length > 0 ? computeData(preset, params, _runningHistory) : [];

    // Register on live source. The instance it makes is kept for the
    // values some indicators give ahead of the last bar (`future()`).
    const stream: NonNullable<ActiveEntry["stream"]> = {};
    if (canStream && liveSource?.addIndicator) {
      const factory = preset.createFactory?.(params);
      if (factory) {
        // Pass the history on: some factories settle their parameters from
        // it (Pivot Points' period "auto"), as their batch functions do.
        const warm = warmUp(factory);
        liveSource.addIndicator(
          snapshotName,
          (state, history) => {
            let instance = factory(state, history);
            // A factory that does not restore from a state starts empty:
            // warm it up on the same bars instead. Without a state (one the
            // source takes as none), the source has warmed it up already.
            if (warm?.state && state === warm.state && instance.count !== warm.count) {
              instance = factory(undefined, warm.done);
              for (const candle of warm.done) instance.next(candle);
            }
            stream.instance = instance;
            return instance;
          },
          warm?.state,
        );
      }
    }

    // Build series config. A computed series tagged with a label (e.g.
    // "SMA(20)") names itself; an untagged one falls back to the preset's
    // label rather than the generic "Indicator".
    const series = buildSeriesConfig(preset.meta, snapshotName, params, seriesOverrides, presetId);
    if (series.label === undefined && !hasOwnLabel(historyData) && preset.meta.label) {
      series.label = preset.meta.label;
    }

    // Mount on chart
    const seriesHandle = chart.addIndicator(historyData, series);

    // Push current forming candle value in live mode
    if (canStream && liveSource?.candle) {
      const value = resolveValue(liveSource.snapshot, snapshotName);
      const future = futureAhead(stream, liveSource.candle);
      seriesHandle.update({ time: liveSource.candle.time, value }, future ? { future } : undefined);
    }

    const entry: ActiveEntry = {
      series: seriesHandle,
      presetId,
      params,
      snapshotName,
      staticOnly,
      handle: null as unknown as IndicatorHandle,
      color: seriesHandle.config?.color,
      removed: false,
      stream,
    };
    entry.handle = createHandle(entry);

    active.set(snapshotName, entry);
    return entry.handle;
  }

  function remove(target: string | IndicatorHandle): void {
    assertConnected();

    // Handle direct pass-through
    if (typeof target !== "string") {
      removeEntry(findEntryByHandle(target));
      return;
    }

    // 1. snapshotName match → single instance
    const bySnap = active.get(target);
    if (bySnap) {
      removeEntry(bySnap);
      return;
    }

    // 2. preset id fallback → remove ALL matching instances
    const matching: ActiveEntry[] = [];
    for (const entry of active.values()) {
      if (entry.presetId === target) matching.push(entry);
    }
    for (const entry of matching) removeEntry(entry);
    // Silent no-op if nothing matched (preserves previous behavior)
  }

  function findEntryByHandle(handle: IndicatorHandle): ActiveEntry {
    // Look up by snapshotName (O(1)) and verify handle identity
    const entry = active.get(handle.snapshotName);
    if (entry && entry.handle === handle) return entry;
    // Handle may have been removed, or belongs to a different connection.
    // Return a sentinel disposed entry so removeEntry is a no-op.
    return {
      series: handle.series,
      presetId: handle.presetId,
      params: handle.params as Record<string, unknown>,
      snapshotName: handle.snapshotName,
      staticOnly: false,
      handle,
      color: handle.colorSpec,
      removed: true,
    };
  }

  function list(): ReadonlyArray<IndicatorHandle> {
    const out: IndicatorHandle[] = [];
    for (const entry of active.values()) out.push(entry.handle);
    return out;
  }

  function listByPreset(presetId: string): ReadonlyArray<IndicatorHandle> {
    const out: IndicatorHandle[] = [];
    for (const entry of active.values()) {
      if (entry.presetId === presetId) out.push(entry.handle);
    }
    return out;
  }

  function get(snapshotName: string): IndicatorHandle | undefined {
    return active.get(snapshotName)?.handle;
  }

  function recompute(candles: readonly SourceCandle[]): void {
    assertConnected();
    // Replace the canonical view permanently. Subsequent candleComplete
    // events append onto this; subsequent add() calls backfill from this.
    _runningHistory.splice(0, _runningHistory.length, ...candles);

    for (const entry of active.values()) {
      const preset = presets[entry.presetId];
      if (!preset) continue;

      const newData = computeData(preset, entry.params, _runningHistory);
      entry.series.setData(newData);
    }
  }

  function disconnect(): void {
    if (!_connected) return;

    unsubTick?.();
    unsubComplete?.();

    for (const entry of active.values()) {
      if (entry.removed) continue;
      entry.removed = true;
      entry.series.remove();
      if (!entry.staticOnly && liveSource?.removeIndicator) {
        liveSource.removeIndicator(entry.snapshotName);
      }
    }
    active.clear();
    _connected = false;
  }

  return {
    add,
    remove,
    list,
    listByPreset,
    get,
    recompute,
    disconnect,
    get connected() {
      return _connected;
    },
    get mode() {
      return mode;
    },
  };
}

// ============================================
// Internal helpers
// ============================================

/**
 * Merge two candle arrays by `time`, deduplicating collisions. Bars from `b`
 * take precedence on conflict — used at construction time so the live source's
 * view of a shared bar wins over the host's seed copy. Returns a new array
 * sorted by `time` ascending.
 */
function mergeByTime(a: readonly SourceCandle[], b: readonly SourceCandle[]): SourceCandle[] {
  if (a.length === 0) return [...b];
  if (b.length === 0) return [...a];
  const seen = new Map<number, SourceCandle>();
  for (const c of a) seen.set(c.time, c);
  for (const c of b) seen.set(c.time, c);
  return [...seen.values()].sort((x, y) => x.time - y.time);
}

/**
 * The live-mode history: `candles` merged with the source's completed
 * candles. When the connection primes the chart from the source
 * (`initHistory`), the chart shows the source's completed candles and its
 * forming one, and a candle after those is a bar the chart does not have
 * yet (a replay's queue, for one): it is left out, or every indicator
 * computed from the history would read prices still to come. When the host
 * primes the chart itself, its candles are the history, kept whole even if
 * the source lags behind them.
 */
function liveHistory(
  candles: readonly SourceCandle[],
  source: LiveSource,
  initHistory: boolean,
): SourceCandle[] {
  const merged = mergeByTime(candles, source.completedCandles);
  if (!initHistory) return merged;
  const done = source.completedCandles;
  const last = source.candle?.time ?? done[done.length - 1]?.time;
  if (last === undefined) return merged;
  let end = merged.length;
  while (end > 0 && merged[end - 1].time > last) end--;
  if (end < merged.length) {
    console.warn(
      `[@trendcraft/chart] connectIndicators: left ${merged.length - end} candle(s) after the live source's latest candle out of the history; the chart does not have them yet. Pass only the candles the source has reached (for a replay, its seed candles), or prime the chart yourself with initHistory: false.`,
    );
    merged.length = end;
  }
  return merged;
}

/**
 * Append a candle to a chronologically-ordered array, or replace the entry
 * that shares its `time` (handles re-emit / late-correction without
 * duplicating the bar). A candle older than the last entry with no entry of
 * its own is left out, so the history stays in time order.
 */
function appendOrReplaceByTime(arr: SourceCandle[], candle: SourceCandle): void {
  const last = arr[arr.length - 1];
  if (!last || candle.time > last.time) {
    arr.push(candle);
    return;
  }
  for (let i = arr.length - 1; i >= 0 && arr[i].time >= candle.time; i--) {
    if (arr[i].time === candle.time) {
      arr[i] = candle;
      return;
    }
  }
}

/** Whether a computed series carries its own `__meta.label` */
function hasOwnLabel(data: unknown): boolean {
  const label = (data as { __meta?: { label?: unknown } } | null)?.__meta?.label;
  return typeof label === "string" && label.length > 0;
}
