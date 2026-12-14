/**
 * Alpha Decay / Signal Degradation Monitor
 *
 * Tracks whether a strategy's predictive power degrades over time
 * using rolling Information Coefficient (IC), hit rate, and
 * CUSUM structural break detection.
 */

import type {
  AlphaDecayOptions,
  AlphaDecayResult,
  CusumBreak,
  DecayAssessment,
  DecayObservation,
  HitRatePoint,
  RollingICPoint,
} from "../types/alpha-decay";
import { linearRegression, spearmanCorrelation } from "./statistics";

/**
 * Analyze alpha decay from a sequence of signal/return observations
 *
 * Computes rolling IC (Spearman rank correlation), rolling hit rate,
 * and runs CUSUM structural break detection on the IC of non-overlapping
 * blocks of `window` observations (blocks end at the latest observation).
 * The reference is the mean IC of the first two blocks, the scale the
 * standard error of a rank correlation, 1/sqrt(window - 1), and the
 * allowance k = 0.5. A degradation break in either of the last two blocks
 * makes the status `degraded`; older breaks and improvement breaks are
 * reported in `breaks` but do not affect the status. With fewer than three
 * blocks that have an IC (always so below `3 * window` observations) there
 * is no CUSUM.
 *
 * @param observations - Signal predictions and actual forward returns
 * @param options - Analysis options
 * @returns Alpha decay analysis result with assessment
 *
 * @example
 * ```ts
 * const observations = trades.map((t, i) => ({
 *   time: t.entryTime,
 *   signal: signalValues[i],
 *   forwardReturn: t.returnPercent,
 * }));
 *
 * const decay = analyzeAlphaDecay(observations);
 * console.log(decay.assessment.status); // "healthy" | "warning" | "degraded" | "critical"
 * ```
 */
export function analyzeAlphaDecay(
  observations: DecayObservation[],
  options: AlphaDecayOptions = {},
): AlphaDecayResult {
  const window = options.window ?? 60;
  const cusumThreshold = options.cusumThreshold ?? 4.0;
  const minObservations = options.minObservations ?? 30;

  if (observations.length < minObservations) {
    return createEmptyResult("Insufficient observations");
  }

  // Calculate rolling IC
  const rollingIC = calculateRollingIC(observations, window);

  // Calculate rolling hit rate
  const rollingHitRate = calculateRollingHitRate(observations, window);

  // Run CUSUM on non-overlapping blocks of `window` observations (one IC each)
  const { cusumSeries, breaks, recentStart } = detectCusumBreaks(rollingIC, window, cusumThreshold);
  const recentBreaks = breaks.filter(
    (b) => b.direction === "degradation" && b.index >= recentStart,
  );

  // Assess overall decay
  const assessment = assessDecay(rollingIC, rollingHitRate, recentBreaks);

  return { rollingIC, rollingHitRate, cusumSeries, breaks, assessment };
}

/**
 * Create decay observations from backtest trades
 *
 * Converts an array of trade results into observations suitable for
 * alpha decay analysis. Give each trade a `signal` (the strength of the
 * entry signal, such as its score) to measure the Information Coefficient.
 * The signal must be known when the entry is decided: under the default
 * `fillMode: "next-bar-open"` that is the bar before `entryTime` (the fill
 * bar), whose own score already uses a later close.
 *
 * Without signals, every trade gets signal 1 ("this trade should pay"):
 * with every signal equal the IC cannot be computed, so `analyzeAlphaDecay`
 * reports it as `null` and judges on the hit rate (the win rate) alone.
 * Either every trade has a signal or none has: a mix (for example a score
 * lookup that missed) throws, since a default of 1 among real scores would
 * distort the IC.
 *
 * @param trades - Array of trade results with entry time, return and optional signal strength
 * @returns Array of decay observations
 * @throws {Error} If some trades have a `signal` and others do not
 *
 * @example
 * ```ts
 * // Win rate only
 * const observations = createObservationsFromTrades(result.trades);
 *
 * // With the score of the bar the entry was decided on (scores[i] belongs
 * // to candles[i]; with next-bar-open fills that is the bar before entryTime)
 * const decidedScore = new Map<number, number>();
 * for (let i = 1; i < candles.length; i++) decidedScore.set(candles[i].time, scores[i - 1]);
 * const scored = createObservationsFromTrades(
 *   result.trades.map((t) => ({ ...t, signal: decidedScore.get(t.entryTime) })),
 * );
 * const decay = analyzeAlphaDecay(scored);
 * ```
 */
