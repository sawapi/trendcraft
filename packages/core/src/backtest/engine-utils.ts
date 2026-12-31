/**
 * Backtest Engine Utilities
 * Helper functions and types for the backtest engine
 */

import {
  periodsPerYearFromSpan,
  reportedProfitFactor,
  sharpeFromReturns,
  sortinoFromReturns,
} from "../analysis/return-metrics";
import type {
  BacktestResult,
  BacktestSettings,
  BacktestSizingConfig,
  DrawdownPeriod,
  ExitReason,
  FillMode,
  IntrabarOrder,
  NormalizedCandle,
  PartialTakeProfitConfig,
  PositionDirection,
  ScaleOutConfig,
  SlTpMode,
  Trade,
  VolumeConstraint,
} from "../types";
import { assertOneOf, assertPositionDirection, keywords } from "../utils/validate-keyword";
import { costBreakdown, slippageCost, sumCosts } from "./costs";
import type { OrderType, TimeInForce } from "./order-types";
import type { TaxLedger } from "./tax";

export const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Exits placed at a price before the bar, as opposed to decided at its close. */
const PRICE_EXITS: ReadonlySet<ExitReason> = new Set<ExitReason>([
  "stopLoss",
  "takeProfit",
  "trailing",
  "breakeven",
]);

/**
 * Whether an exit fills during the bar that triggers it.
 *
 * With `slTpMode: "intraday"` a stop, take profit, trailing or breakeven exit
 * is an order resting at a known price, so it fills when the bar reaches that
 * price, whatever the fill mode. `next-bar-open` delays only decisions made at
 * a close: signals, time exits, margin calls, and every exit in `close-only`
 * mode.
 */
export function fillsIntrabar(reason: ExitReason | undefined, slTpMode: SlTpMode): boolean {
  return slTpMode === "intraday" && reason !== undefined && PRICE_EXITS.has(reason);
}

/** A stop or target the bar reached, with the price it fills at. */
export type PriceExit = { price: number; reason: ExitReason };

/**
 * The stop a bar reached first. A long's price falls through the highest stop
 * first and a short's rises through the lowest, whatever path it took. Equal
 * prices keep the list's order; in `close-only` mode all are the close.
 */
export function firstStopReached(
  hits: readonly (PriceExit | null)[],
  direction: PositionDirection,
): PriceExit | null {
  let first: PriceExit | null = null;
  for (const hit of hits) {
    if (hit === null) continue;
    if (
      first === null ||
      (direction === "short" ? hit.price < first.price : hit.price > first.price)
    ) {
      first = hit;
    }
  }
  return first;
}

/** The target a bar reached first: the nearest one, so the mirror of {@link firstStopReached}. */
export function firstTargetReached(
  hits: readonly (PriceExit | null)[],
  direction: PositionDirection,
): PriceExit | null {
  return firstStopReached(hits, direction === "short" ? "long" : "short");
}

/** Whether a bar that opens at `open` is already at or beyond the target `price`. */
function openReachesTarget(open: number, price: number, direction: PositionDirection): boolean {
  return direction === "short" ? open <= price : open >= price;
}

/** Whether `order` takes the target side of a bar as reached before the stop side. */
function targetSideFirst(
  candle: NormalizedCandle,
  direction: PositionDirection,
  order: IntrabarOrder,
): boolean {
  if (order !== "bar-direction") return order === "target-first";
  return direction === "short" ? candle.close > candle.open : candle.close < candle.open;
}

/** Whether a bar that reached `stop` and `price` leaves open which came first. */
export function orderUnknown(
  stop: PriceExit | null,
  price: number | undefined,
  open: number,
  direction: PositionDirection,
): boolean {
  if (stop === null || price === undefined || stop.price === open) return false;
  return !openReachesTarget(open, price, direction);
}

/**
 * The full exit of an `intraday` bar that reached `stop`, `target` or both. The
 * open comes before the high and the low: a target it already reaches fills
 * ahead of a stop reached later. Otherwise their order is unknown and `order` decides.
 */
export function firstFullExit(
  stop: PriceExit | null,
  target: PriceExit | null,
  candle: NormalizedCandle,
  direction: PositionDirection,
  order: IntrabarOrder = "stop-first",
): PriceExit | null {
  if (stop === null) return target;
  if (target === null || stop.price === candle.open) return stop;
  if (openReachesTarget(candle.open, target.price, direction)) return target;
  return targetSideFirst(candle, direction, order) ? target : stop;
}

/**
 * Whether a partial exit reached at `price` on an `intraday` bar fills before the
 * bar's full exit: one nearer than the full target does, and ahead of a stop
 * one that the open already reaches or `order` puts first (see {@link firstFullExit}).
 */
