/**
 * PositionTracker — Stateful position and account management
 *
 * Tracks a single open position with SL/TP/trailing stop detection,
 * calculates P&L using backtest engine utilities, and manages account state.
 * Supports both long and short positions.
 *
 * @example
 * ```ts
 * const tracker = createPositionTracker({ capital: 1_000_000, stopLoss: 2, takeProfit: 6 });
 *
 * tracker.openPosition(100, 50, Date.now());
 * const { position, triggered } = tracker.updatePrice(candle);
 * if (triggered) {
 *   console.log(`SL/TP hit: ${triggered.reason} @ ${triggered.price}`);
 * }
 * ```
 */

import { slippageCost } from "../../backtest/costs";
import {
  adversePrice,
  applySlippage,
  assertValidPartialExits,
  calculateTradeClose,
  checkProfitTriggerDirectional,
  checkStopTriggerDirectional,
  clampCandleToExit,
  favorablePrice,
  firstFullExit,
  firstStopReached,
  type PriceExit,
  partialFillsBefore,
  trailingAnchor,
} from "../../backtest/engine-utils";
import { createTaxLedger } from "../../backtest/tax";
import type {
  BreakevenStopConfig,
  ExitReason,
  NormalizedCandle,
  PartialTakeProfitConfig,
  PositionDirection,
  Trade,
} from "../../types";
import { assertPositionDirection } from "../../utils/validate-keyword";
import type {
  ClosedTradeResult,
  FillRecord,
  ManagedPosition,
  OpenPositionOptions,
  PartialFillResult,
  PositionTracker,
  PositionTrackerOptions,
  PositionTrackerState,
  UpdatePriceResult,
} from "./types";

/**
 * Map fill reason to ExitReason for trade records
 */
function toExitReason(reason: FillRecord["reason"]): ExitReason {
  switch (reason) {
    case "stop-loss":
      return "stopLoss";
    case "take-profit":
      return "takeProfit";
    case "trailing-stop":
      return "trailing";
    case "partial-take-profit":
      return "partialTakeProfit";
    case "breakeven":
      return "breakeven";
    case "exit-signal":
      return "signal";
    case "force-close":
      return "endOfData";
    case "manual":
      return "signal";
    default:
      return "signal";
  }
}

/** How a fill record names each exit that fills at a price the bar reached. */
const PRICE_EXIT_FILLS: Partial<Record<ExitReason, FillRecord["reason"]>> = {
  stopLoss: "stop-loss",
  takeProfit: "take-profit",
  trailing: "trailing-stop",
  breakeven: "breakeven",
};

/**
 * Create a new PositionTracker instance
 *
 * @param options - Tracker configuration (capital, SL/TP, fees, direction)
 * @param fromState - Optional saved state to restore from
 * @returns A PositionTracker instance
 *
 * @example
 * ```ts
 * // Long position tracker
 * const tracker = createPositionTracker({
 *   capital: 1_000_000,
 *   stopLoss: 2,
 *   takeProfit: 6,
 *   trailingStop: 3,
 * });
 *
 * // Short position tracker
 * const shortTracker = createPositionTracker({
 *   capital: 1_000_000,
 *   direction: 'short',
 *   stopLoss: 2,
 *   takeProfit: 4,
 * });
 * ```
 */
