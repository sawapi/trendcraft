/**
 * Backtest and Multi-Timeframe (MTF) type definitions for TrendCraft
 */

import type { MarginConfig } from "../backtest/margin";
import type { OrderType, TimeInForce } from "../backtest/order-types";
import type { SlippageModel } from "../backtest/slippage-model";
import type { Candle, NormalizedCandle, TimeframeShorthand } from "./candle";
import type { CostBreakdown } from "./costs";

/**
 * Position direction for long/short trading
 */
export type PositionDirection = "long" | "short";

// ============================================
// Backtest Types
// ============================================

/**
 * Exit reason for trade analysis
 * Tracks why each trade was closed for performance analysis
 */
export type ExitReason =
  | "signal" // Exit signal condition triggered
  | "stopLoss" // Stop loss (fixed or ATR-based)
  | "takeProfit" // Take profit (fixed or ATR-based)
  | "trailing" // Trailing stop (fixed or ATR-based)
  | "breakeven" // Breakeven stop triggered
  | "scaleOut" // Scale-out partial exit
  | "partialTakeProfit" // Partial take profit exit
  | "timeExit" // Time-based exit (maxHoldDays)
  | "marginCall" // Margin call forced liquidation
  | "endOfData"; // Position closed at end of backtest data

/**
 * Condition function signature for custom entry/exit logic
 */
export type ConditionFn = (
  indicators: Record<string, unknown>,
  candle: NormalizedCandle,
  index: number,
  candles: NormalizedCandle[],
) => boolean;

/**
 * Preset condition type
 */
export type PresetCondition = {
  type: "preset";
  name: string;
  evaluate: ConditionFn;
};

/**
 * Combined condition type (and/or/not)
 */
export type CombinedCondition = {
  type: "and" | "or" | "not";
  conditions: Condition[];
};

/**
 * Condition can be preset, combined, MTF preset, or custom function
 */
export type Condition = PresetCondition | CombinedCondition | MtfPresetCondition | ConditionFn;

/**
 * Single trade record
 */
export type Trade = {
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  /**
   * Realised P&L of this trade (or partial exit) in currency, net of every
   * cost of the round trip: exit commission and tax, the pro-rata share of
   * the entry commission, and any margin interest settled with it. The
   * trades of a run sum to `finalCapital − initialCapital`.
   */
  return: number;
  /** `return` as a percentage of the closed shares' entry notional */
  returnPercent: number;
  holdingDays: number;
  /** Position direction (default: "long") */
  direction?: PositionDirection;
  /** Whether this is a partial exit (true) or full exit (false/undefined) */
  isPartial?: boolean;
  /** Percentage of original position sold in this trade */
  exitPercent?: number;
  /** Reason why the trade was closed */
  exitReason?: ExitReason;
  /**
   * True when the bar of this exit reached both a stop and a target and opened
   * at neither, so that which one filled is an assumption (`intrabarOrder`),
   * not in the data. Absent otherwise.
   */
  intrabarOrderAssumed?: boolean;
  /** Maximum Favorable Excursion - highest unrealized profit % during trade */
  mfe?: number;
  /** Maximum Adverse Excursion - largest unrealized loss % during trade */
  mae?: number;
  /** MFE Utilization - actual return / MFE (how much of max profit was captured) */
  mfeUtilization?: number;
  /**
   * Tax settled with this close, in currency, when a `taxRate` is set (absent
   * otherwise). It is the change in the tax due on the tax year's net
   * realized P&L that this close caused, so it is negative when the close
   * lowers that net gain: a refund of tax paid earlier in the same year. It
   * is already included in `return`. See {@link TaxOptions}.
   */
  tax?: number;
  /**
   * What this trade cost, by cause. Already included in `return`, so
   * `return + costs.total` is the P&L before costs. Set on every trade of a
   * backtest or a position tracker; absent on trades saved by earlier
   * versions.
   */
  costs?: CostBreakdown;
};

