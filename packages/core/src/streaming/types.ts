/**
 * Streaming module type definitions
 *
 * Types for real-time tick-to-candle aggregation, incremental signal detection,
 * and streaming pipeline infrastructure.
 */

import type { SessionDefinition } from "../indicators/session/session-definition";
import type { NormalizedCandle } from "../types";

// ============================================
// Trade / Tick Types
// ============================================

/**
 * A single trade (tick) from a market data feed
 *
 * @example
 * ```ts
 * const trade: Trade = {
 *   time: Date.now(),
 *   price: 150.25,
 *   volume: 100,
 *   side: 'buy',
 * };
 * ```
 */
export type Trade = {
  /** Epoch milliseconds timestamp */
  time: number;
  /** Execution price */
  price: number;
  /** Trade volume (shares/contracts/units) */
  volume: number;
  /** Trade side (optional, for order flow analysis) */
  side?: "buy" | "sell";
};

// ============================================
// Candle Aggregator Types
// ============================================

/**
 * Serializable state for CandleAggregator
 */
export type CandleAggregatorState = {
  intervalMs: number;
  currentPeriodStart: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number;
  /**
   * Time of the latest trade taken. A trade from an earlier period is
   * ignored. Absent in a state saved by an older version.
   */
  lastTradeTime?: number | null;
  /**
   * How many trades were ignored as late: from a period already completed
   * or flushed. Absent in a state saved by an older version.
   */
  ignoredInputs?: number;
};

/**
 * Options for creating a CandleAggregator
 */
export type CandleAggregatorOptions = {
  /** Candle interval in milliseconds (e.g., 60000 for 1-minute candles) */
  intervalMs: number;
};

/**
 * Stateful aggregator that converts trades into OHLCV candles
 */
export type CandleAggregator = {
  /**
   * Process a trade; returns a completed candle when the period rolls over.
   * A trade from a period that has already been completed (by a later trade
   * or by flush()) is ignored and counted in the state's `ignoredInputs`, and
   * one older than the latest trade of the current period does not change
   * its close.
   */
  addTrade(trade: Trade): NormalizedCandle | null;
  /** Get the in-progress (unfinished) candle, or null if no trades received */
  getCurrentCandle(): NormalizedCandle | null;
  /** Force-close the current candle (e.g., at session end) */
  flush(): NormalizedCandle | null;
  /** Serialize internal state for persistence */
  getState(): CandleAggregatorState;
};

// ============================================
// Candle Resampler Types
// ============================================

/**
 * Serializable state for CandleResampler
 */
export type CandleResamplerState = {
  targetIntervalMs: number;
  currentPeriodStart: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number;
  /**
   * Time of the latest candle taken. A candle that is not later is ignored.
   * Absent in a state saved by an older version.
   */
  lastCandleTime?: number | null;
  /**
   * How many candles were ignored: not later than the last one taken, or of
   * a period already flushed. Absent in a state saved by an older version.
   */
  ignoredInputs?: number;
};

/**
 * Options for creating a CandleResampler
 */
export type CandleResamplerOptions = {
  /** Target (higher) timeframe interval in milliseconds */
  targetIntervalMs: number;
  /**
   * Trading session to cut the periods by, as in `resample()`. Candles outside
   * it are skipped, so a session's last period completes with the first candle
   * of the next session.
   */
  session?: SessionDefinition;
};

/**
 * Resamples lower-timeframe candles into higher-timeframe candles incrementally
 */
export type CandleResampler = {
  /**
   * Process a candle; returns a completed higher-TF candle when the period
   * rolls over. A candle whose time is not later than the last one taken
   * (a resend or a late candle), or of the period flush() returned, is
   * ignored and counted in the state's `ignoredInputs`.
   */
  addCandle(candle: NormalizedCandle): NormalizedCandle | null;
  /** Get the in-progress (unfinished) higher-TF candle */
  getCurrentCandle(): NormalizedCandle | null;
  /** Force-close the current higher-TF candle */
  flush(): NormalizedCandle | null;
  /** Serialize internal state for persistence */
  getState(): CandleResamplerState;
};

// ============================================
// Signal Detector Types
// ============================================

/**
 * Serializable state for CrossDetector
 */
