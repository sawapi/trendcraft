/**
 * Data Quality Validation Types
 */

import type { StockSplit } from "../core/split-adjustment";
import type { NormalizedCandle } from "../types";

/** Severity levels for validation findings */
export type ValidationSeverity = "error" | "warning" | "info";

/** A single validation finding */
export type ValidationFinding = {
  /** Severity level */
  severity: ValidationSeverity;
  /** Finding category */
  category: "gap" | "duplicate" | "order" | "ohlc" | "spike" | "volume" | "stale" | "split";
  /** Human-readable message */
  message: string;
  /** Index in the candle array */
  index?: number;
  /** Timestamp of the affected candle */
  time?: number;
};

/** Validation result */
export type ValidationResult = {
  /** Whether the data passed validation (no errors) */
  valid: boolean;
  /** Total number of findings */
  totalFindings: number;
  /** Findings by severity */
  errors: ValidationFinding[];
  warnings: ValidationFinding[];
  info: ValidationFinding[];
  /** Cleaned candles (only if autoClean is enabled) */
  cleanedCandles?: NormalizedCandle[];
};

/** Options for validation */
export type ValidationOptions = {
  /** Enable gap detection (default: true) */
  gaps?: boolean | GapDetectionOptions;
  /** Enable duplicate detection (default: true) */
  duplicates?: boolean;
  /**
   * Report candles out of time order (default: true). Only epoch-millisecond
   * input keeps its order to be checked: other input is sorted when its
   * times are parsed.
   */
  order?: boolean;
  /** Enable OHLC consistency check (default: true) */
  ohlc?: boolean;
  /** Enable price spike detection (default: true) */
  spikes?: boolean | SpikeDetectionOptions;
  /** Enable volume anomaly detection (default: true) */
  volumeAnomalies?: boolean | VolumeAnomalyOptions;
  /** Enable stale data detection (default: true) */
  stale?: boolean | StaleDetectionOptions;
  /**
   * Stock splits (default: false). With a list of the stock's splits, warns
   * about each one the data is not adjusted for; the finding's `time` is the
   * bar with the jump. Needs daily or shorter bars, and does not check splits
   * smaller than 5-for-4. With `true`, guesses at splits without a list
   * (`detectSplitHints`).
   */
  splits?: boolean | readonly StockSplit[];
  /** Auto-clean data (remove duplicates, sort by time) */
  autoClean?: boolean;
};

/** Options for gap detection */
export type GapDetectionOptions = {
  /** Maximum gap as multiple of expected interval (default: 3) */
  maxGapMultiplier?: number;
  /** Skip weekends (Sat/Sun) in gap calculation (default: true). Ignored when `calendar` is given. */
  skipWeekends?: boolean;
  /**
   * Trading calendar, so that gaps are measured in trading time. Closed days
   * (dates whose `isTradingDay` is false) between two bars are taken off the
   * elapsed time, and so is the usual break between sessions (the lower
   * quartile over consecutive sessions in the data, overnight for intraday
   * bars; with fewer than 4 such breaks, none is taken off).
   * The time left is what is missing, and is reported when it is over
   * `expectedInterval * maxGapMultiplier`, as within one day. So overnight,
   * weekend and holiday breaks are not reported, while a hole that runs into
   * or across them, or a missing trading day, is once it is long enough.
   *
   * Days are UTC dates: `isTradingDay` receives 00:00 UTC of each date, so
   * read it with `getUTCDay()` / `toISOString()`, not `getDay()`. Bars
   * stamped at local midnight east of UTC (daily bars at 15:00 UTC for
   * Tokyo) fall on the previous UTC date. The calendar has no session hours:
   * a lunch break is still a gap, and a break longer than usual (an early
   * close, a clock change) can be reported. For a market whose sessions run
   * across 00:00 UTC (FX, Sydney, futures trading overnight) the dates do
   * not line up with sessions, and weekend and holiday breaks are reported:
   * leave the calendar out there. Replaces `skipWeekends`. Throws a `TypeError` when
   * `isTradingDay` is missing (a calendar preset has none).
   */
  calendar?: { isTradingDay(date: Date): boolean };
};

/** Options for price spike detection */
export type SpikeDetectionOptions = {
  /** Maximum single-bar price change in percent (default: 20) */
  maxPriceChangePercent?: number;
};

/** Options for volume anomaly detection */
export type VolumeAnomalyOptions = {
  /** Z-score threshold for volume anomaly (default: 4) */
  zScoreThreshold?: number;
  /** Lookback period for mean/std calculation (default: 20) */
  lookback?: number;
};

/** Options for stale data detection */
export type StaleDetectionOptions = {
  /** Minimum consecutive bars with same close to flag (default: 5) */
  minConsecutive?: number;
};