/**
 * First day of the tax year, in the local time given by
 * `taxTimezoneOffsetMs`. `{ month: 1, day: 1 }` is the calendar year;
 * `{ month: 4, day: 6 }` is the UK tax year.
 */
export type TaxYearStart = {
  /** Month, 1–12 */
  month: number;
  /**
   * Day of the month, 1–31 (must exist in that month; February allows 29).
   * A February 29 start begins on March 1 in a non-leap year.
   */
  day: number;
};

/**
 * Options for the tax model, shared by `runBacktest`, `runBacktestScaled`
 * and the streaming position tracker / `createManagedSession`.
 *
 * Tax is charged on realized P&L after commissions, slippage and margin
 * interest, netted within a tax year. At every close (partial exits and
 * scale-outs included) the year-to-date net P&L is taxed at `taxRate`, less
 * any loss carried forward from earlier years, and the difference from the
 * tax already paid this year is paid (or refunded, when negative) right
 * away. Over a year, the tax paid equals `taxRate` × the year's net gain.
 * A year that ends with a net loss carries it forward to later years.
 *
 * A close dated before the current tax year (out-of-order input) is settled
 * in the current year; a closed year is never reopened.
 *
 * Netting stops at the run: `batchBacktest` and `portfolioBacktest` net each
 * symbol separately, except that `portfolioBacktest` with `maxPositions` is one
 * account and nets across symbols. Walk-forward analyses net their test
 * windows in one ledger, in time order, unless the windows overlap; each
 * training window nets on its own.
 *
 * Not modelled: different rates by holding period, offsetting losses against
 * other income, annual tax-free allowances, wash-sale rules, and tax on
 * unrealized gains of open positions.
 *
 * @example
 * ```ts
 * // Japan: 20.315%, calendar year in JST, losses carried forward 3 years
 * const jp = {
 *   taxRate: 20.315,
 *   taxTimezoneOffsetMs: 9 * 3_600_000,
 *   lossCarryforwardYears: 3,
 * };
 * // UK: tax year from 6 April
 * const uk = { taxRate: 20, taxYearStart: { month: 4, day: 6 } };
 * ```
 */
export type TaxOptions = {
  /**
   * Tax rate in percent on the tax year's net realized gain (default: 0, no
   * tax; e.g. 20.315 for Japan).
   */
  taxRate?: number;
  /** First day of the tax year (default: `{ month: 1, day: 1 }`) */
  taxYearStart?: TaxYearStart;
  /**
   * Offset from UTC, in milliseconds, of the clock that decides the tax year
   * of a close (default: 0, UTC). A close belongs to the tax year of its exit
   * time. E.g. `9 * 3_600_000` for JST.
   */
  taxTimezoneOffsetMs?: number;
  /**
   * Number of later tax years a net loss can offset (default: `Infinity`,
   * never expires; `3` for Japan, `0` for no carryforward). Older losses are
   * used first, and only as much as needed.
   */
  lossCarryforwardYears?: number;
};

/**
 * Serializable tax state of a run, kept by the streaming position tracker
 * so a restored session continues the same tax year.
 */
export type TaxState = {
  /** Current tax year (the calendar year it starts in), or null before the first close */
  year: number | null;
  /** Net realized P&L of the current tax year so far, before tax */
  yearNet: number;
  /** Tax paid in the current tax year so far, net of refunds */
  yearTaxPaid: number;
  /** Unused losses of earlier tax years, oldest first */
  carryforward: { year: number; amount: number }[];
};

/**
 * Partial take profit configuration
 */
export type PartialTakeProfitConfig = {
  /** Profit threshold in percent to trigger partial exit (e.g., 5 = +5%) */
  threshold: number;
  /**
   * Percentage of position to sell (e.g., 50 = sell 50% of position).
   *
   * Must be greater than 0 and at most 100; anything else throws. `100` closes
   * the position outright rather than leaving an empty one open.
   */
  sellPercent: number;
};