export type CrossDetectorState = {
  prevA: number | null;
  prevB: number | null;
};

/**
 * Detects when one value crosses over/under another incrementally
 */
export type CrossDetector = {
  /** Advance state and return whether a cross occurred */
  next(valueA: number | null, valueB: number | null): boolean;
  /** Preview without advancing state */
  peek(valueA: number | null, valueB: number | null): boolean;
  /** Serialize internal state */
  getState(): CrossDetectorState;
};

/**
 * Serializable state for ThresholdDetector
 */
export type ThresholdDetectorState = {
  threshold: number;
  prevValue: number | null;
};

/**
 * Detects when a value crosses above/below a fixed threshold
 */
export type ThresholdDetector = {
  /** Advance state and return cross events */
  next(value: number | null): { crossAbove: boolean; crossBelow: boolean };
  /** Preview without advancing state */
  peek(value: number | null): { crossAbove: boolean; crossBelow: boolean };
  /** Serialize internal state */
  getState(): ThresholdDetectorState;
};

/**
 * Serializable state for SqueezeDetector
 */
export type SqueezeDetectorState = {
  prevBandwidth: number | null;
  squeezeTriggerBandwidth: number | null;
  inSqueeze: boolean;
};

/**
 * Detects Bollinger Band squeeze conditions incrementally
 */
export type SqueezeDetector = {
  /** Advance state and return squeeze events */
  next(bandwidth: number | null): {
    squeezeStart: boolean;
    squeezeEnd: boolean;
    inSqueeze: boolean;
  };
  /** Preview without advancing state */
  peek(bandwidth: number | null): {
    squeezeStart: boolean;
    squeezeEnd: boolean;
    inSqueeze: boolean;
  };
  /** Serialize internal state */
  getState(): SqueezeDetectorState;
};

/**
 * Serializable state for DivergenceDetector
 */
export type DivergenceDetectorState = {
  priceBuffer: (number | null)[];
  indicatorBuffer: (number | null)[];
  lookback: number;
  bufferSize: number;
};

/**
 * Divergence detection result
 */
export type DivergenceResult = {
  bullish: boolean;
  bearish: boolean;
};

/**
 * Detects price-indicator divergences incrementally
 */
export type DivergenceDetector = {
  /** Advance state and return divergence events */
  next(price: number | null, indicatorValue: number | null): DivergenceResult;
  /** Preview without advancing state */
  peek(price: number | null, indicatorValue: number | null): DivergenceResult;
  /** Serialize internal state */
  getState(): DivergenceDetectorState;
};

// ============================================
// Streaming Condition Types
// ============================================

/**
 * Snapshot of indicator values at a point in time
 */
export type IndicatorSnapshot = { [key: string]: unknown };

/**
 * How a streaming condition is being evaluated.
 *
 * `"next"` is a confirmed bar: a condition that compares with the previous
 * bar (a cross, a rising check) records this bar as its new previous value.
 * `"peek"` is a forming bar that may still change: the condition must answer
 * without recording anything, so the next confirmed bar is still compared
 * with the last confirmed one: a realtime bar's state is rolled back before
 * every update and committed only when the bar closes.
 */
export type StreamingConditionContext = {
  mode: "next" | "peek";
};

/**
 * A function-based streaming condition.
 *
 * A condition that keeps state between bars should update it only when
 * `context.mode` is `"next"` (see {@link StreamingConditionContext}). The
 * context is absent when the condition is called directly, which counts as
 * `"next"`.
 */
export type StreamingConditionFn = (
  snapshot: IndicatorSnapshot,
  candle: NormalizedCandle,
  context?: StreamingConditionContext,
) => boolean;

/**
 * Preset streaming condition with a name
 */
export type StreamingPresetCondition = {
  type: "preset";
  name: string;
  evaluate: StreamingConditionFn;
};

/**
 * Combined streaming condition (and/or/not)
 */
export type StreamingCombinedCondition = {
  type: "and" | "or" | "not";
  conditions: StreamingCondition[];
};

/**
 * Any streaming condition type
 */
export type StreamingCondition =
  | StreamingPresetCondition
  | StreamingCombinedCondition
  | StreamingConditionFn;

// ============================================
// Pipeline Types
// ============================================

