/**
 * Scaled Entry Backtest Engine
 *
 * Extends the basic backtest engine to support split/scaled entry strategies.
 * Instead of entering a full position at once, the capital is divided into
 * multiple tranches that are entered based on the configured strategy.
 */

import { buildMtfSetup, updateMtfIndices } from "../core/mtf-context";
import { ensureInTimeOrder } from "../core/normalize";
import { atr } from "../indicators/volatility/atr";
import type {
  BacktestResult,
  BacktestSettings,
  Condition,
  ExitReason,
  FillMode,
  NormalizedCandle,
  PositionDirection,
  ScaledEntryConfig,
  ScaledEntryIntervalType,
  ScaledEntryStrategy,
  SlTpMode,
  Trade,
} from "../types";
import { assertOneOf, keywords } from "../utils/validate-keyword";
import type { ExtendedCondition } from "./conditions";
import { evaluateCondition, seedBenchmark } from "./conditions";
import { costBreakdown, slippageCost } from "./costs";
import { drawdownFromEquityCurve } from "./drawdown-tracker";
import type { MtfBacktestOptions } from "./engine";
import {
  adverseOffset,
  adversePrice,
  assertBacktestKeywords,
  assertValidPartialExits,
  atrKnownForTriggers,
  checkProfitTriggerDirectional,
  checkStopTriggerDirectional,
  favorableOffset,
  favorablePrice,
  fillsIntrabar,
  firstFullExit,
  firstStopReached,
  firstTargetReached,
  orderSides,
  orderUnknown,
  type PriceExit,
  partialFillsBefore,
  settleClose,
  trailingAnchor,
} from "./engine-utils";
import { accountEquity } from "./margin";
import {
  applySlippage,
  calculateStats,
  emptyResult,
  MS_PER_DAY,
  runStandardBacktest,
} from "./scaled-entry-utils";
import { createTaxLedger, taxSettings } from "./tax";

const TRANCHE_STRATEGIES = keywords<ScaledEntryStrategy>()(["equal", "pyramid", "reverse-pyramid"]);
const INTERVAL_TYPES = keywords<ScaledEntryIntervalType>()(["signal", "price"]);

/**
 * Options the multi-tranche path does not implement.
 *
 * With a single tranche `runBacktestScaled` delegates to `runBacktest`, which
 * implements all of them. The multi-tranche path is a second engine that never
 * grew the same features, and accepting these options silently produced
 * plausible but wrong results: before `direction` was implemented here, a
 * short run behaved exactly like a long one and reported the inverse P&L as
 * if it were real.
 *
 * Covers the whole option surface `runBacktest` accepts, not just
 * `BacktestOptions`: `fundamentals` and `validateData` reach the single-tranche
 * path through delegation, so leaving them out would mean a run that asked for
 * data validation and never got it.
 *
 * Deliberately enforced at runtime only. Whether an option is honored depends
 * on `scaledEntry.tranches`, which is a value, not a type — omitting these keys
 * from `ScaledBacktestOptions` would also forbid them for the single-tranche
 * calls that do support them.
 */
const UNSUPPORTED_MULTI_TRANCHE_OPTIONS = [
  "atrTrailingStop",
  "breakevenStop",
  "scaleOut",
  "timeExit",
  "slippageModel",
  "orderType",
  "orderTTL",
  "timeInForce",
  "volumeConstraint",
  "margin",
  "sizing",
  "fundamentals",
  "validateData",
  "warmupBars",
] as const satisfies readonly (keyof MtfBacktestOptions)[];

/**
 * Extended backtest options with scaled entry support.
 *
 * Accepts everything `runBacktest` accepts, because a single-tranche run
 * delegates to it and honors all of it. With `scaledEntry.tranches >= 2` the
 * options in `UNSUPPORTED_MULTI_TRANCHE_OPTIONS` are rejected at runtime
 * instead.
 */