/**
 * Breakeven stop configuration
 *
 * Moves stop loss to entry price (or slightly above) once position reaches a profit threshold.
 * This "locks in" a no-loss trade after initial profit is achieved.
 *
 * @example
 * ```ts
 * // Move stop to breakeven after +3% gain
 * const breakeven: BreakevenStopConfig = { threshold: 3 };
 *
 * // Move stop to +0.5% above entry after +3% gain
 * const breakevenBuffered: BreakevenStopConfig = { threshold: 3, buffer: 0.5 };
 * ```
 */
export type BreakevenStopConfig = {
  /** Profit threshold in percent to activate breakeven (e.g., 3 = +3%) */
  threshold: number;
  /** Buffer above entry price in percent (default: 0, e.g., 0.5 = stop at +0.5%) */
  buffer?: number;
};

/**
 * Scale-out configuration for partial position exits at multiple profit levels
 *
 * @example
 * ```ts
 * scaleOut: {
 *   levels: [
 *     { threshold: 5, sellPercent: 33 },   // Sell 33% at +5%
 *     { threshold: 10, sellPercent: 50 },  // Sell 50% of remaining at +10%
 *     { threshold: 20, sellPercent: 100 }, // Sell rest at +20%
 *   ]
 * }
 * ```
 */
export type ScaleOutLevel = {
  /** Profit threshold in percent to trigger this level (e.g., 5 = +5%) */
  threshold: number;
  /**
   * Percentage of remaining position to sell (e.g., 33 = sell 33%).
   *
   * Must be greater than 0 and at most 100; anything else throws. `100` sells
   * whatever is left, closing the position.
   */
  sellPercent: number;
};

export type ScaleOutConfig = {
  /**
   * Array of scale-out levels, in the order they fill when one bar's close
   * reaches several (should be ordered by threshold ascending). In
   * `slTpMode: "intraday"` they fill nearest first, whatever the order here.
   */
  levels: ScaleOutLevel[];
};

/**
 * Time-based exit configuration
 *
 * Exits position after holding for a specified number of days.
 * Useful for swing traders who want to avoid being stuck in non-moving positions.
 *
 * @example
 * ```ts
 * // Exit after 20 days regardless of P&L
 * const timeExit: TimeExitConfig = { maxHoldDays: 20 };
 *
 * // Exit after 20 days only if P&L is within ±2%
 * const timeExitFlat: TimeExitConfig = { maxHoldDays: 20, onlyIfFlat: { threshold: 2 } };
 * ```
 */
export type TimeExitConfig = {
  /** Maximum holding period in days */
  maxHoldDays: number;
  /** Only exit if position is within this P&L range (e.g., threshold: 2 = ±2%) */
  onlyIfFlat?: { threshold: number };
};

/**
 * ATR-based trailing stop configuration
 *
 * Tracks the highest price since entry and exits when price drops
 * by (ATR × multiplier) from that high. With `slTpMode: "intraday"` the
 * ATR is the previous bar's, since the current bar's includes the range
 * being tested.
 */
export type AtrTrailingStopConfig = {
  /** ATR multiplier (e.g., 2.0 = exit when price drops 2×ATR from high) */
  multiplier: number;
  /** ATR calculation period (default: 14) */
  period?: number;
};

/**
 * Fill mode for order execution timing
 * - "same-bar-close": Execute at signal bar's close (legacy behavior - has look-ahead bias)
 * - "next-bar-open": Execute at next bar's open (default, realistic, no look-ahead bias).
 *   Stops and targets with `slTpMode: "intraday"` are orders at a known price
 *   and fill at it on the bar that reaches it instead.
 */
export type FillMode = "same-bar-close" | "next-bar-open";

/**
 * Stop loss / Take profit evaluation mode
 * - "intraday": Check against high/low within the bar. The order of the two is
 *   unknown, so a bar that reaches both a stop and a target fills the stop
 *   (unless the open already reached the target, or `intrabarOrder` says otherwise)
 * - "close-only": Check only against close price (no look-ahead bias, default)
 */
