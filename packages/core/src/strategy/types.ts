/**
 * Strategy Definition Types
 *
 * Standard type for defining a complete trading strategy that can be used
 * in both live streaming and backtesting contexts.
 *
 * @example
 * ```ts
 * import { type StrategyDefinition, createSessionFromStrategy, streaming } from "trendcraft";
 * import * as inc from "trendcraft/incremental";
 *
 * const strategy: StrategyDefinition = {
 *   id: "rsi-mean-reversion",
 *   name: "RSI Mean Reversion",
 *   description: "Buy oversold, sell overbought",
 *   intervalMs: 60_000,
 *   symbols: ["AAPL", "MSFT"],
 *   pipeline: {
 *     indicators: [{ name: "rsi", create: (s) => inc.createRsi({ period: 14 }, inc.restoreState(s)) }],
 *     entry: streaming.rsiBelow(30),
 *     exit: streaming.rsiAbove(70),
 *   },
 *   guards: { riskGuard: { maxDailyLoss: -5000 } },
 *   position: { capital: 100_000, stopLoss: 2 },
 * };
 *
 * const session = createSessionFromStrategy(strategy);
 * ```
 */

import type { SignalManagerOptions } from "../signals/lifecycle/types";
import type { RiskGuardOptions, TimeGuardOptions } from "../streaming/guards/types";
import type {
  PositionManagerOptions,
  PositionSizingConfig,
} from "../streaming/position-manager/types";
import type { PipelineOptions } from "../streaming/types";
import type { BacktestOptions, BacktestSizingConfigJSON, Condition } from "../types";

/**
 * Complete strategy definition for both live and backtest use
 */
export type StrategyDefinition = {
  /** Unique strategy identifier */
  id: string;
  /** Human-readable strategy name */
  name: string;
  /** Optional description */
  description?: string;
  /** Candle interval in milliseconds */
  intervalMs: number;
  /** Target symbols/instruments */
  symbols: string[];

  // ---- Streaming (live) configuration ----

  /** Pipeline configuration (indicators + streaming conditions) */
  pipeline: PipelineOptions;
  /** Guard configuration */
  guards?: {
    riskGuard?: RiskGuardOptions;
    timeGuard?: TimeGuardOptions;
  };
  /** Position management configuration */
  position: PositionManagerOptions;
  /** Signal lifecycle configuration */
  signalLifecycle?: SignalManagerOptions;

  // ---- Backtest configuration ----

  /** Entry condition for backtesting */
  backtestEntry?: Condition;
  /** Exit condition for backtesting */
  backtestExit?: Condition;
  /** Additional backtest options (capital is excluded — specify it at runBacktest call site) */
  backtestOptions?: Omit<Partial<BacktestOptions>, "capital">;

  // ---- Metadata ----

  /** Strategy version for tracking changes */
  version?: string;
  /** Strategy tags for categorization */
  tags?: string[];
  /** Custom metadata */
  metadata?: Record<string, unknown>;
};

/**
 * Overrides when creating a session from a strategy
 */
export type SessionOverrides = {
  /** Override initial capital */
  capital?: number;
  /** Override position sizing */
  sizing?: PositionSizingConfig;
  /** Override stop loss */
  stopLoss?: number;
  /** Override take profit */
  takeProfit?: number;
  /** Historical candles for warming up indicators */
  warmUp?: import("../types").NormalizedCandle[];
  /** Restore from a previously saved session state */
  fromState?: import("../streaming/position-manager/types").ManagedSessionState;
};

// ============================================
// Strategy JSON Serialization Types
// ============================================

/**
 * Parameter definition for a condition parameter (lightweight, no external deps)
 */
export type ParamDef = {
  /**
   * Parameter type. The scalar name describes the ELEMENT type when
   * {@link ParamDef.array} is set — `{ type: "number", array: true }` is a
   * `number[]`, and `min` / `max` / `enum` then apply to each element.
   */
  type: "number" | "string" | "boolean";
  /**
   * `true` when the param takes an array of `type` rather than one value.
   *
   * Without this, an array-valued param had no honest declaration: declaring
   * the element type rejected the array form that actually works, and
   * declaring it any other way let a scalar through to a factory that
   * immediately failed on it.
   */
  array?: boolean;
  /** Minimum number of elements when {@link ParamDef.array} is set */
  minItems?: number;
  /** Maximum number of elements when {@link ParamDef.array} is set */
  maxItems?: number;
  /**
   * Minimum number of DISTINCT elements when {@link ParamDef.array} is set.
   *
   * Separate from `minItems` because a factory may de-duplicate before it
   * counts: a set of MA periods needs two different lengths, so `[5, 5]` is
   * two items but one period.
   */
  minDistinct?: number;
  /** Default value */
  default?: unknown;
  /** Human-readable description */
  description?: string;
  /** Minimum value (for numbers) */
  min?: number;
  /** Maximum value (for numbers) */
  max?: number;
  /** Allowed values */
  enum?: unknown[];
  /** Whether this parameter is required (default: false) */
  required?: boolean;
  /**
   * `true` when the param accepts only integer values (period, lookback,
   * thresholdCount, etc.). Used by UIs that derive parameter ranges or
   * input cadences. When `true`, `precision` is ignored (treated as 0).
   * When omitted, callers shouldn't assume — the param may be either int
   * or float depending on the indicator.
   */
  integer?: boolean;
  /**
   * Decimal places of valid resolution for numeric params. `1` = 0.1
   * granularity (Bollinger stdDev), `2` = 0.01 (CMF threshold). Mutually
   * exclusive with `integer: true`. UIs use this to seed step sizes for
   * parameter range editors.
   */
  precision?: number;
  /**
   * UI-only suggested lower bound for editors / range pickers. Unlike
   * `min`, this is **not** enforced by `validateConditionSpec` — it's a
   * hint, not a contract. Use this for params where the indicator
   * mathematically accepts a wider range than is practical to surface in
   * a slider (e.g. periods accept any positive integer, but a UI usually
   * wants to default to 1..200).
   */
  suggestedMin?: number;
  /**
   * UI-only suggested upper bound for editors / range pickers. Same
   * non-enforcing semantics as `suggestedMin`. Adding this never breaks
   * persisted strategy JSON, whereas tightening `max` would.
   */
  suggestedMax?: number;
  /**
   * `false` opts the parameter out of generic numeric introspection
   * (e.g. `listTunables`). Use it for a numeric param that a scalar grid
   * sweep cannot vary meaningfully — an {@link ParamDef.array} param such as
   * a set of MA periods, or a value whose sensible range depends on another
   * param. Defaults to `true` (the param participates in enumeration).
   */
  tunable?: boolean;
};

