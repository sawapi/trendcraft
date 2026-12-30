/**
 * DataLayer — Central time-series data store for the chart.
 * Manages candles, indicator series, signals, and trades.
 */

import type { IntrospectionRule } from "./series-registry";
import { defaultRegistry } from "./series-registry";
import type {
  CandleData,
  DataPoint,
  Drawing,
  SeriesConfig,
  SeriesHandle,
  SeriesType,
  SeriesUpdateOptions,
  SignalMarker,
  TimeframeOverlay,
  TradeMarker,
} from "./types";

export class DataLayer {
  /**
   * The candles are flat bars made from close-only `{ time, value }` points.
   * @internal
   */
  closeOnly = false;
  private _nextSeriesId = 1;
  private _candles: CandleData[] = [];
  private _series: Map<string, InternalSeries> = new Map();
  private _signals: SignalMarker[] = [];
  private _trades: TradeMarker[] = [];
  private _drawings: Map<string, Drawing> = new Map();
  private _timeframes: Map<string, TimeframeOverlay> = new Map();
  private _backtestResult: import("./types").BacktestResultData | null = null;
  private _patterns: import("./types").ChartPatternSignal[] = [];
  private _scores: DataPoint<number | null>[] = [];
  private _timeToIndex = new Map<number, number>();
  private _dirty = true;
  /** Monotonic counter incremented on every data mutation — used by render caches */
  private _version = 0;
  /** Maximum candles to retain (null = unlimited) */
  private _maxCandles: number | null = null;
  private _onChange: (() => void) | null = null;
  private _onPaneEmpty: ((paneId: string) => void) | null = null;
  private _onWarn: ((message: string) => void) | null = null;
  private _onSeriesRemoved: ((id: string) => void) | null = null;

  /** Register a callback for data changes */
  setOnChange(cb: () => void): void {
    this._onChange = cb;
  }

  /** Register a callback when a pane has no series left (visible or hidden) */
  setOnPaneEmpty(cb: (paneId: string) => void): void {
    this._onPaneEmpty = cb;
  }

  /** Register a callback for diagnostic warnings (e.g. duplicate timestamps) */
  setOnWarn(cb: (message: string) => void): void {
    this._onWarn = cb;
  }

  /**
   * Register a callback fired when a series is removed via its handle.
   * Every removal path (host `handle.remove()`, connectIndicators teardown,
   * bulk cleanup) funnels through the handle, so this hook sees them all.
   */
  setOnSeriesRemoved(cb: (id: string) => void): void {
    this._onSeriesRemoved = cb;
  }

  /** Set maximum candle count. Older candles are trimmed when exceeded. */
  setMaxCandles(max: number | null): void {
    this._maxCandles = max;
  }

  private markDirty(): void {
    this._dirty = true;
    this._version++;
    this._onChange?.();
  }

  /** Current data version — incremented on every mutation */
  get version(): number {
    return this._version;
  }

  /** Whether any series, hidden ones included, is assigned to `paneId`. */
  hasSeriesInPane(paneId: string): boolean {
    return [...this._series.values()].some((s) => s.paneId === paneId);
  }

  private checkPaneEmpty(paneId: string): void {
    // Count hidden series too: the pane is torn down for good, and a hidden
    // series still assigned to it could never be shown again.
    if (!this.hasSeriesInPane(paneId)) {
      this._onPaneEmpty?.(paneId);
    }
  }

  get dirty(): boolean {
    return this._dirty;
  }

  clearDirty(): void {
    this._dirty = false;
  }

  // ---- Candles ----

  get candles(): readonly CandleData[] {
    return this._candles;
  }

  get candleCount(): number {
    return this._candles.length;
  }

  setCandles(candles: CandleData[]): void {
    const copy = candles.slice();
    // Only sort if not already sorted (O(n) check vs O(n log n) sort)
    if (!isSorted(copy)) {
      copy.sort((a, b) => a.time - b.time);
    }
    // Trim to maxCandles (keep newest)
    if (this._maxCandles && copy.length > this._maxCandles) {
      copy.splice(0, copy.length - this._maxCandles);
    }
    this._candles = copy;
    this._rebuildTimeIndex();
    this.markDirty();
  }