export type SlTpMode = "intraday" | "close-only";

/**
 * Which came first inside an `intraday` bar that reached both a stop and a
 * target, when its open had reached neither. A bar does not record it.
 * - "stop-first": The stop (default). Takes the worse exit every time
 * - "target-first": The target. Takes the better exit every time, to see how much is at stake
 * - "bar-direction": The low on a bar that closed above its open, the high on
 *   one that closed below; the stop when the two are equal. The likelier order,
 *   but it can flatter a result, above all with a very narrow stop
 */
export type IntrabarOrder = "stop-first" | "target-first" | "bar-direction";

/**
 * Context passed to a custom position sizing callback (`sizing.method: "custom"`).
 *
 * Mirrors the conventions of the built-in methods: `equity` is the current
 * cash equity (compounding basis), `proposedShares` is what a full-capital
 * entry would buy, and `closedTrades` enables rolling statistics (win rate,
 * payoff ratio) for Kelly-style sizing from the backtest's own history.
 */
export type BacktestSizingContext = {
  /** Current cash equity before the entry (compounding basis) */
  equity: number;
  /** Slippage-adjusted fill price */
  entryPrice: number;
  /** Shares a full-capital entry would buy after commission (the engine's default policy) */
  proposedShares: number;
  /** Position direction for this backtest */
  direction: PositionDirection;
  /**
   * ATR(14) at the signal bar, or null during warmup. With `next-bar-open`
   * or an order type the fill comes on a later bar, whose range is not
   * known when the order is placed.
   */
  atr: number | null;
  /** Signal bar candle (the bar the entry was decided on) */
  candle: NormalizedCandle;
  /** Signal bar index */
  index: number;
  /**
   * Trades closed so far in this backtest run. A live view of the trade
   * log — read it synchronously inside the callback (it keeps growing as
   * the backtest proceeds).
   */
  closedTrades: readonly Trade[];
};

/**
 * Position sizing configuration for `runBacktest`.
 *
 * Mirrors the streaming `PositionSizingConfig` (createManagedSession) so a
 * strategy sizes identically in backtest and live contexts. All sized
 * methods compute on current cash equity (compounding) and the result is
 * clamped to available buying power; shares stay fractional, matching the
 * engine's share convention. Default (no `sizing`): `full-capital`.
 *
 * - `full-capital`: deploy all available capital per entry (legacy behavior)
 * - `fixed-fractional`: deploy a fixed percentage of current equity
 * - `risk-based`: risk `riskPercent` of equity against the configured stop
 *   (`stopLoss` percent, or `atrRisk.atrStopMultiplier` when set). Falls back
 *   to full-capital when no stop is configured, like the streaming manager.
 *   A long stop at or below zero (`stopLoss >= 100`) is sized as a stop at 0,
 *   i.e. a share can lose its whole price.
 * - `atr-based`: risk `riskPercent` of equity against an ATR-derived stop
 *   distance (`atrValue × atrMultiplier`), with ATR taken at the signal bar.
 *   Entries are skipped while ATR is still warming up.
 * - `kelly`: Kelly criterion with user-supplied statistics. Entries are
 *   skipped when the Kelly fraction is zero or negative (no edge).
 * - `custom`: per-entry callback returning the number of shares; return 0
 *   (or a non-finite value) to skip the entry.
 */
export type BacktestSizingConfig =
  | { method: "full-capital" }
  | { method: "fixed-fractional"; fractionPercent: number }
  | { method: "risk-based"; riskPercent: number }
  | {
      method: "atr-based";
      riskPercent: number;
      /** ATR multiplier for the implied stop distance (default: 2) */
      atrMultiplier?: number;
      /** ATR period used for sizing (default: 14) */
      atrPeriod?: number;
    }
  | {
      method: "kelly";
      /** Historical win rate (0-1) */
      winRate: number;
      /** Average win/loss ratio (avgWin / avgLoss) */
      winLossRatio: number;
      /** Kelly fraction to use (default: 0.5 = half-Kelly) */
      kellyFraction?: number;
      /** Maximum Kelly percentage allowed (default: 25) */
      maxKellyPercent?: number;
    }
  | { method: "custom"; calculate: (ctx: BacktestSizingContext) => number };

