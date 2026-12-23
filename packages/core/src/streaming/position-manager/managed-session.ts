/**
 * ManagedSession — GuardedSession + PositionTracker integration
 *
 * Wraps a GuardedTradingSession with automatic position management.
 * Converts entry/exit/force-close session events into position opens/closes,
 * tracks P&L, manages account state, and auto-reports to RiskGuard.
 *
 * Layer structure:
 * ```
 * TradingSession
 *   └── GuardedSession (guards)
 *        └── ManagedSession (position tracking)  ← this module
 * ```
 *
 * @example
 * ```ts
 * const session = createManagedSession(
 *   {
 *     intervalMs: 60_000,
 *     pipeline: {
 *       indicators: [
 *         { name: 'rsi', create: (s) => createRsi({ period: 14 }, restoreState(s)) },
 *       ],
 *       entry: rsiBelow(30),
 *       exit: rsiAbove(70),
 *     },
 *   },
 *   { riskGuard: { maxDailyLoss: -50000 } },
 *   { capital: 1_000_000, stopLoss: 2, takeProfit: 6 },
 * );
 *
 * const events = session.onTrade({ time: Date.now(), price: 100, volume: 10 });
 * for (const e of events) {
 *   if (e.type === 'position-opened') console.log('Opened', e.position.shares);
 *   if (e.type === 'position-closed') console.log('P&L', e.trade.return);
 * }
 * ```
 */

import { applySlippage } from "../../backtest/engine-utils";
import { atrBasedSize } from "../../position-sizing/atr-based";
import { fixedFractionalSize } from "../../position-sizing/fixed-fractional";
import { riskBasedSize } from "../../position-sizing/risk-based";
import type { Trade as BacktestTrade, NormalizedCandle } from "../../types";
import { assertOneOf, keywords } from "../../utils/validate-keyword";
import { createGuardedSession } from "../guards/guarded-session";
import type { GuardedSessionOptions } from "../guards/types";
import type { IndicatorSnapshot, SessionEvent, SessionOptions, Trade as TickTrade } from "../types";
import { createPositionTracker } from "./position-tracker";
import type {
  FillRecord,
  ManagedEvent,
  ManagedSession,
  ManagedSessionState,
  PositionManagerOptions,
  PositionSizingConfig,
} from "./types";

/** Every sizing method a managed session accepts. */
const SIZING_METHODS = keywords<PositionSizingConfig["method"]>()([
  "fixed-fractional",
  "risk-based",
  "atr-based",
  "full-capital",
]);

/**
 * Calculate number of shares based on sizing config
 */
function calculateShares(
  config: PositionSizingConfig,
  entryPrice: number,
  equity: number,
  stopLossPercent: number,
  slippage: number,
  snapshot: IndicatorSnapshot,
): number {
  const entryPriceWithSlippage = applySlippage(entryPrice, slippage, "buy");

  switch (config.method) {
    case "full-capital": {
      return Math.floor(equity / entryPriceWithSlippage);
    }
    case "fixed-fractional": {
      const result = fixedFractionalSize({
        accountSize: equity,
        entryPrice: entryPriceWithSlippage,
        fractionPercent: config.fractionPercent,
      });
      return result.shares;
    }
    case "risk-based": {
      if (stopLossPercent <= 0) {
        // No stop loss set; fall back to full-capital
        return Math.floor(equity / entryPriceWithSlippage);
      }
      const stopLossPrice = entryPriceWithSlippage * (1 - stopLossPercent / 100);
      const result = riskBasedSize({
        accountSize: equity,
        entryPrice: entryPriceWithSlippage,
        riskPercent: config.riskPercent,
        stopLossPrice,
      });
      return result.shares;
    }
    case "atr-based": {
      const atrValue = snapshot[config.atrKey] as number | undefined;
      if (!atrValue || atrValue <= 0) {
        // ATR not ready; skip this entry
        return 0;
      }
      const result = atrBasedSize({
        accountSize: equity,
        entryPrice: entryPriceWithSlippage,
        riskPercent: config.riskPercent,
        atrValue,
        atrMultiplier: config.atrMultiplier ?? 2,
      });
      return result.shares;
    }
    default:
      return 0;
  }
}

/**
 * Create a ManagedSession with integrated position management
 *
 * @param sessionOptions - Standard session configuration
 * @param guardOptions - Guard configuration (risk and/or time)
 * @param positionOptions - Position management configuration
 * @param fromState - Optional saved state to restore from
 * @returns A ManagedSession instance
 *
 * @example
 * ```ts
 * const session = createManagedSession(
 *   {
 *     intervalMs: 60_000,
 *     pipeline: {
 *       indicators: [
 *         { name: 'rsi', create: (s) => createRsi({ period: 14 }, restoreState(s)) },
 *         { name: 'atr14', create: (s) => createAtr({ period: 14 }, restoreState(s)) },
 *       ],
 *       entry: rsiBelow(30),
 *       exit: rsiAbove(70),
 *     },
 *   },
 *   {
 *     riskGuard: { maxDailyLoss: -50000, maxDailyTrades: 20 },
 *     timeGuard: {
 *       tradingWindows: [{ startMs: 9 * 3600_000, endMs: 15 * 3600_000 }],
 *       timezoneOffsetMs: 9 * 3600_000,
 *       forceCloseBeforeEndMs: 5 * 60_000,
 *     },
 *   },
 *   {
 *     capital: 1_000_000,
 *     sizing: { method: 'risk-based', riskPercent: 1 },
 *     stopLoss: 2,
 *     takeProfit: 6,
 *     trailingStop: 3,
 *     commissionRate: 0.1,
 *     slippage: 0.05,
 *   },
 * );
 * ```
 */
