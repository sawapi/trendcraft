/**
 * Critical values and p-values for the two-variable Engle-Granger
 * cointegration test.
 *
 * The ADF statistic of the residuals from an estimated cointegrating
 * regression does not follow the one-variable Dickey-Fuller distribution:
 * the regression picks the hedge ratio that makes the residuals look as
 * stationary as possible, which pushes the statistic to the left. Comparing
 * it against one-variable ADF critical values rejects the null of no
 * cointegration far more often than the nominal level (15% at a
 * nominal 5% for 2,000 pairs of independent random walks of 500 bars).
 *
 * @module pairs/cointegration
 */

import { normalCdf } from "../core/statistics";

/**
 * Response-surface coefficients `[β∞, β1, β2]` for N = 2 (two I(1) series),
 * constant in the cointegrating regression, no trend.
 * Source: MacKinnon (2010), "Critical Values for Cointegration Tests",
 * Queen's Economics Department Working Paper 1227, Table 2 (τc, N = 2).
 */
const EG2_CRIT_COEFS = {
  "1%": [-3.89644, -10.9519, -22.527],
  "5%": [-3.33613, -6.1101, -6.823],
  "10%": [-3.04445, -4.2412, -2.72],
} as const;

/**
 * Finite-sample critical values of the two-variable Engle-Granger test
 * (constant, no trend): `β∞ + β1/T + β2/T²` with `T` the sample size.
 */
export function engleGrangerCriticalValues(sampleSize: number): {
  "1%": number;
  "5%": number;
  "10%": number;
} {
  const crit = (c: readonly number[]) =>
    sampleSize > 0 ? c[0] + c[1] / sampleSize + c[2] / sampleSize ** 2 : c[0];
  return {
    "1%": crit(EG2_CRIT_COEFS["1%"]),
    "5%": crit(EG2_CRIT_COEFS["5%"]),
    "10%": crit(EG2_CRIT_COEFS["10%"]),
  };
}

// Approximate asymptotic distribution for N = 2, constant:
// p = Φ(γ0 + γ1·τ + γ2·τ² [+ γ3·τ³]). The quadratic left-tail fit is used for
// τ ≤ τ* (absolute error below 0.001 there) and the cubic fit above it;
// outside [τmin, τmax] the fits break down and p is 0 or 1.
// Source: MacKinnon (1992), "Approximate Asymptotic Distribution Functions
// for Unit Roots and Cointegration Tests", Queen's Economics Department
// Working Paper 861, Tables 3 and 4 (τc(2)).
const EG2_TAU_MIN = -18.86;
const EG2_TAU_MAX = 1.03;
const EG2_TAU_STAR = -2.285;
const EG2_SMALL_P = [2.92, 1.5012, 0.0398];
const EG2_LARGE_P = [2.2092, 0.6808, -0.2705, -0.03833];

/**
 * Approximate asymptotic p-value of the two-variable Engle-Granger statistic
 * (constant, no trend).
 */
export function engleGrangerPValue(stat: number): number {
  if (!Number.isFinite(stat)) return stat < 0 ? 0 : 1;
  if (stat > EG2_TAU_MAX) return 1;
  if (stat < EG2_TAU_MIN) return 0;
  const coefs = stat <= EG2_TAU_STAR ? EG2_SMALL_P : EG2_LARGE_P;
  let z = 0;
  for (let i = coefs.length - 1; i >= 0; i--) z = z * stat + coefs[i];
  return normalCdf(z);
}
