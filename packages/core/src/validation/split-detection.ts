/**
 * Stock split detection for candle data
 *
 * Two checks: one guesses at splits from price and volume, the other compares
 * the price with a list of known splits.
 */

import { normalizeSplits, type StockSplit } from "../core/split-adjustment";
import type { NormalizedCandle } from "../types";
import type { ValidationFinding } from "./types";

/** Smallest jump taken for a split: short of 2, as the stock also moves overnight. */
const MIN_JUMP = 1.8;

/**
 * Turnover (close x volume) over this many times the median of the bars before
 * means that news moved the price: a split changes the price and the number of
 * shares, not the money traded.
 */
const MAX_TURNOVER = 50;
const LOOKBACK = 20;

/**
 * Smallest known split to check (5-for-4). Below it, an ordinary overnight
 * move is as large as the split.
 */
const MIN_KNOWN = 1.25;

/** The move from a bar's close to the next bar's open, as a log; NaN without both. */
const overnight = (prev?: NormalizedCandle, next?: NormalizedCandle): number =>
  Math.log((next?.open as number) / (prev?.close as number));

const turnover = (candle: NormalizedCandle): number => candle.close * candle.volume;

/**
 * Detect potential stock splits without a list of them
 *
 * Reports a bar that opens at least 1.8 times above or below the previous
 * close, unless the money traded is over 50 times the median of the 20 bars
 * before, as it is when news moves the price. The ratio in the message is the
 * size of the jump, rounded.
 *
 * It is a hint: the price also moves on the day of a split, so a 1-for-20
 * reverse split can show as ~1:17, and a real surge or crash can look like a
 * split. Splits smaller than 2-for-1, such as 3-for-2, are not found. Take the
 * exact dates and ratios from your data provider's list of corporate actions,
 * and use it with
 * `validateCandles(candles, { splits: list })` and `adjustForSplits`.
 *
 * @param candles - Array of normalized candles
 * @returns Array of validation findings for suspected splits
 *
 * @example
 * ```ts
 * const findings = detectSplitHints(candles);
 * // findings: [{ severity: "info", category: "split", message: "Possible ~2:1 split ..." }]
 * ```
 */
export function detectSplitHints(candles: NormalizedCandle[]): ValidationFinding[] {
  const findings: ValidationFinding[] = [];

  for (let i = 1; i < candles.length; i++) {
    const move = overnight(candles[i - 1], candles[i]);
    const size = Math.abs(move);
    if (!(size >= Math.log(MIN_JUMP) && size < Number.POSITIVE_INFINITY)) continue;

    const usual = candles
      .slice(Math.max(0, i - LOOKBACK), i)
      .map(turnover)
      .filter((t) => t > 0)
      .sort((a, b) => a - b);
    if (turnover(candles[i]) > MAX_TURNOVER * usual[usual.length >> 1]) continue;

    const about = Math.round(Math.exp(size));
    const label = move < 0 ? `${about}:1 split` : `1:${about} reverse split`;
    findings.push({
      severity: "info",
      category: "split",
      message: `Possible ~${label} at index ${i}: close ${candles[i - 1].close} -> open ${candles[i].open}`,
      index: i,
      time: candles[i].time,
    });
  }

  return findings;
}

/**
 * The known splits that the candles are not adjusted for: those where the
 * price still jumps by about the split's ratio. A move from one bar's close to
 * the next one's open is taken as unadjusted when it is nearer to the split
 * than to no move at all.
 *
 * The bar on either side of the split's time is looked at too, so that a time
 * that is one bar off does not pass unadjusted data as adjusted; the finding
 * then has the time of the bar with the jump. Splits between the same two bars
 * are taken together. Not checked: splits before the second bar or after the
 * last, those smaller than 5-for-4, and bars without a positive open and close.
 * In bars longer than a day the jump is usually inside a bar, where it is not
 * seen.
 */
export function detectUnadjustedSplits(
  candles: NormalizedCandle[],
  splits: readonly StockSplit[],
): ValidationFinding[] {
  const known = normalizeSplits(splits);
  const bars = candles
    .filter((c) => Number.isFinite(c.time) && c.open > 0 && c.close > 0)
    .sort((a, b) => a.time - b.time);
  const move = (bar: number) => overnight(bars[bar - 1], bars[bar]);

  const findings: ValidationFinding[] = [];
  for (let at = 1; at < bars.length; at++) {
    let from = 1;
    let to = 1;
    for (const split of known) {
      if (split.time > bars[at - 1].time && split.time <= bars[at].time) {
        from *= split.from;
        to *= split.to;
      }
    }
    if (Math.max(from / to, to / from) < MIN_KNOWN) continue;

    const off = (bar: number) => Math.abs(move(bar) - Math.log(from / to));
    const bar = [at, at - 1, at + 1].reduce((a, b) => (off(b) < off(a) ? b : a));
    if (off(bar) >= Math.abs(move(bar))) continue;

    const index = candles.indexOf(bars[bar]);
    findings.push({
      severity: "warning",
      category: "split",
      message: `Not adjusted for the ${to}-for-${from} split at index ${index}: close ${bars[bar - 1].close} -> open ${bars[bar].open}`,
      index,
      time: bars[bar].time,
    });
  }
  return findings;
}
