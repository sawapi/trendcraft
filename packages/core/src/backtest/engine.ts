/**
 * Backtest Engine
 * Simulates trading strategy on historical data
 * Supports both long and short positions
 */

import { createFundamentalsMap } from "../core/fundamentals";
import { createCachedIndicators, type IndicatorCache } from "../core/indicator-cache";
import { buildMtfSetup, updateMtfIndices } from "../core/mtf-context";
import { ensureInTimeOrder } from "../core/normalize";
import type { SessionDefinition } from "../indicators/session/session-definition";
import { atr } from "../indicators/volatility/atr";
import type {
  AtrRiskOptions,
  BacktestOptions,
  BacktestResult,
  BacktestSettings,
  Condition,
  ExitReason,
  FillMode,
  FundamentalMetrics,
  NormalizedCandle,
  PositionDirection,
  SlTpMode,
  TaxState,
  TimeframeShorthand,
  Trade,
} from "../types";
import type { ValidationOptions } from "../validation/types";
import { validateCandles } from "../validation/validate";
import type { ExtendedCondition } from "./conditions";
import { evaluateCondition, RUN_LOCAL_CACHE_KEYS, seedBenchmark } from "./conditions";
import { slippageCost } from "./costs";
import { drawdownFromEquityCurve } from "./drawdown-tracker";
import type { Position, PriceExit } from "./engine-utils";
import {
  adverseOffset,
  adversePrice,
  applySlippage,
  applyVolumeConstraint,
  assertBacktestKeywords,
  assertValidPartialExits,
  assertValidVolumeConstraint,
  atrKnownForTriggers,
  calculateStats,
  calculateTradeClose,
  checkProfitTriggerDirectional,
  checkStopTriggerDirectional,
  clampCandleToExit,
  clampCandleToPostFill,
  emptyResult,
  favorableOffset,
  favorablePrice,
  fillsIntrabar,
  firstFullExit,
  firstStopReached,
  firstTargetReached,
  MS_PER_DAY,
  orderSides,
  orderUnknown,
  partialFillsBefore,
  trailingAnchor,
} from "./engine-utils";
import type { MarginState } from "./margin";
import {
  accountEquity,
  accrueInterest,
  assertValidMarginConfig,
  calculateBuyingPower,
  checkMarginCall,
  createMarginState,
  repayLoan,
  updateMarginState,
} from "./margin";
import type { PendingOrder } from "./order-types";
import { freezeOrderPrices, resolveTimeInForce, tryFillOrder } from "./order-types";
import { calculateSizedShares } from "./sizing";
import type { SlippageModel } from "./slippage-model";
import { calculateDynamicSlippage, resolveSlippageModel } from "./slippage-model";
import { createTaxLedger, type TaxLedger, taxSettings } from "./tax";

/**
 * Run-local indicator keys for engine runs: the RS benchmark plus the
 * fundamentals scalars the engine itself injects per bar. `per`/`pbr` come
 * from the run's `fundamentals` option, not from the candles, so they must
 * never leak through a shared IndicatorCache into a later run that omits
 * fundamentals (conditions like `perBelow` would fire on stale values).
 */
const ENGINE_RUN_LOCAL_KEYS: ReadonlySet<string> = new Set([...RUN_LOCAL_CACHE_KEYS, "per", "pbr"]);

/**
 * Extended backtest options with MTF, ATR risk, and fundamentals support
 */
export type MtfBacktestOptions = BacktestOptions & {
  /** Timeframes to include for MTF conditions */
  mtfTimeframes?: TimeframeShorthand[];
  /** Trading session to cut `mtfTimeframes` by, as in `resample()` */
  mtfSession?: SessionDefinition;
  /** ATR-based risk management options */
  atrRisk?: AtrRiskOptions;
  /** Fundamental metrics (PER/PBR) for condition evaluation */
  fundamentals?: FundamentalMetrics[];
  /** Validate input candle data before running backtest. Default: false */
  validateData?: boolean | ValidationOptions;
};

/**
 * Run backtest on historical candle data
 * @param candles - Normalized candle data
 * @param entryCondition - Entry condition
 * @param exitCondition - Exit condition
 * @param options - Backtest options
 * @param cache - Optional IndicatorCache for sharing indicator computations across backtests
 * @example
 * ```ts
 * import { runBacktest, goldenCrossCondition, deadCrossCondition, normalizeCandles } from "trendcraft";
 *
 * const candles = normalizeCandles(rawCandles);
 * const result = runBacktest(
 *   candles,
 *   goldenCrossCondition(5, 25),   // entry: golden cross
 *   deadCrossCondition(5, 25),     // exit: dead cross
 *   { capital: 1_000_000, stopLoss: 5, takeProfit: 10 },
 * );
 * console.log(result.totalReturnPercent, result.winRate, result.tradeCount);
 * ```
 */
export function runBacktest(
  candles: NormalizedCandle[],
  entryCondition: Condition | ExtendedCondition,
  exitCondition: Condition | ExtendedCondition,
  options: BacktestOptions | MtfBacktestOptions,
  cache?: IndicatorCache,
): BacktestResult {
  return runBacktestCarryingTax(candles, entryCondition, exitCondition, options, cache);
}

/**
 * Tax state handed from one run to the next. Not part of the public API.
 * `state` is read when the run starts (absent: a fresh ledger) and, when the
 * run settles tax, replaced with the ledger's state at its end.
 */
export type TaxCarry = { state?: TaxState };

/**
 * {@link runBacktest}, continuing the tax ledger of an earlier run. Used where
 * several runs are consecutive periods of one account (the test windows of a
 * walk-forward analysis), so a loss in one period offsets gains in the next
 * within the same tax year, and a carried loss reaches later years.
 * Not part of the public API.
 */
export function runBacktestCarryingTax(
  candles: NormalizedCandle[],
  entryCondition: Condition | ExtendedCondition,
  exitCondition: Condition | ExtendedCondition,
  options: BacktestOptions | MtfBacktestOptions,
  cache?: IndicatorCache,
  taxCarry?: TaxCarry,
): BacktestResult {
  const run = createSymbolRun(candles, entryCondition, exitCondition, options, cache, taxCarry);
  const { stages } = run;
  if (stages) {
    for (let i = stages.firstBar; i < stages.barCount; i++) {
      stages.beginBar(i);
      stages.fillOpenExit(i);
      stages.fillOpenEntry(i);
      stages.manage(i);
      stages.fillCloseEntry(i);
      stages.markToMarket(i);
    }
    stages.closeAtEnd();
  }
  return run.finish();
}