export function createObservationsFromTrades(
  trades: Array<{ entryTime: number; returnPercent: number; signal?: number }>,
): DecayObservation[] {
  const withSignal = trades.filter((t) => t.signal !== undefined).length;
  if (withSignal > 0 && withSignal < trades.length) {
    throw new Error(
      `createObservationsFromTrades: ${trades.length - withSignal} of ${trades.length} trades have no signal; give every trade a signal or none`,
    );
  }
  return trades.map((t) => ({
    time: t.entryTime,
    signal: t.signal ?? 1,
    forwardReturn: t.returnPercent,
  }));
}

/**
 * Create decay observations from signal scores and price data
 *
 * Pairs each scored signal with its actual forward return computed
 * from the candle data.
 *
 * @param scores - Array of signal scores with timestamps
 * @param candles - Price data (must include close prices)
 * @param forwardBars - Number of bars ahead to measure return (default: 1)
 * @returns Array of decay observations
 *
 * @example
 * ```ts
 * const scoreSeries = calculateScoreSeries(candles, config);
 * const scores = scoreSeries.map((s) => ({ time: s.time, score: s.score.normalizedScore }));
 * const observations = createObservationsFromScores(scores, candles, 5);
 * const decay = analyzeAlphaDecay(observations);
 * ```
 */