export function partialFillsBefore(
  exit: PriceExit | null,
  price: number,
  candle: NormalizedCandle,
  direction: PositionDirection,
  order: IntrabarOrder = "stop-first",
): boolean {
  if (exit === null) return true;
  if (exit.reason === "takeProfit") {
    return direction === "short" ? price > exit.price : price < exit.price;
  }
  if (exit.price === candle.open) return false;
  return (
    openReachesTarget(candle.open, price, direction) || targetSideFirst(candle, direction, order)
  );
}

/**
 * The part of a bar known to be held by a position that left it at `price`:
 * from the open to the exit. The rest of the range may have come after.
 */
export function clampCandleToExit(candle: NormalizedCandle, price: number): NormalizedCandle {
  return {
    ...candle,
    high: Math.max(candle.open, price),
    low: Math.min(candle.open, price),
    close: price,
  };
}

const FILL_MODES = keywords<FillMode>()(["same-bar-close", "next-bar-open"]);
const SL_TP_MODES = keywords<SlTpMode>()(["intraday", "close-only"]);
const INTRABAR_ORDERS = keywords<IntrabarOrder>()(["stop-first", "target-first", "bar-direction"]);
const TIMES_IN_FORCE = keywords<TimeInForce>()(["day", "gtc", "ioc", "fok", "opg", "cls"]);
const ORDER_TYPES = keywords<OrderType["type"]>()(["market", "limit", "stop", "stopLimit"]);
const SIZING_METHODS = keywords<BacktestSizingConfig["method"]>()([
  "full-capital",
  "fixed-fractional",
  "risk-based",
  "atr-based",
  "kelly",
  "custom",
]);

/**
 * Check the keyword options a backtest reads, before any early return.
 *
 * Each was read with a bare comparison, so an unknown value took whichever
 * branch the comparison left over. `direction: "Short"` was the worst case:
 * the engine tested `=== "short"` and entered long, while the trade's
 * return was computed with `=== "long"` and came out with the short sign.
 *
 * @param label - Function name, for the error message
 * @param options - The backtest options
 * @throws Error naming the first option outside its keywords
 */
export function assertBacktestKeywords(
  label: string,
  options: {
    direction?: unknown;
    fillMode?: unknown;
    slTpMode?: unknown;
    intrabarOrder?: unknown;
    timeInForce?: unknown;
    orderType?: { type?: unknown };
    sizing?: { method?: unknown };
  },
): void {
  const { direction, fillMode, slTpMode, intrabarOrder, timeInForce, orderType, sizing } = options;
  if (direction !== undefined) assertPositionDirection(`${label} direction`, direction);
  if (fillMode !== undefined) assertOneOf(`${label} fillMode`, fillMode, FILL_MODES);
  if (slTpMode !== undefined) assertOneOf(`${label} slTpMode`, slTpMode, SL_TP_MODES);
  if (intrabarOrder !== undefined) {
    assertOneOf(`${label} intrabarOrder`, intrabarOrder, INTRABAR_ORDERS);
  }
  if (timeInForce !== undefined) {
    assertOneOf(`${label} timeInForce`, timeInForce, TIMES_IN_FORCE);
  }
  if (orderType !== undefined) {
    assertOneOf(`${label} orderType.type`, orderType.type, ORDER_TYPES);
  }
  if (sizing !== undefined) assertOneOf(`${label} sizing.method`, sizing.method, SIZING_METHODS);
}

/**
 * Validate the configured partial exits.
 *
 * A sell percentage is a fraction of the shares currently held, so `100`
 * legitimately means "close what is left" — engines treat it as a full close
 * rather than leaving a zero-share position open. Anything above it would sell
 * shares the position does not hold, and anything at or below zero is not an
 * exit at all; both are rejected here instead of producing a trade whose size
 * has no relationship to the position.
 */
export function assertValidPartialExits(options: {
  partialTakeProfit?: PartialTakeProfitConfig;
  scaleOut?: ScaleOutConfig;
}): void {
  if (options.partialTakeProfit) {
    assertValidSellPercent(options.partialTakeProfit.sellPercent, "partialTakeProfit.sellPercent");
  }

  const levels = options.scaleOut?.levels ?? [];
  for (let i = 0; i < levels.length; i++) {
    assertValidSellPercent(levels[i].sellPercent, `scaleOut.levels[${i}].sellPercent`);
  }
}

