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
 * Reduces a series of points to about `targetCount` while preserving visual
 * shape.
 *
 * Null (or undefined) values split the series into runs. Each run is
 * decimated on its own with a share of `targetCount` proportional to its
 * length, and one null point is kept between runs, so a gap in the data
 * stays a gap in the line instead of being bridged by a straight segment.
 * Runs too short to decimate are kept whole, so the result can exceed
 * `targetCount` slightly when the data has many gaps.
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
  // Contiguous runs of non-null values, as [start, end) index pairs.
  const runs: number[] = [];
  let validCount = 0;
  let runStart = -1;
  for (let i = 0; i <= data.length; i++) {
    const v = i < data.length ? data[i]?.value : null;
    if (v !== null && v !== undefined) {
      validCount++;
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      runs.push(runStart, i);
      runStart = -1;
    }
  }

  if (validCount <= targetCount || targetCount < 3) {
    const points = data.slice() as DataPoint<number | null>[];
    const originalIndices = new Int32Array(points.length);
    for (let i = 0; i < points.length; i++) originalIndices[i] = i + indexOffset;
    return { points, originalIndices };
  }

  const selected: number[] = [];
  for (let r = 0; r < runs.length; r += 2) {
    const start = runs[r];
    const end = runs[r + 1];
    // Keep the first null of the gap before this run as a line break.
    if (r > 0) selected.push(runs[r - 1]);
    const len = end - start;
    const share = Math.max(2, Math.round((len * targetCount) / validCount));
    lttbRun(data, start, end, share, selected);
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
 * LTTB over one run of non-null points `data[start..end)`, appending the
 * chosen indices to `out`. Keeps the whole run when it is not longer than
 * `target`, and only its two end points when `target` is 2.
 */
function lttbRun(
  data: readonly DataPoint<number | null>[],
  start: number,
  end: number,
  target: number,
  out: number[],
): void {
  const len = end - start;
  if (len <= target) {
    for (let i = start; i < end; i++) out.push(i);
    return;
  }
  const y = (i: number) => data[i].value as number;

  // Always keep first point
  out.push(start);
  const bucketSize = (len - 2) / (target - 2);
  let prev = start;

  for (let bucket = 1; bucket < target - 1; bucket++) {
    const bucketStart = start + Math.floor((bucket - 1) * bucketSize) + 1;
    const bucketEnd = Math.min(start + Math.floor(bucket * bucketSize) + 1, end - 1);

    // Next bucket average (for triangle area calculation)
    const nextBucketStart = start + Math.floor(bucket * bucketSize) + 1;
    const nextBucketEnd = Math.min(start + Math.floor((bucket + 1) * bucketSize) + 1, end);
    let avgX = 0;
    let avgY = 0;
    let nextCount = 0;
    for (let i = nextBucketStart; i < nextBucketEnd; i++) {
      avgX += i;
      avgY += y(i);
      nextCount++;
    }
    if (nextCount > 0) {
      avgX /= nextCount;
      avgY /= nextCount;
    }

    // Find point in current bucket with largest triangle area
    let maxArea = -1;
    let maxIdx = bucketStart;
    const prevY = y(prev);

    for (let i = bucketStart; i < bucketEnd; i++) {
      const area = Math.abs((prev - avgX) * (y(i) - prevY) - (prev - i) * (avgY - prevY));
      if (area > maxArea) {
        maxArea = area;
        maxIdx = i;
      }
    }

    out.push(maxIdx);
    prev = maxIdx;
  }

  // Always keep last point
  out.push(end - 1);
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
