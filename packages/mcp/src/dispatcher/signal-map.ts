/**
 * Maps signal `kind` to a candle-input signal function from `trendcraft`.
 *
 * Unlike indicator wrappers in `trendcraft/safe`, signal functions are still
 * throw-based — the dispatcher wraps each call in try/catch and converts
 * messages into a stable Result-like envelope for the MCP layer.
 *
 * Only signals that take `(candles, options?)` and produce a `Series` or an
 * event array are registered here. Two-series helpers (`crossOver`,
 * `crossUnder`) and discretionary tools (`detectDivergence` with custom
 * indicator inputs) are intentionally out of scope.
 */

import {
  bollingerSqueeze,
  candlestickPatterns,
  deadCross,
  goldenCross,
  macdDivergence,
  obvDivergence,
  perfectOrder,
  rsiDivergence,
  volumeAboveAverage,
  volumeAccumulation,
  volumeBreakout,
  volumeMaCross,
} from "trendcraft";
import type { Candle } from "../schemas/candle";

/**
 * A {@link Candle} whose `volume` has been resolved to a number. The MCP
 * candle schema accepts `volume` as optional (callers may omit it for
 * price-only signals), but `trendcraft`'s signal functions take
 * `Candle[] | NormalizedCandle[]` where `volume` is required. The
 * dispatcher fills a missing `volume` with `0` before invoking `fn`, so
 * registry implementations can hand candles straight to `trendcraft`.
 */
export type ResolvedCandle = Candle & { volume: number };

export type SignalShape = "series" | "events";

export interface SignalDescriptor {
  /** Output shape — `series` for `Series<T>`, `events` for `T[]` arrays. */
  shape: SignalShape;
  /** One-line description for tool discoverability. */
  oneLiner: string;
  /** Default param hint string for callers. */
  paramsHint: string;
  /**
   * Predicate that decides whether a `series`-shape value counts as "fired"
   * for the `firedAt` summary. Ignored for `events` shape. Defaults to
   * `value === true || value.formed === true`.
   */
  firesAt?: (value: unknown) => boolean;
  /**
   * True when the signal reads candle `volume`. The dispatcher rejects
   * input that omits volume on any bar for these kinds rather than
   * fabricating it — a synthetic zero would distort volume averages and
   * could fire a false breakout/cross. Price-only signals leave this
   * unset and tolerate a missing (zero-filled) volume.
   */
  usesVolume?: boolean;
  fn: (candles: ResolvedCandle[], options?: Record<string, unknown>) => unknown;
}

export function defaultFiresAt(value: unknown): boolean {
  if (value === true) return true;
  if (value && typeof value === "object") {
    return (value as { formed?: unknown }).formed === true;
  }
  return false;
}