  updateCandle(candle: CandleData): void {
    const len = this._candles.length;
    if (len > 0 && this._candles[len - 1].time === candle.time) {
      // Update last candle in place
      this._candles[len - 1] = candle;
    } else {
      // Append new candle
      const prev = this._candles[len - 1]?.time;
      this._candles.push(candle);
      this._timeToIndex.set(candle.time, this._candles.length - 1);
      // Trim oldest candles if exceeding maxCandles
      if (this._maxCandles && this._candles.length > this._maxCandles) {
        const excess = this._candles.length - this._maxCandles;
        this._candles.splice(0, excess);
        this._rebuildTimeIndex();
      }
      // A point that waited after the last candle for a bar that turned out
      // to have another time now sits between two candles: it goes. The
      // series lose the bars the candles lost, so they stay on them.
      const after = prev ?? 1 / 0;
      for (const s of this._series.values()) {
        const kept = s.data.filter((p) => p.time <= after || p.time >= candle.time);
        const drop = this._excessPoints(kept);
        if (kept.length === s.data.length && drop === 0) continue;
        s.data = kept.slice(drop);
        changed(s);
      }
    }
    this.markDirty();
  }

  /** Get time value by candle index */
  timeAt(index: number): number | undefined {
    return this._candles[index]?.time;
  }

