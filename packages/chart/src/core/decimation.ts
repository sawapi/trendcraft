/**
 * Data Decimation — Reduces data points for performance at low zoom levels.
 *
 * LTTB (Largest Triangle Three Buckets): Preserves visual shape of line data.
 * Candle bucketing: Merges multiple candles into one when pixel density is too high.
 */

import type { CandleData, DataPoint } from "./types";

/**
 * LTTB decimation result. `originalIndices[i]` is the input-array index the
 * selected point at `points[i]` came from — callers use it to compute screen
 * x coordinates against the unmodified timeScale so the line aligns with
 * non-decimated overlays.
 */
export type DecimatedPoints<T> = {
  readonly points: readonly DataPoint<T>[];
  readonly originalIndices: Int32Array;
};

/**
 * Candle bucketing result. `originalIndices[i]` is the center original-array
 * index that bucket `i` represents. Used for screen-x alignment with
 * non-decimated indicators.
 */
export type DecimatedCandles = {
  readonly candles: readonly CandleData[];
  readonly originalIndices: Int32Array;
};

/**
 * LTTB (Largest Triangle Three Buckets) algorithm.
 * Reduces a series of points to at most about `targetCount` (never more than
 * `targetCount + 1`) while preserving visual shape.
 *
 * Null (or undefined) values make gaps. A gap of at least
 * `2 * data.length / targetCount` points (about two output points wide) is
 * kept: the stretches either side are decimated separately, each with a
 * share of `targetCount` proportional to its length, and one null point is
 * kept between them, so the line breaks there instead of being bridged by a
 * straight segment. Shorter gaps are too narrow to show at this density;
 * the stretches either side are decimated as one, joined across the gap.
 * The threshold bounds the number of stretches, and with it the output.
 *
 * @param data - Input data points (must be sorted by time)
 * @param targetCount - Desired number of output points
 * @param indexOffset - Added to every `originalIndices` entry so callers who
 *        pass a slice can recover the absolute index in their coordinate
 *        space. Defaults to 0.
 * @returns Decimated points and a parallel array of their original indices
 *        (shifted by `indexOffset`).
 *
 * @example
 * ```ts
 * const line: DataPoint<number | null>[] = [{ time: 0, value: 1 }, { time: 1, value: null }];
 * const { points, originalIndices } = lttb(line, 800);
 * ```
 */
export function lttb(
  data: readonly DataPoint<number | null>[],
  targetCount: number,
  indexOffset = 0,
): DecimatedPoints<number | null> {
  const valid: number[] = [];
  for (let i = 0; i < data.length; i++) {
    const v = data[i]?.value;
    if (v !== null && v !== undefined) valid.push(i);
  }

  if (valid.length <= targetCount || targetCount < 3) {
    const points = data.slice() as DataPoint<number | null>[];
    const originalIndices = new Int32Array(points.length);
    for (let i = 0; i < points.length; i++) originalIndices[i] = i + indexOffset;
    return { points, originalIndices };
  }

  // Stretches as [from, to) ranges of `valid`, split at the gaps wide
  // enough to keep. At most targetCount / 2 + 1 of them.
  const minGap = Math.ceil((2 * data.length) / targetCount);
  const cuts: number[] = [0];
  for (let k = 1; k < valid.length; k++) {
    if (valid[k] - valid[k - 1] - 1 >= minGap) cuts.push(k);
  }
  cuts.push(valid.length);
  const stretches = cuts.length - 1;

  // One null per kept gap; the rest of the target goes to points, one per
  // stretch at least, the remainder in proportion to length.
  const budget = Math.max(stretches, targetCount - (stretches - 1));
  const spare = budget - stretches;
  const extra = valid.length - stretches;

  const selected: number[] = [];
  for (let r = 0; r < stretches; r++) {
    const from = cuts[r];
    const to = cuts[r + 1];
    // Keep the first null of the gap before this stretch as a line break.
    if (r > 0) selected.push(valid[from - 1] + 1);
    const share = 1 + (extra > 0 ? Math.floor(((to - from - 1) * spare) / extra) : 0);
    lttbRun(data, valid, from, to, share, selected);
  }

  const points: DataPoint<number | null>[] = new Array(selected.length);
  const originalIndices = new Int32Array(selected.length);
  for (let i = 0; i < selected.length; i++) {
    points[i] = data[selected[i]];
    originalIndices[i] = selected[i] + indexOffset;
  }
  return { points, originalIndices };
}

/**
 * LTTB over the non-null points `valid[from..to)` (data indices, used as x),
 * appending the chosen data indices to `out`. Keeps every point when there
 * are no more than `target`, the first and last when `target` is 2, and the
 * first alone when it is 1.
 */