/**
 * Schema for a condition's parameters
 */
export type ConditionParamSchema = Record<string, ParamDef>;

/**
 * Condition category for organizing conditions in UI/docs
 */
export type ConditionCategory =
  | "trend"
  | "momentum"
  | "volume"
  | "volatility"
  | "pattern"
  | "smc"
  | "range"
  | "fundamental";

/**
 * Registry entry for a single condition
 */
export type ConditionRegistryEntry<T = unknown> = {
  /** Unique condition name (used in JSON specs) */
  name: string;
  /** Human-readable display name */
  displayName: string;
  /** Category for grouping */
  category?: ConditionCategory;
  /** Parameter schema */
  params: ConditionParamSchema;
  /** Factory function that creates a condition from parameters */
  create: (params: Record<string, unknown>) => T;
  /** Whether this is a filter condition (vs. entry/exit signal) */
  isFilter?: boolean;
  /**
   * Cross-parameter validity predicate. Returns `false` for a parameter
   * combination that is structurally invalid for this condition even
   * though each value passes its own `min`/`max` schema — e.g.
   * `goldenCross` requires `shortPeriod < longPeriod`, an invariant no
   * per-field range can express.
   *
   * Optimizers (`gridSearch` / `walkForwardAnalysis` via the JSON-first
   * entry points) skip combinations this rejects *before* backtesting
   * them, so an inverted-cross combo never enters the results or biases
   * a walk-forward window's chosen parameters. The predicate receives the
   * condition's params merged with registry defaults, so it can rely on
   * siblings being present even when only one param is being swept.
   * Omit it for conditions with no cross-param constraint.
   */
  validateParams?: (params: Record<string, number>) => boolean;
};

/**
 * JSON-serializable condition specification
 *
 * Can be either a leaf condition (with name + params)
 * or a combinator (and/or/not) with nested conditions.
 *
 * @example
 * ```ts
 * // Leaf condition
 * const spec: ConditionSpec = { name: "goldenCross", params: { shortPeriod: 5, longPeriod: 25 } };
 *
 * // Combinator
 * const spec: ConditionSpec = {
 *   op: "and",
 *   conditions: [
 *     { name: "goldenCross", params: { shortPeriod: 5, longPeriod: 25 } },
 *     { name: "rsiBelow", params: { threshold: 30 } },
 *   ],
 * };
 * ```
 */
export type ConditionSpec =
  | { name: string; params?: Record<string, unknown> }
  | { op: "and" | "or" | "not"; conditions: ConditionSpec[] };

/**
 * JSON-serializable strategy definition
 *
 * This is the serializable counterpart of StrategyDefinition.
 * It uses ConditionSpec (declarative JSON) instead of function references.
 *
 * @example
 * ```ts
 * const strategy: StrategyJSON = {
 *   $schema: "trendcraft/strategy",
 *   version: 1,
 *   id: "my-strategy",
 *   name: "Golden Cross + RSI",
 *   entry: { op: "and", conditions: [
 *     { name: "goldenCross", params: { shortPeriod: 5, longPeriod: 25 } },
 *     { name: "rsiBelow", params: { threshold: 30 } },
 *   ]},
 *   exit: { name: "rsiAbove", params: { threshold: 70 } },
 * };
 * ```
 */
export type StrategyJSON = {
  /** Schema identifier */
  $schema: "trendcraft/strategy";
  /** Schema version */
  version: 1;
  /** Unique strategy identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Optional description */
  description?: string;
  /** Tags for categorization */
  tags?: string[];
  /** Entry condition specification */
  entry: ConditionSpec;
  /** Exit condition specification */
  exit: ConditionSpec;
  /** Backtest configuration */
  backtest?: {
    capital?: number;
    direction?: "long" | "short";
    stopLoss?: number;
    takeProfit?: number;
    trailingStop?: number;
    commission?: number;
    commissionRate?: number;
    slippage?: number;
    fillMode?: "same-bar-close" | "next-bar-open";
    /** Position sizing config (JSON-safe subset — the custom callback variant is not serializable) */
    sizing?: BacktestSizingConfigJSON;
  };
  /** Custom metadata */
  metadata?: Record<string, unknown>;
};