const REGISTRY: Record<string, SignalDescriptor> = {
  goldenCross: {
    shape: "series",
    oneLiner: "SMA short crosses ABOVE SMA long — Series<boolean>.",
    paramsHint: "{ short?: number = 5, long?: number = 25 }",
    fn: (c, o) => goldenCross(c, o as Parameters<typeof goldenCross>[1]),
  },
  deadCross: {
    shape: "series",
    oneLiner: "SMA short crosses BELOW SMA long — Series<boolean>.",
    paramsHint: "{ short?: number = 5, long?: number = 25 }",
    fn: (c, o) => deadCross(c, o as Parameters<typeof deadCross>[1]),
  },
  perfectOrder: {
    shape: "series",
    oneLiner: "Multi-MA alignment state per bar (bullish / bearish / neutral).",
    paramsHint: "{ periods?: number[] = [5,25,75], maType?: 'sma'|'ema'|'wma' = 'sma' }",
    fn: (c, o) => perfectOrder(c, o as Parameters<typeof perfectOrder>[1]),
  },
  bollingerSqueeze: {
    shape: "events",
    oneLiner:
      "Bandwidth at sub-N-percentile of recent lookback — one event per squeeze, on the bar it starts.",
    paramsHint:
      "{ period?: number = 20, stdDev?: number = 2, lookback?: number = 120, threshold?: number = 5 }",
    fn: (c, o) => bollingerSqueeze(c, o as Parameters<typeof bollingerSqueeze>[1]),
  },
  rsiDivergence: {
    shape: "events",
    oneLiner: "Bullish/bearish divergence between price and RSI swings.",
    paramsHint:
      "{ swingLookback?: number = 5, minSwingDistance?: number = 5, maxSwingDistance?: number = 60, kinds?: ('regular'|'hidden')[] = ['regular'] } — RSI period is fixed at 14",
    fn: (c, o) => rsiDivergence(c, o as Parameters<typeof rsiDivergence>[1]),
  },
  macdDivergence: {
    shape: "events",
    oneLiner: "Divergence between price and MACD line/histogram swings.",
    paramsHint: "DivergenceOptions — see trendcraft signals docs.",
    fn: (c, o) => macdDivergence(c, o as Parameters<typeof macdDivergence>[1]),
  },
  obvDivergence: {
    shape: "events",
    oneLiner: "Divergence between price and OBV swings.",
    paramsHint: "DivergenceOptions — see trendcraft signals docs.",
    usesVolume: true,
    fn: (c, o) => obvDivergence(c, o as Parameters<typeof obvDivergence>[1]),
  },
  volumeBreakout: {
    shape: "events",
    oneLiner:
      "Volume exceeds the highest volume of the prior N bars (ratio vs previous high >= minRatio) — breakout volume confirmation.",
    paramsHint: "{ period?: number = 20, minRatio?: number = 1.0 }",
    usesVolume: true,
    fn: (c, o) => volumeBreakout(c, o as Parameters<typeof volumeBreakout>[1]),
  },
  volumeAccumulation: {
    shape: "events",
    oneLiner: "Sustained positive volume slope (regression-confirmed accumulation).",
    paramsHint:
      "{ period?: number = 10, minSlope?: number = 0.05, minRSquared?: number = 0.3, minConsecutiveDays?: number = 3 }",
    usesVolume: true,
    fn: (c, o) => volumeAccumulation(c, o as Parameters<typeof volumeAccumulation>[1]),
  },
  volumeMaCross: {
    shape: "events",
    oneLiner: "Volume short-MA crosses volume long-MA — institutional interest signal.",
    paramsHint:
      "{ shortPeriod?: number = 5, longPeriod?: number = 20, minRatio?: number = 1.0, bullishOnly?: boolean = true }",
    usesVolume: true,
    fn: (c, o) => volumeMaCross(c, o as Parameters<typeof volumeMaCross>[1]),
  },
  volumeAboveAverage: {
    shape: "events",
    oneLiner: "Volume sustained above N-period MA × ratio for K consecutive days.",
    paramsHint:
      "{ period?: number = 20, minRatio?: number = 1.0, minConsecutiveDays?: number = 3 }",
    usesVolume: true,
    fn: (c, o) => volumeAboveAverage(c, o as Parameters<typeof volumeAboveAverage>[1]),
  },
  candlestickPatterns: {
    shape: "series",
    oneLiner:
      "Per-bar candlestick pattern detection (doji, hammer, engulfing, ...). Value carries `patterns[]`, `hasBullish`, `hasBearish`.",
    paramsHint:
      "{ dojiThreshold?: number = 0.05, marubozuThreshold?: number = 0.95, hammerShadowRatio?: number = 2, requireTrend?: boolean = true, trendLookback?: number = 5, patterns?: CandlestickPatternName[] }",
    firesAt: (value) => {
      if (!value || typeof value !== "object") return false;
      const v = value as { patterns?: unknown[] };
      return Array.isArray(v.patterns) && v.patterns.length > 0;
    },
    fn: (c, o) => candlestickPatterns(c, o as Parameters<typeof candlestickPatterns>[1]),
  },
};

export function getSignalDescriptor(kind: string): SignalDescriptor | undefined {
  return Object.hasOwn(REGISTRY, kind) ? REGISTRY[kind] : undefined;
}

export interface SignalSummary {
  kind: string;
  shape: SignalShape;
  oneLiner: string;
  paramsHint: string;
}

export function listSupportedSignals(): SignalSummary[] {
  return Object.entries(REGISTRY)
    .map(([kind, d]) => ({
      kind,
      shape: d.shape,
      oneLiner: d.oneLiner,
      paramsHint: d.paramsHint,
    }))
    .sort((a, b) => a.kind.localeCompare(b.kind));
}