export type ScaledBacktestOptions = MtfBacktestOptions & {
  /** Scaled entry configuration */
  scaledEntry?: ScaledEntryConfig;
};

/**
 * Reject options the multi-tranche path would otherwise ignore.
 *
 * Only called once the run is known to take the multi-tranche path: with one
 * tranche the options are handed to `runBacktest`, which honors them.
 */
function assertMultiTrancheOptionsSupported(options: ScaledBacktestOptions): void {
  const provided = UNSUPPORTED_MULTI_TRANCHE_OPTIONS.filter(
    (key) => (options as Record<string, unknown>)[key] !== undefined,
  );

  if (provided.length > 0) {
    throw new Error(
      `runBacktestScaled does not implement ${provided.join(", ")} when scaledEntry.tranches >= 2. ` +
        "The multi-tranche engine would ignore these options and report results as if they had " +
        "been applied. Remove them, or run with a single tranche to use them via runBacktest.",
    );
  }
}

/**
 * Single entry tranche record
 */
type EntryTranche = {
  time: number;
  price: number;
  shares: number;
  capitalUsed: number;
};

/**
 * Scaled position tracking
 */
type ScaledPosition = {
  /** All entry tranches */
  tranches: EntryTranche[];
  /** Target number of tranches */
  targetTranches: number;
  /** First entry price (for price-based interval) */
  firstEntryPrice: number;
  /** Weighted average entry price */
  avgEntryPrice: number;
  /** Total shares held */
  totalShares: number;
  /** Highest price since entry (a long's trailing-stop anchor) */
  peakPrice: number;
  /** Lowest price since entry (a short's trailing-stop anchor) */
  troughPrice: number;
  /** Whether partial take profit has been taken */
  partialTaken: boolean;
  /** Entry ATR for fixed stop calculation */
  entryAtr: number | null;
  /** Capital reserved for remaining tranches */
  reservedCapital: number;
  /**
   * Capital available when this position opened. Every tranche of this
   * position is sized from it, so the tranche weights always sum back to the
   * capital actually committed to this trade cycle.
   */
  committedCapital: number;
  /**
   * Entry commission paid for the shares still held and not yet charged to
   * a trade. Each close takes its pro-rata share (by shares) into the
   * trade's `return`; a later tranche adds its own.
   */
  unchargedEntryCommission: number;
  /** Slippage of the entries, held and split over the closes the same way. */
  unreportedEntrySlippage: number;
};

/**
 * Calculate tranche weights based on strategy
 */
function calculateTrancheWeights(
  tranches: number,
  strategy: ScaledEntryConfig["strategy"],
): number[] {
  const weights: number[] = [];

  switch (strategy) {
    case "equal":
      // Equal weight for each tranche
      for (let i = 0; i < tranches; i++) {
        weights.push(1 / tranches);
      }
      break;

    case "pyramid":
      // Larger weight for earlier tranches (decreasing)
      // e.g., 3 tranches: 50%, 33%, 17%
      {
        const total = (tranches * (tranches + 1)) / 2;
        for (let i = 0; i < tranches; i++) {
          weights.push((tranches - i) / total);
        }
      }
      break;

    case "reverse-pyramid":
      // Larger weight for later tranches (increasing)
      // e.g., 3 tranches: 17%, 33%, 50%
      {
        const total = (tranches * (tranches + 1)) / 2;
        for (let i = 0; i < tranches; i++) {
          weights.push((i + 1) / total);
        }
      }
      break;
  }

  return weights;
}

/**
 * Calculate weighted average entry price
 */
function calculateAvgEntryPrice(tranches: EntryTranche[]): number {
  if (tranches.length === 0) return 0;

  const totalValue = tranches.reduce((sum, t) => sum + t.price * t.shares, 0);
  const totalShares = tranches.reduce((sum, t) => sum + t.shares, 0);

  return totalShares > 0 ? totalValue / totalShares : 0;
}

