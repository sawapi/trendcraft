/**
 * Alpha Decay / Signal Degradation Monitor types
 *
 * Types for tracking whether a strategy's predictive power
 * degrades over time using rolling IC, hit rate, and CUSUM.
 */

/** Single observation for decay analysis */
export type DecayObservation = {
  time: number;
  /** Signal value (predicted direction or magnitude) */
  signal: number;
  /** Actual forward return */
  forwardReturn: number;
};

/** Rolling IC data point */
export type RollingICPoint = {
  time: number;
  /**
   * Information Coefficient (rank correlation between signal and forward
   * return); `null` when the signal or the return is constant in the window
   */
  ic: number | null;
  /** P-value for the IC (significance); `null` with the IC */
  pValue: number | null;
  /** Number of observations in the window */
  sampleSize: number;
};

/** Hit rate data point */
export type HitRatePoint = {
  time: number;
  /** Hit rate (% of correct direction predictions) */
  hitRate: number;
  /** Number of observations */
  sampleSize: number;
};

/** CUSUM structural break detection result */
export type CusumBreak = {
  /** Time of the last observation in the block where the break was detected */
  time: number;
  /** Index of the block in `cusumSeries` (one block = `window` observations) */
  index: number;
  /** CUSUM statistic value at break */
  cusumValue: number;
  /** Direction of break: "degradation" or "improvement" */
  direction: "degradation" | "improvement";
};

/** Overall decay assessment */
export type DecayAssessment = {
  /** Current regime: healthy, warning, degraded, critical */
  status: "healthy" | "warning" | "degraded" | "critical";
  /** Human-readable explanation */
  reason: string;
  /** Current rolling IC (latest window); `null` when it cannot be computed (the status then rests on the hit rate) */
  currentIC: number | null;
  /** Current hit rate (latest window) */
  currentHitRate: number;
  /** Trend of IC over time (slope of linear regression on IC) */
  icTrend: number;
  /** Estimated half-life in bars (how many bars until IC halves). Null if IC is stable/increasing */
  halfLife: number | null;
  /**
   * Degradation breaks in the last two CUSUM blocks, the ones behind a
   * `degraded` status. Every break is in `AlphaDecayResult.breaks`.
   */
  breaks: CusumBreak[];
};

/** Alpha decay monitor result */
export type AlphaDecayResult = {
  /** Rolling IC series */
  rollingIC: RollingICPoint[];
  /** Rolling hit rate series */
  rollingHitRate: HitRatePoint[];
  /**
   * Lower (degradation) CUSUM sum per block of `window` observations, timed
   * at the block's last observation; 0 for the two reference blocks. Empty
   * with fewer than three blocks that have an IC.
   */
  cusumSeries: Array<{ time: number; value: number }>;
  /** Every structural break detected, in both directions, oldest first */
  breaks: CusumBreak[];
  /** Overall assessment */
  assessment: DecayAssessment;
};

/** Options for alpha decay analysis */
export type AlphaDecayOptions = {
  /** Rolling window size for IC/hit rate (default: 60) */
  window?: number;
  /** Forward return lookback in bars (default: 1) */
  forwardBars?: number;
  /** CUSUM threshold for break detection (default: 4.0, in standard errors of a block's IC) */
  cusumThreshold?: number;
  /** Minimum observations required (default: 30) */
  minObservations?: number;
};
