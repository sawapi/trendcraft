/**
 * Position Manager Type Definitions
 *
 * Types for managed position tracking, P&L calculation,
 * account state management, and position sizing configuration.
 */

import type {
  BreakevenStopConfig,
  NormalizedCandle,
  PartialTakeProfitConfig,
  PositionDirection,
  TaxOptions,
  TaxState,
  TaxYearStart,
  Trade,
} from "../../types";
import type { SessionEvent } from "../types";

// ============================================
// Position & Account State
// ============================================

/**
 * A managed open position with SL/TP/trailing metadata
 *
 * @example
 * ```ts
 * const pos: ManagedPosition = {
 *   id: 'pos-1',
 *   entryTime: Date.now(),
 *   entryPrice: 100,
 *   shares: 50,
 *   originalShares: 50,
 *   direction: 'long',
 *   stopLossPrice: 98,
 *   takeProfitPrice: 106,
 *   peakPrice: 100,
 *   troughPrice: 100,
 *   maxProfitPercent: 0,
 *   maxLossPercent: 0,
 *   partialTaken: false,
 *   breakevenActivated: false,
 * };
 * ```
 */
export type ManagedPosition = {
  /** Unique position identifier */
  id: string;
  /** Entry time (epoch ms) */
  entryTime: number;
  /** Entry price (after slippage) */
  entryPrice: number;
  /** Current shares held */
  shares: number;
  /** Original shares at entry */
  originalShares: number;
  /**
   * Commission paid to open `originalShares`. Each close charges its pro-rata
   * share to the trade's `return`. Absent on positions saved by earlier
   * versions, which are treated as having paid none.
   */
  entryCommission?: number;
  /**
   * Currency lost to slippage when opening `originalShares`; each close
   * reports its share in the trade's `costs`. Absent on positions saved by
   * earlier versions, whose trades then report the exit slippage alone.
   */
  entrySlippage?: number;
  /** Position direction (default: "long") */
  direction: PositionDirection;
  /** Stop loss price level (null if not set) */
  stopLossPrice: number | null;
  /** Take profit price level (null if not set) */
  takeProfitPrice: number | null;
  /** Peak price since entry (for trailing stop) */
  peakPrice: number;
  /** Trough price since entry (for short trailing stop) */
  troughPrice: number;
  /** Maximum favorable excursion in percent */
  maxProfitPercent: number;
  /** Maximum adverse excursion in percent */
  maxLossPercent: number;
  /** Whether partial take profit has been executed */
  partialTaken: boolean;
  /** Whether breakeven stop has been activated */
  breakevenActivated: boolean;
};

/**
 * Account state tracking capital, equity, and drawdown
 *
 * @example
 * ```ts
 * const account: AccountState = {
 *   initialCapital: 1_000_000,
 *   currentCapital: 990_000,
 *   unrealizedPnl: 5000,
 *   equity: 995_000,
 *   peakEquity: 1_000_000,
 *   maxDrawdownPercent: 0.5,
 *   totalRealizedPnl: -10_000,
 * };
 * ```
 */
export type AccountState = {
  /** Starting capital */
  initialCapital: number;
  /** Available capital (not in positions) */
  currentCapital: number;
  /** Unrealized P&L of open position */
  unrealizedPnl: number;
  /** Total equity (currentCapital + unrealizedPnl) */
  equity: number;
  /** Peak equity for drawdown tracking */
  peakEquity: number;
  /** Maximum drawdown percentage from peak */
  maxDrawdownPercent: number;
  /** Total realized P&L across all closed trades */
  totalRealizedPnl: number;
};

/**
 * Record of an order fill (entry or exit)
 */
export type FillRecord = {
  /** Fill time (epoch ms) */
  time: number;
  /** Fill price (after slippage) */
  price: number;
  /** Number of shares filled */
  shares: number;
  /** Order side */
  side: "buy" | "sell";
  /** Reason for the fill */
  reason:
    | "entry"
    | "exit-signal"
    | "stop-loss"
    | "take-profit"
    | "trailing-stop"
    | "partial-take-profit"
    | "breakeven"
    | "force-close"
    | "manual";
};

// ============================================
// Position Sizing Configuration
// ============================================

/**
 * Position sizing configuration for ManagedSession
 *
 * @example
 * ```ts
 * // Risk 1% of account per trade
 * const sizing: PositionSizingConfig = {
 *   method: 'risk-based',
 *   riskPercent: 1,
 * };
 *
 * // ATR-based with 2x multiplier
 * const sizing: PositionSizingConfig = {
 *   method: 'atr-based',
 *   riskPercent: 1,
 *   atrKey: 'atr14',
 *   atrMultiplier: 2,
 * };
 * ```
 */