function assertValidSellPercent(sellPercent: number, optionPath: string): void {
  // Written as a negated range so NaN — which fails every comparison — is
  // rejected rather than slipping through as "not out of range".
  if (!(sellPercent > 0 && sellPercent <= 100)) {
    throw new Error(
      `${optionPath} must be greater than 0 and at most 100 (got ${sellPercent}). ` +
        "100 closes the remaining position; a larger value would sell shares the position does not hold.",
    );
  }
}

/**
 * Position state for tracking open trades
 */
export type Position = {
  entryTime: number;
  entryPrice: number;
  peakPrice: number;
  /** Trough price since entry (for short trailing stop) */
  troughPrice: number;
  /** Position direction (default: "long") */
  direction: PositionDirection;
  shares: number;
  originalShares: number;
  /**
   * Commission paid to open `originalShares`. Each close charges its share of
   * it to the trade's `return` (pro rata by shares closed); the cash itself
   * left the account at entry, so it is not deducted again from proceeds.
   */
  entryCommission: number;
  /**
   * Currency lost to slippage when opening `originalShares`. It is already
   * part of `entryPrice`; closes only report their share of it.
   */
  entrySlippage: number;
  partialTaken: boolean;
  breakevenActivated: boolean;
  scaleOutLevelsTaken: boolean[];
  entryAtr: number | null;
  maxProfitPercent: number;
  maxLossPercent: number;
};

/**
 * Trade close context for calculating returns
 */
export type TradeCloseContext = {
  position: Position;
  exitTime: number;
  exitPrice: number;
  exitReason: ExitReason;
  /** The bar reached an exit on the other side too (see {@link orderUnknown}) */
  intrabarOrderAssumed?: boolean;
  sharesToClose: number;
  /** Set for partial/scale-out exits: true if partial, false if final scale-out */
  isPartial?: boolean;
  exitPercent?: number;
  commission: number;
  commissionRate: number;
  /** The run's tax ledger; undefined when no tax applies */
  tax?: TaxLedger;
  slippage: number;
  /**
   * Margin interest settled with this close. Like the entry commission it
   * has already been paid in cash, so it reduces the trade's `return` but
   * not its `netProceeds`.
   */
  interest?: number;
};

/**
 * Result of closing a trade
 */
export type TradeCloseResult = {
  trade: Trade;
  netProceeds: number;
  returnPercent: number;
};

/**
 * Calculate trade result when closing a position (full or partial)
 */
export function calculateTradeClose(ctx: TradeCloseContext): TradeCloseResult {
  const direction = ctx.position.direction ?? "long";
  const exitSide = orderSides(direction).exit;
  const exitPriceWithSlippage = applySlippage(ctx.exitPrice, ctx.slippage, exitSide);
  const settled = settleClose({
    direction,
    entryPrice: ctx.position.entryPrice,
    exitPrice: exitPriceWithSlippage,
    shares: ctx.sharesToClose,
    commission: ctx.commission,
    commissionRate: ctx.commissionRate,
  });
  const { grossReturn, exitCommission } = settled;

  // The trade's return carries every cost of the round trip: its pro-rata
  // share of the entry commission and any margin interest, besides the exit
  // costs. Both were paid in cash before this point, so they stay out of
  // `netProceeds` below; the sum of trade returns then equals the change in
  // account capital.
  const closedShare =
    ctx.position.originalShares > 0 ? ctx.sharesToClose / ctx.position.originalShares : 0;
  const entryCommission = ctx.position.entryCommission * closedShare;
  const preTaxReturn = grossReturn - entryCommission - (ctx.interest ?? 0) - exitCommission;
  // Tax is settled on the realized P&L after every other cost, netted within
  // the tax year; it can be a refund (negative).
  const tax = ctx.tax ? ctx.tax.settle(ctx.exitTime, preTaxReturn) : 0;
  const netReturn = preTaxReturn - tax;
  const netProceeds = settled.netProceeds - tax;
  // Percent of the closed shares' entry notional (not of notional plus fees).
  const returnPercent = (netReturn / (ctx.position.entryPrice * ctx.sharesToClose)) * 100;
  const holdingDays = Math.round((ctx.exitTime - ctx.position.entryTime) / MS_PER_DAY);
  const mfeUtilization = calculateMfeUtilization(returnPercent, ctx.position.maxProfitPercent);

  const trade: Trade = {
    entryTime: ctx.position.entryTime,
    entryPrice: ctx.position.entryPrice,
    exitTime: ctx.exitTime,
    exitPrice: exitPriceWithSlippage,
    return: netReturn,
    returnPercent,
    holdingDays,
    direction: direction === "short" ? "short" : undefined,
    exitReason: ctx.exitReason,
    mfe: Math.round(ctx.position.maxProfitPercent * 100) / 100,
    mae: Math.round(ctx.position.maxLossPercent * 100) / 100,
    mfeUtilization: mfeUtilization !== null ? Math.round(mfeUtilization * 100) / 100 : undefined,
  };
  if (ctx.intrabarOrderAssumed) trade.intrabarOrderAssumed = true;
  if (ctx.tax) trade.tax = tax;
  trade.costs = costBreakdown({
    commission: entryCommission + exitCommission,
    slippage:
      ctx.position.entrySlippage * closedShare +
      slippageCost(ctx.exitPrice, exitPriceWithSlippage, ctx.sharesToClose, exitSide),
    marginInterest: ctx.interest ?? 0,
    tax,
  });

  if (ctx.isPartial !== undefined) {
    trade.isPartial = ctx.isPartial;
    if (ctx.exitPercent !== undefined) {
      trade.exitPercent = ctx.exitPercent;
    }
  }

  return {
    trade,
    netProceeds,
    returnPercent,
  };
}