  /** Binary search for candle index by time */
  indexAtTime(time: number): number {
    const candles = this._candles;
    let lo = 0;
    let hi = candles.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (candles[mid].time < time) lo = mid + 1;
      else if (candles[mid].time > time) hi = mid - 1;
      else return mid;
    }
    return lo;
  }

  // ---- Indicator Series ----

  /**
   * @param future - Values for the bar slots after the series' last point
   *   (see {@link futureOf}); read from `data` when omitted. A caller that
   *   copies `data` first (candle alignment) passes the original's.
   */
  addSeries<T>(
    data: DataPoint<T>[],
    config: SeriesConfig,
    resolvedType: SeriesType,
    future: readonly unknown[] | undefined = futureOf(data),
  ): SeriesHandle {
    const id = `s${this._nextSeriesId++}`;
    let seriesData = data as DataPoint<unknown>[];
    const drop = this._excessPoints(seriesData);
    if (drop > 0) seriesData = seriesData.slice(drop);
    const rule = defaultRegistry.detect(seriesData);
    const internal: InternalSeries = {
      id,
      paneId: config.pane ?? "main",
      scaleId: config.scaleId ?? "right",
      type: resolvedType,
      config: { ...config },
      data: seriesData,
      visible: config.visible !== false,
      _rule: rule,
      _future: cloudFuture(rule, future),
    };
    this._series.set(id, internal);
    this.markDirty();
    // setData warns once per series when no point lands on a candle.
    let warnedNoMatch = false;

    const handle: SeriesHandle = {
      id,
      // `internal.config` is mutated in-place by the chart after this handle
      // is returned (notably by the palette-rotation pass in canvas-chart).
      // Using a getter + closure keeps the handle in sync without snapshotting
      // stale values.
      get config() {
        return internal.config;
      },
      update: (point: DataPoint, options?: SeriesUpdateOptions) => {
        const s = this._series.get(id);
        if (!s) return;
        const arr = s.data;
        const last = arr[arr.length - 1];
        const idx = this._timeToIndex.get(point.time);
        const lastCandle = this._candles[this._candles.length - 1]?.time;
        if (last && point.time <= last.time) {
          // A point at a time the series has replaces it; one at an earlier
          // time the series has no point for is ignored.
          let i = arr.length - 1;
          while (i > 0 && arr[i].time > point.time) i--;
          if (arr[i].time !== point.time) return;
          arr[i] = point;
        } else if (
          idx === undefined &&
          lastCandle !== undefined &&
          (point.time < lastCandle || (last && last.time > lastCandle))
        ) {
          // A time between two candles has no bar to go to. A point after
          // the last candle waits for its bar; a newer one takes its place,
          // so points for bars yet to come stay one.
          if (point.time < lastCandle) return;
          arr[arr.length - 1] = point;
        } else {
          const before = arr.length;
          // A bar the series skipped stays empty, so the point lands on the
          // candle with its time (when the series sits on the candles).
          if (idx !== undefined && (!last || this._candles[before - 1]?.time === last.time)) {
            for (let k = before; k < idx; k++)
              arr.push({ time: this._candles[k].time, value: null });
          }
          arr.push(point);
          // Without new values ahead, the first ones were these bars', which
          // the series now holds itself; the rest stay where they were in time.
          if (s._future && !options?.future) {
            const added = arr.length - before;
            s._future = s._future.length > added ? s._future.slice(added) : undefined;
          }
          const drop = this._excessPoints(arr);
          if (drop > 0) arr.splice(0, drop);
        }
        // Re-detect rule if initially null (e.g. series created with [])
        if (s._rule === null && point.value != null) {
          s._rule = defaultRegistry.detect(s.data);
        }
        if (options?.future) {
          s._future = cloudFuture(s._rule, options.future.length > 0 ? options.future : undefined);
        }
        changed(s);
        this.markDirty();
      },
      setData: <U>(newData: DataPoint<U>[]) => {
        const s = this._series.get(id);
        if (!s) return;
        // Place each point at the bar with its time, as addIndicator does: a
        // series computed on part of the candles, or on a history that has
        // since lost its oldest bars, must not start at the first bar.
        let trimmed = this._alignedOrSame(newData as DataPoint<unknown>[]);
        if (
          !warnedNoMatch &&
          newData.length > 0 &&
          this._candles.length > 0 &&
          !this._anyAtCandle(newData)
        ) {
          warnedNoMatch = true;
          this._onWarn?.(
            `setData: none of the ${newData.length} points has the time of a candle, so none is drawn. Use the candles' times (in the same unit) for the points.`,
          );
        }
        const drop = this._excessPoints(trimmed);
        if (drop > 0) trimmed = trimmed.slice(drop);
        s.data = trimmed;
        s._rule = defaultRegistry.detect(trimmed);
        s._future = cloudFuture(s._rule, futureOf(newData));
        changed(s);
        this.markDirty();
      },
      setVisible: (v: boolean) => {
        const s = this._series.get(id);
        if (!s) return;
        s.visible = v;
        this.markDirty();
      },
      remove: () => {
        const s = this._series.get(id);
        const paneId = s?.paneId;
        this._series.delete(id);
        this.markDirty();
        // Only notify when the series actually existed — repeat remove()
        // calls on the same handle stay silent (idempotent from the
        // listener's point of view).
        if (s) this._onSeriesRemoved?.(id);
        if (paneId) this.checkPaneEmpty(paneId);
      },
    };
    return handle;
  }

  getVisibleSeries(): InternalSeries[] {
    const result: InternalSeries[] = [];
    for (const s of this._series.values()) {
      if (s.visible) result.push(s);
    }
    return result;
  }

  getAllSeries(): InternalSeries[] {
    return [...this._series.values()];
  }

  /** Get all series assigned to a specific pane */
  getSeriesForPane(paneId: string): InternalSeries[] {
    const result: InternalSeries[] = [];
    for (const s of this._series.values()) {
      if (s.visible && s.paneId === paneId) result.push(s);
    }
    return result;
  }

  /**
   * The series of a pane that shows nothing because all of them are hidden;
   * empty for any other pane. The candles, the volume bars and a backtest's
   * equity curve are content of their own, so their panes never count.
   * @internal
   */
  getHiddenPaneSeries(paneId: string): InternalSeries[] {
    if (paneId === "main" || paneId === "volume") return [];
    if (paneId === "equity" && this._backtestResult) return [];
    const all = this.getAllSeries().filter((s) => s.paneId === paneId);
    return all.some((s) => s.visible) ? [] : all;
  }

  /** Get series assigned to a specific pane and scale */
  getSeriesForScale(paneId: string, scaleId: "left" | "right"): InternalSeries[] {
    const result: InternalSeries[] = [];
    for (const s of this._series.values()) {
      if (s.visible && s.paneId === paneId && s.scaleId === scaleId) result.push(s);
    }
    return result;
  }

  /**
   * Bar slots after the last candle that the visible series' values ahead
   * reach (0 when none has any). A hidden series draws nothing there, so it
   * keeps no room.
   */
  futureSlots(): number {
    // Without candles there is no last bar to count from (a series added
    // first is not aligned to any yet).
    if (this._candles.length === 0) return 0;
    let n = 0;
    for (const s of this._series.values()) {
      if (!s._future || !s.visible) continue;
      n = Math.max(n, lastValueIndex(s.data) + 1 + s._future.length - this._candles.length);
    }
    return n;
  }

  /** Check if a pane has any series on a given scale */
  hasSeriesOnScale(paneId: string, scaleId: "left" | "right"): boolean {
    for (const s of this._series.values()) {
      if (s.visible && s.paneId === paneId && s.scaleId === scaleId) return true;
    }
    return false;
  }

  // ---- Signals ----

  get signals(): readonly SignalMarker[] {
    return this._signals;
  }

  setSignals(signals: SignalMarker[]): void {
    this._signals = signals;
    this.markDirty();
  }

  // ---- Trades ----

  get trades(): readonly TradeMarker[] {
    return this._trades;
  }

  setTrades(trades: TradeMarker[]): void {
    this._trades = trades;
    this.markDirty();
  }

  // ---- Drawings ----

  get drawings(): readonly Drawing[] {
    return [...this._drawings.values()];
  }

  addDrawing(drawing: Drawing): void {
    this._drawings.set(drawing.id, drawing);
    this.markDirty();
  }

  removeDrawing(id: string): void {
    this._drawings.delete(id);
    this.markDirty();
  }

  getDrawings(): Drawing[] {
    return [...this._drawings.values()];
  }

  // ---- Timeframe Overlays ----

  get timeframes(): readonly TimeframeOverlay[] {
    return [...this._timeframes.values()];
  }

  addTimeframe(overlay: TimeframeOverlay): void {
    this._timeframes.set(overlay.id, overlay);
    this.markDirty();
  }

  removeTimeframe(id: string): void {
    this._timeframes.delete(id);
    this.markDirty();
  }

  // ---- Backtest Result ----

  get backtestResult(): import("./types").BacktestResultData | null {
    return this._backtestResult;
  }

  setBacktestResult(result: import("./types").BacktestResultData | null): void {
    this._backtestResult = result;
    this.markDirty();
  }

  // ---- Patterns ----

  get patterns(): readonly import("./types").ChartPatternSignal[] {
    return this._patterns;
  }

  setPatterns(patterns: import("./types").ChartPatternSignal[]): void {
    this._patterns = patterns;
    this.markDirty();
  }

  // ---- Scores ----

  get scores(): readonly DataPoint<number | null>[] {
    return this._scores;
  }

  setScores(scores: DataPoint<number | null>[]): void {
    this._scores = scores;
    this.markDirty();
  }
  // ---- Time Index ----

  private _rebuildTimeIndex(): void {
    this._timeToIndex.clear();
    const candles = this._candles;
    for (let i = 0; i < candles.length; i++) {
      const time = candles[i].time;
      if (this._timeToIndex.has(time)) {
        this._onWarn?.(
          `Duplicate timestamp ${time} at index ${i} (overwrites index ${this._timeToIndex.get(time)})`,
        );
      }
      this._timeToIndex.set(time, i);
    }
  }

  /**
   * `series` placed on the candles by time for `setData`: a point at a
   * candle's time goes to that candle's index, and points after the last
   * candle follow it in order, ready for the bars still to come (a live
   * source can complete a bar before the chart receives it). Returns
   * `series` itself when it is already laid out that way, the common case
   * of a series computed on the chart's own candles.
   */
  private _alignedOrSame<T>(series: DataPoint<T>[]): DataPoint<T | null>[] {
    const candles = this._candles;
    const n = candles.length;
    if (n === 0 || series.length === 0) return series;
    const lastTime = candles[n - 1].time;
    let same = series.length >= n && (series.length === n || series[n].time > lastTime);
    for (let i = 0; same && i < n; i++) {
      if (series[i]?.time !== candles[i].time) same = false;
    }
    if (same) return series;
    const aligned = this.alignToCandles(series);
    for (const point of series) {
      if (point.time > lastTime) aligned.push(point);
    }
    return aligned;
  }

  /**
   * How many points to drop from the front of `series` under `maxCandles`:
   * those before the first candle, so the series keeps its place on the
   * candles even with points after the last one, waiting for their bars.
   * Without candles to go by, the points beyond the newest `maxCandles`.
   */
  private _excessPoints(series: readonly DataPoint<unknown>[]): number {
    const max = this._maxCandles;
    if (!max) return 0;
    const first = this._candles[0]?.time;
    if (first === undefined) return Math.max(0, series.length - max);
    let drop = 0;
    while (drop < series.length && series[drop].time < first) drop++;
    return drop;
  }

  /** Whether any point of `series` has the time of a candle (false when empty). */
  private _anyAtCandle(series: readonly DataPoint<unknown>[]): boolean {
    for (const point of series) {
      if (this._timeToIndex.has(point.time)) return true;
    }
    return false;
  }

  /** Align indicator series to candle indices (null-padded to candle length) */
  alignToCandles<T>(series: DataPoint<T>[]): DataPoint<T | null>[] {
    const candles = this._candles;
    if (candles.length === 0 || series.length === 0) return series;

    const aligned: DataPoint<T | null>[] = new Array(candles.length);
    for (let i = 0; i < candles.length; i++) {
      aligned[i] = { time: candles[i].time, value: null };
    }

    for (const point of series) {
      const idx = this._timeToIndex.get(point.time);
      if (idx !== undefined) {
        aligned[idx] = point;
      }
    }

    return aligned;
  }
}

