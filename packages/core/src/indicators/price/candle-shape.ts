/**
 * Candlestick Shape Classification
 *
 * Sorts a single candle into one of 17 traditional shape categories by its
 * body and shadows alone:
 * - Bullish (0-5): marubozu, close_shaven, open_shaven, normal, small, long_upper
 * - Bearish (6-11): marubozu, close_shaven, open_shaven, normal, small, long_lower
 * - Doji (12-16): four_price, dragonfly, gravestone, long_legged, standard
 */

import {
  bodyRatio,
  bodySize,
  candleRange,
  isBullish,
  lowerShadow,
  upperShadow,
} from "../../signals/candlestick/utils";
import type { NormalizedCandle } from "../../types";

// ============================================
// Shape category IDs
// ============================================

// Bullish shapes (close >= open, bodyRatio >= 0.05)
export const SHAPE_BULL_MARUBOZU = 0;
export const SHAPE_BULL_CLOSE_SHAVEN = 1;
export const SHAPE_BULL_OPEN_SHAVEN = 2;
export const SHAPE_BULL_NORMAL = 3;
export const SHAPE_BULL_SMALL = 4;
export const SHAPE_BULL_LONG_UPPER = 5;

// Bearish shapes (close < open, bodyRatio >= 0.05)
export const SHAPE_BEAR_MARUBOZU = 6;
export const SHAPE_BEAR_CLOSE_SHAVEN = 7;
export const SHAPE_BEAR_OPEN_SHAVEN = 8;
export const SHAPE_BEAR_NORMAL = 9;
export const SHAPE_BEAR_SMALL = 10;
export const SHAPE_BEAR_LONG_LOWER = 11;

// Doji shapes (bodyRatio < 0.05)
export const SHAPE_FOUR_PRICE_DOJI = 12;
export const SHAPE_DRAGONFLY_DOJI = 13;
export const SHAPE_GRAVESTONE_DOJI = 14;
export const SHAPE_LONG_LEGGED_DOJI = 15;
export const SHAPE_STANDARD_DOJI = 16;

/**
 * Human-readable shape names indexed by shape ID
 */
export const SHAPE_NAMES: readonly string[] = [
  "bull_marubozu",
  "bull_close_shaven",
  "bull_open_shaven",
  "bull_normal",
  "bull_small",
  "bull_long_upper",
  "bear_marubozu",
  "bear_close_shaven",
  "bear_open_shaven",
  "bear_normal",
  "bear_small",
  "bear_long_lower",
  "four_price_doji",
  "dragonfly_doji",
  "gravestone_doji",
  "long_legged_doji",
  "standard_doji",
];

// ============================================
// Classification thresholds
// ============================================

const DOJI_THRESHOLD = 0.05;
const SMALL_BODY_THRESHOLD = 0.35;
const MARUBOZU_THRESHOLD = 0.85;
const TINY_SHADOW_THRESHOLD = 0.05;
const DOMINANT_SHADOW_RATIO = 3.0;
const LONG_LEGGED_THRESHOLD = 0.3;
const FOUR_PRICE_THRESHOLD = 1e-10;

// ============================================
// Shape classification
// ============================================

/**
 * Classify a candle into one of 17 shape categories.
 *
 * Decision tree (priority order):
 * 1. Four-price doji (range ≈ 0)
 * 2. Doji group (bodyRatio < 0.05)
 * 3. Bullish shapes (close >= open)
 * 4. Bearish shapes (close < open, mirror of bullish)
 *
 * @param candle - Normalized candle
 * @returns Shape category ID (0-16)
 *
 * @example
 * ```ts
 * const shape = classifyShape({ time: 0, open: 90, close: 110, high: 111, low: 89, volume: 1000 });
 * // shape = 0 (bull_marubozu)
 * ```
 */
export function classifyShape(candle: NormalizedCandle): number {
  const range = candleRange(candle);

  // 1. Four-price doji: all OHLC nearly equal
  if (range < FOUR_PRICE_THRESHOLD) {
    return SHAPE_FOUR_PRICE_DOJI;
  }

  const ratio = bodyRatio(candle);

  // 2. Doji group: very small body
  if (ratio < DOJI_THRESHOLD) {
    const upper = upperShadow(candle);
    const lower = lowerShadow(candle);

    // Avoid division by zero for tiny shadows
    if (lower > FOUR_PRICE_THRESHOLD && upper / lower > DOMINANT_SHADOW_RATIO) {
      return SHAPE_GRAVESTONE_DOJI;
    }
    if (upper > FOUR_PRICE_THRESHOLD && lower / upper > DOMINANT_SHADOW_RATIO) {
      return SHAPE_DRAGONFLY_DOJI;
    }
    if (upper > range * LONG_LEGGED_THRESHOLD && lower > range * LONG_LEGGED_THRESHOLD) {
      return SHAPE_LONG_LEGGED_DOJI;
    }
    return SHAPE_STANDARD_DOJI;
  }

  const body = bodySize(candle);
  const upper = upperShadow(candle);
  const lower = lowerShadow(candle);

  // 3. Bullish shapes
  if (isBullish(candle)) {
    // a. Marubozu: large body, tiny shadows
    if (
      ratio > MARUBOZU_THRESHOLD &&
      upper / range < TINY_SHADOW_THRESHOLD &&
      lower / range < TINY_SHADOW_THRESHOLD
    ) {
      return SHAPE_BULL_MARUBOZU;
    }
    // b. Long upper shadow: upper > body (reversal hint)
    if (upper > body) {
      return SHAPE_BULL_LONG_UPPER;
    }
    // c. Close shaven (大引坊主): tiny upper shadow, lower shadow present
    if (upper / range < TINY_SHADOW_THRESHOLD) {
      return SHAPE_BULL_CLOSE_SHAVEN;
    }
    // d. Open shaven (寄付坊主): tiny lower shadow, upper shadow present
    if (lower / range < TINY_SHADOW_THRESHOLD) {
      return SHAPE_BULL_OPEN_SHAVEN;
    }
    // e. Small body
    if (ratio < SMALL_BODY_THRESHOLD) {
      return SHAPE_BULL_SMALL;
    }
    // f. Normal bullish
    return SHAPE_BULL_NORMAL;
  }

  // 4. Bearish shapes (mirror of bullish)
  // a. Marubozu
  if (
    ratio > MARUBOZU_THRESHOLD &&
    upper / range < TINY_SHADOW_THRESHOLD &&
    lower / range < TINY_SHADOW_THRESHOLD
  ) {
    return SHAPE_BEAR_MARUBOZU;
  }
  // b. Long lower shadow: lower > body (reversal hint)
  if (lower > body) {
    return SHAPE_BEAR_LONG_LOWER;
  }
  // c. Close shaven (大引坊主): tiny lower shadow, upper shadow present
  if (lower / range < TINY_SHADOW_THRESHOLD) {
    return SHAPE_BEAR_CLOSE_SHAVEN;
  }
  // d. Open shaven (寄付坊主): tiny upper shadow, lower shadow present
  if (upper / range < TINY_SHADOW_THRESHOLD) {
    return SHAPE_BEAR_OPEN_SHAVEN;
  }
  // e. Small body
  if (ratio < SMALL_BODY_THRESHOLD) {
    return SHAPE_BEAR_SMALL;
  }
  // f. Normal bearish
  return SHAPE_BEAR_NORMAL;
}