/**
 * Apply slippage to price
 */
export function applySlippage(price: number, slippage: number, direction: "buy" | "sell"): number {
  const slippageMultiplier = slippage / 100;
  return direction === "buy" ? price * (1 + slippageMultiplier) : price * (1 - slippageMultiplier);
}

/**
 * Check if stop loss is triggered (price dropped to stop level)
 * Returns the exit price if triggered, null otherwise
 */
export function checkStopTrigger(
  candle: NormalizedCandle,
  stopPrice: number,
  slTpMode: SlTpMode,
): { price: number } | null {
  if (slTpMode === "intraday") {
    if (candle.low <= stopPrice) {
      return { price: stopPrice };
    }
  } else {
    if (candle.close <= stopPrice) {
      return { price: candle.close };
    }
  }
  return null;
}

/**
 * Check if take profit is triggered (price rose to target level)
 * Returns the exit price if triggered, null otherwise
 */
export function checkProfitTrigger(
  candle: NormalizedCandle,
  targetPrice: number,
  slTpMode: SlTpMode,
): { price: number } | null {
  if (slTpMode === "intraday") {
    if (candle.high >= targetPrice) {
      return { price: targetPrice };
    }
  } else {
    if (candle.close >= targetPrice) {
      return { price: candle.close };
    }
  }
  return null;
}

/**
 * Clamp a fill bar to the position's post-fill price knowledge.
 *
 * When an order fills mid-bar, the bar's full high/low include price action
 * from BEFORE the fill — a path the position never owned. The only knowable
 * post-fill prices are the fill itself and the close, so same-bar position
 * management (stop/TP/trailing checks, peak/trough, MFE/MAE) must run
 * against this clamped view. The open is set to the fill price so the
 * synthetic bar stays self-consistent (open within [low, high]).
 *
 * From the next bar on, the whole bar is post-fill and no clamp applies.
 */
export function clampCandleToPostFill(
  fillPrice: number,
  candle: NormalizedCandle,
): NormalizedCandle {
  return {
    ...candle,
    open: fillPrice,
    high: Math.max(fillPrice, candle.close),
    low: Math.min(fillPrice, candle.close),
  };
}

/**
 * Check stop loss trigger with direction awareness
 * For long: price drops to stop level (same as checkStopTrigger)
 * For short: price rises to stop level
 *
 * In `intraday` mode a bar that opens beyond the stop has gapped through
 * it: no trade happened at the stop price, so the stop fills at the open.
 */
export function checkStopTriggerDirectional(
  candle: NormalizedCandle,
  stopPrice: number,
  slTpMode: SlTpMode,
  direction: PositionDirection,
): { price: number } | null {
  if (direction === "short") {
    // Short stop loss: triggered when price rises above stop
    const triggered = checkProfitTrigger(candle, stopPrice, slTpMode);
    if (triggered && slTpMode === "intraday" && candle.open > stopPrice) {
      return { price: candle.open };
    }
    return triggered;
  }
  const triggered = checkStopTrigger(candle, stopPrice, slTpMode);
  if (triggered && slTpMode === "intraday" && candle.open < stopPrice) {
    return { price: candle.open };
  }
  return triggered;
}

/**
 * Check take profit trigger with direction awareness
 * For long: price rises to target (same as checkProfitTrigger)
 * For short: price drops to target
 */
export function checkProfitTriggerDirectional(
  candle: NormalizedCandle,
  targetPrice: number,
  slTpMode: SlTpMode,
  direction: PositionDirection,
): { price: number } | null {
  if (direction === "short") {
    // Short take profit: triggered when price drops below target
    return checkStopTrigger(candle, targetPrice, slTpMode);
  }
  return checkProfitTrigger(candle, targetPrice, slTpMode);
}