/**
 * Indicator registration for a pipeline
 */
export type PipelineIndicatorConfig = {
  /** Key name in the snapshot (e.g., "rsi14", "sma20") */
  name: string;
  /**
   * Factory function that creates the incremental indicator, optionally restoring from saved state.
   *
   * When `createPipeline`, `createStreamingMtf` or `createTradingSession` resumes
   * from a saved state, `create` receives this indicator's saved state
   * (`undefined` otherwise) and must restore it:
   * `create: (s) => createSma({ period: 20 }, restoreState(s))`. A factory that
   * ignores it (`create: () => createSma({ period: 20 })`) starts the indicator
   * over, so it warms up again after every restore. `createStreamingMtf().peek()`
   * also calls `create` with a copy of the current state for a throwaway instance,
   * so a factory must have no side effects.
   */
  create: (fromState?: unknown) => {
    // biome-ignore lint/suspicious/noExplicitAny: indicator values are heterogeneous
    next(candle: NormalizedCandle): { value: any };
    // biome-ignore lint/suspicious/noExplicitAny: indicator values are heterogeneous
    peek(candle: NormalizedCandle): { value: any };
    getState(): unknown;
  };
  /** Optional state to restore from */
  state?: unknown;
};

/**
 * Pipeline configuration options
 */
export type PipelineOptions = {
  /** Indicator definitions */
  indicators: PipelineIndicatorConfig[];
  /** Entry condition */
  entry?: StreamingCondition;
  /** Exit condition */
  exit?: StreamingCondition;
  /** Named signal detectors */
  signals?: { name: string; condition: StreamingCondition }[];
};

/**
 * Pipeline evaluation result for a single candle
 */
export type PipelineResult = {
  snapshot: IndicatorSnapshot;
  entrySignal: boolean;
  exitSignal: boolean;
  signals: string[];
};

/**
 * Serializable pipeline state
 */
export type PipelineState = {
  indicatorStates: { name: string; state: unknown }[];
};

/**
 * Stateful pipeline that evaluates indicators + conditions per candle
 */
export type StreamingPipeline = {
  /**
   * Advance all indicators and evaluate conditions. Candles must come in
   * time order, once each: the pipeline does not check, and a repeated or
   * earlier candle advances the indicators again.
   */
  next(candle: NormalizedCandle): PipelineResult;
  /** Preview without advancing state: indicators and stateful conditions stay as they were */
  peek(candle: NormalizedCandle): PipelineResult;
  /** Serialize internal state */
  getState(): PipelineState;
};

// ============================================
// MTF Types
// ============================================

/**
 * Streaming MTF timeframe configuration
 */
export type StreamingMtfTimeframeConfig = {
  /** Timeframe interval in milliseconds, different for each timeframe */
  intervalMs: number;
  /** Trading session to cut the periods by, as in `resample()` */
  session?: SessionDefinition;
  /** Indicator definitions for this timeframe */
  indicators: PipelineIndicatorConfig[];
};

/**
 * Streaming MTF state
 */
export type StreamingMtfState = {
  timeframes: {
    intervalMs: number;
    resamplerState: CandleResamplerState;
    indicatorStates: { name: string; state: unknown }[];
  }[];
};

/**
 * Multi-timeframe indicator snapshot
 */
export type MtfSnapshot = {
  [timeframeKey: string]: IndicatorSnapshot;
};

/**
 * Streaming multi-timeframe context
 */
export type StreamingMtf = {
  /** Process a base-timeframe candle and update all higher-TF indicators */
  next(candle: NormalizedCandle): MtfSnapshot;
  /**
   * Preview without advancing state: the snapshot `next(candle)` would return.
   * A candle that starts a new higher-timeframe period completes the period
   * before it, as in `next()`. To match `next()` there, an indicator's
   * `create` must restore the state it is given
   * (`create: (s) => createSma({ period: 20 }, restoreState(s))`); with a
   * factory that ignores it, the indicator peeks the new period's candle
   * without the period just completed. That `peek()` calls `create` for a
   * throwaway copy, so a factory should have no side effects.
   */
  peek(candle: NormalizedCandle): MtfSnapshot;
  /** Serialize internal state */
  getState(): StreamingMtfState;
};

// ============================================
// Session Types
// ============================================

