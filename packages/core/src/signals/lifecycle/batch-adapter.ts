/**
 * Batch Signal Processing Adapter
 *
 * Processes an array of trade signals through a SignalManager,
 * simulating bar-by-bar processing for backtest use cases.
 *
 * @example
 * ```ts
 * const allSignals = convertedSignals; // TradeSignal[] sorted by time
 * const filtered = processSignalsBatch(allSignals, {
 *   cooldown: { bars: 5 },
 * }, candles);
 * ```
 */

import type { TradeSignal } from "../../types/trade-signal";
import { createSignalManager, defaultSignalKey } from "./signal-manager";
import type { SignalManagerOptions } from "./types";

/**
 * Process an array of signals through a SignalManager in batch mode
 *
 * Steps the manager through one bar at a time, exactly as calling
 * `manager.onBar()` on every bar would. Pass the candles (or any array of
 * `{ time }` bars) the signals were generated from as `bars`: every bar is then
 * counted, including bars without a signal, so `cooldown.bars` and
 * `debounce.bars` are measured in bars of the data. A signal whose time is not
 * a bar time is counted at the last bar at or before it (a signal before the
 * first bar, at the first bar; every signal after the last bar, at the last
 * bar); no extra bar is inserted. A bar passes on at most one signal per
 * signal key (the first, in input order), so two signals that land on the
 * same bar count once toward `debounce.bars` and only one can activate.
 *
 * Without `bars`, the timeline is made of the distinct signal times only, so
 * each `bars` setting counts signal occurrences rather than bars. The `ms`
 * settings are measured in time and work either way.
 *
 * `expiry` does not change the result: an activated signal is returned on the
 * bar it activates, and expiry only changes its state in the manager later.
 *
 * Returns only the signals that passed through deduplication and lifecycle checks.
 *
 * @param signals - Array of trade signals, should be sorted by time
 * @param options - SignalManager options
 * @param bars - The bars (e.g. candles) the signals belong to; their times define the bar count
 * @returns Filtered array of activated trade signals
 *
 * @example
 * ```ts
 * const crossSignals = validateCrossSignals(candles)
 *   .map(s => fromCrossSignal(s, candles.find(c => c.time === s.time)?.close));
 *
 * const filtered = processSignalsBatch(crossSignals, {
 *   cooldown: { bars: 10 },
 * }, candles);
 * // filtered contains only non-duplicate signals, at least 10 candles apart
 * ```
 */
export function processSignalsBatch(
  signals: TradeSignal[],
  options?: SignalManagerOptions,
  bars?: readonly { time: number }[],
): TradeSignal[] {
  if (signals.length === 0) return [];

  const manager = createSignalManager(options);

  // Bar timeline: the given bar times, or the distinct signal times without them
  const sortedTimes =
    bars && bars.length > 0
      ? [...new Set(bars.map((b) => b.time))].sort((a, b) => a - b)
      : [...new Set(signals.map((s) => s.time))].sort((a, b) => a - b);
  if (sortedTimes.length === 0) return [];

  // Group signals by the bar they fall on (the last bar at or before their
  // time), keeping one signal per key per bar
  const signalKey = options?.signalKey ?? defaultSignalKey;
  const groups = new Map<number, TradeSignal[]>();
  const seen = new Map<number, Set<string>>();
  for (const signal of signals) {
    const barTime = sortedTimes[barIndexAtOrBefore(sortedTimes, signal.time)];
    const key = signalKey(signal);
    const keys = seen.get(barTime);
    if (keys?.has(key)) continue;
    if (keys) keys.add(key);
    else seen.set(barTime, new Set([key]));
    const existing = groups.get(barTime);
    if (existing) {
      existing.push(signal);
    } else {
      groups.set(barTime, [signal]);
    }
  }

  const result: TradeSignal[] = [];
  for (const time of sortedTimes) {
    const activated = manager.onBar(groups.get(time) ?? [], time);
    result.push(...activated);
  }

  return result;
}

/** Index of the last time at or before `time` (0 when `time` precedes them all) */
function barIndexAtOrBefore(sortedTimes: number[], time: number): number {
  let lo = 0;
  let hi = sortedTimes.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sortedTimes[mid] <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}