/**
 * One bar of a run, cut into the stages its fills happen in. Call them for
 * each bar from `firstBar` in the order they are listed, then `closeAtEnd`
 * once. From the open on, the stages follow the time within the bar, so cash a
 * later stage frees never pays for an earlier fill. A pending limit or stop
 * order fills before them, in `beginBar`: it exists only while the run is flat,
 * when no exit can be queued.
 */
export type BarStages = {
  /** The first bar to run; the one before it is only the opening mark */
  firstBar: number;
  /** Number of candles, the end of the loop */
  barCount: number;
  /** Bring the bar's inputs up to date and fill a pending limit or stop order */
  beginBar(i: number): void;
  /** Fill an exit queued on the bar before, at the open */
  fillOpenExit(i: number): void;
  /** Fill an entry queued on the bar before, at the open */
  fillOpenEntry(i: number, funds?: EntryFunds): void;
  /** Manage the open position, or look for an entry signal when flat with no order waiting */
  manage(i: number): void;
  /** Fill an entry signalled on this bar at its close (`same-bar-close`) */
  fillCloseEntry(i: number, funds?: EntryFunds): void;
  /** Record the account's equity at the close */
  markToMarket(i: number): void;
  /** Close what is still open on the last bar */
  closeAtEnd(): void;
  /** Whether a position is open */
  isOpen(): boolean;
  /** Whether an entry waits for `fillOpenEntry` or `fillCloseEntry` */
  hasQueuedEntry(): boolean;
  /** Give up the waiting entry; the condition can signal again later */
  dropQueuedEntry(): void;
  /** The run's cash: its starting capital plus everything it paid and received */
  cash(): number;
  /** The equity recorded for bar `i` */
  equityAt(i: number): number;
  /** The indicators the conditions read */
  indicators: Record<string, unknown>;
  /** The run's trades so far, in the order they closed */
  trades: readonly Trade[];
};

/**
 * What an entry may spend when several runs share one account. A run then
 * counts only its own payments and receipts, on top of the account's capital:
 * its cash can go below zero, and its equity is the capital plus its own P&L.
 */
export type EntryFunds = {
  /** The most the entry may cost, commission included */
  amount: number;
  /** The account's equity, which `sizing` works from */
  equity: number;
  /** The account's closed trades, for a custom `sizing` */
  closedTrades: Trade[];
};

/** A run of one symbol: its bar stages, and the result once they are done. */
export type SymbolRun = {
  /** `null` when there are too few candles to trade */
  stages: BarStages | null;
  /** Statistics of the run. Call it once, after the last stage. */
  finish(): BacktestResult;
};

/**
 * Set up a run: validate the options, compute the indicators it needs and
 * hold the position, cash and pending orders the stages work on.
 *
 * `sharedTax` replaces the run's own tax ledger when several runs are one
 * account. Not part of the public API.
 */