/**
 * Events emitted by a TradingSession
 */
export type SessionEvent =
  | { type: "candle"; candle: NormalizedCandle }
  | { type: "signal"; name: string; candle: NormalizedCandle }
  | { type: "entry"; snapshot: IndicatorSnapshot; candle: NormalizedCandle }
  | { type: "exit"; snapshot: IndicatorSnapshot; candle: NormalizedCandle }
  | { type: "partial"; candle: NormalizedCandle; snapshot: IndicatorSnapshot }
  | { type: "blocked"; reason: string; candle: NormalizedCandle }
  | { type: "force-close"; reason: string; candle: NormalizedCandle; snapshot: IndicatorSnapshot };

/**
 * Session configuration options
 */
export type SessionOptions = {
  /** Candle interval in milliseconds */
  intervalMs: number;
  /** Pipeline configuration */
  pipeline: PipelineOptions;
  /** Emit partial (unfinished candle) events on each trade */
  emitPartial?: boolean;
  /** Historical candles for warming up indicators */
  warmUp?: NormalizedCandle[];
  /** Validate OHLC consistency on each completed candle (H >= O,C; L <= O,C) */
  validateOhlc?: boolean;
  /** Callback invoked when an invalid candle is detected. The candle is skipped */
  onInvalidCandle?: (candle: NormalizedCandle, reason: string) => void;
};

/**
 * Serializable session state
 */
export type SessionState = {
  aggregatorState: CandleAggregatorState;
  pipelineState: PipelineState;
};

/**
 * End-to-end trading session: tick → candle → indicator → signal
 */
export type TradingSession = {
  /** Process a trade and return any events that occurred */
  onTrade(trade: Trade): SessionEvent[];
  /** Close session and flush remaining data */
  close(): SessionEvent[];
  /** Serialize internal state */
  getState(): SessionState;
};

// ============================================
// LiveCandle Types
// ============================================

/**
 * Factory function that creates an incremental indicator instance.
 * Accepts optional saved state for restoration.
 *
 * `history`, when given, is the candles the instance is about to be fed
 * through `next()` (a warm-up or a back-fill); they are not fed by the
 * factory. Most indicators ignore it. One whose settings depend on the
 * whole history reads it to settle them first, so it matches its batch
 * function: Pivot Points' `period: "auto"` picks its period from their
 * median gap.
 */
export type LiveIndicatorFactory = (
  fromState?: unknown,
  history?: readonly NormalizedCandle[],
) => {
  next(candle: NormalizedCandle): { value: unknown };
  peek(candle: NormalizedCandle): { value: unknown };
  getState(): unknown;
  readonly count: number;
  readonly isWarmedUp: boolean;
};

/**
 * Options for creating a LiveCandle instance
 */
export type LiveCandleOptions = {
  /** Candle interval in ms — required for addTick mode, omit for addCandle-only mode */
  intervalMs?: number;
  /** Initial indicators to register */
  indicators?: { name: string; create: LiveIndicatorFactory; state?: unknown }[];
  /** Historical candles for warming up indicators */
  history?: NormalizedCandle[];
  /**
   * Max completed candles to retain (unbounded if omitted). Once older ones
   * are dropped, an indicator added later warms up from the kept candles
   * only, without the history: a cumulative indicator (OBV) starts from
   * there, and one whose lookback is longer than `maxHistory` gives `null`
   * until enough new candles arrive.
   */
  maxHistory?: number;
};

/**
 * Payload for the "tick" event — fires on every addTick / addCandle call
 */
export type LiveTickEvent = {
  /** Current candle (forming or just-confirmed) */
  candle: NormalizedCandle;
  /** All indicator values at this point */
  snapshot: IndicatorSnapshot;
  /** True when a candle just completed on this tick */
  isNewCandle: boolean;
};

/**
 * Payload for the "candleComplete" event — fires when a candle is confirmed
 */
export type LiveCandleCompleteEvent = {
  /** The completed candle */
  candle: NormalizedCandle;
  /** All indicator values after advancing (next) */
  snapshot: IndicatorSnapshot;
};

/**
 * Event map for type-safe LiveCandle.on()
 */
export type LiveCandleEventMap = {
  tick: LiveTickEvent;
  candleComplete: LiveCandleCompleteEvent;
};