/**
 * Order sides for a position: a long buys to open and sells to close, a short
 * the reverse. Slippage on each side moves the fill against the trader.
 */
export function orderSides(direction: PositionDirection): {
  entry: "buy" | "sell";
  exit: "buy" | "sell";
} {
  return direction === "short" ? { entry: "sell", exit: "buy" } : { entry: "buy", exit: "sell" };
}

/**
 * The price `percent`% in the position's favor from `price`: above it for a
 * long, below it for a short. Take-profit levels are built from it.
 */
export function favorablePrice(
  price: number,
  percent: number,
  direction: PositionDirection,
): number {
  return direction === "short" ? price * (1 - percent / 100) : price * (1 + percent / 100);
}

/**
 * The price `percent`% against the position from `price`: below it for a
 * long, above it for a short. Stop-loss and trailing-stop levels are built
 * from it.
 */
export function adversePrice(price: number, percent: number, direction: PositionDirection): number {
  return direction === "short" ? price * (1 + percent / 100) : price * (1 - percent / 100);
}

/**
 * The ATR a bar's stop and take-profit levels may use.
 *
 * In `intraday` mode the levels are tested against bar `i`'s high and low.
 * Bar `i`'s own ATR is built from that range, so it is not known when the
 * levels must already be in place; the previous bar's ATR is used instead.
 * `close-only` tests after the bar has closed, when its ATR is known.
 *
 * @returns The ATR, or `null` when there is none yet (the caller then skips
 *   its ATR levels, as for any bar without an ATR).
 */
export function atrKnownForTriggers(
  atrSeries: readonly { value: number | null }[],
  i: number,
  slTpMode: SlTpMode,
): number | null {
  const index = slTpMode === "intraday" ? i - 1 : i;
  return index >= 0 ? (atrSeries[index]?.value ?? null) : null;
}

/** `price` moved by an absolute `distance` in the position's favor (ATR take profit). */
export function favorableOffset(
  price: number,
  distance: number,
  direction: PositionDirection,
): number {
  return direction === "short" ? price - distance : price + distance;
}

/** `price` moved by an absolute `distance` against the position (ATR stops). */
export function adverseOffset(
  price: number,
  distance: number,
  direction: PositionDirection,
): number {
  return direction === "short" ? price + distance : price - distance;
}

/**
 * The extreme a trailing stop hangs from: the highest price since entry for a
 * long, the lowest for a short.
 */
export function trailingAnchor(
  extremes: { peakPrice: number; troughPrice: number },
  direction: PositionDirection,
): number {
  return direction === "short" ? extremes.troughPrice : extremes.peakPrice;
}

/**
 * Cash settlement of closing `shares` at `exitPrice` (slippage already
 * applied). The single definition of a close's P&L and proceeds, shared by
 * `runBacktest` and the multi-tranche path of `runBacktestScaled`.
 *
 * Net proceeds are what returns to cash. A long sells its shares, so it gets
 * the exit value. A short gets back the entry value it set aside plus its
 * profit: `entryValue + (entryPrice - exitPrice) * shares`. Entry costs are
 * not deducted here; they left cash when the position opened. Nor is tax:
 * it depends on the tax year's other closes, so the caller settles it with
 * the run's `TaxLedger` and deducts it from the proceeds.
 */
export function settleClose(args: {
  direction: PositionDirection;
  entryPrice: number;
  exitPrice: number;
  shares: number;
  commission: number;
  commissionRate: number;
}): {
  grossReturn: number;
  exitValue: number;
  exitCommission: number;
  netProceeds: number;
} {
  const priceDiff =
    args.direction === "short"
      ? args.entryPrice - args.exitPrice
      : args.exitPrice - args.entryPrice;
  const grossReturn = priceDiff * args.shares;
  const exitValue = args.exitPrice * args.shares;
  const exitCommission = args.commission + exitValue * (args.commissionRate / 100);

  const netProceeds =
    args.direction === "short"
      ? args.entryPrice * args.shares + grossReturn - exitCommission
      : exitValue - exitCommission;

  return { grossReturn, exitValue, exitCommission, netProceeds };
}

/**
 * Calculate MFE utilization
 * Returns how much of the maximum favorable excursion was captured
 * Returns null if MFE is 0 or negative (no unrealized profit during trade)
 */
