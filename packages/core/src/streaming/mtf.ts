/**
 * Streaming Multi-Timeframe (MTF) Context
 *
 * Combines CandleResampler with incremental indicators to maintain
 * indicator values across multiple timeframes from a single candle stream.
 *
 * @example
 * ```ts
 * import { streaming } from 'trendcraft';
 * import { createSma, createRsi, restoreState } from 'trendcraft/incremental';
 *
 * const { createStreamingMtf } = streaming;
 *
 * const mtf = createStreamingMtf({
 *   timeframes: [
 *     {
 *       intervalMs: 300_000,  // 5-min
 *       indicators: [
 *         { name: 'sma20', create: (s) => createSma({ period: 20 }, restoreState(s)) },
 *       ],
 *     },
 *     {
 *       intervalMs: 900_000,  // 15-min
 *       indicators: [
 *         { name: 'rsi14', create: (s) => createRsi({ period: 14 }, restoreState(s)) },
 *       ],
 *     },
 *   ],
 * });
 *
 * // Feed 1-min candles
 * for (const candle of stream) {
 *   const snapshot = mtf.next(candle);
 *   // snapshot['5m'].sma20, snapshot['15m'].rsi14
 * }
 * ```
 */

import { assertFiniteCandle } from "../core/normalize";
import type { NormalizedCandle } from "../types";
import { createCandleResampler, periodAt } from "./candle-resampler";
import type {
  CandleResampler,
  IndicatorSnapshot,
  MtfSnapshot,
  StreamingMtf,
  StreamingMtfState,
  StreamingMtfTimeframeConfig,
} from "./types";

type MtfTimeframeInstance = {
  intervalMs: number;
  session: StreamingMtfTimeframeConfig["session"];
  key: string;
  resampler: CandleResampler;
  indicators: {
    name: string;
    create: StreamingMtfTimeframeConfig["indicators"][number]["create"];
    indicator: {
      // biome-ignore lint/suspicious/noExplicitAny: indicator values are heterogeneous
      next(candle: NormalizedCandle): { value: any };
      // biome-ignore lint/suspicious/noExplicitAny: indicator values are heterogeneous
      peek(candle: NormalizedCandle): { value: any };
      getState(): unknown;
    };
  }[];
};

/**
 * Convert intervalMs to a human-readable key
 */
function intervalToKey(intervalMs: number): string {
  if (intervalMs < 60_000) return `${intervalMs / 1000}s`;
  if (intervalMs < 3_600_000) return `${intervalMs / 60_000}m`;
  if (intervalMs < 86_400_000) return `${intervalMs / 3_600_000}h`;
  return `${intervalMs / 86_400_000}d`;
}

/**
 * Options for creating a streaming MTF context
 */
export type StreamingMtfOptions = {
  /** Higher-timeframe definitions */
  timeframes: StreamingMtfTimeframeConfig[];
};

/**
 * Create a streaming multi-timeframe context.
 *
 * @param options - MTF configuration
 * @param fromState - Optional saved state to restore from
 * @returns A StreamingMtf instance
 *
 * @example
 * ```ts
 * const mtf = createStreamingMtf({
 *   timeframes: [
 *     { intervalMs: 300_000, indicators: [...] },
 *   ],
 * });
 * ```
 */