export type PositionSizingConfig =
  | { method: "fixed-fractional"; fractionPercent: number }
  | { method: "risk-based"; riskPercent: number }
  | { method: "atr-based"; riskPercent: number; atrKey: string; atrMultiplier?: number }
  | { method: "full-capital" };

// ============================================
// Position Manager Options
// ============================================

/**
 * Options for creating a ManagedSession
 *
 * @example
 * ```ts
 * const options: PositionManagerOptions = {
 *   capital: 1_000_000,
 *   sizing: { method: 'risk-based', riskPercent: 1 },
 *   stopLoss: 2,
 *   takeProfit: 6,
 *   trailingStop: 3,
 *   commissionRate: 0.1,
 *   slippage: 0.05,
 * };
 * ```
 */
export type PositionManagerOptions = {
  /** Initial capital */
  capital: number;
  /** Position direction: "long" (default) or "short" */
  direction?: PositionDirection;
  /** Position sizing method (default: full-capital) */
  sizing?: PositionSizingConfig;
  /** Stop loss in percent (e.g., 2 = exit at -2%) */
  stopLoss?: number;
  /** Take profit in percent (e.g., 6 = exit at +6%) */
  takeProfit?: number;
  /** Trailing stop in percent (e.g., 3 = exit if price drops 3% from peak) */
  trailingStop?: number;
  /** Fixed commission per trade in currency (default: 0) */
  commission?: number;
  /** Commission rate in percent (default: 0, e.g., 0.1 = 0.1%) */
  commissionRate?: number;
  /**
   * Tax rate in percent on the tax year's net realized gain (default: 0).
   * See {@link TaxOptions} for how it is netted.
   */
  taxRate?: number;
  /** First day of the tax year (default: January 1). See {@link TaxOptions}. */
  taxYearStart?: TaxYearStart;
  /** UTC offset in ms of the clock that decides the tax year (default: 0). See {@link TaxOptions}. */
  taxTimezoneOffsetMs?: number;
  /** Later tax years a net loss can offset (default: Infinity). See {@link TaxOptions}. */
  lossCarryforwardYears?: number;
  /** Slippage in percent (default: 0) */
  slippage?: number;
  /** Maximum number of closed trades to keep in memory (default: 1000) */
  maxTradeHistory?: number;
  /** Partial take profit configuration */
  partialTakeProfit?: PartialTakeProfitConfig;
  /** Breakeven stop configuration */
  breakevenStop?: BreakevenStopConfig;
};

// ============================================
// Position Tracker Types
// ============================================

/**
 * Options passed to openPosition
 */
export type OpenPositionOptions = {
  stopLossPrice?: number | null;
  takeProfitPrice?: number | null;
};

/**
 * Result of a partial fill (partial take profit)
 */
export type PartialFillResult = {
  fill: FillRecord;
  trade: Trade;
  /** The position this fill left open, or `null` when it sold all of it. */
  remainingPosition: ManagedPosition | null;
};

/**
 * Result of updatePrice when SL/TP/trailing is triggered
 */
export type UpdatePriceResult = {
  /**
   * The position after the bar, or `null` when there is none — because the bar
   * closed it, or because none was open to begin with.
   */
  position: ManagedPosition | null;
  triggered: FillRecord | null;
  partialFills: PartialFillResult[];
};

/**
 * Result of closing a position
 */
export type ClosedTradeResult = {
  trade: Trade;
  fill: FillRecord;
};

/**
 * Serializable state for PositionTracker
 */
export type PositionTrackerState = {
  position: ManagedPosition | null;
  account: AccountState;
  trades: Trade[];
  positionCounter: number;
  /**
   * Tax ledger of the current tax year and the losses carried forward;
   * present when a `taxRate` is set. A state without it (saved by an older
   * version) loads, and starts a fresh tax year at the next close.
   */
  taxState?: TaxState;
};

/**
 * Stateful position tracker with SL/TP/trailing management
 */
export type PositionTracker = {
  /** Open a new position */
  openPosition(
    price: number,
    shares: number,
    time: number,
    opts?: OpenPositionOptions,
  ): ManagedPosition;
  /**
   * Check a bar against the stops and targets, and fill the ones it reached.
   * Fills follow the rules of a backtest with `slTpMode: "intraday"` and the
   * default `intrabarOrder`. Pass each completed bar once: a bar still forming
   * would be tested against its own earlier high and low.
   */
  updatePrice(candle: NormalizedCandle): UpdatePriceResult;
  /** Close the current position */
  closePosition(price: number, time: number, reason: FillRecord["reason"]): ClosedTradeResult;
  /** Get the current open position (null if none) */
  getPosition(): ManagedPosition | null;
  /** Get current account state */
  getAccount(): AccountState;
  /** Get all closed trade records */
  getTrades(): Trade[];
  /** Update stop loss price for the current position; the next bar passed is tested against it in full */
  updateStopLoss(price: number): void;
  /** Update take profit price for the current position; the next bar passed is tested against it in full */
  updateTakeProfit(price: number): void;
  /** Serialize internal state for persistence */
  getState(): PositionTrackerState;
};