export function calculateMfeUtilization(returnPercent: number, mfe: number): number | null {
  if (mfe <= 0) return null;
  // If return is positive, utilization = return / mfe
  // If return is negative, utilization = 0 (captured none of the potential profit)
  if (returnPercent <= 0) return 0;
  return Math.min(100, (returnPercent / mfe) * 100);
}

/**
 * Span info used for time-based metrics (CAGR, exposure). Engines that
 * have access to the candle array pass `firstTime` / `lastTime` directly
 * to avoid the inaccuracy of inferring the backtest window from trade
 * timestamps (which would exclude pre-first-trade warmup time).
 */
export type BacktestSpanInfo = {
  firstTime: number;
  lastTime: number;
};

/**
 * The nine "extended" backtest metrics added in this release. Extracted
 * as a helper so every `BacktestResult` construction site (the main
 * engine, scaled-entry engine, equity-curve rebuildResult) can call a
 * single implementation instead of duplicating the math.
 */
export type ExtendedBacktestMetrics = {
  sortinoRatio: number;
  calmarRatio: number;
  cagrPercent: number;
  expectancyPercent: number;
  exposurePercent: number;
  avgWinPercent: number;
  avgLossPercent: number;
  largestWinPercent: number;
  largestLossPercent: number;
};

/** Zero-filled `ExtendedBacktestMetrics`. Used by empty-result paths. */
export const ZERO_EXTENDED_METRICS: ExtendedBacktestMetrics = {
  sortinoRatio: 0,
  calmarRatio: 0,
  cagrPercent: 0,
  expectancyPercent: 0,
  exposurePercent: 0,
  avgWinPercent: 0,
  avgLossPercent: 0,
  largestWinPercent: 0,
  largestLossPercent: 0,
};

/**
 * Compute total market-exposure time from trades, **merging overlapping
 * `(entryTime, exitTime)` intervals** so the same wall-clock minute is
 * counted at most once. Scale-out / partial-exit strategies emit several
 * `Trade` records that share an entry time and have increasing exits;
 * a naive `sum(holdingDays)` would multiply the actual exposure by the
 * number of tranches. The merged-interval form returns the union of
 * trade windows, which is what "time in market" actually means.
 */
function computeMergedExposureDays(trades: Trade[]): number {
  if (trades.length === 0) return 0;
  const intervals = trades
    .map((t) => ({ start: t.entryTime, end: t.exitTime }))
    .sort((a, b) => a.start - b.start);
  let totalMs = 0;
  let curStart = intervals[0].start;
  let curEnd = intervals[0].end;
  for (let i = 1; i < intervals.length; i++) {
    const iv = intervals[i];
    if (iv.start > curEnd) {
      totalMs += curEnd - curStart;
      curStart = iv.start;
      curEnd = iv.end;
    } else if (iv.end > curEnd) {
      curEnd = iv.end;
    }
  }
  totalMs += curEnd - curStart;
  return totalMs / MS_PER_DAY;
}

/**
 * Annualised Sharpe and Sortino for a backtest result.
 *
 * Both are annualised against the frequency of the series they are computed
 * from, which is the whole point: the previous `sqrt(252)` treated one return
 * per **trade** as if it were one per day, so the same equity path packaged as
 * 21-day trades scored `sqrt(21)` — over four times — higher than the same
 * path marked daily, and strategies of different trade frequency were ranked
 * against each other on incomparable numbers.
 *
 * With a per-bar `equityCurve` the ratios come from bar-to-bar returns, which
 * is the canonical definition and makes the value independent of how the path
 * is chopped into trades. Without one (a result rebuilt from trades alone)
 * they come from the trade returns, annualised by the observed trade
 * frequency; that is an approximation of the same quantity rather than a
 * different metric.
 *
 * `NaN` from the underlying kernels — fewer than two observations, a flat
 * series, no downside — is reported as `0`, the value `BacktestResult` has
 * always used for an undefined ratio.
 */
export function annualizedRatios(
  trades: Trade[],
  returns: number[],
  span: BacktestSpanInfo | undefined,
  equityCurve?: number[],
): { sharpeRatio: number; sortinoRatio: number } {
  let series: number[];
  let periodsPerYear: number;

  if (equityCurve && equityCurve.length >= 2) {
    series = [];
    for (let i = 1; i < equityCurve.length; i++) {
      const prev = equityCurve[i - 1];
      series.push(prev !== 0 ? (equityCurve[i] - prev) / prev : 0);
    }
    periodsPerYear = periodsPerYearFromSpan(series.length, span?.firstTime, span?.lastTime);
  } else {
    series = returns;
    // Trades are the observations here, so the span they cover is their own,
    // not the candle window: a backtest can trade for a fraction of it.
    periodsPerYear = periodsPerYearFromSpan(
      trades.length,
      trades[0]?.entryTime,
      trades[trades.length - 1]?.exitTime,
    );
  }

  const sharpe = sharpeFromReturns(series, { periodsPerYear });
  const sortino = sortinoFromReturns(series, { periodsPerYear });
  return {
    sharpeRatio: Number.isFinite(sharpe) ? sharpe : 0,
    sortinoRatio: Number.isFinite(sortino) ? sortino : 0,
  };
}

