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
 *   expiry: { bars: 20 },
 * }, candles);
 * ```
 */

import type { TradeSignal } from "../../types/trade-signal";
import { createSignalManager } from "./signal-manager";
import type { SignalManagerOptions } from "./types";

/**
 * Process an array of signals through a SignalManager in batch mode
 *
 * Steps the manager through one bar at a time, exactly as calling
 * `manager.onBar()` on every bar would. Pass the candles (or any array of
 * `{ time }` bars) the signals were generated from as `bars`: every bar is then
 * counted, including bars without a signal, so `cooldown.bars`,
 * `debounce.bars` and `expiry.bars` are measured in bars of the data.
 *
 * Without `bars`, the timeline is made of the distinct signal times only, so
 * each `bars` setting counts signal occurrences rather than bars. The `ms`
 * settings are measured in time and work either way.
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

  // Group signals by time
  const groups = new Map<number, TradeSignal[]>();
  for (const signal of signals) {
    const existing = groups.get(signal.time);
    if (existing) {
      existing.push(signal);
    } else {
      groups.set(signal.time, [signal]);
    }
  }

  // Build the bar timeline: every bar time, plus any signal time not among them
  const timeSet = new Set<number>(groups.keys());
  if (bars) {
    for (const bar of bars) timeSet.add(bar.time);
  }
  const sortedTimes = [...timeSet].sort((a, b) => a - b);
  const result: TradeSignal[] = [];

  for (const time of sortedTimes) {
    const activated = manager.onBar(groups.get(time) ?? [], time);
    result.push(...activated);
  }

  return result;
}