/**
 * Options for creating a PositionTracker
 */
export type PositionTrackerOptions = {
  /** Initial capital */
  capital: number;
  /** Position direction: "long" (default) or "short" */
  direction?: PositionDirection;
  /** Stop loss in percent */
  stopLoss?: number;
  /** Take profit in percent */
  takeProfit?: number;
  /** Trailing stop in percent */
  trailingStop?: number;
  /** Fixed commission per trade */
  commission?: number;
  /** Commission rate in percent */
  commissionRate?: number;
  /**
   * Tax rate in percent on the tax year's net realized gain (default: 0).
   * See {@link TaxOptions} for how it is netted.
   */
  taxRate?: number;
  /** First day of the tax year (default: January 1). See {@link TaxOptions}. */
  taxYearStart?: TaxYearStart;
  /** UTC offset in ms of the clock that decides the tax year (default: 0). See {@link TaxOptions}. */
  taxTimezoneOffsetMs?: number;
  /** Later tax years a net loss can offset (default: Infinity). See {@link TaxOptions}. */
  lossCarryforwardYears?: number;
  /** Slippage in percent */
  slippage?: number;
  /** Maximum trade history to keep */
  maxTradeHistory?: number;
  /** Partial take profit configuration */
  partialTakeProfit?: PartialTakeProfitConfig;
  /** Breakeven stop configuration */
  breakevenStop?: BreakevenStopConfig;
};

// ============================================
// Managed Session Events
// ============================================

/**
 * Events specific to position management
 */
export type PositionEvent =
  | {
      type: "position-opened";
      position: ManagedPosition;
      fill: FillRecord;
      candle: NormalizedCandle;
    }
  | {
      type: "position-closed";
      trade: Trade;
      fill: FillRecord;
      account: AccountState;
      candle: NormalizedCandle;
    }
  | {
      type: "position-partial-close";
      trade: Trade;
      fill: FillRecord;
      /** The position right after this fill, before the rest of the bar */
      remainingPosition: ManagedPosition;
      /** The account after the bar's stops and targets, before an exit signal or force-close */
      account: AccountState;
      candle: NormalizedCandle;
    }
  | {
      type: "position-update";
      unrealizedPnl: number;
      equity: number;
      candle: NormalizedCandle;
    };

/**
 * Union of session events and position events
 */
export type ManagedEvent = SessionEvent | PositionEvent;

// ============================================
// Managed Session State
// ============================================

/**
 * Serializable state for ManagedSession
 */
export type ManagedSessionState = {
  guardedState: import("../guards/types").GuardedSessionState;
  trackerState: PositionTrackerState;
  /**
   * The forming bar since `updateStopLoss()` or `updateTakeProfit()` last split
   * it. Absent when neither did.
   */
  levelBar?: { time: number; open: number; high: number; low: number };
};

/**
 * A managed trading session with integrated position tracking
 */
export type ManagedSession = {
  /** Process a trade tick and return events */
  onTrade(trade: import("../types").Trade): ManagedEvent[];
  /**
   * Close session: flush the candle and close a position still open at its
   * close. An entry from that last candle is returned but opens no position.
   */
  close(): ManagedEvent[];
  /** Get the current open position (null if none) */
  getPosition(): ManagedPosition | null;
  /** Get current account state */
  getAccount(): AccountState;
  /** Get all closed trade records */
  getTrades(): Trade[];
  /**
   * Manually close the current position. `time` is when it closed, not the start
   * of a candle: the risk guard counts the trade on that day, and a cooldown
   * starts at that time.
   */
  closePosition(time: number, price: number): ManagedEvent[];
  /**
   * Change the stop loss price from now on. The forming bar so far is tested
   * against the levels it traded under, and the exits it reached are returned; if
   * they closed the position, the change is dropped. The price the position
   * already has changes nothing and returns nothing. A call from an entry or exit
   * condition takes effect at the end of the running `onTrade()`, which returns
   * those events instead; until then `getPosition()` and `getState()` show the
   * old price.
   */
  updateStopLoss(price: number): ManagedEvent[];
  /** Change the take profit price from now on, in the way of `updateStopLoss()` */
  updateTakeProfit(price: number): ManagedEvent[];
  /** RiskGuard instance (null if not configured) */
  riskGuard: import("../guards/types").RiskGuard | null;
  /** TimeGuard instance (null if not configured) */
  timeGuard: import("../guards/types").TimeGuard | null;
  /** Serialize full managed session state */
  getState(): ManagedSessionState;
};
