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
import { detectSplitHints, detectUnadjustedSplits } from "./split-detection";
import { detectStaleData } from "./stale-detection";
import type { ValidationFinding, ValidationOptions, ValidationResult } from "./types";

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

/** The settings of a check that is given as `true` or as its settings. */
const detail = <T extends object>(option: boolean | T | undefined): T | undefined =>
  typeof option === "object" ? option : undefined;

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

  // On unless turned off
  if (opts.duplicates !== false) findings.push(...detectDuplicates(normalized));
  if (opts.order !== false) findings.push(...detectOutOfOrder(normalized));
  if (opts.gaps !== false) findings.push(...detectGaps(normalized, detail(opts.gaps)));
  if (opts.ohlc !== false) findings.push(...detectOhlcErrors(normalized));
  if (opts.spikes !== false) findings.push(...detectPriceSpikes(normalized, detail(opts.spikes)));
  if (opts.volumeAnomalies !== false) {
    findings.push(...detectVolumeAnomalies(normalized, detail(opts.volumeAnomalies)));
  }
  if (opts.stale !== false) findings.push(...detectStaleData(normalized, detail(opts.stale)));

  // Off by default: the known splits not adjusted for, or hints
  const splits = detail(opts.splits);
  if (splits) findings.push(...detectUnadjustedSplits(normalized, splits));
  else if (opts.splits === true) findings.push(...detectSplitHints(normalized));

  const bySeverity = (severity: ValidationFinding["severity"]) =>
    findings.filter((f) => f.severity === severity);
  const errors = bySeverity("error");

  const result: ValidationResult = {
    valid: errors.length === 0,
    totalFindings: findings.length,
    errors,
    warnings: bySeverity("warning"),
    info: bySeverity("info"),
  };

  // Auto-clean: remove duplicates and sort by time
  if (opts.autoClean) {
    const cleaned = removeDuplicates(normalized);
    cleaned.sort(compareTimeNonFiniteLast);
    result.cleanedCandles = cleaned;
  }

  return result;
}
