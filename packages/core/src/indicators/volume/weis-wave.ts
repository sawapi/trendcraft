/**
 * Weis Wave Volume
 *
 * Accumulates volume within price waves (directional moves).
 * When the price direction reverses, a new wave begins.
 */

import { ensureNormalized } from "../../core/normalize";
import { tagSeries } from "../../core/tag-series";
import type { Candle, NormalizedCandle, Series } from "../../types";
import { priceMove, ROUNDING_TOLERANCE } from "../../utils/rounding-tie";
import { assertOneOf, keywords } from "../../utils/validate-keyword";
import { assertNonNegative } from "../../utils/validate-number";

const METHODS = keywords<NonNullable<WeisWaveOptions["method"]>>()(["close", "highlow"]);

/**
 * Weis Wave value
 */
export type WeisWaveValue = {
  /** Cumulative volume for the current wave */
  waveVolume: number;
  /** Current wave direction */
  direction: "up" | "down";
};

/**
 * Weis Wave options
 */
export type WeisWaveOptions = {
  /** Price method for direction detection: 'close' or 'highlow' (default: 'close') */
  method?: "close" | "highlow";
  /** Minimum price change to trigger a new wave (default: 0) */
  threshold?: number;
};

/**
 * Calculate Weis Wave Volume
 *
 * Accumulates volume while price moves in one direction.
 * When price reverses (based on close or high/low), a new wave starts.
 *
 * @param candles - Array of candles (raw or normalized)
 * @param options - Options
 * @returns Series of Weis Wave values
 *
 * @example
 * ```ts
 * const waves = weisWave(candles);
 * ```
 */
export function weisWave(
  candles: Candle[] | NormalizedCandle[],
  options: WeisWaveOptions = {},
): Series<WeisWaveValue> {
  const { method = "close", threshold = 0 } = options;
  assertOneOf("Weis Wave method", method, METHODS);
  assertNonNegative("Weis Wave threshold", threshold);

  const normalized = ensureNormalized(candles);

  if (normalized.length === 0) {
    return [];
  }

  const result: Series<WeisWaveValue> = [];
  let currentDirection: "up" | "down" = "up";
  let waveVolume = normalized[0].volume;

  // Initialize direction from first two bars if available
  if (normalized.length >= 2) {
    const priceChange = priceMove(
      directionPrice(normalized[1], method),
      directionPrice(normalized[0], method),
    );
    currentDirection = priceChange >= 0 ? "up" : "down";
  }

  result.push({
    time: normalized[0].time,
    value: { waveVolume, direction: currentDirection },
  });

  for (let i = 1; i < normalized.length; i++) {
    const price = directionPrice(normalized[i], method);
    const prevPrice = directionPrice(normalized[i - 1], method);
    const priceChange = priceMove(price, prevPrice);

    // Check if direction reverses
    const newDirection: "up" | "down" = priceChange >= 0 ? "up" : "down";
    const reversed =
      newDirection !== currentDirection && exceedsThreshold(price, prevPrice, threshold);

    if (reversed) {
      currentDirection = newDirection;
      waveVolume = normalized[i].volume;
    } else {
      waveVolume += normalized[i].volume;
    }

    result.push({
      time: normalized[i].time,
      value: { waveVolume, direction: currentDirection },
    });
  }

  return tagSeries(result, { kind: "weisWave", overlay: false, label: "Weis Wave" });
}

/** The price whose moves set the wave direction. */
export function directionPrice(
  candle: { high: number; low: number; close: number },
  method: "close" | "highlow",
): number {
  return method === "highlow" ? (candle.high + candle.low) / 2 : candle.close;
}

/** Whether a move is larger than the threshold by more than rounding. */
export function exceedsThreshold(price: number, prevPrice: number, threshold: number): boolean {
  const rounding = ROUNDING_TOLERANCE * (Math.abs(price) + Math.abs(prevPrice));
  return Math.abs(price - prevPrice) - threshold > rounding;
}