/**
 * Serializable state for LiveCandle pause/resume
 */
export type LiveCandleState = {
  /** Aggregator state (null for candle-only mode) */
  aggregatorState: CandleAggregatorState | null;
  /** Saved state for each registered indicator */
  indicatorEntries: { name: string; state: unknown }[];
  /** Completed candles history */
  completedCandles: NormalizedCandle[];
  /**
   * Time of the last completed candle, also when `maxHistory: 0` keeps none;
   * null before the first. Absent in a state saved by an older version.
   */
  lastCompletedTime?: number | null;
  /**
   * Whether `completedCandles` still start right after the `history`, i.e.
   * `maxHistory` has dropped none of them. Missing in states saved by older
   * versions: a list already at `maxHistory` is then taken as trimmed.
   */
  historyJoinsCompleted?: boolean;
  /**
   * How many inputs were ignored: candles not later than the last completed
   * one (or the last history candle), and trades of such a period or that
   * the aggregator ignored as late. Absent in a state saved by an older
   * version.
   */
  ignoredInputs?: number;
};

/**
 * Lightweight live candle manager.
 * Unifies candle aggregation and incremental indicator computation
 * with a simple event-driven API.
 *
 * Supports two input modes:
 * - **Tick mode**: `addTick(trade)` — aggregates ticks into candles
 * - **Candle mode**: `addCandle(candle)` — feeds pre-formed candles directly
 *
 * @example
 * ```ts
 * const live = createLiveCandle({
 *   intervalMs: 60_000,
 *   indicators: [
 *     { name: "sma20", create: (s) => createSma({ period: 20 }, restoreState(s)) },
 *   ],
 * });
 * live.on("candleComplete", ({ candle, snapshot }) => {
 *   console.log(candle.close, snapshot.sma20);
 * });
 * live.addTick({ time: Date.now(), price: 150.25, volume: 100 });
 * ```
 */
export type LiveCandle = {
  /**
   * Feed a raw trade tick. Requires intervalMs to be set. A trade from a
   * period that has already been completed (including the period of the
   * last history candle) is ignored.
   */
  addTick(trade: Trade): void;
  /**
   * Feed a pre-formed candle.
   * By default treats it as a confirmed candle (advances indicators via next).
   * Pass `{ partial: true }` for forming candles (uses peek, no state advancement).
   * A candle whose time is not later than the last completed one (or the
   * last history candle) is ignored, so a resent candle does not advance
   * the indicators twice, and so is a partial candle earlier than the
   * forming one. The last history candle counts as completed: if
   * it is still forming, leave it out of `history`. Ignored inputs are
   * counted in the state's `ignoredInputs`.
   */
  addCandle(candle: NormalizedCandle, options?: { partial?: boolean }): void;
  /**
   * Register a new indicator. Without `state` it catches up on the latest
   * unbroken run of candles: the history and the completed candles, or the
   * completed candles alone once `maxHistory` has dropped some of them (an
   * indicator whose lookback is longer than what is kept stays unwarmed
   * until enough new candles arrive). Indicators passed in `indicators`
   * without a saved state warm up the same way.
   */
  addIndicator(name: string, create: LiveIndicatorFactory, state?: unknown): void;
  /** Remove a registered indicator by name */
  removeIndicator(name: string): void;
  /** Current forming candle (null if no ticks/candles received yet) */
  readonly candle: NormalizedCandle | null;
  /** All completed candles (bounded by maxHistory if set) */
  readonly completedCandles: readonly NormalizedCandle[];
  /** Get the latest value for a named indicator */
  getIndicator(name: string): unknown;
  /** Snapshot of all indicator latest values */
  readonly snapshot: IndicatorSnapshot;
  /** Subscribe to events; returns an unsubscribe function */
  on<K extends keyof LiveCandleEventMap>(
    event: K,
    cb: (payload: LiveCandleEventMap[K]) => void,
  ): () => void;
  /** Force-complete the current candle (tick mode only). Returns null if no forming candle. */
  flush(): NormalizedCandle | null;
  /** Serialize full state for persistence */
  getState(): LiveCandleState;
  /** Clean up: clear all listeners and internal references */
  dispose(): void;
};
