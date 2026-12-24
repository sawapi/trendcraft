/**
 * Comparisons that must not read floating-point rounding as a price move.
 */

/** Largest rounding difference between equal prices, as a share of |a| + |b|. */
export const ROUNDING_TOLERANCE = 1e-14;

/**
 * Whether two values are equal once floating-point rounding is ignored.
 *
 * Bars with a high / low / close of 66.12 / 66.00 / 66.06 and
 * 66.10 / 65.98 / 66.10 share a typical price, but the computed values are
 * 66.06 and 66.05999999999999. An indicator that branches on "above or below
 * the previous value" would take that step for a move. The tolerance is about
 * a hundred rounding steps wide: a 0.01 move still counts at a price of 1e11.
 *
 * The tolerance follows the size of the two values, not of the prices they
 * were computed from. When those have opposite signs and nearly cancel, their
 * rounding error can exceed it.
 *
 * @param a - first value
 * @param b - second value
 * @returns true if the values differ by no more than rounding
 *
 * @example
 * ```ts
 * isRoundingTie(0.1 + 0.2, 0.3); // true
 * isRoundingTie(66.06, 66.07); // false
 * ```
 */
export function isRoundingTie(a: number, b: number): boolean {
  return Math.abs(a - b) <= ROUNDING_TOLERANCE * (Math.abs(a) + Math.abs(b));
}

/**
 * `a - b`, or exactly 0 when the two differ only by rounding (see
 * {@link isRoundingTie}), for indicators that branch on the sign of a move or
 * divide by a sum of moves.
 *
 * @param a - current value
 * @param b - value to compare it with
 * @returns the difference, 0 for a rounding tie
 *
 * @example
 * ```ts
 * priceMove(0.1 + 0.2, 0.3); // 0
 * priceMove(66.5, 66.25); // 0.25
 * ```
 */
export function priceMove(a: number, b: number): number {
  return isRoundingTie(a, b) ? 0 : a - b;
}