/**
 * Compute the nine extended backtest metrics from raw trade / return /
 * capital inputs. Pure function; no side effects. Callers spread the
 * result into the final `BacktestResult` they construct.
 *
 * `span` (the candle window) is optional. CAGR and exposure are
 * meaningful only when the host knows the backtest window: when `span`
 * is omitted, both are reported as `0`.
 */
export function computeExtendedMetrics(
  trades: Trade[],
  returns: number[],
  initialCapital: number,
  finalCapital: number,
  maxDrawdown: number,
  span?: BacktestSpanInfo,
  equityCurve?: number[],
): ExtendedBacktestMetrics {
  if (trades.length === 0 || returns.length === 0) {
    return { ...ZERO_EXTENDED_METRICS };
  }

  const { sortinoRatio } = annualizedRatios(trades, returns, span, equityCurve);

  // Per-trade % aggregates. avgLoss / largestLoss are reported as
  // positive numbers so they read naturally side-by-side with wins.
  const winningTrades = trades.filter((t) => t.return > 0);
  const losingTrades = trades.filter((t) => t.return <= 0);
  const avgWinPercent =
    winningTrades.length > 0
      ? winningTrades.reduce((s, t) => s + t.returnPercent, 0) / winningTrades.length
      : 0;
  const avgLossPercent =
    losingTrades.length > 0
      ? Math.abs(losingTrades.reduce((s, t) => s + t.returnPercent, 0) / losingTrades.length)
      : 0;
  const largestWinPercent =
    winningTrades.length > 0 ? Math.max(...winningTrades.map((t) => t.returnPercent)) : 0;
  const largestLossPercent =
    losingTrades.length > 0 ? Math.abs(Math.min(...losingTrades.map((t) => t.returnPercent))) : 0;

  // Expectancy: arithmetic mean of returnPercent. Equivalent to
  // (winRate × avgWin) − (lossRate × avgLoss) but cleaner to compute.
  const expectancyPercent = trades.reduce((s, t) => s + t.returnPercent, 0) / trades.length;

  // Time-based metrics. Only meaningful with a known candle span.
  let cagrPercent = 0;
  let exposurePercent = 0;
  if (span && span.lastTime > span.firstTime) {
    const spanDays = (span.lastTime - span.firstTime) / MS_PER_DAY;
    if (spanDays > 0) {
      const exposureDays = computeMergedExposureDays(trades);
      exposurePercent = Math.min(100, (exposureDays / spanDays) * 100);
      const years = spanDays / 365.25;
      if (years > 0 && finalCapital > 0 && initialCapital > 0) {
        cagrPercent = ((finalCapital / initialCapital) ** (1 / years) - 1) * 100;
      }
    }
  }

  // Calmar: CAGR / maxDrawdown, "return per unit of pain".
  const calmarRatio = maxDrawdown > 0 ? cagrPercent / maxDrawdown : 0;

  return {
    sortinoRatio: Math.round(sortinoRatio * 100) / 100,
    calmarRatio: Math.round(calmarRatio * 100) / 100,
    cagrPercent: Math.round(cagrPercent * 100) / 100,
    expectancyPercent: Math.round(expectancyPercent * 100) / 100,
    exposurePercent: Math.round(exposurePercent * 100) / 100,
    avgWinPercent: Math.round(avgWinPercent * 100) / 100,
    avgLossPercent: Math.round(avgLossPercent * 100) / 100,
    largestWinPercent: Math.round(largestWinPercent * 100) / 100,
    largestLossPercent: Math.round(largestLossPercent * 100) / 100,
  };
}

/**
 * Calculate backtest statistics
 */
