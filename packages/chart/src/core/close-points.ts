/**
 * Close-only data: `{ time, value }` points in place of candles.
 *
 * The chart stores each point as a flat bar (open = high = low = close), so
 * scales, markers and drawings work on it as on any other bar.
 */

import type { CandleData, DataPoint } from "./types";
import { isObject } from "./validation";

const isPoint = (c: unknown): c is DataPoint<number> =>
  isObject(c) && "value" in c && !("close" in c);

/**
 * Whether the data are close-only points: the first entry with either shape
 * decides. `undefined` when no entry has one.
 */
export function detectCloseOnly(input: readonly unknown[]): boolean | undefined {
  const first = input.find((c) => isObject(c) && ("value" in c || "close" in c));
  return first === undefined ? undefined : isPoint(first);
}

/** The flat bar for a point. Anything else gives a bar that validation rejects. */
export function pointToBar(c: unknown): CandleData {
  const { time, value } = isPoint(c) ? c : { time: Number.NaN, value: Number.NaN };
  return { time, open: value, high: value, low: value, close: value, volume: 0 };
}

/**
 * Whether bar `i` is up: its close against its open or, for close-only data,
 * whose open is the close itself, against the previous close.
 */
export function isUpBar(candles: readonly CandleData[], i: number, closeOnly: boolean): boolean {
  const { open, close } = candles[i];
  return close >= (closeOnly ? (candles[i - 1]?.close ?? close) : open);
}