/**
 * The values a series array carries for the bar slots after its last point,
 * as `future` (an `ichimoku()` result's cloud ahead): entry `k` belongs
 * `k + 1` bars after the last point, with no time of its own.
 */
export function futureOf(data: unknown): readonly unknown[] | undefined {
  const future = (data as { future?: unknown } | null)?.future;
  return Array.isArray(future) && future.length > 0 ? future : undefined;
}

/** Values ahead are kept for cloud series, the one kind that draws them. */
function cloudFuture(
  rule: IntrospectionRule | null | undefined,
  future: readonly unknown[] | undefined,
): readonly unknown[] | undefined {
  return rule?.seriesType === "cloud" ? future : undefined;
}

/** Mark a series' data as changed, for the caches that read it. */
function changed(s: InternalSeries): void {
  s._channels = undefined;
  s._dataVersion = (s._dataVersion ?? 0) + 1;
}

/** Index of the last point with a value, or -1 */
export function lastValueIndex(data: readonly DataPoint<unknown>[]): number {
  let i = data.length - 1;
  while (i >= 0 && (data[i]?.value === null || data[i]?.value === undefined)) i--;
  return i;
}

function isSorted(candles: CandleData[]): boolean {
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time < candles[i - 1].time) return false;
  }
  return true;
}

/** Internal series representation */
export type InternalSeries = {
  id: string;
  paneId: string;
  /** Scale assignment: 'right' (default) or 'left' for dual-scale panes */
  scaleId: "left" | "right";
  type: SeriesType;
  config: SeriesConfig;
  data: DataPoint<unknown>[];
  visible: boolean;
  /** Cached introspection rule (set once at addSeries, avoids per-frame detect) */
  _rule?: IntrospectionRule | null;
  /** Cached decomposed channels (invalidated on data change) */
  _channels?: Map<string, (number | null)[]>;
  /** Data length when _channels was computed — used to detect staleness */
  _channelsLen?: number;
  /** The `_future` that _channels was computed with (unset: none) */
  _channelsFuture?: readonly unknown[];
  /**
   * Colour of each channel line, by channel name, as last drawn by the plain
   * multi-line path, so the series badges match the lines. Unset for series
   * drawn any other way.
   */
  _lineColors?: Map<string, string>;
  /** Monotonic counter incremented on every data mutation — used by render caches */
  _dataVersion?: number;
  /**
   * Values for the bar slots after the last point (see `futureOf`), kept
   * for cloud series only. Unset when there are none.
   */
  _future?: readonly unknown[];
};