export function createStreamingMtf(
  options: StreamingMtfOptions,
  fromState?: StreamingMtfState,
): StreamingMtf {
  // Snapshots and saved states are keyed by the interval.
  if (new Set(options.timeframes.map((tf) => tf.intervalMs)).size < options.timeframes.length) {
    throw new Error("createStreamingMtf: each timeframe needs its own intervalMs");
  }

  // Build a map keyed by intervalMs for state restoration (order-independent)
  const stateMap = new Map<number, StreamingMtfState["timeframes"][0]>();
  if (fromState) {
    for (const tf of fromState.timeframes) {
      stateMap.set(tf.intervalMs, tf);
    }
  }

  const instances: MtfTimeframeInstance[] = options.timeframes.map((tf) => {
    const savedTf = stateMap.get(tf.intervalMs);

    // Build indicator state map for this timeframe
    const indStateMap = new Map<string, unknown>();
    if (savedTf) {
      for (const s of savedTf.indicatorStates) {
        indStateMap.set(s.name, s.state);
      }
    }

    return {
      intervalMs: tf.intervalMs,
      session: tf.session,
      key: intervalToKey(tf.intervalMs),
      resampler: createCandleResampler(
        { targetIntervalMs: tf.intervalMs, session: tf.session },
        savedTf?.resamplerState,
      ),
      indicators: tf.indicators.map((config) => ({
        name: config.name,
        create: config.create,
        indicator: config.create(indStateMap.get(config.name)),
      })),
    };
  });

  function processCandle(
    inst: MtfTimeframeInstance,
    candle: NormalizedCandle,
    method: "next" | "peek",
  ): void {
    if (method === "next") {
      const completed = inst.resampler.addCandle(candle);
      if (completed) {
        for (const ind of inst.indicators) {
          ind.indicator.next(completed);
        }
      }
    }
    // For peek, we don't advance the resampler
  }

  /**
   * The values the timeframe's indicators would give if `candle` were fed to
   * `next()`, without changing any state.
   *
   * - A candle in the current period is merged into the partial candle.
   * - A candle that starts a new period completes the partial candle first,
   *   as `next()` would: each indicator is restored from a copy of its state
   *   into a throwaway instance, which takes the completed candle and then
   *   peeks the new period's candle. A factory that does not restore the
   *   state it is given cannot be copied this way; its indicator peeks the
   *   new period's candle without the completed one.
   * - With no partial candle yet, the candle is the first of its period.
   */
  function peekTimeframe(
    inst: MtfTimeframeInstance,
    candle: NormalizedCandle,
  ): IndicatorSnapshot | null {
    const snapshot: IndicatorSnapshot = {};
    const options = { targetIntervalMs: inst.intervalMs, session: inst.session };
    const period = periodAt(candle.time, options);
    const current = inst.resampler.getCurrentCandle();
    // Outside the session the candle is skipped, as `next()` does.
    if (!period) return null;

    const last = inst.resampler.getState().lastCandleTime;
    if (current && last != null && periodAt(last, options)?.key === period.key) {
      const merged: NormalizedCandle = {
        time: current.time,
        open: current.open,
        high: Math.max(current.high, candle.high),
        low: Math.min(current.low, candle.low),
        close: candle.close,
        volume: current.volume + candle.volume,
      };
      for (const ind of inst.indicators) {
        snapshot[ind.name] = ind.indicator.peek(merged).value;
      }
      return snapshot;
    }

    const opening: NormalizedCandle = { ...candle, time: period.start };
    for (const ind of inst.indicators) {
      const scratch = current ? restoredCopy(ind) : null;
      if (current && scratch) {
        scratch.next(current);
        snapshot[ind.name] = scratch.peek(opening).value;
      } else {
        snapshot[ind.name] = ind.indicator.peek(opening).value;
      }
    }
    return snapshot;
  }

  /**
   * A throwaway instance restored from a copy of the indicator's state, or
   * null when the factory does not restore it (the copy's state differs).
   */
  function restoredCopy(ind: MtfTimeframeInstance["indicators"][number]) {
    const state = ind.indicator.getState();
    const scratch = ind.create(structuredClone(state));
    return JSON.stringify(scratch.getState()) === JSON.stringify(state) ? scratch : null;
  }

  function buildMtfSnapshot(method: "next" | "peek", peekCandle?: NormalizedCandle): MtfSnapshot {
    const snapshot: MtfSnapshot = {};
    for (const inst of instances) {
      const tfSnapshot: IndicatorSnapshot = {};

      const peeked = method === "peek" && peekCandle ? peekTimeframe(inst, peekCandle) : null;
      if (peeked) {
        Object.assign(tfSnapshot, peeked);
      } else {
        // Null until the timeframe has a candle, which a session can delay.
        const currentCandle = inst.resampler.getCurrentCandle();
        for (const ind of inst.indicators) {
          tfSnapshot[ind.name] = currentCandle ? ind.indicator.peek(currentCandle).value : null;
        }
      }
      snapshot[inst.key] = tfSnapshot;
    }
    return snapshot;
  }

  return {
    next(candle: NormalizedCandle): MtfSnapshot {
      assertFiniteCandle(candle);
      for (const inst of instances) {
        processCandle(inst, candle, "next");
      }
      return buildMtfSnapshot("next");
    },

    peek(candle: NormalizedCandle): MtfSnapshot {
      assertFiniteCandle(candle);
      return buildMtfSnapshot("peek", candle);
    },

    getState(): StreamingMtfState {
      return {
        timeframes: instances.map((inst) => ({
          intervalMs: inst.intervalMs,
          resamplerState: inst.resampler.getState(),
          indicatorStates: inst.indicators.map((ind) => ({
            name: ind.name,
            state: ind.indicator.getState(),
          })),
        })),
      };
    },
  };
}
