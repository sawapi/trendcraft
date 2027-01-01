/**
 * Adjusting price history for stock splits and reverse splits
 */

import type { Candle, NormalizedCandle } from "../types";
import { ensureNormalized, normalizeTime } from "./normalize";

/**
 * A stock split or reverse split: `from` old shares became `to` new ones.
 *
 * Two numbers, because data sources disagree on which way a single ratio
 * goes: a 2-for-1 split is `2` in some and `0.5` in others.
 *
 * @example
 * ```ts
 * const split: StockSplit = { time: "2024-06-10", from: 1, to: 10 };
 * const reverseSplit: StockSplit = { time: "2022-09-23", from: 20, to: 1 };
 * ```
 */
export type StockSplit = {
  /**
   * When the new share count starts trading (the ex-date), in any form a
   * candle's `time` takes. Bars before this time are in old shares. A date
   * without a time is 00:00 UTC; where that is not between the last old bar
   * and the first new one (daily bars stamped at midnight east of UTC,
   * after-hours bars), pass the time of the first bar in new shares.
   */
  time: number | string;
  /** Shares before the split */
  from: number;
  /** The shares they became */
  to: number;
};

/**
 * Splits with their times in epoch milliseconds, in time order.
 *
 * @throws Error if a time cannot be read, or a share count is not a positive
 * finite number
 */
export function normalizeSplits(
  splits: readonly StockSplit[],
): { time: number; from: number; to: number }[] {
  return splits
    .map(({ time, from, to }, i) => {
      const ms = normalizeTime(time);
      const ratio = from / to;
      if (!(Number.isFinite(ms) && from > 0 && ratio > 0 && ratio < Number.POSITIVE_INFINITY)) {
        throw new Error(
          `Split at index ${i} needs a time and positive from and to (got ${time}, ${from}, ${to})`,
        );
      }
      return { time: ms, from, to };
    })
    .sort((a, b) => a.time - b.time);
}

/**
 * Put unadjusted candles in today's shares: for each split, the prices of the
 * bars before it are multiplied by `from / to` and their volume by
 * `to / from`. Without this, a split looks like a crash, and a reverse split
 * like a surge, to every indicator and backtest that reads across it.
 *
 * - Give it unadjusted data only. It does not guess: data that is adjusted
 *   already would be adjusted twice. `validateCandles(candles, { splits })`
 *   warns about each split that daily or shorter bars are not adjusted for.
 * - Every split given is applied, also one after the last candle. Leave out a
 *   split that is announced but has not happened.
 * - Adjust before resampling: a weekly bar that holds a split mixes old and
 *   new shares, which cannot be undone.
 * - Volume is not rounded, so that it does not become 0 after large reverse
 *   splits. Dividends are not adjusted for.
 *
 * @param candles - Unadjusted candles
 * @param splits - The splits, in any order; those at the same time combine
 * @returns New candles in time order; the input is not changed
 * @throws Error if a candle has a non-finite value, or a split has a time that
 * cannot be read or a share count that is not a positive number
 *
 * @example
 * ```ts
 * const adjusted = adjustForSplits(candles, [
 *   { time: "2022-09-23", from: 20, to: 1 }, // 1-for-20 reverse split
 *   { time: "2024-06-10", from: 1, to: 10 }, // 10-for-1 split
 * ]);
 * const momentum = rsi(adjusted, { period: 14 });
 * ```
 */
export function adjustForSplits(
  candles: Candle[] | NormalizedCandle[],
  splits: readonly StockSplit[],
): NormalizedCandle[] {
  const pending = normalizeSplits(splits);
  const result = ensureNormalized(candles).map((c) => ({ ...c }));
  let from = 1;
  let to = 1;
  for (let i = result.length - 1; i >= 0; i--) {
    const candle = result[i];
    while (pending.length > 0 && candle.time < pending[pending.length - 1].time) {
      const split = pending.pop() as (typeof pending)[number];
      from *= split.from;
      to *= split.to;
    }
    if (from === to) continue;
    candle.open = (candle.open * from) / to;
    candle.high = (candle.high * from) / to;
    candle.low = (candle.low * from) / to;
    candle.close = (candle.close * from) / to;
    candle.volume = (candle.volume * to) / from;
  }
  return result;
}