export function createManagedSession(
  sessionOptions: SessionOptions,
  guardOptions: GuardedSessionOptions,
  positionOptions: PositionManagerOptions,
  fromState?: ManagedSessionState,
): ManagedSession {
  const guardedSession = createGuardedSession(
    sessionOptions,
    guardOptions,
    fromState?.guardedState,
  );

  const sizingConfig: PositionSizingConfig = positionOptions.sizing ?? { method: "full-capital" };
  // An unknown method used to size every entry at 0 shares, so the session
  // never traded.
  assertOneOf("createManagedSession sizing.method", sizingConfig.method, SIZING_METHODS);
  const stopLossPercent = positionOptions.stopLoss ?? 0;
  const slippage = positionOptions.slippage ?? 0;

  const tracker = createPositionTracker(
    {
      capital: positionOptions.capital,
      direction: positionOptions.direction,
      stopLoss: positionOptions.stopLoss,
      takeProfit: positionOptions.takeProfit,
      trailingStop: positionOptions.trailingStop,
      commission: positionOptions.commission,
      commissionRate: positionOptions.commissionRate,
      taxRate: positionOptions.taxRate,
      taxYearStart: positionOptions.taxYearStart,
      taxTimezoneOffsetMs: positionOptions.taxTimezoneOffsetMs,
      lossCarryforwardYears: positionOptions.lossCarryforwardYears,
      slippage: positionOptions.slippage,
      maxTradeHistory: positionOptions.maxTradeHistory,
      partialTakeProfit: positionOptions.partialTakeProfit,
      breakevenStop: positionOptions.breakevenStop,
    },
    fromState?.trackerState,
  );

  // Start the risk guard's drawdown from the starting capital, as the
  // tracker's own does. Otherwise its peak was first set by the mark of the
  // first open position, so a loss on the first trade was not counted and a
  // max-drawdown limit could fail to trip. A guard that has been told the
  // equity before (a restored state) keeps what it knows; one restored
  // without it takes the tracker's peak and current equity.
  {
    const guard = guardedSession.riskGuard;
    if (guard && (guard.getState().peakEquity ?? 0) <= 0) {
      const account = tracker.getAccount();
      guard.updateEquity(account.peakEquity, 0);
      guard.updateEquity(account.equity, 0);
    }
  }

  /**
   * Report a closed trade to the risk guard, together with the equity it left.
   * Equity is otherwise refreshed only on candles while a position is open, so
   * without this the guard's drawdown check would read the pre-exit mark while
   * flat.
   */
  function reportToRiskGuard(trade: BacktestTrade, time: number): void {
    guardedSession.riskGuard?.reportTrade(trade.return, time);
    guardedSession.riskGuard?.updateEquity(tracker.getAccount().equity, time);
  }

  /**
   * Handle an entry event: calculate sizing and open position
   */
  function handleEntry(
    event: Extract<SessionEvent, { type: "entry" }>,
    closing: boolean,
  ): ManagedEvent[] {
    // Skip if already holding a position. An entry from the candle close()
    // flushes is reported but not taken: the session ends on that candle,
    // so the position would open and close at the same price, a trade made
    // of fees alone.
    if (closing || tracker.getPosition()) {
      return [event];
    }

    const account = tracker.getAccount();
    const shares = calculateShares(
      sizingConfig,
      event.candle.close,
      account.equity,
      stopLossPercent,
      slippage,
      event.snapshot,
    );

    if (shares <= 0) {
      return [event];
    }

    const position = tracker.openPosition(event.candle.close, shares, event.candle.time);

    const fill: FillRecord = {
      time: event.candle.time,
      price: position.entryPrice,
      shares: position.shares,
      side: position.direction === "short" ? "sell" : "buy",
      reason: "entry",
    };

    return [
      event,
      {
        type: "position-opened",
        position: { ...position },
        fill,
        candle: event.candle,
      },
    ];
  }

  /**
   * Close the open position at a candle's close
   */
  function closeAt(candle: NormalizedCandle, reason: FillRecord["reason"]): ManagedEvent {
    const { trade, fill } = tracker.closePosition(candle.close, candle.time, reason);
    reportToRiskGuard(trade, candle.time);
    return { type: "position-closed", trade, fill, account: tracker.getAccount(), candle };
  }

  /**
   * Handle an exit event: close position if open
   */
  function handleExit(event: Extract<SessionEvent, { type: "exit" }>): ManagedEvent[] {
    return tracker.getPosition() ? [event, closeAt(event.candle, "exit-signal")] : [event];
  }

  /**
   * Handle a force-close event: close position if open.
   *
   * One raised between candles carries the forming candle, which has not been
   * tested yet. The position leaves on it either way, so the stops and targets
   * it reached fill first, as they do on a completed candle.
   */
  function handleForceClose(
    event: Extract<SessionEvent, { type: "force-close" }>,
    candleTested: boolean,
  ): ManagedEvent[] {
    if (!tracker.getPosition()) return [event];
    const fills = candleTested ? [] : fillExits(event.candle);
    if (tracker.getPosition()) fills.push(closeAt(event.candle, "force-close"));
    return [event, ...fills];
  }

  /**
   * Test the open position against a candle, and return an event for each exit
   * it filled
   */
  function fillExits(candle: NormalizedCandle): ManagedEvent[] {
    const { triggered, partialFills } = tracker.updatePrice(candle);

    // Update equity in risk guard for drawdown tracking
    guardedSession.riskGuard?.updateEquity(tracker.getAccount().equity, candle.time);

    const events: ManagedEvent[] = [];

    // Emit partial fill events
    for (const { trade, fill, remainingPosition } of partialFills) {
      // One that sold the whole position is the close reported below.
      if (!remainingPosition) continue;
      reportToRiskGuard(trade, candle.time);
      events.push({
        type: "position-partial-close",
        trade,
        fill,
        remainingPosition,
        account: tracker.getAccount(),
        candle,
      });
    }

    if (triggered) {
      // SL/TP/trailing/breakeven was hit
      const trades = tracker.getTrades();
      const trade = trades[trades.length - 1];
      reportToRiskGuard(trade, candle.time);

      events.push({
        type: "position-closed",
        trade,
        fill: triggered,
        account: tracker.getAccount(),
        candle,
      });
    }

    return events;
  }

  /**
   * Handle a candle event: update position price and check SL/TP/trailing
   */
  function handleCandle(event: Extract<SessionEvent, { type: "candle" }>): ManagedEvent[] {
    if (!tracker.getPosition()) {
      return [event];
    }

    const events: ManagedEvent[] = [event, ...fillExits(event.candle)];

    // Position still open — emit update
    if (tracker.getPosition()) {
      const account = tracker.getAccount();
      events.push({
        type: "position-update",
        unrealizedPnl: account.unrealizedPnl,
        equity: account.equity,
        candle: event.candle,
      });
    }

    return events;
  }

  /**
   * Process a batch of session events through position management
   */
  function processEvents(events: SessionEvent[], closing = false): ManagedEvent[] {
    const result: ManagedEvent[] = [];
    let testedCandle: NormalizedCandle | null = null;

    for (const event of events) {
      switch (event.type) {
        case "candle":
          result.push(...handleCandle(event));
          testedCandle = event.candle;
          break;
        case "entry":
          result.push(...handleEntry(event, closing));
          break;
        case "exit":
          result.push(...handleExit(event));
          break;
        case "force-close":
          result.push(...handleForceClose(event, event.candle === testedCandle));
          break;
        default:
          // signal, partial, blocked — pass through
          result.push(event);
          break;
      }
    }

    return result;
  }

  return {
    onTrade(trade: TickTrade): ManagedEvent[] {
      const events = guardedSession.onTrade(trade);
      return processEvents(events);
    },

    close(): ManagedEvent[] {
      const events = guardedSession.close();
      const result = processEvents(events, true);

      // If position is still open after session close, force-close it
      if (tracker.getPosition()) {
        // Use the last candle from events if available
        const candleEvent = events.find((e) => e.type === "candle");
        if (candleEvent) result.push(closeAt(candleEvent.candle, "force-close"));
      }

      return result;
    },

    getPosition() {
      return tracker.getPosition();
    },

    getAccount() {
      return tracker.getAccount();
    },

    getTrades() {
      return tracker.getTrades();
    },

    closePosition(time: number, price: number): ManagedEvent[] {
      if (!tracker.getPosition()) {
        return [];
      }
      const { trade, fill } = tracker.closePosition(price, time, "manual");
      reportToRiskGuard(trade, time);

      // Synthesize a candle for the event
      const candle: NormalizedCandle = {
        time,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 0,
      };

      return [
        {
          type: "position-closed",
          trade,
          fill,
          account: tracker.getAccount(),
          candle,
        },
      ];
    },

    updateStopLoss(price: number): void {
      tracker.updateStopLoss(price);
    },

    updateTakeProfit(price: number): void {
      tracker.updateTakeProfit(price);
    },

    riskGuard: guardedSession.riskGuard,
    timeGuard: guardedSession.timeGuard,

    getState(): ManagedSessionState {
      return {
        guardedState: guardedSession.getState(),
        trackerState: tracker.getState(),
      };
    },
  };
}
