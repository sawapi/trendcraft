/**
 * Backtest Engine
 * Simulates trading strategy on historical data
 * Supports both long and short positions
 */

import { createFundamentalsMap } from "../core/fundamentals";
import { createCachedIndicators, type IndicatorCache } from "../core/indicator-cache";
import { buildMtfSetup, updateMtfIndices } from "../core/mtf-context";
import { ensureInTimeOrder } from "../core/normalize";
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
import { drawdownFromEquityCurve } from "./drawdown-tracker";
import type { Position } from "./engine-utils";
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
  clampCandleToPostFill,
  emptyResult,
  favorableOffset,
  favorablePrice,
  MS_PER_DAY,
  orderSides,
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
import { createTaxLedger, taxSettings } from "./tax";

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
  const taxLedger = createTaxLedger(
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
    return emptyResult(capital, settings);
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
  const mtfSetup = buildMtfSetup(candles, mtfTimeframes);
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
   * Resolve slippage for a given candle (dynamic or fixed)
   */
  function getSlippage(candle: NormalizedCandle, barIndex: number): number {
    if (!slippageModel) return slippage;
    const atrVal = atrSeries ? (atrSeries[barIndex]?.value ?? undefined) : undefined;
    return calculateDynamicSlippage(slippageModel, candle, atrVal);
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
    initialHigh: number,
    initialLow: number,
    entryCommission: number,
  ): Position {
    return {
      entryTime,
      entryPrice,
      peakPrice: initialHigh,
      troughPrice: initialLow,
      direction: dir,
      shares,
      originalShares: shares,
      entryCommission,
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
   * Open a position given entry price and ATR. Returns the created position or null
   * if volume constraint prevents the trade.
   *
   * `signalIndex` is the bar the entry was decided on. Sizing reads its ATR
   * and candle, never the fill bar's: when the order fills on a later bar,
   * that bar's high, low and close (and an ATR that includes them) are not
   * known when the order is placed.
   */
  function openPositionFromEntry(
    entryPrice: number,
    entryTime: number,
    entryAtr: number | null,
    initialHigh: number,
    initialLow: number,
    candle: NormalizedCandle,
    signalIndex: number,
    allowPartialFill?: boolean,
  ): Position | null {
    const availCap = getAvailableCapital();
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
          equity: currentCapital,
          entryPrice,
          proposedShares: fullCapitalShares,
          direction: dir,
          atr: sizingAtrSeries ? (sizingAtrSeries[signalIndex]?.value ?? null) : null,
          candle: candles[signalIndex],
          index: signalIndex,
          closedTrades: trades,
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
      initialHigh,
      initialLow,
      filledCommission,
    );
    if (deployedBelowFull) {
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

  // The first evaluated bar plays bar 0's part in a plain run: it is the
  // opening mark at the starting capital and is never traded, so the
  // equity curve, drawdown and first return all start from `capital`.
  for (let i = warmupBars + 1; i < candles.length; i++) {
    // True only on a bar where a pending order filled mid-bar; same-bar
    // management then runs against a clamped view (see mgmtCandle below).
    let filledMidBarThisBar = false;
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
          const currentSlip = getSlippage(candle, i);
          const fillPrice = applySlippage(fillResult.fillPrice, currentSlip, entrySide);
          // Seed peak/trough from the fill price; same-bar management is
          // clamped to post-fill knowledge (see clampCandleToPostFill).
          const opened = openPositionFromEntry(
            fillPrice,
            candle.time,
            pendingOrder.entryAtr,
            fillPrice,
            fillPrice,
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

    // === Handle pending entry (next-bar-open mode) ===
    if (pendingEntry !== null && position === null) {
      const currentSlip = getSlippage(candle, i);
      const entryPrice = applySlippage(candle.open, currentSlip, entrySide);
      // Seed peak/trough from the fill price: position management runs on
      // this bar right below and folds the bar in itself (after the exit
      // checks in `intraday` mode, see deferFold).
      const opened = openPositionFromEntry(
        entryPrice,
        candle.time,
        pendingEntry.entryAtr,
        entryPrice,
        entryPrice,
        candle,
        pendingEntry.signalIndex,
      );
      if (opened) {
        position = opened;
      }
      pendingEntry = null;
    }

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
          const currentSlip = getSlippage(candle, i);
          const entryPrice = applySlippage(candle.close, currentSlip, entrySide);
          const opened = openPositionFromEntry(
            entryPrice,
            candle.time,
            entryAtr,
            entryPrice,
            entryPrice,
            candle,
            i,
          );
          if (opened) {
            position = opened;
          }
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
      const deferFold = filledMidBarThisBar || slTpMode === "intraday";
      if (deferFold) {
        updateMfeMae(position, mgmtCandle);
      } else {
        foldBarIntoPosition(position, mgmtCandle);
      }

      let shouldExit = false;
      let exitPrice = candle.close;
      let exitReason: ExitReason = "signal";

      // === Margin call check ===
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
            shouldExit = true;
            exitPrice = candle.close;
            exitReason = "marginCall";
          } else if (reduceFraction > 1e-9) {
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

      // === Stop Loss Check ===
      if (stopLoss !== undefined) {
        const stopLossPrice = calcStopLossPrice(position.entryPrice, stopLoss);
        const triggered = checkStopTriggerDirectional(mgmtCandle, stopLossPrice, slTpMode, dir);
        if (triggered) {
          shouldExit = true;
          exitPrice = triggered.price;
          exitReason = "stopLoss";
        }
      }

      // ATR-based stop loss
      if (!shouldExit && currentAtr !== null && atrRisk?.atrStopMultiplier !== undefined) {
        const atrStopPrice = calcAtrStopPrice(
          position.entryPrice,
          currentAtr,
          atrRisk.atrStopMultiplier,
        );
        const triggered = checkStopTriggerDirectional(mgmtCandle, atrStopPrice, slTpMode, dir);
        if (triggered) {
          shouldExit = true;
          exitPrice = triggered.price;
          exitReason = "stopLoss";
        }
      }

      // === Take Profit Check ===
      if (!shouldExit && takeProfit !== undefined) {
        const takeProfitPrice = calcTakeProfitPrice(position.entryPrice, takeProfit);
        const triggered = checkProfitTriggerDirectional(mgmtCandle, takeProfitPrice, slTpMode, dir);
        if (triggered) {
          shouldExit = true;
          exitPrice = triggered.price;
          exitReason = "takeProfit";
        }
      }

      // ATR-based take profit
      if (!shouldExit && currentAtr !== null && atrRisk?.atrTakeProfitMultiplier !== undefined) {
        const atrTpPrice = calcAtrTpPrice(
          position.entryPrice,
          currentAtr,
          atrRisk.atrTakeProfitMultiplier,
        );
        const triggered = checkProfitTriggerDirectional(mgmtCandle, atrTpPrice, slTpMode, dir);
        if (triggered) {
          shouldExit = true;
          exitPrice = triggered.price;
          exitReason = "takeProfit";
        }
      }

      // Partial take profit check
      if (!shouldExit && partialTakeProfit && !position.partialTaken) {
        const partialThresholdPrice = calcTakeProfitPrice(
          position.entryPrice,
          partialTakeProfit.threshold,
        );
        const partialTrigger = checkProfitTriggerDirectional(
          mgmtCandle,
          partialThresholdPrice,
          slTpMode,
          dir,
        );
        if (partialTrigger) {
          const partialExitPrice = partialTrigger.price;
          const sharesToSell = position.shares * (partialTakeProfit.sellPercent / 100);
          const sharesRemaining = position.shares - sharesToSell;

          const partialSlip = getSlippage(candle, i);
          const partialFraction = sharesToSell / position.shares;
          const interest = deductMarginInterest(position.entryTime, candle.time, partialFraction);
          const result = calculateTradeClose({
            position,
            exitTime: candle.time,
            exitPrice: partialExitPrice,
            exitReason: "partialTakeProfit",
            sharesToClose: sharesToSell,
            isPartial: sharesRemaining > 0,
            exitPercent: partialTakeProfit.sellPercent,
            commission,
            commissionRate,
            tax: taxLedger,
            slippage: partialSlip,
            interest,
          });

          trades.push(result.trade);
          currentCapital += result.netProceeds - repayMarginLoan(partialFraction);
          returns.push(result.returnPercent / 100);

          position.shares = sharesRemaining;
          position.partialTaken = true;

          // `sellPercent: 100` sells the whole position: close it here rather
          // than carrying a zero-share position that would be "closed" a
          // second time later, charging another exit commission and recording
          // a trade with no shares in it.
          if (sharesRemaining <= 0) {
            position = null;
          }
        }
      }

      // Skip remaining checks if the partial take profit closed the position
      if (position === null) {
        equityCurve[i] = markToMarketEquity(candle.close, candle.time);
        continue;
      }

      // Scale-out check
      if (!shouldExit && scaleOut && position.shares > 0) {
        for (let levelIndex = 0; levelIndex < scaleOut.levels.length; levelIndex++) {
          if (position.scaleOutLevelsTaken[levelIndex]) continue;

          const level = scaleOut.levels[levelIndex];
          const scaleOutThresholdPrice = calcTakeProfitPrice(position.entryPrice, level.threshold);
          const scaleOutTrigger = checkProfitTriggerDirectional(
            mgmtCandle,
            scaleOutThresholdPrice,
            slTpMode,
            dir,
          );

          if (scaleOutTrigger) {
            const scaleOutExitPrice = scaleOutTrigger.price;
            const sharesToSell = position.shares * (level.sellPercent / 100);
            const sharesRemaining = position.shares - sharesToSell;

            const scaleOutSlip = getSlippage(candle, i);
            const scaleOutFraction = sharesToSell / position.shares;
            const interest = deductMarginInterest(
              position.entryTime,
              candle.time,
              scaleOutFraction,
            );
            const result = calculateTradeClose({
              position,
              exitTime: candle.time,
              exitPrice: scaleOutExitPrice,
              exitReason: "scaleOut",
              sharesToClose: sharesToSell,
              isPartial: sharesRemaining > 0,
              exitPercent: level.sellPercent,
              commission,
              commissionRate,
              tax: taxLedger,
              slippage: scaleOutSlip,
              interest,
            });

            trades.push(result.trade);
            currentCapital += result.netProceeds - repayMarginLoan(scaleOutFraction);
            returns.push(result.returnPercent / 100);

            position.shares = sharesRemaining;
            position.scaleOutLevelsTaken[levelIndex] = true;

            if (sharesRemaining <= 0) {
              position = null;
              break;
            }
          }
        }
      }

      // Skip remaining checks if position was closed by scale-out
      if (position === null) {
        equityCurve[i] = markToMarketEquity(candle.close, candle.time);
        continue;
      }

      // Breakeven stop check
      if (!shouldExit && breakevenStop) {
        const breakevenThresholdPrice = calcTakeProfitPrice(
          position.entryPrice,
          breakevenStop.threshold,
        );
        const buffer = breakevenStop.buffer ?? 0;
        const breakevenStopPrice = favorablePrice(position.entryPrice, buffer, dir);

        // A stop armed by this bar's high is not checked against this bar's
        // low in `intraday` mode, for the same reason as the trailing stops
        // (see deferFold above).
        const armedBeforeThisBar = position.breakevenActivated;

        // Activate breakeven if threshold is reached
        if (!position.breakevenActivated) {
          const triggered = checkProfitTriggerDirectional(
            mgmtCandle,
            breakevenThresholdPrice,
            slTpMode,
            dir,
          );
          if (triggered) {
            position.breakevenActivated = true;
          }
        }

        // Check breakeven stop if activated
        if (position.breakevenActivated && (armedBeforeThisBar || slTpMode !== "intraday")) {
          const triggered = checkStopTriggerDirectional(
            mgmtCandle,
            breakevenStopPrice,
            slTpMode,
            dir,
          );
          if (triggered) {
            shouldExit = true;
            exitPrice = triggered.price;
            exitReason = "breakeven";
          }
        }
      }

      // Trailing stop check (fixed percentage)
      if (!shouldExit && trailingStop !== undefined) {
        const trailingStopPrice = calcTrailingStopPrice(position, trailingStop);
        const triggered = checkStopTriggerDirectional(mgmtCandle, trailingStopPrice, slTpMode, dir);
        if (triggered) {
          shouldExit = true;
          exitPrice = triggered.price;
          exitReason = "trailing";
        }
      }

      // ATR-based trailing stop (via atrRisk option)
      if (!shouldExit && currentAtr !== null && atrRisk?.atrTrailingMultiplier !== undefined) {
        const atrTrailPrice = calcAtrTrailPrice(
          position,
          currentAtr,
          atrRisk.atrTrailingMultiplier,
        );
        const triggered = checkStopTriggerDirectional(mgmtCandle, atrTrailPrice, slTpMode, dir);
        if (triggered) {
          shouldExit = true;
          exitPrice = triggered.price;
          exitReason = "trailing";
        }
      }

      // Simple ATR trailing stop (via atrTrailingStop option)
      if (!shouldExit && atrTrailingStop && barAtr !== null) {
        const atrTrailPrice = calcAtrTrailPrice(position, barAtr, atrTrailingStop.multiplier);
        const triggered = checkStopTriggerDirectional(mgmtCandle, atrTrailPrice, slTpMode, dir);
        if (triggered) {
          shouldExit = true;
          exitPrice = triggered.price;
          exitReason = "trailing";
        }
      }

      // Time-based exit (exit after maxHoldDays)
      if (!shouldExit && timeExit) {
        const holdingDays = Math.floor((candle.time - position.entryTime) / MS_PER_DAY);

        if (holdingDays >= timeExit.maxHoldDays) {
          if (timeExit.onlyIfFlat) {
            const cr = currentReturnPercent(position, candle.close);
            const threshold = timeExit.onlyIfFlat.threshold;
            if (Math.abs(cr) <= threshold) {
              shouldExit = true;
              exitPrice = candle.close;
              exitReason = "timeExit";
            }
          } else {
            shouldExit = true;
            exitPrice = candle.close;
            exitReason = "timeExit";
          }
        }
      }

      // Signal-based exit condition
      if (
        !shouldExit &&
        evaluateCondition(
          exitCondition as ExtendedCondition,
          indicators,
          candle,
          i,
          candles,
          mtfContext,
        )
      ) {
        shouldExit = true;
        exitPrice = candle.close;
        exitReason = "signal";
      }

      // Handle exit based on fillMode
      if (shouldExit) {
        if (fillMode === "same-bar-close") {
          const currentSlip = getSlippage(candle, i);
          const interest = deductMarginInterest(position.entryTime, candle.time);
          const result = calculateTradeClose({
            position,
            exitTime: candle.time,
            exitPrice,
            exitReason,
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
            exitPrice,
            isSignalBased: exitReason === "signal",
            exitReason,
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
    equityCurve[i] = markToMarketEquity(candle.close, candle.time);
  }

  // Close any open position at the end
  if (position !== null) {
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
  }

  // Cancel any unfilled pending order at end of data
  pendingOrder = null;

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
