/**
 * Pairs Trading / Cointegration types
 */

/** Cointegration test result */
export type CointegrationResult = {
  /** Whether the pair is cointegrated at the given significance level */
  isCointegrated: boolean;
  /** ADF test statistic of the cointegrating-regression residuals */
  adfStatistic: number;
  /** Two-variable Engle-Granger critical values for the sample size */
  criticalValues: {
    "1%": number;
    "5%": number;
    "10%": number;
  };
  /** Approximate p-value from the two-variable Engle-Granger distribution */
  pValue: number;
  /** Hedge ratio (beta coefficient from OLS regression) */
  hedgeRatio: number;
  /** Regression intercept */
  intercept: number;
  /** R-squared of the regression */
  rSquared: number;
  /** Significance level used for isCointegrated determination */
  significanceLevel: number;
};

/**
 * Spread series data point. With rolling windows, values are `null` until
 * their window is full (`spread` only with `hedgeRatioWindow`).
 */
export type SpreadPoint = {
  time: number;
  /** Raw spread value */
  spread: number | null;
  /** Z-score of the spread */
  zScore: number | null;
  /** Mean of the spread (rolling or full-sample) */
  mean: number | null;
  /** Standard deviation */
  stdDev: number | null;
};

/** Mean reversion analysis result */
export type MeanReversionResult = {
  /** Half-life in bars of the deviation's size: -ln(2) / ln|lambda| for 0 < |lambda| < 1, 0 for lambda = 0, Infinity when |lambda| >= 1 */
  halfLife: number;
  /** Speed of mean reversion (lambda coefficient from AR(1) model) */
  lambda: number;
  /** Is mean-reverting (-1 < lambda < 1 and halfLife < maxHalfLife) */
  isMeanReverting: boolean;
  /** Hurst exponent of the spread (variance of lagged differences): < 0.5 mean-reverting, ≈ 0.5 random walk */
  hurstExponent: number;
};

/** Pairs trading signal */
export type PairsSignal = {
  time: number;
  /** Signal type */
  type: "open_long" | "open_short" | "close" | "none";
  /** Z-score at signal time */
  zScore: number;
  /** Spread value */
  spread: number;
};

/** Options for pairs analysis */
export type PairsAnalysisOptions = {
  /** Significance level for cointegration test (default: 0.05) */
  significanceLevel?: number;
  /**
   * Rolling window for z-score calculation (default: 0). 0 means the full
   * sample without `hedgeRatioWindow`, and the hedge window with it. The
   * full-sample z-score uses later bars' mean and standard deviation. A
   * rolling z-score is `null` until the window is full. On its own it does
   * not produce signals; that needs `hedgeRatioWindow`. Must be a
   * non-negative integer, else a `RangeError`.
   */
  rollingWindow?: number;
  /**
   * Bars used to re-estimate the hedge ratio and intercept on every bar for
   * the spread series and signals (rolling OLS on that bar and the ones before
   * it). Default: 0, one fit over the full sample, which uses later bars, and
   * then `signals` is empty: signals are produced only with this window.
   * There is no default window; choose one for your data.
   * When set, the z-score window is `rollingWindow`, or this window if
   * `rollingWindow` is 0. `cointegration` and `meanReversion` always use the
   * full-sample fit. When set, it must be an integer from 3 up to the number
   * of joined bars, else a `RangeError`.
   */
  hedgeRatioWindow?: number;
  /** Z-score threshold to open position (default: 2.0) */
  entryThreshold?: number;
  /** Z-score threshold to close position (default: 0.5) */
  exitThreshold?: number;
  /** Maximum half-life to consider mean-reverting (default: 100 bars) */
  maxHalfLife?: number;
};

/** Full pairs analysis result */
export type PairsAnalysisResult = {
  /** Cointegration test */
  cointegration: CointegrationResult;
  /** Mean reversion analysis */
  meanReversion: MeanReversionResult;
  /** Spread series with z-scores (full-sample fit unless `hedgeRatioWindow` is set) */
  spreadSeries: SpreadPoint[];
  /**
   * Trading signals from the rolling spread's z-score. Empty unless
   * `hedgeRatioWindow` is set: the default full-sample spread uses later
   * bars, so signals from it could not have been acted on.
   */
  signals: PairsSignal[];
  /** Overall assessment */
  assessment: {
    /** Is this a viable pair? */
    isViable: boolean;
    /** Reason */
    reason: string;
    /** Recommended position sizing factor (0-1, based on confidence) */
    confidenceFactor: number;
  };
};