/**
 * JSON-serializable subset of {@link BacktestSizingConfig} (excludes the
 * `custom` callback variant). Used by the strategy JSON schema.
 */
export type BacktestSizingConfigJSON = Exclude<BacktestSizingConfig, { method: "custom" }>;

/**
 * Backtest options
 */
export type BacktestOptions = {
  /** Initial capital */
  capital: number;
  /** Position direction: "long" (default) or "short" */
  direction?: PositionDirection;
  /** Commission per trade in currency (default: 0) */
  commission?: number;
  /** Commission rate in percent per trade (default: 0, e.g., 0.1 = 0.1%) */
  commissionRate?: number;
  /** Slippage in percent (default: 0) */
  slippage?: number;
  /** Stop loss in percent (e.g., 5 = exit when -5% loss) */
  stopLoss?: number;
  /** Take profit in percent (e.g., 10 = exit when +10% gain) */
  takeProfit?: number;
  /** Trailing stop in percent (e.g., 5 = exit if price drops 5% from peak) */
  trailingStop?: number;
  /** ATR-based trailing stop (exits when price drops ATR×multiplier from high since entry) */
  atrTrailingStop?: AtrTrailingStopConfig;
  /** Partial take profit config (sell portion of position at threshold) */
  partialTakeProfit?: PartialTakeProfitConfig;
  /**
   * Tax rate in percent on the tax year's net realized gain (default: 0, e.g.,
   * 20.315 for Japan). See {@link TaxOptions} for how it is netted.
   */
  taxRate?: number;
  /** First day of the tax year (default: January 1). See {@link TaxOptions}. */
  taxYearStart?: TaxYearStart;
  /** UTC offset in ms of the clock that decides the tax year (default: 0). See {@link TaxOptions}. */
  taxTimezoneOffsetMs?: number;
  /** Later tax years a net loss can offset (default: Infinity). See {@link TaxOptions}. */
  lossCarryforwardYears?: number;
  /**
   * Order fill timing mode (default: "next-bar-open")
   * - "same-bar-close": Fill at signal bar's close (legacy, has look-ahead bias)
   * - "next-bar-open": Fill at next bar's open (realistic, recommended). Stops
   *   and targets with `slTpMode: "intraday"` fill during the bar that reaches them.
   */
  fillMode?: FillMode;
  /**
   * Stop loss / Take profit evaluation mode (default: "close-only")
   * - "intraday": Check high/low within bar and fill at the stop or target
   *   price on that bar, in either fill mode. A bar that reaches both fills the stop
   *   unless its open already reached the target; `intrabarOrder` can change that
   * - "close-only": Check only close price (conservative, recommended)
   */
  slTpMode?: SlTpMode;
  /**
   * Which of a stop and a target fills on a bar that reached both (default:
   * "stop-first"). Read only with `slTpMode: "intraday"`. Trades it decided
   * carry `intrabarOrderAssumed`.
   */
  intrabarOrder?: IntrabarOrder;
  /** Breakeven stop config (move stop to entry price after reaching profit threshold) */
  breakevenStop?: BreakevenStopConfig;
  /** Scale-out config (staged position reduction at multiple profit levels) */
  scaleOut?: ScaleOutConfig;
  /** Time-based exit config (exit after N days) */
  timeExit?: TimeExitConfig;
  /** Dynamic slippage model (overrides fixed `slippage` when provided) */
  slippageModel?: SlippageModel;
  /** Order type for entry execution (default: market) */
  orderType?: OrderType;
  /** Order TTL in bars — pending orders expire after this many bars (default: Infinity). Used with "gtc" TIF. */
  orderTTL?: number;
  /**
   * Time in Force — controls order duration and fill behavior (default: "gtc")
   * - "day": Valid for 1 bar only
   * - "gtc": Good Till Cancel (uses orderTTL, default Infinity)
   * - "ioc": Immediate or Cancel (1 bar, partial fill OK)
   * - "fok": Fill or Kill (1 bar, all-or-nothing — rejects if volume-constrained)
   * - "opg": At the Open (fills at next bar's open regardless of order type)
   * - "cls": At the Close (fills at next bar's close)
   */
  timeInForce?: TimeInForce;
  /** Volume constraint — limit position size to a fraction of bar volume */
  volumeConstraint?: VolumeConstraint;
  /** Margin/leverage configuration */
  margin?: MarginConfig;
  /** Position sizing per entry (default: full-capital, the legacy behavior) */
  sizing?: BacktestSizingConfig;
  /**
   * Benchmark candles for Relative Strength conditions (e.g. S&P 500, Nikkei 225).
   *
   * Required by RS conditions (`rsAbove`, `rsRising`, `rsRatingAbove`, …) — they
   * compare the traded symbol against this series. Must be time-aligned with
   * `candles`. When omitted, RS conditions evaluate to `false`.
   */
  benchmark?: (Candle | NormalizedCandle)[];
  /**
   * Leading candles that are history only (default: 0).
   *
   * Indicators are computed over every candle, but the first `warmupBars`
   * are never traded: no signal is evaluated, no order fills, and the run
   * starts flat at `candles[warmupBars]`. The result — trades, equity curve,
   * drawdown, span and every derived metric — covers only
   * `candles.slice(warmupBars)`, so it reads like a backtest of that window
   * whose indicators were already warm when it opened. As with bar 0 of a
   * plain run, `candles[warmupBars]` is the opening mark and is never traded.
   *
   * Because `equityCurve` then aligns with `candles.slice(warmupBars)`, pass
   * that slice — not the full array — to anything that reads the curve
   * against candles (`calculateAllMetrics`, `calculateDailyReturns`).
   * `batchBacktest` and `portfolioBacktest` reject this option.
   *
   * Use it to test a window (e.g. a walk-forward fold) without its first
   * `lookback - 1` bars going dark. Must be a non-negative integer.
   */
  warmupBars?: number;
};