function lttbRun(
  data: readonly DataPoint<number | null>[],
  valid: readonly number[],
  from: number,
  to: number,
  target: number,
  out: number[],
): void {
  const len = to - from;
  if (len <= target) {
    for (let k = from; k < to; k++) out.push(valid[k]);
    return;
  }
  out.push(valid[from]);
  if (target === 1) return;
  const y = (k: number) => data[valid[k]].value as number;

  const bucketSize = (len - 2) / (target - 2);
  let prev = from;

  for (let bucket = 1; bucket < target - 1; bucket++) {
    const bucketStart = from + Math.floor((bucket - 1) * bucketSize) + 1;
    const bucketEnd = Math.min(from + Math.floor(bucket * bucketSize) + 1, to - 1);

    // Next bucket average (for triangle area calculation)
    const nextBucketStart = from + Math.floor(bucket * bucketSize) + 1;
    const nextBucketEnd = Math.min(from + Math.floor((bucket + 1) * bucketSize) + 1, to);
    let avgX = 0;
    let avgY = 0;
    let nextCount = 0;
    for (let k = nextBucketStart; k < nextBucketEnd; k++) {
      avgX += valid[k];
      avgY += y(k);
      nextCount++;
    }
    if (nextCount > 0) {
      avgX /= nextCount;
      avgY /= nextCount;
    }

    // Find point in current bucket with largest triangle area
    let maxArea = -1;
    let maxIdx = bucketStart;
    const prevX = valid[prev];
    const prevY = y(prev);

    for (let k = bucketStart; k < bucketEnd; k++) {
      const area = Math.abs((prevX - avgX) * (y(k) - prevY) - (prevX - valid[k]) * (avgY - prevY));
      if (area > maxArea) {
        maxArea = area;
        maxIdx = k;
      }
    }

    out.push(valid[maxIdx]);
    prev = maxIdx;
  }

  // Always keep last point
  out.push(valid[to - 1]);
}

/**
 * Decimate candles by merging multiple candles into OHLCV buckets.
 * Used when bar spacing is less than 1px (too many candles per pixel).
 *
 * @param candles - Input candles
 * @param startIndex - First visible index
 * @param endIndex - Last visible index (exclusive)
 * @param maxBars - Maximum number of output bars
 * @returns Decimated candles (or original slice if already small enough)
 */
export function decimateCandles(
  candles: readonly CandleData[],
  startIndex: number,
  endIndex: number,
  maxBars: number,
): DecimatedCandles {
  // Clamp the requested range to the actual data length. The viewport can lag
  // a setCandles call by a frame (or be set programmatically past the data),
  // and reading `candles[bStart].open` blindly would crash on an undefined.
  const safeStart = Math.max(0, Math.min(startIndex, candles.length));
  const safeEnd = Math.max(safeStart, Math.min(endIndex, candles.length));
  const count = safeEnd - safeStart;
  if (count === 0) {
    return { candles: [], originalIndices: new Int32Array(0) };
  }
  if (count <= maxBars || maxBars <= 0) {
    const result = candles.slice(safeStart, safeEnd) as CandleData[];
    const originalIndices = new Int32Array(result.length);
    for (let i = 0; i < result.length; i++) originalIndices[i] = safeStart + i;
    return { candles: result, originalIndices };
  }

  const bucketSize = count / maxBars;
  const result: CandleData[] = [];
  const originalIndices = new Int32Array(maxBars);

  for (let b = 0; b < maxBars; b++) {
    const bStart = safeStart + Math.floor(b * bucketSize);
    const bEnd = Math.min(safeStart + Math.floor((b + 1) * bucketSize), safeEnd);

    const open = candles[bStart].open;
    let high = Number.NEGATIVE_INFINITY;
    let low = Number.POSITIVE_INFINITY;
    const close = candles[bEnd - 1].close;
    let volume = 0;
    const time = candles[bStart].time;

    for (let i = bStart; i < bEnd; i++) {
      const c = candles[i];
      if (c.high > high) high = c.high;
      if (c.low < low) low = c.low;
      volume += c.volume;
    }

    result.push({ time, open, high, low, close, volume });
    // Bucket center — anchors the rendered candle at the visual midpoint of
    // the bars it summarizes.
    originalIndices[b] = Math.floor((bStart + bEnd - 1) / 2);
  }

  return { candles: result, originalIndices };
}

/**
 * Determine if decimation is needed based on bar spacing.
 * Returns the target point count, or 0 if no decimation needed.
 */
export function getDecimationTarget(
  dataCount: number,
  pixelWidth: number,
  minPixelsPerPoint = 1,
): number {
  const maxPoints = Math.floor(pixelWidth / minPixelsPerPoint);
  if (dataCount <= maxPoints) return 0;
  return maxPoints;
}
