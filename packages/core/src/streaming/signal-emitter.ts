/**
 * Signal Emitter for Streaming Pipeline
 *
 * Wraps a streaming pipeline to emit unified TradeSignal events
 * when entry/exit conditions are met.
 *
 * @example
 * ```ts
 * const emitter = createSignalEmitter({
 *   pipeline: pipelineOptions,
 *   intervalMs: 60000,
 *   onSignal: (signal) => {
 *     console.log(`${signal.action} signal at ${signal.time}`);
 *   },
 * });
 *
 * emitter.onTrade(trade); // processes trades and emits signals
 * ```
 */

import { fromPipelineResult } from "../signals/trade-signal/converters";
import type { NormalizedCandle } from "../types";
import type { TradeSignal } from "../types/trade-signal";
import { createSessionWithResults } from "./session";
import type { PipelineOptions, SessionEvent, Trade } from "./types";

/**
 * Options for creating a SignalEmitter
 */
export type SignalEmitterOptions = {
  /** Candle interval in milliseconds */
  intervalMs: number;
  /** Pipeline configuration */
  pipeline: PipelineOptions;
  /** Callback fired when a trade signal is generated */
  onSignal: (signal: TradeSignal) => void;
  /** Emit partial candle events (default: false) */
  emitPartial?: boolean;
  /** Historical candles for warming up indicators */
  warmUp?: NormalizedCandle[];
};

/**
 * Signal emitter wrapping a TradingSession
 */
export type SignalEmitter = {
  /** Process a trade tick */
  onTrade(trade: Trade): SessionEvent[];
  /** Close the emitter and flush remaining data */
  close(): SessionEvent[];
};

/**
 * Create a signal emitter that converts pipeline results to TradeSignal
 *
 * @param options - Emitter configuration
 * @returns SignalEmitter instance
 *
 * @example
 * ```ts
 * const emitter = createSignalEmitter({
 *   intervalMs: 60000,
 *   pipeline: {
 *     indicators: [{ name: 'rsi14', create: (s) => incremental.createRsi({ period: 14 }, incremental.restoreState(s)) }],
 *     entry: rsiBelow(30),
 *     exit: rsiAbove(70),
 *   },
 *   onSignal: (signal) => console.log(signal),
 * });
 *
 * for (const trade of tickStream) {
 *   emitter.onTrade(trade);
 * }
 * emitter.close();
 * ```
 */
export function createSignalEmitter(options: SignalEmitterOptions): SignalEmitter {
  const { intervalMs, pipeline: pipelineOptions, onSignal, emitPartial = false, warmUp } = options;

  // Signals of the candles the session completed in the current call, read
  // from the session's own pipeline: evaluating the conditions in a second
  // pipeline would advance their state twice per candle, and a crossOver
  // seen by the first would never fire in the second.
  const pending: TradeSignal[] = [];

  const session = createSessionWithResults(
    { intervalMs, pipeline: pipelineOptions, emitPartial, warmUp },
    undefined,
    (result, candle) => {
      // A copy of the snapshot, which the session's entry and exit events hold too.
      const signal = fromPipelineResult(
        { ...result, snapshot: { ...result.snapshot } },
        candle.time,
        candle.close,
      );
      if (signal) pending.push(signal);
    },
  );

  function flush(events: SessionEvent[]): SessionEvent[] {
    const signals = pending.splice(0);
    for (const signal of signals) onSignal(signal);
    return events;
  }

  return {
    onTrade(trade: Trade): SessionEvent[] {
      return flush(session.onTrade(trade));
    },

    close(): SessionEvent[] {
      return flush(session.close());
    },
  };
}