/**
 * Volume constraint for position sizing
 * Limits order size to a percentage of the bar's traded volume
 */
export type VolumeConstraint = {
  /** Maximum percentage of bar volume to consume (e.g., 10 = 10%) */
  maxVolumePercent: number;
  /** If true, partially fill when constrained; if false, cancel the order (default: true) */
  partialFill?: boolean;
};

/**
 * Backtest settings snapshot for reproducibility
 */
export type BacktestSettings = {
  /** Order fill timing mode */
  fillMode: FillMode;
  /** Stop loss / Take profit evaluation mode */
  slTpMode: SlTpMode;
  /** Which of a stop and a target filled on a bar that reached both; set in `intraday` mode only */
  intrabarOrder?: IntrabarOrder;
  /** Position direction */
  direction?: PositionDirection;
  /** Stop loss in percent */
  stopLoss?: number;
  /** Take profit in percent */
  takeProfit?: number;
  /** Trailing stop in percent */
  trailingStop?: number;
  /** Slippage in percent */
  slippage: number;
  /** Fixed commission per trade */
  commission: number;
  /** Commission rate in percent */
  commissionRate: number;
  /** Tax rate on the tax year's net realized gain, in percent */
  taxRate: number;
  /** First day of the tax year, when set */
  taxYearStart?: TaxYearStart;
  /** UTC offset of the tax-year clock in ms, when set */
  taxTimezoneOffsetMs?: number;
  /** Loss carryforward in years, when set to a finite value (Infinity, the default, is omitted) */
  lossCarryforwardYears?: number;
  /**
   * Sizing config used, when a `sizing` option was provided. Recorded in
   * full so the run is reproducible from the settings snapshot; the custom
   * callback variant is recorded as `{ method: "custom" }` only, since
   * callbacks are not serializable.
   */
  sizing?: BacktestSizingConfigJSON | { method: "custom" };
};