/**
 * Run backtest with scaled entry support
 */
export function runBacktestScaled(
  candles: NormalizedCandle[],
  entryCondition: Condition | ExtendedCondition,
  exitCondition: Condition | ExtendedCondition,
  options: ScaledBacktestOptions,
): BacktestResult {
  candles = ensureInTimeOrder(candles);
  const {
    capital,
    commission = 0,
    commissionRate = 0,
    slippage = 0,
    stopLoss,
    takeProfit,
    trailingStop,
    partialTakeProfit,
    taxRate = 0,
    taxYearStart,
    taxTimezoneOffsetMs,
    lossCarryforwardYears,
    scaledEntry,
    fillMode = "next-bar-open" as FillMode,
    slTpMode = "close-only" as SlTpMode,
    intrabarOrder = "stop-first",
    direction: dir = "long" as PositionDirection,
  } = options;

  assertBacktestKeywords("runBacktestScaled", options);
  if (scaledEntry !== undefined) {
    // An unknown strategy gave no tranche weights, so nothing was entered; an
    // unknown intervalType was treated as "price".
    assertOneOf("runBacktestScaled scaledEntry.strategy", scaledEntry.strategy, TRANCHE_STRATEGIES);
    assertOneOf(
      "runBacktestScaled scaledEntry.intervalType",
      scaledEntry.intervalType,
      INTERVAL_TYPES,
    );
  }

  // Build settings for reproducibility
  const settings: BacktestSettings = {
    fillMode,
    slTpMode,
    ...(slTpMode === "intraday" ? { intrabarOrder } : {}),
    direction: dir === "short" ? "short" : undefined,
    stopLoss,
    takeProfit,
    trailingStop,
    slippage,
    commission,
    commissionRate,
    taxRate,
    ...taxSettings(options),
  };

  // If no scaled entry config, fall back to single entry behavior
  if (!scaledEntry || scaledEntry.tranches <= 1) {
    // Use standard backtest logic
    return runStandardBacktest(candles, entryCondition, exitCondition, options);
  }

  // Past this point the run takes the multi-tranche path, which implements
  // only part of BacktestOptions.
  assertMultiTrancheOptionsSupported(options);
  assertValidPartialExits(options);
  const taxLedger = createTaxLedger({
    taxRate,
    taxYearStart,
    taxTimezoneOffsetMs,
    lossCarryforwardYears,
  });

  const { tranches, strategy, intervalType, priceInterval = -2 } = scaledEntry;

  // Extract MTF timeframes and ATR risk options if provided
  const mtfTimeframes = options.mtfTimeframes;
  const atrRisk = options.atrRisk;

  if (candles.length < 2) {
    return emptyResult(capital, settings);
  }

  const trades: Trade[] = [];
  const indicators: Record<string, unknown> = {};

  // Seed benchmark candles so Relative Strength conditions can read them
  seedBenchmark(indicators, options.benchmark);

  // Setup MTF context if timeframes are specified
  const mtfSetup = buildMtfSetup(candles, mtfTimeframes, options.mtfSession);
  const mtfContext = mtfSetup?.context;
  const mtfIndexMap = mtfSetup?.indexMap;

  // Pre-calculate ATR if ATR risk management is enabled
  let atrSeries: { time: number; value: number | null }[] | null = null;
  if (atrRisk) {
    const atrPeriod = atrRisk.atrPeriod ?? 14;
    atrSeries = atr(candles, { period: atrPeriod });
  }

  // Calculate tranche weights
  const trancheWeights = calculateTrancheWeights(tranches, strategy);

  // A long buys to open and sells to close; a short the reverse. The price
  // levels below come from the same direction-aware helpers runBacktest uses.
  const sides = orderSides(dir);

  let position: ScaledPosition | null = null;
  let currentCapital = capital;
  const returns: number[] = [];

  // Mark-to-market equity at each candle's close, aligned to `candles`. Bar 0
  // is never traded (the loop starts at index 1), so it holds the starting
  // capital; every later bar is filled at the end of its iteration. Drawdown
  // is derived from this curve once the run finishes, so the two can never
  // describe different paths.
  const equityCurve: number[] = new Array(candles.length).fill(capital);

  // Fills queued by next-bar-open mode; they execute at the next bar's open,
  // mirroring the single-entry engine's pendingEntry/pendingExit handling.
  let pendingTranche: { entryAtr: number | null } | null = null;
  let pendingExit: { exitReason: ExitReason } | null = null;

  function openFirstTranche(
    quotedPrice: number,
    time: number,
    entryAtr: number | null,
  ): ScaledPosition | null {
    const entryPrice = applySlippage(quotedPrice, slippage, sides.entry);
    const trancheCapital = currentCapital * trancheWeights[0];
    const entryCommission = commission + trancheCapital * (commissionRate / 100);
    const shares = (trancheCapital - entryCommission) / entryPrice;
    // Refuse the entry, as runBacktest does, when nothing is left to size it
    // from. A short can lose more than the account holds, and sizing from
    // negative capital gave negative shares: a "short" that traded as a long.
    if (!(shares > 0)) return null;

    const opened: ScaledPosition = {
      tranches: [
        {
          time,
          price: entryPrice,
          shares,
          capitalUsed: trancheCapital,
        },
      ],
      targetTranches: tranches,
      firstEntryPrice: entryPrice,
      avgEntryPrice: entryPrice,
      totalShares: shares,
      peakPrice: entryPrice,
      troughPrice: entryPrice,
      partialTaken: false,
      entryAtr,
      reservedCapital: currentCapital - trancheCapital,
      committedCapital: currentCapital,
      unchargedEntryCommission: entryCommission,
      unreportedEntrySlippage: slippageCost(quotedPrice, entryPrice, shares, sides.entry),
    };

    currentCapital = 0; // All capital (including reserved) is committed
    return opened;
  }

  function addTranche(pos: ScaledPosition, quotedPrice: number, time: number): void {
    const entryPrice = applySlippage(quotedPrice, slippage, sides.entry);
    const trancheIndex = pos.tranches.length;
    const trancheWeight = trancheWeights[trancheIndex];
    // Size from the capital this position committed, not from the backtest's
    // initial capital: once a trade cycle has closed at a profit or a loss the
    // two differ, and weighting against the initial capital either strands
    // reserved capital or overdraws it.
    // The final tranche takes whatever is still reserved so that rounding in
    // the weights (1/3 + 1/3 + 1/3 < 1 in binary floating point) cannot leave
    // a sliver of capital uninvested.
    const trancheCapital =
      trancheIndex === pos.targetTranches - 1
        ? pos.reservedCapital
        : pos.committedCapital * trancheWeight;
    const entryCommission = commission + trancheCapital * (commissionRate / 100);
    const shares = (trancheCapital - entryCommission) / entryPrice;
    // A tranche the commission alone would swallow is not entered; its
    // capital stays reserved.
    if (!(shares > 0)) return;

    pos.tranches.push({
      time,
      price: entryPrice,
      shares,
      capitalUsed: trancheCapital,
    });

    pos.totalShares += shares;
    pos.avgEntryPrice = calculateAvgEntryPrice(pos.tranches);
    pos.reservedCapital -= trancheCapital;
    pos.unchargedEntryCommission += entryCommission;
    pos.unreportedEntrySlippage += slippageCost(quotedPrice, entryPrice, shares, sides.entry);
  }

  /**
   * Mark-to-market account equity at a candle's close: idle cash, plus the
   * shares held across every tranche, plus the capital this position has
   * reserved for tranches it has not entered yet. That reserve left
   * `currentCapital` when the position opened, so leaving it out would read
   * as an instant loss of the un-entered fraction of the trade.
   */
  function markToMarketEquity(close: number): number {
    if (position === null) return currentCapital;
    return (
      accountEquity(
        close * position.totalShares,
        currentCapital,
        dir,
        position.avgEntryPrice * position.totalShares,
      ) + position.reservedCapital
    );
  }

  function closeShares(
    pos: ScaledPosition,
    rawExitPrice: number,
    time: number,
    exitReason: ExitReason,
    sharesToClose: number,
    opts: {
      withSlippage: boolean;
      releaseReserved: boolean;
      partial?: { exitPercent: number };
      intrabarOrderAssumed?: boolean;
    },
  ): void {
    const exitPrice = opts.withSlippage
      ? applySlippage(rawExitPrice, slippage, sides.exit)
      : rawExitPrice;

    const settled = settleClose({
      direction: dir,
      entryPrice: pos.avgEntryPrice,
      exitPrice,
      shares: sharesToClose,
      commission,
      commissionRate,
    });
    const { grossReturn, exitCommission } = settled;

    // The trade's return carries its share of the entry commissions too.
    // They left `currentCapital` when the tranches were bought, so they are
    // not deducted from the cash credited back below.
    const closedShare = pos.totalShares > 0 ? sharesToClose / pos.totalShares : 0;
    const entryCommission = pos.unchargedEntryCommission * closedShare;
    pos.unchargedEntryCommission -= entryCommission;
    const entrySlippage = pos.unreportedEntrySlippage * closedShare;
    pos.unreportedEntrySlippage -= entrySlippage;

    const preTaxReturn = grossReturn - entryCommission - exitCommission;
    // Netted within the tax year by the same ledger as runBacktest; can be a refund.
    const tax = taxLedger ? taxLedger.settle(time, preTaxReturn) : 0;
    const netReturn = preTaxReturn - tax;
    const netProceeds = settled.netProceeds - tax;
    const returnPercent = (netReturn / (pos.avgEntryPrice * sharesToClose)) * 100;
    const holdingDays = Math.round((time - pos.tranches[0].time) / MS_PER_DAY);

    trades.push({
      entryTime: pos.tranches[0].time,
      entryPrice: pos.avgEntryPrice,
      exitTime: time,
      exitPrice,
      return: netReturn,
      returnPercent,
      holdingDays,
      ...(dir === "short" ? { direction: "short" as const } : {}),
      ...(opts.partial ? { isPartial: true, exitPercent: opts.partial.exitPercent } : {}),
      exitReason,
      ...(opts.intrabarOrderAssumed ? { intrabarOrderAssumed: true } : {}),
      ...(taxLedger ? { tax } : {}),
      costs: costBreakdown({
        commission: entryCommission + exitCommission,
        slippage: entrySlippage + slippageCost(rawExitPrice, exitPrice, sharesToClose, sides.exit),
        marginInterest: 0,
        tax,
      }),
    });

    // Add back any reserved capital that wasn't used (full closes only)
    currentCapital += netProceeds + (opts.releaseReserved ? pos.reservedCapital : 0);
    returns.push(returnPercent / 100);
  }

  function closeFullPosition(
    pos: ScaledPosition,
    rawExitPrice: number,
    time: number,
    exitReason: ExitReason,
    withSlippage: boolean,
    intrabarOrderAssumed = false,
  ): void {
    closeShares(pos, rawExitPrice, time, exitReason, pos.totalShares, {
      withSlippage,
      intrabarOrderAssumed,
      releaseReserved: true,
    });
  }

  /** The stops and the full target that `bar` reaches, for the position as it stands. */
  function levelsReached(
    pos: ScaledPosition,
    bar: NormalizedCandle,
    i: number,
  ): { lossStop: PriceExit | null; trailingHit: PriceExit | null; target: PriceExit | null } {
    // Get current ATR value for ATR-based risk management. In `intraday`
    // mode this is the previous bar's ATR (see atrKnownForTriggers).
    let currentAtr: number | null = null;
    if (atrRisk && atrSeries) {
      currentAtr =
        atrRisk.useEntryAtr && pos.entryAtr !== null
          ? pos.entryAtr
          : atrKnownForTriggers(atrSeries, i, slTpMode);
    }

    const stopHit = (price: number, reason: ExitReason): PriceExit | null => {
      const hit = checkStopTriggerDirectional(bar, price, slTpMode, dir);
      return hit && { price: hit.price, reason };
    };
    const targetHit = (price: number): PriceExit | null => {
      const hit = checkProfitTriggerDirectional(bar, price, slTpMode, dir);
      return hit && { price: hit.price, reason: "takeProfit" };
    };

    // Levels hang from the average entry price
    const { avgEntryPrice } = pos;
    const anchor = trailingAnchor(pos, dir);
    const lossStop = firstStopReached(
      [
        stopLoss !== undefined
          ? stopHit(adversePrice(avgEntryPrice, stopLoss, dir), "stopLoss")
          : null,
        currentAtr !== null && atrRisk?.atrStopMultiplier !== undefined
          ? stopHit(
              adverseOffset(avgEntryPrice, currentAtr * atrRisk.atrStopMultiplier, dir),
              "stopLoss",
            )
          : null,
      ],
      dir,
    );
    const trailingHit = firstStopReached(
      [
        trailingStop !== undefined
          ? stopHit(adversePrice(anchor, trailingStop, dir), "trailing")
          : null,
        currentAtr !== null && atrRisk?.atrTrailingMultiplier !== undefined
          ? stopHit(
              adverseOffset(anchor, currentAtr * atrRisk.atrTrailingMultiplier, dir),
              "trailing",
            )
          : null,
      ],
      dir,
    );
    const target = firstTargetReached(
      [
        takeProfit !== undefined ? targetHit(favorablePrice(avgEntryPrice, takeProfit, dir)) : null,
        currentAtr !== null && atrRisk?.atrTakeProfitMultiplier !== undefined
          ? targetHit(
              favorableOffset(avgEntryPrice, currentAtr * atrRisk.atrTakeProfitMultiplier, dir),
            )
          : null,
      ],
      dir,
    );
    return { lossStop, trailingHit, target };
  }

  /** The price a pending partial take profit fills at if `bar` reaches it. */
  function partialReached(pos: ScaledPosition, bar: NormalizedCandle): number | null {
    if (!partialTakeProfit || pos.partialTaken) return null;
    const threshold = favorablePrice(pos.avgEntryPrice, partialTakeProfit.threshold, dir);
    return checkProfitTriggerDirectional(bar, threshold, slTpMode, dir)?.price ?? null;
  }

  /** Sell the partial take profit at `price`. Returns whether it closed the position. */
  function takePartial(
    pos: ScaledPosition,
    price: number,
    time: number,
    intrabarOrderAssumed = false,
  ): boolean {
    if (!partialTakeProfit) return false;
    const sellFraction = partialTakeProfit.sellPercent / 100;
    const sharesToSell = pos.totalShares * sellFraction;
    // `sellPercent: 100` sells the whole position. Treat it as a full
    // close — release the capital reserved for tranches that will now
    // never be entered, and do not mark the trade partial — rather than
    // carrying a zero-share position that gets "closed" a second time
    // later, charging another exit commission on a trade with no shares.
    const closesPosition = pos.totalShares - sharesToSell <= 0;

    closeShares(pos, price, time, "partialTakeProfit", sharesToSell, {
      withSlippage: true,
      releaseReserved: closesPosition,
      intrabarOrderAssumed,
      ...(closesPosition ? {} : { partial: { exitPercent: partialTakeProfit.sellPercent } }),
    });
    if (closesPosition) return true;

    // Scale every tranche by the sold fraction so per-tranche shares
    // stay in sync with totalShares. Selling at market does not change
    // the remaining shares' average cost, and a later addTranche()
    // recomputes the average from tranches — leaving the sold shares
    // in place would weight the old cost basis as if nothing was sold.
    for (const tranche of pos.tranches) {
      tranche.shares *= 1 - sellFraction;
    }
    pos.totalShares -= sharesToSell;
    pos.partialTaken = true;
    return false;
  }

  /**
   * In `intraday` mode a stop or target rests in the market before the bar, so
   * one the open already reaches fills before a tranche bought at that open.
   * Returns `false` when it closes the position: the tranche is then not
   * bought, and the bar's own checks make the exit.
   */
  function openLeavesRoomForTranche(
    pos: ScaledPosition,
    candle: NormalizedCandle,
    i: number,
  ): boolean {
    if (slTpMode !== "intraday") return true;
    const { open } = candle;
    const atOpen: NormalizedCandle = { ...candle, high: open, low: open, close: open };
    const { lossStop, trailingHit, target } = levelsReached(pos, atOpen, i);
    if (lossStop || trailingHit || target) return false;

    const partialPrice = partialReached(pos, atOpen);
    if (partialPrice === null) return true;
    if (partialTakeProfit?.sellPercent === 100) return false;
    takePartial(pos, partialPrice, candle.time);
    return true;
  }

  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i];

    // Update MTF indices for this candle
    if (mtfContext && mtfIndexMap) {
      updateMtfIndices(mtfContext, mtfIndexMap, i, candle.time);
    }

    // === Fill pending exit (next-bar-open mode) at this bar's open ===
    if (pendingExit !== null) {
      if (position !== null) {
        closeFullPosition(position, candle.open, candle.time, pendingExit.exitReason, true);
        position = null;
      }
      pendingExit = null;
    }

    // === Fill pending tranche (next-bar-open mode) at this bar's open ===
    // An open fill owns the whole bar, so management below runs normally.
    if (pendingTranche !== null) {
      if (position === null) {
        position = openFirstTranche(candle.open, candle.time, pendingTranche.entryAtr);
      } else if (openLeavesRoomForTranche(position, candle, i)) {
        addTranche(position, candle.open, candle.time);
      }
      pendingTranche = null;
    }

    if (position === null) {
      // Check entry condition for first tranche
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
        const entryAtr = atrSeries ? atrSeries[i].value : null;

        if (fillMode === "same-bar-close") {
          // Close fill: position management starts on the next bar
          position = openFirstTranche(candle.close, candle.time, entryAtr);
        } else {
          // next-bar-open mode: queue the first tranche for the next bar
          pendingTranche = { entryAtr };
        }
      }
    } else {
      // === Position management ===

      // Fold this bar into the peak and trough before trigger checks, except
      // in `intraday` mode, where the order of the high and the low within
      // the bar is unknown: the trailing stop is then checked against the
      // bars before this one and the bar is folded afterwards (mirrors the
      // single-entry engine).
      const foldBar = (pos: ScaledPosition): void => {
        if (candle.high > pos.peakPrice) {
          pos.peakPrice = candle.high;
        }
        if (candle.low < pos.troughPrice) {
          pos.troughPrice = candle.low;
        }
      };
      const deferFold = slTpMode === "intraday";
      if (!deferFold) foldBar(position);

      let exit: PriceExit | null = null;

      const { lossStop, trailingHit, target } = levelsReached(position, candle, i);

      // In `intraday` mode the stops go first, except for a target the open
      // already reaches (mirrors the single-entry engine)
      const intraday = slTpMode === "intraday";
      const stop = intraday ? firstStopReached([lossStop, trailingHit], dir) : null;
      exit = intraday
        ? firstFullExit(stop, target, candle, dir, intrabarOrder)
        : (lossStop ?? target);

      // Partial take profit (on entire scaled position; executes immediately
      // at the trigger price, mirroring the single-entry engine: in `intraday`
      // mode also on a bar that goes on to a farther full target)
      const partialPrice = partialReached(position, candle);
      const partialAssumed = orderUnknown(stop, partialPrice ?? undefined, candle.open, dir);
      const orderAssumed =
        (exit === stop && partialAssumed) || orderUnknown(stop, target?.price, candle.open, dir);
      if (
        partialPrice !== null &&
        (exit === null || intraday) &&
        partialFillsBefore(exit, partialPrice, candle, dir, intrabarOrder)
      ) {
        if (takePartial(position, partialPrice, candle.time, partialAssumed)) position = null;
      }

      // A 100% partial take profit closes the position outright; the remaining
      // per-bar management has nothing left to manage.
      if (position === null) {
        equityCurve[i] = markToMarketEquity(candle.close);
        continue;
      }

      // Already checked in `intraday` mode
      exit ??= trailingHit;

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

      if (exit !== null) {
        // An intraday stop or target fills at its price on this bar in either
        // fill mode (see fillsIntrabar).
        if (fillMode === "same-bar-close" || fillsIntrabar(exit.reason, slTpMode)) {
          closeFullPosition(position, exit.price, candle.time, exit.reason, true, orderAssumed);
          position = null;
        } else {
          // next-bar-open mode: queue exit; it fills at the next bar's open
          pendingExit = { exitReason: exit.reason };
        }
      } else if (
        pendingTranche === null &&
        position.tranches.length < position.targetTranches &&
        position.reservedCapital > 0
      ) {
        // === Additional tranche check ===
        // Runs after the exit checks: this bar's SL/TP/trailing ran against
        // the pre-tranche position, so a same-bar-close tranche fill cannot
        // be exited by price action from before the fill (the new average
        // entry applies from the next bar). A bar that exits does not also
        // add a tranche.
        let shouldAddTranche = false;

        if (intervalType === "signal") {
          // Add on each signal
          shouldAddTranche = evaluateCondition(
            entryCondition as ExtendedCondition,
            indicators,
            candle,
            i,
            candles,
            mtfContext,
          );
        } else {
          // Price-based: add each time price moves priceInterval % from the
          // first entry. A negative interval is a move against the position, so
          // the default -2 adds on a 2% drop for a long and on a 2% rise for
          // a short: both average into the position at better prices.
          const move = (priceInterval / 100) * position.tranches.length;
          if (dir === "short") {
            shouldAddTranche = candle.close >= position.firstEntryPrice * (1 - move);
          } else {
            shouldAddTranche = candle.close <= position.firstEntryPrice * (1 + move);
          }
        }

        if (shouldAddTranche) {
          if (fillMode === "same-bar-close") {
            addTranche(position, candle.close, candle.time);
          } else {
            // next-bar-open mode: queue the tranche for the next bar's open
            pendingTranche = { entryAtr: null };
          }
        }
      }

      if (deferFold && position !== null) foldBar(position);
    }
    equityCurve[i] = markToMarketEquity(candle.close);
  }

  // Close any open position at the end (no slippage, matching the
  // single-entry engine's end-of-data close). A queued next-bar-open exit
  // that never got its fill bar also ends here as endOfData.
  if (position !== null) {
    const lastCandle = candles[candles.length - 1];
    closeFullPosition(position, lastCandle.close, lastCandle.time, "endOfData", false);
    // The end-of-data close realizes the final bar's equity (the in-loop value
    // was the still-open mark-to-market); align it with the realized capital,
    // exit costs included.
    equityCurve[candles.length - 1] = currentCapital;
  }

  const drawdown = drawdownFromEquityCurve(equityCurve, candles);

  const result = calculateStats(
    trades,
    returns,
    capital,
    currentCapital,
    drawdown.maxDrawdown,
    settings,
    drawdown.periods,
    candles.length >= 2
      ? { firstTime: candles[0].time, lastTime: candles[candles.length - 1].time }
      : undefined,
    equityCurve,
  );
  result.equityCurve = equityCurve;
  return result;
}
