/**
 * Blend candles: OHLC bars of a ratio, a spread or a basket, built from the
 * bars of its parts.
 *
 * Open and close can be calculated from the parts. High and low cannot: the
 * parts do not reach theirs at the same moment, so dividing high by high gives
 * a price that need not have traded, and a range that is too narrow for a ratio
 * and too wide for a product. They are estimated here from the ranges of the
 * parts and how the parts move together.
 *
 * @module pairs/blend-candles
 */

import { ensureNormalized } from "../core/normalize";
import type { Candle, NormalizedCandle } from "../types";
import { assertOneOf, keywords } from "../utils/validate-keyword";

/** One part of a blend, for {@link blendCandles} */
export type BlendPart = {
  /** Candles of the part, from the same trading hours as the other parts */
  candles: Candle[] | NormalizedCandle[];
  /** `"product"`: exponent (a ratio is `1` and `-1`). `"sum"`: multiplier (a spread is `1` and `-hedgeRatio`) */
  weight: number;
};

/** Options of {@link blendCandles} */
export type BlendCandlesOptions = {
  /** `"product"` multiplies the parts, `"sum"` adds them (default: `"product"`) */
  mode?: "product" | "sum";
};

/**
 * A candle of a blend. Open and close are calculated from the parts; high and
 * low never are. `volume` is always 0: units of different instruments do not add up.
 */
export type BlendCandle = NormalizedCandle & {
  /**
   * Where `high` and `low` come from: `"estimated"`, or `"body"` on the first
   * five bars, where they only span open and close
   */
  highLow: "estimated" | "body";
};

/** Moves from close to close used for the correlation of two parts, and the fewest it needs */
const LOOKBACK = 40;
const MIN_MOVES = 5;

/**
 * Length of both wicks together: RANGE times the joint range of the parts, less
 * BODY times the body. Fitted to bars whose real high and low were known.
 */
const RANGE = 0.67;
const BODY = 0.39;

/**
 * Build candles of a ratio, a spread or a basket from the candles of its parts
 *
 * Open and close are calculated. High and low are estimates, good enough for a
 * chart or an ATR; whether a price was reached on a given bar cannot be read
 * from them. The parts must trade at the same hours: otherwise the range is
 * wrong, and nothing in the input shows it.
 *
 * The parts are joined on `time`; only bars present in all of them are used. A
 * bar uses only itself and the bars before it. Finer bars give better candles:
 * blend those, then {@link resample}.
 *
 * @param parts - Candles and weight of each part, at least two
 * @param options - Blend options
 * @returns One candle per shared bar
 * @throws Error if there are fewer than two parts, a weight is 0 or not finite,
 *   the mode is unknown, or `"product"` meets a price of 0 or below
 *
 * @example
 * ```ts
 * // Nasdaq 100 divided by S&P 500
 * const ratio = blendCandles([
 *   { candles: nasdaqCandles, weight: 1 },
 *   { candles: sp500Candles, weight: -1 },
 * ]);
 * const range = atr(ratio, { period: 14 });
 * ```
 */
export function blendCandles(parts: BlendPart[], options: BlendCandlesOptions = {}): BlendCandle[] {
  const { mode = "product" } = options;
  const product = mode === "product";
  assertOneOf("blendCandles mode", mode, keywords<typeof mode>()(["product", "sum"]));
  if (parts.length < 2) throw new Error("blendCandles: at least two parts are required");
  for (const { weight } of parts) {
    if (!Number.isFinite(weight) || weight === 0) {
      throw new Error(`blendCandles: weight must be a finite number other than 0, got ${weight}`);
    }
  }
  const [first, ...rest] = parts.map((p) => ensureNormalized(p.candles));
  const byTime = rest.map((candles) => new Map(candles.map((c) => [c.time, c])));

  const out: BlendCandle[] = [];
  // Weighted close-to-close moves of the last LOOKBACK bars, one row per bar
  const moves: number[][] = [];
  let before: number[] | undefined;

  for (const bar of first) {
    const bars = [bar, ...byTime.map((m) => m.get(bar.time))];
    if (!bars.every((b) => b !== undefined)) continue;
    const on = (price: number, i: number) => {
      if (product && !(price > 0)) {
        throw new Error(
          `blendCandles: mode "product" needs prices above 0, got ${price} in parts[${i}]`,
        );
      }
      return parts[i].weight * (product ? Math.log(price) : price);
    };
    let open = 0;
    let close = 0;
    let most = 0;
    let least = 0;
    let up = 0;
    let down = 0;
    const closes: number[] = [];
    const ranges: number[] = [];
    bars.forEach((b, i) => {
      const o = on(b.open, i);
      const c = on(b.close, i);
      const x = on(b.high, i);
      const y = on(b.low, i);
      // A negative weight turns the part over. A bar whose high or low leaves out its body is widened to it
      const h = Math.max(x, y, o, c);
      const l = Math.min(x, y, o, c);
      const body = Math.abs(c - o);
      const above = h - Math.max(o, c);
      const below = Math.min(o, c) - l;
      open += o;
      close += c;
      most += h;
      least += l;
      up += above * (above + body);
      down += below * (below + body);
      closes.push(c);
      ranges.push(h - l);
    });
    if (before) {
      const last = before;
      moves.push(closes.map((c, i) => c - last[i]));
      if (moves.length > LOOKBACK) moves.shift();
    }
    before = closes;

    let high = Math.max(open, close);
    let low = Math.min(open, close);
    const known = moves.length >= MIN_MOVES;
    if (known) {
      let square = 0;
      for (let i = 0; i < parts.length; i++) {
        for (let j = 0; j < parts.length; j++) {
          square += ranges[i] * ranges[j] * (i === j ? 1 : together(moves, i, j));
        }
      }
      // Both wicks together, then split by the wicks of the parts
      const wicks = Math.max(
        0,
        RANGE * Math.sqrt(Math.max(square, 0)) - BODY * Math.abs(close - open),
      );
      const share = up + down > 0 ? up / (up + down) : 0.5;
      high = Math.min(high + wicks * share, Math.max(most, high));
      low = Math.max(low - wicks * (1 - share), Math.min(least, low));
    }
    const back = product ? Math.exp : (x: number) => x;
    out.push({
      time: bar.time,
      open: back(open),
      high: back(high),
      low: back(low),
      close: back(close),
      volume: 0,
      highLow: known ? "estimated" : "body",
    });
  }
  return out;
}

/** Correlation of two parts' moves around zero */
function together(moves: number[][], i: number, j: number): number {
  let ij = 0;
  let ii = 0;
  let jj = 0;
  for (const m of moves) {
    ij += m[i] * m[j];
    ii += m[i] * m[i];
    jj += m[j] * m[j];
  }
  return ii > 0 && jj > 0 ? ij / Math.sqrt(ii * jj) : 0;
}