/**
 * Backtest result
 */
export type BacktestResult = {
  /** Initial capital */
  initialCapital: number;
  /** Final capital */
  finalCapital: number;
  /** Total return amount */
  totalReturn: number;
  /** Total return percentage */
  totalReturnPercent: number;
  /** Number of trades */
  tradeCount: number;
  /** Win rate percentage */
  winRate: number;
  /**
   * Deepest peak-to-trough decline of the mark-to-market {@link
   * BacktestResult.equityCurve}, in percent. Measured on account equity —
   * cash plus the value of anything still open — so a partial exit does not
   * register as a loss and a decline taken while fully invested does.
   * Equal to the largest `maxDepthPercent` in {@link
   * BacktestResult.drawdownPeriods}.
   */
  maxDrawdown: number;
  /**
   * Sharpe ratio, annualized from the equity curve's bar-to-bar returns and
   * the calendar span they cover — so the value depends on the equity path
   * and how long it took, not on how that path was divided into trades.
   * `0` when undefined (fewer than two observations, or a flat curve).
   */
  sharpeRatio: number;
  /**
   * Sortino ratio, annualized on the same basis as {@link BacktestResult.sharpeRatio}.
   * Like Sharpe but divides by *downside* deviation instead of total return
   * std, so upside volatility no longer penalizes the score. `0` when no
   * negative returns exist.
   */
  sortinoRatio: number;
  /**
   * Calmar ratio: annualized return (CAGR) divided by max drawdown.
   * Standard "return per unit of pain" metric. `0` when `maxDrawdown`
   * is zero (no drawdown observed yet).
   */
  calmarRatio: number;
  /**
   * Compound annual growth rate percentage. Computed from the candle
   * span (first to last bar time), so a backtest covering 1.5 years
   * with +50% return reports CAGR ≈ +31%. `0` when fewer than 2
   * candles are passed in.
   */
  cagrPercent: number;
  /**
   * Per-trade expectancy percentage. Equivalent to the average of
   * `trade.returnPercent` across all trades. Positive expectancy = the
   * strategy is profitable per trade on average.
   */
  expectancyPercent: number;
  /**
   * Market exposure percentage: total holding time divided by the
   * candle span. A Sharpe of 2 with 10% exposure is very different
   * from a Sharpe of 2 with 100% exposure; this metric surfaces the
   * difference. `0` when no candle span is available.
   */
  exposurePercent: number;
  /** Average winning trade return percentage (positive value). `0` when no winning trades. */
  avgWinPercent: number;
  /** Average losing trade return percentage (positive value, sign-flipped for display). `0` when no losing trades. */
  avgLossPercent: number;
  /** Largest single-trade winning return percentage. `0` when no winning trades. */
  largestWinPercent: number;
  /** Largest single-trade losing return percentage (positive value, sign-flipped for display). `0` when no losing trades. */
  largestLossPercent: number;
  /**
   * Time of the first candle the backtest ran over (epoch ms). Stored
   * so derived analyses (equity-curve filter, slicing, post-hoc
   * annualization) can recompute time-based metrics like `cagrPercent`
   * and `exposurePercent` without re-supplying the candle window.
   * `0` when no candle span info was provided to `calculateStats`.
   */
  firstBarTime: number;
  /** Time of the last candle the backtest ran over (epoch ms). See `firstBarTime`. */
  lastBarTime: number;
  /**
   * Profit factor — gross profit / gross loss, rounded to 2 decimals.
   * `Infinity` when there is profit but no losing trade (a trade with
   * `return < 0`; a breakeven trade is not one), 0 when there is neither.
   *
   * `JSON.stringify` writes `Infinity` as `null`; code that serializes a
   * result should read `null` back as "no losing trade".
   */
  profitFactor: number;
  /** Average holding days */
  avgHoldingDays: number;
  /** Individual trade records */
  trades: Trade[];
  /**
   * What the run paid to trade, by cause: the sum over `trades`, each part
   * rounded to 2 decimals. Already included in `totalReturn`, so
   * `totalReturn + costs.total` is the P&L before costs. Absent when a trade
   * carries no `costs`, as in a hand-built result.
   */
  costs?: CostBreakdown;
  /** Settings used for this backtest (for reproducibility) */
  settings: BacktestSettings;
  /**
   * Individual drawdown periods with peak-trough-recovery tracking, measured
   * bar by bar on the same equity path as {@link BacktestResult.maxDrawdown}.
   */
  drawdownPeriods: DrawdownPeriod[];
  /**
   * Mark-to-market account equity at each candle's close, aligned
   * index-for-index with the candles the backtest was evaluated on (so
   * `equityCurve[0]` is the starting capital and `equityCurve.length ===
   * candles.length`; with `warmupBars`, the candles after the warm-up). Equity is `cash + position claim − loan`, signed by
   * direction, so it tracks unrealized P&L of an open position and realizes
   * each partial exit faithfully — unlike a from-trades reconstruction, which
   * cannot recover the open fraction after a partial exit. Under
   * `runBacktestScaled` the capital a position still holds back for tranches
   * it has not entered counts as equity too. Emitted by `runBacktest` and
   * `runBacktestScaled`; optional because hand-built results may omit it.
   * Core's return-based consumers then fall back to reconstructing returns
   * from trades; `@trendcraft/chart` draws no equity curve without it.
   */
  equityCurve?: number[];
};