export function calculateStats(
  trades: Trade[],
  returns: number[],
  initialCapital: number,
  finalCapital: number,
  maxDrawdown: number,
  settings: BacktestSettings,
  drawdownPeriods: DrawdownPeriod[] = [],
  span?: BacktestSpanInfo,
  equityCurve?: number[],
): BacktestResult {
  if (trades.length === 0) {
    return emptyResult(initialCapital, settings, span);
  }

  const totalReturn = finalCapital - initialCapital;
  const totalReturnPercent = (totalReturn / initialCapital) * 100;

  const winningTrades = trades.filter((t) => t.return > 0);
  const losingTrades = trades.filter((t) => t.return <= 0);
  const winRate = (winningTrades.length / trades.length) * 100;

  const totalProfit = winningTrades.reduce((sum, t) => sum + t.return, 0);
  const totalLoss = Math.abs(losingTrades.reduce((sum, t) => sum + t.return, 0));
  const profitFactor = reportedProfitFactor(totalProfit, totalLoss);

  const avgHoldingDays = trades.reduce((sum, t) => sum + t.holdingDays, 0) / trades.length;

  const { sharpeRatio } = annualizedRatios(trades, returns, span, equityCurve);

  const extended = computeExtendedMetrics(
    trades,
    returns,
    initialCapital,
    finalCapital,
    maxDrawdown,
    span,
    equityCurve,
  );

  return {
    initialCapital,
    finalCapital: Math.round(finalCapital * 100) / 100,
    totalReturn: Math.round(totalReturn * 100) / 100,
    totalReturnPercent: Math.round(totalReturnPercent * 100) / 100,
    tradeCount: trades.length,
    winRate: Math.round(winRate * 100) / 100,
    maxDrawdown: Math.round(maxDrawdown * 100) / 100,
    sharpeRatio: Math.round(sharpeRatio * 100) / 100,
    ...extended,
    firstBarTime: span?.firstTime ?? 0,
    lastBarTime: span?.lastTime ?? 0,
    profitFactor,
    avgHoldingDays: Math.round(avgHoldingDays * 10) / 10,
    trades,
    costs: sumCosts(trades),
    settings,
    drawdownPeriods,
  };
}

/**
 * Reject a volume constraint the engine cannot honour.
 *
 * `maxVolumePercent` must be a finite number above 0. A missing or `NaN`
 * value made every limit comparison false and the fill `NaN` shares, which
 * turned `finalCapital` into `NaN`; a value at or below 0 cancelled every
 * entry without a word. Values above 100 are accepted; they cap the order at
 * that multiple of the bar's volume.
 *
 * @example
 * ```ts
 * assertValidVolumeConstraint({ maxVolumePercent: 10 });
 * ```
 */
export function assertValidVolumeConstraint(constraint: VolumeConstraint): void {
  // Negated range so NaN and undefined are rejected rather than slipping through.
  if (!(constraint.maxVolumePercent > 0 && Number.isFinite(constraint.maxVolumePercent))) {
    throw new Error(
      `volumeConstraint.maxVolumePercent must be a finite number > 0 (e.g. 10 for 10%), got ${constraint.maxVolumePercent}`,
    );
  }
}

/**
 * Apply volume constraint to limit position size based on bar volume.
 * Returns adjusted shares (may be less than requested, or 0 if partialFill is false).
 *
 * @param requestedShares - Number of shares the strategy wants to buy
 * @param price - Entry price per share
 * @param candle - Current candle (for volume data)
 * @param constraint - Volume constraint configuration
 * @returns Adjusted number of shares
 *
 * @example
 * ```ts
 * const shares = applyVolumeConstraint(1000, 50, candle, { maxVolumePercent: 10 });
 * // If candle.volume * 10% * price < 1000 * 50, shares will be reduced
 * ```
 */
export function applyVolumeConstraint(
  requestedShares: number,
  price: number,
  candle: NormalizedCandle,
  constraint: VolumeConstraint,
): number {
  if (!candle.volume || candle.volume <= 0 || price <= 0) {
    return constraint.partialFill !== false ? requestedShares : 0;
  }

  const maxShares = candle.volume * (constraint.maxVolumePercent / 100);
  if (requestedShares <= maxShares) {
    return requestedShares;
  }

  // Constrained
  if (constraint.partialFill === false) {
    return 0; // Cancel order
  }
  return maxShares;
}

/**
 * Return empty result for edge cases
 */
export function emptyResult(
  capital: number,
  settings: BacktestSettings,
  span?: BacktestSpanInfo,
): BacktestResult {
  return {
    initialCapital: capital,
    finalCapital: capital,
    totalReturn: 0,
    totalReturnPercent: 0,
    tradeCount: 0,
    winRate: 0,
    maxDrawdown: 0,
    sharpeRatio: 0,
    ...ZERO_EXTENDED_METRICS,
    firstBarTime: span?.firstTime ?? 0,
    lastBarTime: span?.lastTime ?? 0,
    profitFactor: 0,
    avgHoldingDays: 0,
    trades: [],
    costs: sumCosts([]),
    settings,
    drawdownPeriods: [],
  };
}
