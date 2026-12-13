/**
 * Per-bar primitive data placed on the chart's candles by time.
 */

import type { DataLayer } from "./data-layer";

type Timed = { readonly time: number };

const cache = new WeakMap<
  object,
  { layer: DataLayer; version: number; length: number; aligned: readonly (Timed | undefined)[] }
>();

/**
 * `data` re-indexed so that entry `i` belongs to the chart's candle `i`:
 * each item goes to the candle with its time, items with no such candle are
 * left out, and candles with no item get `undefined`. Returns `data` itself
 * when it is already laid out that way, or when the chart has no candles.
 *
 * Primitives draw per-bar data by candle index; data computed on a slice of
 * the candles, or on a live history that has lost its oldest bars, would
 * otherwise start at the first bar instead of at its own time. The result
 * is cached per array until the chart's data or the array's length
 * changes. The arrays are treated as immutable: replace an array rather
 * than editing its items in place, or the cached result goes stale (an
 * append, which changes the length, is picked up).
 *
 * @example
 * ```ts
 * const layer = new DataLayer();
 * layer.setCandles([
 *   { time: 1, open: 1, high: 1, low: 1, close: 1, volume: 0 },
 *   { time: 2, open: 1, high: 1, low: 1, close: 1, volume: 0 },
 * ]);
 * alignToCandles([{ time: 2, value: "a" }], layer); // [undefined, { time: 2, value: "a" }]
 * ```
 */
export function alignToCandles<T extends Timed>(
  data: readonly T[],
  dataLayer: DataLayer,
): readonly (T | undefined)[] {
  const hit = cache.get(data);
  const version = dataLayer.version;
  if (hit && hit.layer === dataLayer && hit.version === version && hit.length === data.length) {
    return hit.aligned as readonly (T | undefined)[];
  }

  const candles = dataLayer.candles;
  const n = candles.length;
  // Without candles nothing is drawn; keep the data as it is.
  let same = n === 0 || data.length === n;
  for (let i = 0; same && i < n; i++) {
    if (data[i]?.time !== candles[i].time) same = false;
  }
  let aligned: readonly (T | undefined)[] = data;
  if (!same) {
    const out: (T | undefined)[] = new Array(n);
    for (const item of data) {
      if (!item) continue;
      const idx = dataLayer.indexAtTime(item.time);
      if (idx < n && candles[idx].time === item.time) out[idx] = item;
    }
    aligned = out;
  }
  cache.set(data, { layer: dataLayer, version, length: data.length, aligned });
  return aligned;
}