// ============================================
// Drawdown Period Types
// ============================================

/**
 * A single drawdown period tracking peak-to-trough-to-recovery
 */
export type DrawdownPeriod = {
  /** Timestamp when drawdown started (peak equity) */
  startTime: number;
  /** Peak equity value at start of drawdown */
  peakEquity: number;
  /** Timestamp of maximum drawdown depth */
  troughTime: number;
  /** Equity at maximum drawdown depth */
  troughEquity: number;
  /** Timestamp when equity recovered to peak (undefined if not recovered) */
  recoveryTime?: number;
  /** Maximum drawdown depth in percent */
  maxDepthPercent: number;
  /** Duration of drawdown in bars (from start to recovery or end) */
  durationBars: number;
  /** Bars from trough to recovery (undefined if not recovered) */
  recoveryBars?: number;
};

// ============================================
// Multi-Timeframe (MTF) Types
// ============================================

/**
 * Dataset for a single timeframe
 */
export type MtfDataset = {
  /** Timeframe identifier */
  timeframe: TimeframeShorthand;
  /** Candle data for this timeframe */
  candles: NormalizedCandle[];
  /** Cached indicators for this timeframe */
  indicators: Record<string, unknown>;
};

/**
 * MTF context for condition evaluation
 * Provides access to multiple timeframe data during backtest
 */
export type MtfContext = {
  /** Available timeframe datasets */
  datasets: Map<TimeframeShorthand, MtfDataset>;
  /** Current index for each timeframe (maps base timeframe index to higher TF index) */
  indices: Map<TimeframeShorthand, number>;
  /** Current timestamp (from base timeframe) */
  currentTime: number;
};

/**
 * MTF condition function signature
 */
export type MtfConditionFn = (
  mtf: MtfContext,
  indicators: Record<string, unknown>,
  candle: NormalizedCandle,
  index: number,
  candles: NormalizedCandle[],
) => boolean;

/**
 * MTF preset condition type
 */
export type MtfPresetCondition = {
  type: "mtf-preset";
  name: string;
  /** Required timeframes for this condition */
  requiredTimeframes: TimeframeShorthand[];
  evaluate: MtfConditionFn;
};