export function createObservationsFromScores(
  scores: Array<{ time: number; score: number }>,
  candles: Array<{ time: number; close: number }>,
  forwardBars = 1,
): DecayObservation[] {
  const results: DecayObservation[] = [];
  const timeMap = new Map<number, number>();
  candles.forEach((c, i) => timeMap.set(c.time, i));

  for (const score of scores) {
    const idx = timeMap.get(score.time);
    if (idx === undefined || idx + forwardBars >= candles.length) continue;
    const forwardReturn =
      ((candles[idx + forwardBars].close - candles[idx].close) / candles[idx].close) * 100;
    results.push({
      time: score.time,
      signal: score.score,
      forwardReturn,
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function calculateRollingIC(obs: DecayObservation[], window: number): RollingICPoint[] {
  const results: RollingICPoint[] = [];
  for (let i = window - 1; i < obs.length; i++) {
    const windowObs = obs.slice(i - window + 1, i + 1);
    const signals = windowObs.map((o) => o.signal);
    const returns = windowObs.map((o) => o.forwardReturn);
    // A rank correlation is undefined when either side is constant
    if (isConstant(signals) || isConstant(returns)) {
      results.push({ time: obs[i].time, ic: null, pValue: null, sampleSize: window });
      continue;
    }
    const { rho, pValue } = spearmanCorrelation(signals, returns);
    results.push({
      time: obs[i].time,
      ic: rho,
      pValue,
      sampleSize: window,
    });
  }
  return results;
}

function isConstant(values: number[]): boolean {
  for (let i = 1; i < values.length; i++) if (values[i] !== values[0]) return false;
  return true;
}

function calculateRollingHitRate(obs: DecayObservation[], window: number): HitRatePoint[] {
  const results: HitRatePoint[] = [];
  for (let i = window - 1; i < obs.length; i++) {
    const windowObs = obs.slice(i - window + 1, i + 1);
    const hits = windowObs.filter(
      (o) =>
        (o.signal > 0 && o.forwardReturn > 0) ||
        (o.signal < 0 && o.forwardReturn < 0) ||
        (o.signal === 0 && o.forwardReturn === 0),
    ).length;
    results.push({
      time: obs[i].time,
      hitRate: hits / window,
      sampleSize: window,
    });
  }
  return results;
}

/** Reference allowance of the CUSUM, in standard errors (half of a 1σ shift) */
const CUSUM_K = 0.5;
/** Blocks whose mean IC is the CUSUM reference */
const CUSUM_REFERENCE_BLOCKS = 2;
/**
 * Latest blocks whose degradation breaks count as recent. After a break the
 * sum restarts at 0, so a lasting drop breaks again only every block or two:
 * one block would miss it about half the time.
 */
const CUSUM_RECENT_BLOCKS = 2;

/**
 * CUSUM on the IC of non-overlapping blocks of `window` observations.
 *
 * Neighbouring rolling ICs share all but one observation, so a CUSUM over
 * them sums the same noise many times and raises alarms on a stable signal.
 * Each block here contributes one independent IC instead: the rolling IC at
 * the block's last observation. Blocks are aligned to end at the latest
 * observation (a partial block at the start is left out) and blocks without
 * an IC are skipped.
 *
 * The reference is the mean IC of the first two blocks; the standard error is
 * the sampling standard deviation of a rank correlation, 1/sqrt(window - 1).
 * Each block adds z = (IC - reference) / SE. The lower sum
 * min(0, S + z + k) raises a degradation break below -threshold, the upper
 * sum max(0, S + z - k) an improvement break above threshold, with k = 0.5,
 * and a sum restarts at 0 after its break. With fewer than three blocks
 * that have an IC there is nothing to monitor after the reference: no series and no breaks.
 *
 * `cusumSeries` holds the lower sum per block (0 for the reference blocks),
 * and `breaks[].index` indexes into it. `recentStart` is the first index of
 * a block among the last two block positions (blocks without an IC count as
 * positions), or `cusumSeries.length` when neither has an IC.
 */
function detectCusumBreaks(
  rollingIC: RollingICPoint[],
  window: number,
  threshold: number,
): {
  cusumSeries: Array<{ time: number; value: number }>;
  breaks: CusumBreak[];
  recentStart: number;
} {
  const none = { cusumSeries: [], breaks: [], recentStart: 0 };
  if (window < 2 || rollingIC.length === 0) return none;

  // Block ICs, oldest first: the rolling IC at each block's last observation
  const blocks: Array<{ time: number; value: number }> = [];
  const recentFrom = rollingIC.length - 1 - (CUSUM_RECENT_BLOCKS - 1) * window;
  let recentStart = -1;
  for (let i = (rollingIC.length - 1) % window; i < rollingIC.length; i += window) {
    const ic = rollingIC[i].ic;
    if (ic === null) continue;
    if (i >= recentFrom && recentStart < 0) recentStart = blocks.length;
    blocks.push({ time: rollingIC[i].time, value: ic });
  }
  if (blocks.length <= CUSUM_REFERENCE_BLOCKS) return none;

  let reference = 0;
  for (let i = 0; i < CUSUM_REFERENCE_BLOCKS; i++) reference += blocks[i].value;
  reference /= CUSUM_REFERENCE_BLOCKS;
  const standardError = 1 / Math.sqrt(window - 1);

  const cusumSeries: Array<{ time: number; value: number }> = [];
  const breaks: CusumBreak[] = [];
  let cusumPos = 0;
  let cusumNeg = 0;

  for (let i = 0; i < blocks.length; i++) {
    if (i < CUSUM_REFERENCE_BLOCKS) {
      cusumSeries.push({ time: blocks[i].time, value: 0 });
      continue;
    }
    const z = (blocks[i].value - reference) / standardError;
    cusumNeg = Math.min(0, cusumNeg + z + CUSUM_K);
    cusumPos = Math.max(0, cusumPos + z - CUSUM_K);

    cusumSeries.push({ time: blocks[i].time, value: cusumNeg });

    if (cusumNeg < -threshold) {
      breaks.push({
        time: blocks[i].time,
        index: i,
        cusumValue: cusumNeg,
        direction: "degradation",
      });
      cusumNeg = 0;
    }
    if (cusumPos > threshold) {
      breaks.push({
        time: blocks[i].time,
        index: i,
        cusumValue: cusumPos,
        direction: "improvement",
      });
      cusumPos = 0;
    }
  }

  return { cusumSeries, breaks, recentStart: recentStart < 0 ? blocks.length : recentStart };
}

function assessDecay(
  rollingIC: RollingICPoint[],
  rollingHitRate: HitRatePoint[],
  recentBreaks: CusumBreak[],
): DecayAssessment {
  if (rollingIC.length === 0) {
    return {
      status: "healthy",
      reason: "Insufficient data for assessment",
      currentIC: 0,
      currentHitRate: 0.5,
      icTrend: 0,
      halfLife: null,
      breaks: [],
    };
  }

  const currentIC = rollingIC[rollingIC.length - 1].ic;
  const currentHitRate =
    rollingHitRate.length > 0 ? rollingHitRate[rollingHitRate.length - 1].hitRate : 0.5;

  // Calculate IC trend (slope of linear regression over the windows where it is defined)
  const x: number[] = [];
  const y: number[] = [];
  rollingIC.forEach((p, i) => {
    if (p.ic !== null) {
      x.push(i);
      y.push(p.ic);
    }
  });
  const icTrend = x.length >= 2 ? linearRegression(x, y).slope : 0;

  if (currentIC === null) {
    // Constant signals (or returns) in the latest window: no IC, so judge on the hit rate
    // and on a CUSUM break in the block before it.
    const hitRateText = `hit rate=${(currentHitRate * 100).toFixed(1)}%`;
    const basis = "IC not available: the signal (or the return) is constant in the latest window";
    let status: DecayAssessment["status"];
    let reason: string;
    if (currentHitRate < 0.45) {
      status = "critical";
      reason = `Strategy is losing (${hitRateText}; ${basis}). Consider retiring or re-optimizing.`;
    } else if (currentHitRate < 0.5 || recentBreaks.length > 0) {
      status = "degraded";
      reason = `${currentHitRate < 0.5 ? "Hit rate has degraded" : "IC dropped (CUSUM break in a recent block)"} (${hitRateText}; ${basis}).`;
    } else {
      status = "healthy";
      reason = `Hit rate is stable (${hitRateText}; ${basis}).`;
    }
    return {
      status,
      reason,
      currentIC,
      currentHitRate,
      icTrend,
      halfLife: null,
      breaks: recentBreaks,
    };
  }

  // Estimate half-life
  let halfLife: number | null = null;
  if (icTrend < 0 && currentIC > 0) {
    halfLife = Math.round(-currentIC / (2 * icTrend));
    if (halfLife < 0) halfLife = null;
  }

  // Determine status
  let status: DecayAssessment["status"];
  let reason: string;

  if (currentIC < 0 || currentHitRate < 0.45) {
    status = "critical";
    reason = `Strategy has negative alpha (IC=${currentIC.toFixed(3)}, hit rate=${(currentHitRate * 100).toFixed(1)}%). Consider retiring or re-optimizing.`;
  } else if (currentIC < 0.05 || currentHitRate < 0.5 || recentBreaks.length > 0) {
    status = "degraded";
    reason = `Significant alpha degradation detected (IC=${currentIC.toFixed(3)}, trend=${icTrend.toFixed(5)}/bar${recentBreaks.length > 0 ? "; CUSUM break in a recent block" : ""}).`;
  } else if (icTrend < -0.001 || (halfLife !== null && halfLife < 120)) {
    status = "warning";
    reason = `Alpha is declining (IC trend=${icTrend.toFixed(5)}/bar${halfLife ? `, estimated half-life: ${halfLife} bars` : ""}).`;
  } else {
    status = "healthy";
    reason = `Strategy alpha is stable (IC=${currentIC.toFixed(3)}, hit rate=${(currentHitRate * 100).toFixed(1)}%).`;
  }

  return {
    status,
    reason,
    currentIC,
    currentHitRate,
    icTrend,
    halfLife,
    breaks: recentBreaks,
  };
}

function createEmptyResult(reason: string): AlphaDecayResult {
  return {
    rollingIC: [],
    rollingHitRate: [],
    cusumSeries: [],
    breaks: [],
    assessment: {
      status: "healthy",
      reason,
      currentIC: 0,
      currentHitRate: 0.5,
      icTrend: 0,
      halfLife: null,
      breaks: [],
    },
  };
}