export function createSymbolRun(
  candles: NormalizedCandle[],
  entryCondition: Condition | ExtendedCondition,
  exitCondition: Condition | ExtendedCondition,
  options: BacktestOptions | MtfBacktestOptions,
  cache?: IndicatorCache,
  taxCarry?: TaxCarry,
  sharedTax?: TaxLedger,
): SymbolRun {
  candles = ensureInTimeOrder(candles);
  const {
    capital,
    direction: dir = "long" as PositionDirection,
    commission = 0,
    commissionRate = 0,
    slippage = 0,
    stopLoss,
    takeProfit,
    trailingStop,
    atrTrailingStop,
    partialTakeProfit,
    breakevenStop,
    scaleOut,
    timeExit,
    taxRate = 0,
    taxYearStart,
    taxTimezoneOffsetMs,
    lossCarryforwardYears,
    fillMode = "next-bar-open" as FillMode,
    slTpMode = "close-only" as SlTpMode,
    intrabarOrder = "stop-first",
    slippageModel: slippageModelOpt,
    orderType: orderTypeOpt,
    orderTTL = Number.POSITIVE_INFINITY,
    timeInForce: tifOpt,
    volumeConstraint,
    margin: marginConfig,
    sizing,
    warmupBars = 0,
  } = options;

  assertBacktestKeywords("runBacktest", options);
  const isShort = dir === "short";
  const entrySide = orderSides(dir).entry;

  // Resolve slippage model (explicit model takes precedence over legacy numeric)
  const slippageModel: SlippageModel | undefined = resolveSlippageModel(slippage, slippageModelOpt);

  // Whether we use order types (non-market orders need pending order handling)
  const useOrderTypes = orderTypeOpt !== undefined && orderTypeOpt.type !== "market";

  // Extract MTF timeframes, ATR risk options, and fundamentals if provided
  const mtfTimeframes = (options as MtfBacktestOptions).mtfTimeframes;
  const atrRisk = (options as MtfBacktestOptions).atrRisk;
  const fundamentals = (options as MtfBacktestOptions).fundamentals;

  // Build settings for reproducibility
  const settings: BacktestSettings = {
    fillMode,
    slTpMode,
    ...(slTpMode === "intraday" ? { intrabarOrder } : {}),
    direction: isShort ? "short" : undefined,
    stopLoss,
    takeProfit,
    trailingStop,
    slippage,
    commission,
    commissionRate,
    taxRate,
    ...taxSettings(options),
    ...(sizing
      ? { sizing: sizing.method === "custom" ? { method: "custom" as const } : sizing }
      : {}),
  };

  assertValidPartialExits(options);
  const taxLedger =
    sharedTax ??
    createTaxLedger(
      {
        taxRate,
        taxYearStart,
        taxTimezoneOffsetMs,
        lossCarryforwardYears,
      },
      taxCarry?.state,
    );

  // Validate input data if requested
  const validateDataOpt = (options as MtfBacktestOptions).validateData;
  if (validateDataOpt) {
    const valOpts = typeof validateDataOpt === "object" ? validateDataOpt : undefined;
    const valResult = validateCandles(candles, valOpts);
    if (!valResult.valid) {
      throw new Error(
        `Data validation failed: ${valResult.errors.length} error(s) found. ` +
          `First: ${valResult.errors[0]?.message ?? "unknown"}`,
      );
    }
  }

  if (!Number.isInteger(warmupBars) || warmupBars < 0) {
    throw new Error(`warmupBars must be a non-negative integer, got ${warmupBars}`);
  }

  if (marginConfig) assertValidMarginConfig(marginConfig);
  if (volumeConstraint) assertValidVolumeConstraint(volumeConstraint);

  // The evaluated window needs two bars, like a plain run does.
  if (candles.length - warmupBars < 2) {
    return { stages: null, finish: () => emptyResult(capital, settings) };
  }

  const trades: Trade[] = [];
  // Benchmark and fundamentals scalars are run-local inputs, so they are kept
  // off the shared cache (see ENGINE_RUN_LOCAL_KEYS) and re-supplied each run.
  const indicators: Record<string, unknown> = createCachedIndicators(
    candles,
    cache,
    ENGINE_RUN_LOCAL_KEYS,
  );

  // Seed benchmark candles for Relative Strength conditions.
  seedBenchmark(indicators, options.benchmark);

  // Setup MTF context if timeframes are specified
  const mtfSetup = buildMtfSetup(
    candles,
    mtfTimeframes,
    (options as MtfBacktestOptions).mtfSession,
  );
  const mtfContext = mtfSetup?.context;
  const mtfIndexMap = mtfSetup?.indexMap;

  // Pre-calculate ATR if ATR risk management, ATR trailing stop, or dynamic slippage is enabled
  const needsAtr = !!(
    atrRisk ||
    atrTrailingStop ||
    (slippageModel && (slippageModel.type === "volatility" || slippageModel.type === "composite"))
  );
  let atrSeries: { time: number; value: number | null }[] | null = null;
  if (atrRisk) {
    const atrPeriod = atrRisk.atrPeriod ?? 14;
    atrSeries = atr(candles, { period: atrPeriod });
  } else if (atrTrailingStop) {
    const atrPeriod = atrTrailingStop.period ?? 14;
    atrSeries = atr(candles, { period: atrPeriod });
  } else if (needsAtr) {
    atrSeries = atr(candles, { period: 14 });
  }

  // Pre-calculate a dedicated ATR series for position sizing. Kept separate
  // from the risk-management `atrSeries` above so the sizing period never
  // fights with atrRisk/atrTrailingStop over which period the shared series
  // uses.
  let sizingAtrSeries: { time: number; value: number | null }[] | null = null;
  if (sizing && (sizing.method === "atr-based" || sizing.method === "custom")) {
    const sizingAtrPeriod = sizing.method === "atr-based" ? (sizing.atrPeriod ?? 14) : 14;
    sizingAtrSeries = atr(candles, { period: sizingAtrPeriod });
  }

  // Build fundamentals map for fast lookup if provided
  const fundamentalsMap = fundamentals ? createFundamentalsMap(fundamentals) : null;

  let position: Position | null = null;

  // Pending entry for next-bar-open mode (legacy simple or order-type based)
  let pendingEntry: {
    signalTime: number;
    signalIndex: number;
    entryAtr: number | null;
  } | null = null;

  // Pending order for limit/stop order types
  let pendingOrder: PendingOrder | null = null;

  // Entry signalled on the current bar, to fill at its close (same-bar-close mode)
  let closeEntry: { entryAtr: number | null } | null = null;

  // True only on a bar where a pending order filled mid-bar; same-bar
  // management then runs against a clamped view (see mgmtCandle below).
  let filledMidBarThisBar = false;

  // Pending exit for next-bar-open mode
  let pendingExit: {
    signalTime: number;
    exitPrice: number;
    isSignalBased: boolean;
    exitReason: ExitReason;
  } | null = null;

  let currentCapital = capital;
  const returns: number[] = [];

  // Mark-to-market equity at each candle's close, aligned to `candles`. The
  // first evaluated bar (`warmupBars`, 0 by default) is never traded — the
  // loop starts one past it — so it holds the starting capital; every later
  // bar is filled at the end of its iteration. Warm-up bars before it are
  // never visited and are cut off before stats are taken. Drawdown is derived
  // from this curve once the run finishes, so the two can never describe
  // different paths.
  const equityCurve: number[] = new Array(candles.length).fill(capital);

  // Margin state tracking
  let marginState: MarginState | null = null;
  if (marginConfig) {
    marginState = createMarginState(capital, marginConfig.leverage);
  }

  /**
   * Resolve slippage for a fill on bar `barIndex` (dynamic or fixed). Volatility
   * is the ATR relative to the close of the bar before it: a fill at the open
   * or within the bar cannot know that bar's range and close, and a fill at the
   * close follows the same rule. The volume is the fill bar's, the market the
   * order trades in.
   */
  function getSlippage(candle: NormalizedCandle, barIndex: number): number {
    if (!slippageModel) return slippage;
    const { close } = candles[barIndex - 1] ?? candle;
    const atrVal = atrSeries?.[barIndex - 1]?.value ?? undefined;
    return calculateDynamicSlippage(slippageModel, { ...candle, close }, atrVal);
  }

  /**
   * Get effective buying power (accounts for margin/leverage)
   */
  function getAvailableCapital(): number {
    if (marginConfig) {
      return calculateBuyingPower(currentCapital, marginConfig.leverage);
    }
    return currentCapital;
  }

  /**
   * Create a position from entry parameters
   */
  function createPosition(
    entryTime: number,
    entryPrice: number,
    shares: number,
    entryAtr: number | null,
    entryCommission: number,
    entrySlippage: number,
  ): Position {
    return {
      entryTime,
      entryPrice,
      peakPrice: entryPrice,
      troughPrice: entryPrice,
      direction: dir,
      shares,
      originalShares: shares,
      entryCommission,
      entrySlippage,
      partialTaken: false,
      breakevenActivated: false,
      scaleOutLevelsTaken: scaleOut ? scaleOut.levels.map(() => false) : [],
      entryAtr,
      maxProfitPercent: 0,
      maxLossPercent: 0,
    };
  }

  /**
   * Calculate SL price based on direction
   * Long: entry * (1 - sl%), Short: entry * (1 + sl%)
   */
  function calcStopLossPrice(entryPrice: number, slPercent: number): number {
    return adversePrice(entryPrice, slPercent, dir);
  }

  /**
   * Calculate TP price based on direction
   * Long: entry * (1 + tp%), Short: entry * (1 - tp%)
   */
  function calcTakeProfitPrice(entryPrice: number, tpPercent: number): number {
    return favorablePrice(entryPrice, tpPercent, dir);
  }

  /**
   * Calculate ATR stop loss price based on direction
   */
  function calcAtrStopPrice(entryPrice: number, atrVal: number, multiplier: number): number {
    return adverseOffset(entryPrice, atrVal * multiplier, dir);
  }

  /**
   * Calculate ATR take profit price based on direction
   */
  function calcAtrTpPrice(entryPrice: number, atrVal: number, multiplier: number): number {
    return favorableOffset(entryPrice, atrVal * multiplier, dir);
  }

  /**
   * Calculate trailing stop price based on direction
   * Long: peakPrice * (1 - trail%), Short: troughPrice * (1 + trail%)
   */
  function calcTrailingStopPrice(pos: Position, trailPercent: number): number {
    return adversePrice(trailingAnchor(pos, dir), trailPercent, dir);
  }

  /**
   * Calculate ATR trailing price based on direction
   */
  function calcAtrTrailPrice(pos: Position, atrVal: number, multiplier: number): number {
    return adverseOffset(trailingAnchor(pos, dir), atrVal * multiplier, dir);
  }

  /**
   * Fold a bar's extremes into the position: peak/trough (the trailing-stop
   * anchors) plus MFE/MAE. Single owner — the fill-bar path calls this after
   * the exit checks instead of before (having already folded the bar into
   * MFE/MAE alone via `updateMfeMae` before them), and the two call sites must
   * apply the exact same update.
   */
  function foldBarIntoPosition(pos: Position, bar: NormalizedCandle): void {
    if (bar.high > pos.peakPrice) {
      pos.peakPrice = bar.high;
    }
    if (bar.low < pos.troughPrice) {
      pos.troughPrice = bar.low;
    }
    updateMfeMae(pos, bar);
  }

  /**
   * Update MFE/MAE for direction
   */
  function updateMfeMae(pos: Position, candle: NormalizedCandle): void {
    if (isShort) {
      // Short: profit when price drops, loss when price rises
      const profitPercent = ((pos.entryPrice - candle.low) / pos.entryPrice) * 100;
      const lossPercent = ((candle.high - pos.entryPrice) / pos.entryPrice) * 100;
      if (profitPercent > pos.maxProfitPercent) pos.maxProfitPercent = profitPercent;
      if (lossPercent > 0 && lossPercent > pos.maxLossPercent) pos.maxLossPercent = lossPercent;
    } else {
      // Long: profit when price rises, loss when price drops
      const highReturn = ((candle.high - pos.entryPrice) / pos.entryPrice) * 100;
      const lowReturn = ((candle.low - pos.entryPrice) / pos.entryPrice) * 100;
      if (highReturn > pos.maxProfitPercent) pos.maxProfitPercent = highReturn;
      if (lowReturn < 0 && Math.abs(lowReturn) > pos.maxLossPercent) {
        pos.maxLossPercent = Math.abs(lowReturn);
      }
    }
  }

  /**
   * Calculate current return percent for time exit flat check
   */
  function currentReturnPercent(pos: Position, price: number): number {
    return isShort
      ? ((pos.entryPrice - price) / pos.entryPrice) * 100
      : ((price - pos.entryPrice) / pos.entryPrice) * 100;
  }

  /**
   * Margin interest the open position owes at `time` and has not paid yet:
   * the outstanding loan, at the daily rate, since entry. It is exactly what
   * {@link deductMarginInterest} charges if the rest of the position closes
   * at `time`, so counting it in equity while the position is open moves no
   * cost, it only stops the cost from appearing all at once at the exit.
   */
  function unpaidMarginInterest(time: number): number {
    if (position === null || !marginConfig?.interestRate || !marginState) return 0;
    const heldDays = Math.max(0, (time - position.entryTime) / MS_PER_DAY);
    return accrueInterest(marginState, marginConfig.interestRate / 365, heldDays);
  }

  /**
   * Mark-to-market account equity at a candle's close, via the shared
   * {@link accountEquity} definition — pure cash when flat, `cash + position
   * claim` for the common non-margin case, less loan and the interest owed so
   * far under margin. Sharing the formula keeps the equity curve consistent
   * with margin-call accounting.
   */
  function markToMarketEquity(close: number, time: number): number {
    if (position === null) return currentCapital;
    return accountEquity(
      close * position.shares,
      currentCapital,
      position.direction ?? "long",
      position.entryPrice * position.shares,
      marginState?.borrowedAmount ?? 0,
      unpaidMarginInterest(time),
    );
  }

  /**
   * Repay the borrowed principal for the fraction of the position being
   * closed (no-op without margin). See {@link repayLoan} — in particular,
   * settle interest before a full-close repayment zeroes the loan.
   */
  function repayMarginLoan(fraction: number): number {
    return marginState ? repayLoan(marginState, fraction) : 0;
  }

  /**
   * Deduct margin interest for the fraction of the loan being settled,
   * charged on the outstanding `borrowedAmount` over the entry-to-exit
   * holding period, measured in FRACTIONAL days. Call BEFORE
   * `repayMarginLoan` reduces the balance, so each repaid tranche is charged
   * for exactly the time it was outstanding.
   *
   * This is simple interest over elapsed time, not the overnight-balance
   * convention brokers bill on. The difference shows only for leveraged
   * intraday trades, and the elapsed-time model is kept on purpose; see
   * `MarginConfig.interestRate`.
   *
   * The charge is settled in cash immediately, so it is deliberately NOT
   * added to `accumulatedInterest` — the equity check subtracts that field
   * as *unpaid* interest (the margin check sets it to the interest owed so
   * far), and recording a paid charge there would deduct it from equity a
   * second time.
   *
   * Returns the amount charged, which the caller passes to
   * `calculateTradeClose` so the trade's return carries it.
   */
  function deductMarginInterest(entryTime: number, exitTime: number, fraction = 1): number {
    if (marginConfig && marginState && marginConfig.interestRate) {
      // Fractional days, not whole ones. `Math.max(1, Math.round(...))` made
      // the charge a function of TRADE COUNT rather than time held: on
      // intraday bars every round trip paid a full day, so 99 ten-minute
      // trades inside a 1.4-day window were billed 99 days. The rounding
      // also cut both ways — a 1.4-day hold billed 1 day, a 1.6-day hold 2.
      const holdDays = Math.max(0, (exitTime - entryTime) / MS_PER_DAY);
      const interest =
        accrueInterest(marginState, marginConfig.interestRate / 365, holdDays) *
        Math.min(1, Math.max(0, fraction));
      currentCapital -= interest;
      return interest;
    }
    return 0;
  }

  /**
   * Judge the open position's margin at the bar's close. Under
   * `reduceToMaintenance` it sells what restores the ratio; returns `true` when
   * the whole position has to be closed.
   */
  function settleMarginCall(position: Position, candle: NormalizedCandle, i: number): boolean {
    if (marginConfig && marginState) {
      const positionValue = candle.close * position.shares;
      // Equity = cash + position claim - loan. Passing remaining cash
      // (not the entry notional) is what lets the margin ratio actually
      // fall below maintenance as the position loses value; the direction
      // and entry notional let shorts gain equity as the price falls.
      // The interest owed so far reduces equity before it is paid, so a
      // loan that has been running for months is not judged on cash it no
      // longer really has.
      marginState = updateMarginState(
        { ...marginState, accumulatedInterest: unpaidMarginInterest(candle.time) },
        positionValue,
        currentCapital,
        dir,
        position.entryPrice * position.shares,
      );
      if (checkMarginCall(marginState, marginConfig.maintenanceMargin)) {
        marginState.isMarginCall = true;
        // A fair-value partial close keeps equity constant while scaling
        // exposure by (1 - f), so selling f = 1 - ratio/maintenance
        // restores the ratio to exactly the maintenance level. f >= 1
        // means equity is gone and no reduction can restore it.
        const reduceFraction = 1 - marginState.marginRatio / marginConfig.maintenanceMargin;
        if (marginConfig.marginCallAction === "liquidate" || reduceFraction >= 1) {
          return true;
        }
        if (reduceFraction > 1e-9) {
          // The epsilon guard absorbs float error when a previous
          // reduction landed the ratio exactly on maintenance — without
          // it, a one-ulp shortfall fires a second, dust-sized close.
          const reduceShares = position.shares * reduceFraction;
          const reduceSlip = getSlippage(candle, i);
          const interest = deductMarginInterest(position.entryTime, candle.time, reduceFraction);
          const result = calculateTradeClose({
            position,
            exitTime: candle.time,
            exitPrice: candle.close,
            exitReason: "marginCall",
            sharesToClose: reduceShares,
            isPartial: true,
            exitPercent: reduceFraction * 100,
            commission,
            commissionRate,
            tax: taxLedger,
            slippage: reduceSlip,
            interest,
          });

          trades.push(result.trade);
          currentCapital += result.netProceeds - repayMarginLoan(reduceFraction);
          returns.push(result.returnPercent / 100);

          position.shares -= reduceShares;
        }
      }
    }
    return false;
  }

  /**
   * Open a position at `quotedPrice` moved by the slippage. Returns the created
   * position, its peak and trough seeded from the fill price, or null if volume
   * constraint prevents the trade.
   *
   * `signalIndex` is the bar the entry was decided on. Sizing reads its ATR
   * and candle, never the fill bar's: when the order fills on a later bar,
   * that bar's high, low and close (and an ATR that includes them) are not
   * known when the order is placed.
   *
   * `funds` limits the entry when the run shares an account (see
   * {@link EntryFunds}).
   */
  function openPositionFromEntry(
    quotedPrice: number,
    slippagePercent: number,
    entryTime: number,
    entryAtr: number | null,
    candle: NormalizedCandle,
    signalIndex: number,
    allowPartialFill?: boolean,
    funds?: EntryFunds,
  ): Position | null {
    const entryPrice = applySlippage(quotedPrice, slippagePercent, entrySide);
    const availCap = funds ? funds.amount : getAvailableCapital();
    const entryCommission = commission + availCap * (commissionRate / 100);
    const fullCapitalShares = (availCap - entryCommission) / entryPrice;
    let shares = fullCapitalShares;

    if (sizing && sizing.method !== "full-capital") {
      // Stop distance implied by the engine's stop configuration, consumed
      // by the "risk-based" method. When both stops are configured the bar
      // loop checks both at exit time; sizing treats the fixed stopLoss
      // percent as the primary stop and ignores the ATR stop.
      const stopDistance =
        stopLoss !== undefined
          ? entryPrice * (stopLoss / 100)
          : atrRisk?.atrStopMultiplier !== undefined && entryAtr !== null
            ? entryAtr * atrRisk.atrStopMultiplier
            : null;

      const sized = calculateSizedShares(
        sizing,
        {
          // Sized methods compute on cash equity (compounding), not on
          // leveraged buying power — risk percentages are relative to what
          // the account can actually lose.
          equity: funds ? funds.equity : currentCapital,
          entryPrice,
          proposedShares: fullCapitalShares,
          direction: dir,
          atr: sizingAtrSeries ? (sizingAtrSeries[signalIndex]?.value ?? null) : null,
          candle: candles[signalIndex],
          index: signalIndex,
          closedTrades: funds ? funds.closedTrades : trades,
        },
        stopDistance,
      );
      if (sized <= 0) return null;
      shares = Math.min(sized, fullCapitalShares);
    }

    if (volumeConstraint) {
      const requestedShares = shares;
      shares = applyVolumeConstraint(shares, entryPrice, candle, volumeConstraint);

      // FOK: reject if volume-constrained (partial not allowed)
      if (allowPartialFill === false && shares < requestedShares) {
        shares = 0;
      }
    }

    if (shares <= 0) return null;

    // Whether sizing or a volume constraint shrank the order below a full
    // fill. A full fill deploys all available capital (shares * price +
    // commission == availCap by construction), so draining the account to 0
    // is correct. A below-full deployment must NOT drain it — only the
    // deployed notional leaves.
    const deployedBelowFull = shares < fullCapitalShares;

    // Commission is recomputed on the FILLED notional, not the full-order
    // `entryCommission` (which is the percentage fee on the whole available
    // capital): charging the unfilled portion's fee would itself break
    // capital conservation whenever a percentage commissionRate is set.
    const filledNotional = shares * entryPrice;
    const filledCommission = deployedBelowFull
      ? commission + filledNotional * (commissionRate / 100)
      : entryCommission;

    const pos = createPosition(
      entryTime,
      entryPrice,
      shares,
      entryAtr,
      filledCommission,
      slippageCost(quotedPrice, entryPrice, shares, entrySide),
    );
    if (funds) {
      currentCapital -= filledNotional + filledCommission;
    } else if (deployedBelowFull) {
      // Deduct only the deployed notional + commission; the un-deployed capital
      // stays as cash. Zeroing currentCapital here (as a full fill does) would
      // erase it — exit only credits back the deployed shares' value, so the
      // difference would vanish as a phantom loss on every constrained entry.
      const deployedCost = filledNotional + filledCommission;
      if (marginConfig && marginState) {
        // Fund from cash first; borrow only the remainder of the deployed cost.
        marginState.borrowedAmount = Math.max(0, deployedCost - currentCapital);
        currentCapital = Math.max(0, currentCapital - (deployedCost - marginState.borrowedAmount));
      } else {
        currentCapital = availCap - deployedCost;
      }
    } else {
      if (marginConfig && marginState) {
        marginState.borrowedAmount = currentCapital * (marginConfig.leverage - 1);
      }
      currentCapital = 0;
    }
    return pos;
  }

  function beginBar(i: number): void {
    filledMidBarThisBar = false;
    const candle = candles[i];

    // Update MTF indices for this candle
    if (mtfContext && mtfIndexMap) {
      updateMtfIndices(mtfContext, mtfIndexMap, i, candle.time);
    }

    // Inject fundamental metrics into indicators for condition evaluation
    if (fundamentalsMap) {
      const fund = fundamentalsMap.get(candle.time);
      indicators.per = fund?.per ?? null;
      indicators.pbr = fund?.pbr ?? null;
    }

    // === Handle pending order (limit/stop order types) ===
    if (pendingOrder !== null && position === null) {
      // Decrement TTL
      pendingOrder.barsRemaining--;
      if (pendingOrder.barsRemaining < 0) {
        pendingOrder = null; // Order expired
      } else {
        const fillResult = tryFillOrder(pendingOrder, candle);
        if (fillResult) {
          // Same-bar management is clamped to post-fill knowledge (see
          // clampCandleToPostFill).
          const opened = openPositionFromEntry(
            fillResult.fillPrice,
            getSlippage(candle, i),
            candle.time,
            pendingOrder.entryAtr,
            candle,
            pendingOrder.signalIndex,
            pendingOrder.allowPartialFill,
          );
          if (opened) {
            position = opened;
            filledMidBarThisBar = true;
          }
          pendingOrder = null;
        }
      }
    }
  }

  function fillOpenExit(i: number): void {
    const candle = candles[i];
    // === Handle pending exit (next-bar-open mode) ===
    if (pendingExit !== null && position !== null) {
      const currentSlip = getSlippage(candle, i);
      const interest = deductMarginInterest(position.entryTime, candle.time);
      const result = calculateTradeClose({
        position,
        exitTime: candle.time,
        exitPrice: candle.open,
        exitReason: pendingExit.exitReason,
        sharesToClose: position.shares,
        commission,
        commissionRate,
        tax: taxLedger,
        slippage: currentSlip,
        interest,
      });

      trades.push(result.trade);
      currentCapital += result.netProceeds - repayMarginLoan(1);
      returns.push(result.returnPercent / 100);

      position = null;
      pendingExit = null;
    }
  }

  function fillOpenEntry(i: number, funds?: EntryFunds): void {
    const candle = candles[i];
    // === Handle pending entry (next-bar-open mode) ===
    if (pendingEntry !== null && position === null) {
      // Position management runs on this bar right below and folds the bar
      // into peak/trough itself (after the exit checks in `intraday` mode,
      // see deferFold).
      const opened = openPositionFromEntry(
        candle.open,
        getSlippage(candle, i),
        candle.time,
        pendingEntry.entryAtr,
        candle,
        pendingEntry.signalIndex,
        undefined,
        funds,
      );
      if (opened) {
        position = opened;
      }
      pendingEntry = null;
    }
  }

  function manage(i: number): void {
    const candle = candles[i];
    // === Check for new entry ===
    if (position === null && pendingEntry === null && pendingOrder === null) {
      // Check entry condition
      if (
        evaluateCondition(
          entryCondition as ExtendedCondition,
          indicators,
          candle,
          i,
          candles,
          mtfContext,
        )
      ) {
        // Store entry ATR for useEntryAtr mode
        const entryAtr = atrSeries ? atrSeries[i].value : null;

        // If using limit/stop order types, create a pending order
        if (useOrderTypes && orderTypeOpt) {
          // Resolve TIF to effective TTL and fill behavior
          const tif = tifOpt ?? "gtc";
          const tifResolved = resolveTimeInForce(tif, orderTTL);
          pendingOrder = {
            // Resolve function prices once against the signal bar — see
            // freezeOrderPrices for why.
            orderType: freezeOrderPrices(orderTypeOpt, candle, entryAtr),
            direction: dir,
            signalTime: candle.time,
            signalIndex: i,
            entryAtr,
            barsRemaining: tifResolved.ttlBars,
            allowPartialFill: tifResolved.allowPartialFill,
            fillPriceOverride: tifResolved.fillPriceOverride,
          };
        } else if (fillMode === "same-bar-close") {
          closeEntry = { entryAtr };
        } else {
          // next-bar-open mode: queue entry for next bar
          pendingEntry = {
            signalTime: candle.time,
            signalIndex: i,
            entryAtr,
          };
        }
      }
    } else if (position !== null && pendingExit === null) {
      // === Position management ===

      // On a mid-bar fill bar, manage against post-fill knowledge only (see
      // clampCandleToPostFill). Exit-signal condition evaluation below still
      // sees the real candle — market data is not clamped, only the
      // position's price knowledge is.
      const mgmtCandle: NormalizedCandle = filledMidBarThisBar
        ? clampCandleToPostFill(position.entryPrice, candle)
        : candle;

      // Update peak/trough and MFE/MAE. On the fill bar the peak/trough half
      // is DEFERRED until after the exit checks: the only known post-fill
      // path is fill → close, so the close must not become a "peak" that the
      // fill price then appears to dip below — that would fire trailing stops
      // on the entry itself. MFE/MAE only report the excursion and steer no
      // exit, so they take the clamped bar now; a close on this same bar
      // would otherwise record them as 0.
      //
      // In `intraday` mode the fold is deferred on every bar: the order of
      // the high and the low within a bar is unknown, so a trailing stop is
      // checked against the peak/trough of the bars before this one. Folding
      // first would raise the stop with this bar's high and then fire it on
      // this bar's low, as if the high always came first.
      //
      // MFE/MAE wait for the exit checks there too: a position that leaves
      // during the bar did not hold the rest of it.
      const intraday = slTpMode === "intraday";
      const deferFold = filledMidBarThisBar || intraday;
      if (!deferFold) {
        foldBarIntoPosition(position, mgmtCandle);
      } else if (!intraday) {
        updateMfeMae(position, mgmtCandle);
      }

      let exit: PriceExit | null = null;

      // ATR for this bar's trigger levels. In `intraday` mode the levels are
      // tested against this bar's high and low, and this bar's ATR already
      // contains that range, so the ATR known before the bar opens (the
      // previous bar's) is used. With none yet, the ATR levels are skipped,
      // as for any bar without an ATR. `close-only` tests after the close,
      // when this bar's ATR is known.
      const barAtr = atrSeries ? atrKnownForTriggers(atrSeries, i, slTpMode) : null;

      // Get current ATR value for ATR-based risk management
      let currentAtr: number | null = null;
      if (atrRisk && atrSeries) {
        if (atrRisk.useEntryAtr && position.entryAtr !== null) {
          currentAtr = position.entryAtr;
        } else {
          currentAtr = barAtr;
        }
      }

      const stopHit = (price: number, reason: ExitReason): PriceExit | null => {
        const hit = checkStopTriggerDirectional(mgmtCandle, price, slTpMode, dir);
        return hit && { price: hit.price, reason };
      };
      const targetHit = (price: number): PriceExit | null => {
        const hit = checkProfitTriggerDirectional(mgmtCandle, price, slTpMode, dir);
        return hit && { price: hit.price, reason: "takeProfit" };
      };

      const { entryPrice } = position;
      const fixedStop =
        stopLoss !== undefined
          ? stopHit(calcStopLossPrice(entryPrice, stopLoss), "stopLoss")
          : null;
      const atrStop =
        currentAtr !== null && atrRisk?.atrStopMultiplier !== undefined
          ? stopHit(calcAtrStopPrice(entryPrice, currentAtr, atrRisk.atrStopMultiplier), "stopLoss")
          : null;
      const trailingHit = firstStopReached(
        [
          trailingStop !== undefined
            ? stopHit(calcTrailingStopPrice(position, trailingStop), "trailing")
            : null,
          currentAtr !== null && atrRisk?.atrTrailingMultiplier !== undefined
            ? stopHit(
                calcAtrTrailPrice(position, currentAtr, atrRisk.atrTrailingMultiplier),
                "trailing",
              )
            : null,
          atrTrailingStop && barAtr !== null
            ? stopHit(calcAtrTrailPrice(position, barAtr, atrTrailingStop.multiplier), "trailing")
            : null,
        ],
        dir,
      );
      const breakevenStopPrice = favorablePrice(entryPrice, breakevenStop?.buffer ?? 0, dir);

      if (intraday) {
        // The stops go first (see firstFullExit for a target the open reaches).
        // A stop armed by this bar's high is not checked against this bar's
        // low, for the same reason as the trailing stops (see above).
        const breakevenHit =
          breakevenStop && position.breakevenActivated
            ? stopHit(breakevenStopPrice, "breakeven")
            : null;
        exit = firstStopReached([fixedStop, atrStop, breakevenHit, trailingHit], dir);
      } else {
        // Everything here is decided at the close.
        const marginCall = settleMarginCall(position, candle, i);
        exit =
          fixedStop ??
          (marginCall ? { price: candle.close, reason: "marginCall" } : null) ??
          atrStop;
      }

      // === Take Profit Check ===
      const target = firstTargetReached(
        [
          takeProfit !== undefined ? targetHit(calcTakeProfitPrice(entryPrice, takeProfit)) : null,
          currentAtr !== null && atrRisk?.atrTakeProfitMultiplier !== undefined
            ? targetHit(calcAtrTpPrice(entryPrice, currentAtr, atrRisk.atrTakeProfitMultiplier))
            : null,
        ],
        dir,
      );

      const stop = exit;
      // Reached exits on both sides, in an order the bar does not tell
      let orderAssumed = intraday && orderUnknown(stop, target?.price, mgmtCandle.open, dir);
      exit = intraday
        ? firstFullExit(stop, target, mgmtCandle, dir, intrabarOrder)
        : (stop ?? target);

      // Partial take profit and scale-out levels. In `intraday` mode the price
      // passes the nearer levels first, so they fill in that order, and also
      // on a bar that goes on to the full target. At a close they all fill at
      // one price, and a full exit takes the whole position.
      if ((partialTakeProfit || scaleOut) && (exit === null || intraday)) {
        const reached: { price: number; sellPercent: number; levelIndex: number | null }[] = [];
        const fullExit = exit;
        const collect = (threshold: number, sellPercent: number, levelIndex: number | null) => {
          const hit = targetHit(calcTakeProfitPrice(entryPrice, threshold));
          if (!hit) return;
          if (intraday && exit === stop && orderUnknown(stop, hit.price, mgmtCandle.open, dir)) {
            orderAssumed = true;
          }
          if (partialFillsBefore(fullExit, hit.price, mgmtCandle, dir, intrabarOrder)) {
            reached.push({ price: hit.price, sellPercent, levelIndex });
          }
        };
        if (partialTakeProfit && !position.partialTaken) {
          collect(partialTakeProfit.threshold, partialTakeProfit.sellPercent, null);
        }
        if (scaleOut) {
          for (let k = 0; k < scaleOut.levels.length; k++) {
            if (position.scaleOutLevelsTaken[k]) continue;
            collect(scaleOut.levels[k].threshold, scaleOut.levels[k].sellPercent, k);
          }
        }
        if (intraday) {
          reached.sort((a, b) => (dir === "short" ? b.price - a.price : a.price - b.price));
        }

        for (const { price, sellPercent, levelIndex } of reached) {
          if (intraday) updateMfeMae(position, clampCandleToExit(mgmtCandle, price));
          const sharesToSell = position.shares * (sellPercent / 100);
          const sharesRemaining = position.shares - sharesToSell;
          const fraction = sharesToSell / position.shares;
          const partialSlip = getSlippage(candle, i);
          const interest = deductMarginInterest(position.entryTime, candle.time, fraction);
          const result = calculateTradeClose({
            position,
            exitTime: candle.time,
            exitPrice: price,
            exitReason: levelIndex === null ? "partialTakeProfit" : "scaleOut",
            intrabarOrderAssumed: orderUnknown(stop, price, mgmtCandle.open, dir),
            sharesToClose: sharesToSell,
            isPartial: sharesRemaining > 0,
            exitPercent: sellPercent,
            commission,
            commissionRate,
            tax: taxLedger,
            slippage: partialSlip,
            interest,
          });

          trades.push(result.trade);
          currentCapital += result.netProceeds - repayMarginLoan(fraction);
          returns.push(result.returnPercent / 100);

          position.shares = sharesRemaining;
          if (levelIndex === null) position.partialTaken = true;
          else position.scaleOutLevelsTaken[levelIndex] = true;

          // `sellPercent: 100` sells the whole position: close it here rather
          // than carrying a zero-share position that would be "closed" a
          // second time later, charging another exit commission and recording
          // a trade with no shares in it.
          if (sharesRemaining <= 0) {
            position = null;
            break;
          }
        }
      }

      // Skip remaining checks if a partial exit closed the position
      if (position === null) return;

      // Arm the breakeven stop once the threshold is reached
      if (exit === null && breakevenStop && !position.breakevenActivated) {
        const threshold = calcTakeProfitPrice(entryPrice, breakevenStop.threshold);
        if (targetHit(threshold)) position.breakevenActivated = true;
      }

      if (intraday) {
        updateMfeMae(position, exit ? clampCandleToExit(mgmtCandle, exit.price) : mgmtCandle);
        // Margin is judged at the close, so only on what the bar left open.
        if (exit === null && settleMarginCall(position, candle, i)) {
          exit = { price: candle.close, reason: "marginCall" };
        }
      } else {
        exit ??=
          (breakevenStop && position.breakevenActivated
            ? stopHit(breakevenStopPrice, "breakeven")
            : null) ?? trailingHit;
      }

      // Time-based exit (exit after maxHoldDays)
      if (exit === null && timeExit) {
        const holdingDays = Math.floor((candle.time - position.entryTime) / MS_PER_DAY);

        if (holdingDays >= timeExit.maxHoldDays) {
          if (timeExit.onlyIfFlat) {
            const cr = currentReturnPercent(position, candle.close);
            const threshold = timeExit.onlyIfFlat.threshold;
            if (Math.abs(cr) <= threshold) {
              exit = { price: candle.close, reason: "timeExit" };
            }
          } else {
            exit = { price: candle.close, reason: "timeExit" };
          }
        }
      }

      // Signal-based exit condition
      if (
        exit === null &&
        evaluateCondition(
          exitCondition as ExtendedCondition,
          indicators,
          candle,
          i,
          candles,
          mtfContext,
        )
      ) {
        exit = { price: candle.close, reason: "signal" };
      }

      // Handle exit based on fillMode. An intraday stop or target fills at its
      // price on this bar in either mode (see fillsIntrabar).
      if (exit !== null) {
        if (fillMode === "same-bar-close" || fillsIntrabar(exit.reason, slTpMode)) {
          const currentSlip = getSlippage(candle, i);
          const interest = deductMarginInterest(position.entryTime, candle.time);
          const result = calculateTradeClose({
            position,
            exitTime: candle.time,
            exitPrice: exit.price,
            exitReason: exit.reason,
            intrabarOrderAssumed: orderAssumed,
            sharesToClose: position.shares,
            commission,
            commissionRate,
            tax: taxLedger,
            slippage: currentSlip,
            interest,
          });

          trades.push(result.trade);
          currentCapital += result.netProceeds - repayMarginLoan(1);
          returns.push(result.returnPercent / 100);

          position = null;
        } else {
          // next-bar-open mode: queue exit for next bar
          pendingExit = {
            signalTime: candle.time,
            exitPrice: exit.price,
            isSignalBased: exit.reason === "signal",
            exitReason: exit.reason,
          };
        }
      }

      // Deferred fold (see the comment at the top of this block): the bar
      // enters the position's history only after its own checks. A clamped
      // fill bar adds its close, so later bars also trail from it.
      if (deferFold && position !== null) {
        foldBarIntoPosition(position, mgmtCandle);
      }
    }
  }

  function fillCloseEntry(i: number, funds?: EntryFunds): void {
    if (closeEntry === null) return;
    const { entryAtr } = closeEntry;
    closeEntry = null;
    const candle = candles[i];
    const opened = openPositionFromEntry(
      candle.close,
      getSlippage(candle, i),
      candle.time,
      entryAtr,
      candle,
      i,
      undefined,
      funds,
    );
    if (opened) {
      position = opened;
    }
  }

  function markToMarket(i: number): void {
    equityCurve[i] = markToMarketEquity(candles[i].close, candles[i].time);
  }

  function closeAtEnd(): void {
    if (position === null) return;

    const lastCandle = candles[candles.length - 1];

    const interest = deductMarginInterest(position.entryTime, lastCandle.time);
    const result = calculateTradeClose({
      position,
      exitTime: lastCandle.time,
      exitPrice: lastCandle.close,
      exitReason: "endOfData",
      sharesToClose: position.shares,
      commission,
      commissionRate,
      tax: taxLedger,
      slippage: 0, // No slippage for end-of-data close
      interest,
    });

    trades.push(result.trade);
    currentCapital += result.netProceeds - repayMarginLoan(1);
    returns.push(result.returnPercent / 100);
    // The end-of-data close realizes the final bar's equity (the in-loop value
    // was the still-open mark-to-market); align it with the realized capital,
    // exit costs included. Drawdown reads the curve afterwards, so it sees the
    // realized figure and never the mark-to-market that this replaces.
    equityCurve[candles.length - 1] = currentCapital;
    position = null;
  }

  function finish(): BacktestResult {
    // Everything below describes the evaluated window only; the warm-up bars
    // were history, never part of the run.
    const evalCandles = warmupBars > 0 ? candles.slice(warmupBars) : candles;
    const evalEquity = warmupBars > 0 ? equityCurve.slice(warmupBars) : equityCurve;

    const drawdown = drawdownFromEquityCurve(evalEquity, evalCandles);

    const result = calculateStats(
      trades,
      returns,
      capital,
      currentCapital,
      drawdown.maxDrawdown,
      settings,
      drawdown.periods,
      { firstTime: evalCandles[0].time, lastTime: evalCandles[evalCandles.length - 1].time },
      evalEquity,
    );
    result.equityCurve = evalEquity;
    if (taxCarry && taxLedger) taxCarry.state = taxLedger.getState();
    return result;
  }

  return {
    stages: {
      // The first evaluated bar plays bar 0's part in a plain run: it is the
      // opening mark at the starting capital and is never traded, so the
      // equity curve, drawdown and first return all start from `capital`.
      firstBar: warmupBars + 1,
      barCount: candles.length,
      beginBar,
      fillOpenExit,
      fillOpenEntry,
      manage,
      fillCloseEntry,
      markToMarket,
      closeAtEnd,
      isOpen: () => position !== null,
      hasQueuedEntry: () => pendingEntry !== null || closeEntry !== null,
      dropQueuedEntry() {
        pendingEntry = null;
        closeEntry = null;
      },
      cash: () => currentCapital,
      equityAt: (i) => equityCurve[i],
      indicators,
      trades,
    },
    finish,
  };
}