export function createPositionTracker(
  options: PositionTrackerOptions,
  fromState?: PositionTrackerState,
): PositionTracker {
  const direction: PositionDirection = options.direction ?? "long";
  assertPositionDirection("createPositionTracker direction", direction);
  const isShort = direction === "short";
  const exitSide: "buy" | "sell" = isShort ? "buy" : "sell";
  const directionSign = isShort ? -1 : 1;
  const stopLossPercent = options.stopLoss ?? 0;
  const takeProfitPercent = options.takeProfit ?? 0;
  const trailingStopPercent = options.trailingStop ?? 0;
  const commission = options.commission ?? 0;
  const commissionRate = options.commissionRate ?? 0;
  const slippage = options.slippage ?? 0;
  const maxTradeHistory = options.maxTradeHistory ?? 1000;
  const partialTakeProfit: PartialTakeProfitConfig | undefined = options.partialTakeProfit;
  const breakevenStop: BreakevenStopConfig | undefined = options.breakevenStop;

  assertValidPartialExits({ partialTakeProfit });

  // Mutable state, copied from a saved one: that belongs to the caller
  let position: ManagedPosition | null = fromState?.position ? { ...fromState.position } : null;
  const account = {
    initialCapital: options.capital,
    currentCapital: options.capital,
    unrealizedPnl: 0,
    equity: options.capital,
    peakEquity: options.capital,
    maxDrawdownPercent: 0,
    totalRealizedPnl: 0,
    ...fromState?.account,
  };
  let trades: Trade[] = fromState?.trades ? [...fromState.trades] : [];
  let positionCounter = fromState?.positionCounter ?? 0;
  // The same ledger the backtest engine uses, so streaming and backtest
  // settle identical tax. A state saved before it existed starts a fresh
  // tax year at the next close.
  const taxLedger = createTaxLedger(
    {
      taxRate: options.taxRate,
      taxYearStart: options.taxYearStart,
      taxTimezoneOffsetMs: options.taxTimezoneOffsetMs,
      lossCarryforwardYears: options.lossCarryforwardYears,
    },
    fromState?.taxState,
  );

  /**
   * Calculate SL/TP price levels from entry price and percentages
   */
  function calculateLevels(entryPrice: number): {
    stopLossPrice: number | null;
    takeProfitPrice: number | null;
  } {
    const stopLossPrice =
      stopLossPercent > 0 ? adversePrice(entryPrice, stopLossPercent, direction) : null;
    const takeProfitPrice =
      takeProfitPercent > 0 ? favorablePrice(entryPrice, takeProfitPercent, direction) : null;
    return { stopLossPrice, takeProfitPrice };
  }

  /** Fold the part of a bar the position was held for into its MFE/MAE. */
  function updateExcursion(pos: ManagedPosition, bar: NormalizedCandle): void {
    const percentFromEntry = (price: number) =>
      (directionSign * (price - pos.entryPrice) * 100) / pos.entryPrice;
    const profitPercent = percentFromEntry(isShort ? bar.low : bar.high);
    const lossPercent = -percentFromEntry(isShort ? bar.high : bar.low);
    if (profitPercent > pos.maxProfitPercent) pos.maxProfitPercent = profitPercent;
    if (lossPercent > pos.maxLossPercent) pos.maxLossPercent = lossPercent;
  }

  /**
   * Update unrealized P&L and equity from current price
   */
  function updateUnrealized(currentPrice: number): void {
    if (!position) {
      account.unrealizedPnl = 0;
      account.equity = account.currentCapital;
    } else {
      account.unrealizedPnl =
        directionSign * (currentPrice - position.entryPrice) * position.shares;
      // Equity = cash + entry cost basis + unrealized P&L. This is
      // direction-agnostic: for a long it equals the old `cash + currentPrice *
      // shares` (entryPrice*shares + unrealizedPnl == currentPrice*shares), but
      // for a short the old formula added the position's market value as if the
      // borrowed shares were an asset, inverting equity/drawdown against price.
      account.equity =
        account.currentCapital + position.entryPrice * position.shares + account.unrealizedPnl;
    }

    // Track peak equity and drawdown
    if (account.equity > account.peakEquity) {
      account.peakEquity = account.equity;
    }
    if (account.peakEquity > 0) {
      const drawdown = ((account.peakEquity - account.equity) / account.peakEquity) * 100;
      if (drawdown > account.maxDrawdownPercent) {
        account.maxDrawdownPercent = drawdown;
      }
    }
  }

  /**
   * Build the position snapshot object needed by calculateTradeClose
   */
  function positionSnapshot(pos: ManagedPosition) {
    return {
      entryTime: pos.entryTime,
      entryPrice: pos.entryPrice,
      peakPrice: pos.peakPrice,
      troughPrice: pos.troughPrice,
      direction,
      shares: pos.shares,
      originalShares: pos.originalShares,
      entryCommission: pos.entryCommission ?? 0,
      entrySlippage: pos.entrySlippage ?? 0,
      partialTaken: pos.partialTaken,
      breakevenActivated: pos.breakevenActivated,
      scaleOutLevelsTaken: [] as boolean[],
      entryAtr: null,
      maxProfitPercent: pos.maxProfitPercent,
      maxLossPercent: pos.maxLossPercent,
    };
  }

  /**
   * Record a trade result: update account and append to trade history
   */
  function recordTrade(netProceeds: number, trade: Trade): void {
    account.currentCapital += netProceeds;
    account.totalRealizedPnl += trade.return;
    trades.push(trade);
    if (trades.length > maxTradeHistory) {
      trades = trades.slice(trades.length - maxTradeHistory);
    }
  }

  /**
   * Execute a position close using engine-utils
   */
  function executeClose(
    price: number,
    time: number,
    reason: FillRecord["reason"],
  ): ClosedTradeResult {
    if (!position) {
      throw new Error("No open position to close");
    }

    const result = calculateTradeClose({
      position: positionSnapshot(position),
      exitTime: time,
      exitPrice: price,
      exitReason: toExitReason(reason),
      sharesToClose: position.shares,
      commission,
      commissionRate,
      tax: taxLedger,
      slippage,
    });

    const fill: FillRecord = {
      time,
      price: result.trade.exitPrice,
      shares: position.shares,
      side: exitSide,
      reason,
    };

    recordTrade(result.netProceeds, result.trade);
    position = null;
    updateUnrealized(0);

    return { trade: result.trade, fill };
  }

  /**
   * Execute a partial position close (for partial take profit)
   */
  function executePartialClose(
    exitPrice: number,
    time: number,
    sellPercent: number,
  ): PartialFillResult {
    if (!position) {
      throw new Error("No open position for partial close");
    }

    const sharesToSell = position.shares * (sellPercent / 100);
    const sharesRemaining = position.shares - sharesToSell;

    const result = calculateTradeClose({
      position: positionSnapshot(position),
      exitTime: time,
      exitPrice,
      exitReason: "partialTakeProfit",
      sharesToClose: sharesToSell,
      isPartial: sharesRemaining > 0,
      exitPercent: sellPercent,
      commission,
      commissionRate,
      tax: taxLedger,
      slippage,
    });

    const fill: FillRecord = {
      time,
      price: result.trade.exitPrice,
      shares: sharesToSell,
      side: exitSide,
      reason: "partial-take-profit",
    };

    position.shares = sharesRemaining;
    position.partialTaken = true;
    recordTrade(result.netProceeds, result.trade);

    // `sellPercent: 100` sells the whole position: close it here rather than
    // leaving a zero-share position open for a later exit to "close" again.
    if (sharesRemaining <= 0) {
      position = null;
      updateUnrealized(0);
    }

    return { fill, trade: result.trade, remainingPosition: position && { ...position } };
  }

  return {
    openPosition(
      price: number,
      shares: number,
      time: number,
      opts?: OpenPositionOptions,
    ): ManagedPosition {
      if (position) {
        throw new Error("Cannot open position: already holding a position");
      }
      if (shares <= 0) {
        throw new Error("Cannot open position: shares must be positive");
      }

      positionCounter++;
      const entrySide: "buy" | "sell" = isShort ? "sell" : "buy";
      const entryPrice = applySlippage(price, slippage, entrySide);
      const positionValue = entryPrice * shares;

      // Deduct from available capital
      const entryCost = commission + positionValue * (commissionRate / 100);
      account.currentCapital -= positionValue + entryCost;

      const levels = calculateLevels(entryPrice);

      position = {
        id: `pos-${positionCounter}`,
        entryTime: time,
        entryPrice,
        shares,
        originalShares: shares,
        entryCommission: entryCost,
        entrySlippage: slippageCost(price, entryPrice, shares, entrySide),
        direction,
        stopLossPrice:
          opts?.stopLossPrice !== undefined ? opts.stopLossPrice : levels.stopLossPrice,
        takeProfitPrice:
          opts?.takeProfitPrice !== undefined ? opts.takeProfitPrice : levels.takeProfitPrice,
        peakPrice: entryPrice,
        troughPrice: entryPrice,
        maxProfitPercent: 0,
        maxLossPercent: 0,
        partialTaken: false,
        breakevenActivated: false,
      };

      updateUnrealized(entryPrice);

      return { ...position };
    },

    updatePrice(candle: NormalizedCandle): UpdatePriceResult {
      if (!position) {
        return { position: null, triggered: null, partialFills: [] };
      }

      const partialFills: PartialFillResult[] = [];

      const { entryPrice, stopLossPrice, takeProfitPrice } = position;

      const stopHit = (price: number, reason: ExitReason): PriceExit | null => {
        const hit = checkStopTriggerDirectional(candle, price, "intraday", direction);
        return hit && { price: hit.price, reason };
      };
      const targetHit = (price: number): PriceExit | null => {
        const hit = checkProfitTriggerDirectional(candle, price, "intraday", direction);
        return hit && { price: hit.price, reason: "takeProfit" };
      };

      // The fill rules are those of a backtest with `slTpMode: "intraday"`.
      // The order of the bar's high and low is unknown, so the trailing stop
      // hangs from the peak/trough of the bars before this one, and a
      // breakeven stop armed by this bar is first tested on the next.
      const stop = firstStopReached(
        [
          stopLossPrice !== null ? stopHit(stopLossPrice, "stopLoss") : null,
          breakevenStop && position.breakevenActivated
            ? stopHit(favorablePrice(entryPrice, breakevenStop.buffer ?? 0, direction), "breakeven")
            : null,
          trailingStopPercent > 0
            ? stopHit(
                adversePrice(trailingAnchor(position, direction), trailingStopPercent, direction),
                "trailing",
              )
            : null,
        ],
        direction,
      );
      const target = takeProfitPrice !== null ? targetHit(takeProfitPrice) : null;
      const exit = firstFullExit(stop, target, candle.open, direction);

      if (partialTakeProfit && !position.partialTaken) {
        const hit = targetHit(favorablePrice(entryPrice, partialTakeProfit.threshold, direction));
        if (hit && partialFillsBefore(exit, hit.price, candle.open, direction)) {
          updateExcursion(position, clampCandleToExit(candle, hit.price));
          const partialFill = executePartialClose(
            hit.price,
            candle.time,
            partialTakeProfit.sellPercent,
          );
          partialFills.push(partialFill);

          // `sellPercent: 100` closes the position. Report it the same way as
          // any other close.
          if (!position) {
            return { position: null, triggered: partialFill.fill, partialFills };
          }
        }
      }

      if (exit) {
        updateExcursion(position, clampCandleToExit(candle, exit.price));
        const reason = PRICE_EXIT_FILLS[exit.reason] ?? "manual";
        const { fill } = executeClose(exit.price, candle.time, reason);
        return { position: null, triggered: fill, partialFills };
      }

      if (
        breakevenStop &&
        targetHit(favorablePrice(entryPrice, breakevenStop.threshold, direction))
      ) {
        position.breakevenActivated = true;
      }

      if (candle.high > position.peakPrice) position.peakPrice = candle.high;
      if (candle.low < position.troughPrice) position.troughPrice = candle.low;
      updateExcursion(position, candle);

      // No trigger — update unrealized
      updateUnrealized(candle.close);

      return { position: { ...position }, triggered: null, partialFills };
    },

    closePosition(price: number, time: number, reason: FillRecord["reason"]): ClosedTradeResult {
      if (!position) {
        throw new Error("No open position to close");
      }
      return executeClose(price, time, reason);
    },

    getPosition(): ManagedPosition | null {
      return position ? { ...position } : null;
    },

    getAccount() {
      return { ...account };
    },

    getTrades() {
      return [...trades];
    },

    updateStopLoss(price: number): void {
      if (position) {
        position.stopLossPrice = price;
      }
    },

    updateTakeProfit(price: number): void {
      if (position) {
        position.takeProfitPrice = price;
      }
    },

    getState(): PositionTrackerState {
      return {
        position: position ? { ...position } : null,
        account: { ...account },
        trades: [...trades],
        positionCounter,
        ...(taxLedger ? { taxState: taxLedger.getState() } : {}),
      };
    },
  };
}
