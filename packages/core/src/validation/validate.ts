/**
 * Main validation orchestrator for candle data
 *
 * Runs all enabled validation checks and returns a unified result.
 */

import { compareTimeNonFiniteLast } from "../core/compare-time";
import { isNormalized, normalizeCandlesUnchecked } from "../core/normalize";
import type { Candle, NormalizedCandle } from "../types";
import { detectDuplicates, removeDuplicates } from "./duplicate-detection";
import { detectGaps } from "./gap-detection";
import { detectOhlcErrors, detectPriceSpikes, detectVolumeAnomalies } from "./outlier-detection";
import { detectSplitHints } from "./split-detection";
import { detectStaleData } from "./stale-detection";
import type {
  GapDetectionOptions,
  SpikeDetectionOptions,
  StaleDetectionOptions,
  ValidationFinding,
  ValidationOptions,
  ValidationResult,
  VolumeAnomalyOptions,
} from "./types";

/**
 * The candles to check, with times in epoch milliseconds. Unchecked: a
 * non-finite value is one of the findings this reports, so it must reach the
 * checks instead of throwing here.
 *
 * Whether times are already epoch ms is decided from the first row with a
 * finite numeric time, so a bad first row does not send valid input through
 * normalization. Such input keeps its order, and a finding's `index` is the
 * input position; a time that is not a number becomes `NaN`. Otherwise times
 * are parsed and the rows sorted, rows with a bad time last.
 */
function prepareCandles(candles: Candle[] | NormalizedCandle[]): NormalizedCandle[] {
  const first = (candles as Candle[]).find(
    (c) => typeof c.time === "number" && Number.isFinite(c.time),
  );
  if (candles.length > 0 && (first === undefined || !isNormalized([first]))) {
    return normalizeCandlesUnchecked(candles as Candle[]);
  }
  return (candles as Candle[]).some((c) => typeof c.time !== "number")
    ? (candles as Candle[]).map((c) =>
        typeof c.time === "number" ? (c as NormalizedCandle) : { ...c, time: Number.NaN },
      )
    : (candles as NormalizedCandle[]);
}

/**
 * A finding for each candle earlier than the candle before it. Calculations
 * sort such input before they use it; the finding says the source is out of
 * order. Non-finite times are left to the OHLC check.
 */
function detectOutOfOrder(candles: NormalizedCandle[]): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  let prev: number | undefined;
  let prevIndex = -1;
  for (let i = 0; i < candles.length; i++) {
    const t = candles[i].time;
    if (!Number.isFinite(t)) continue;
    if (prev !== undefined && t < prev) {
      findings.push({
        severity: "error",
        category: "order",
        message: `Candle at index ${i} is earlier than the one at index ${prevIndex}`,
        index: i,
        time: t,
      });
    }
    prev = t;
    prevIndex = i;
  }
  return findings;
}

/**
 * Validate candle data quality
 *
 * Runs all enabled detection checks (duplicates, time order, gaps, OHLC errors,
 * price spikes, volume anomalies, stale data, split hints) and
 * returns a consolidated validation result.
 *
 * @param candles - Raw or normalized candle array
 * @param options - Validation options to control which checks are enabled
 * @returns Validation result with findings grouped by severity
 *
 * @example
 * ```ts
 * const result = validateCandles(candles, { gaps: true, duplicates: true });
 * if (!result.valid) {
 *   console.log("Errors:", result.errors);
 * }
 * ```
 */
export function validateCandles(
  candles: Candle[] | NormalizedCandle[],
  options?: ValidationOptions,
): ValidationResult {
  const normalized = prepareCandles(candles);

  const opts: ValidationOptions = options ?? {};
  const findings: ValidationFinding[] = [];

  // Duplicate detection (default: true)
  if (opts.duplicates !== false) {
    findings.push(...detectDuplicates(normalized));
  }

  // Time order (default: true)
  if (opts.order !== false) {
    findings.push(...detectOutOfOrder(normalized));
  }

  // Gap detection (default: true)
  if (opts.gaps !== false) {
    const gapOpts: GapDetectionOptions | undefined =
      typeof opts.gaps === "object" ? opts.gaps : undefined;
    findings.push(...detectGaps(normalized, gapOpts));
  }

  // OHLC consistency (default: true)
  if (opts.ohlc !== false) {
    findings.push(...detectOhlcErrors(normalized));
  }

  // Price spikes (default: true)
  if (opts.spikes !== false) {
    const spikeOpts: SpikeDetectionOptions | undefined =
      typeof opts.spikes === "object" ? opts.spikes : undefined;
    findings.push(...detectPriceSpikes(normalized, spikeOpts));
  }

  // Volume anomalies (default: true)
  if (opts.volumeAnomalies !== false) {
    const volOpts: VolumeAnomalyOptions | undefined =
      typeof opts.volumeAnomalies === "object" ? opts.volumeAnomalies : undefined;
    findings.push(...detectVolumeAnomalies(normalized, volOpts));
  }

  // Stale data (default: true)
  if (opts.stale !== false) {
    const staleOpts: StaleDetectionOptions | undefined =
      typeof opts.stale === "object" ? opts.stale : undefined;
    findings.push(...detectStaleData(normalized, staleOpts));
  }

  // Split hints (default: false)
  if (opts.splits === true) {
    findings.push(...detectSplitHints(normalized));
  }

  // Categorize findings by severity
  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warning");
  const info = findings.filter((f) => f.severity === "info");

  const result: ValidationResult = {
    valid: errors.length === 0,
    totalFindings: findings.length,
    errors,
    warnings,
    info,
  };

  // Auto-clean: remove duplicates and sort by time
  if (opts.autoClean) {
    const cleaned = removeDuplicates(normalized);
    cleaned.sort(compareTimeNonFiniteLast);
    result.cleanedCandles = cleaned;
  }

  return result;
}
