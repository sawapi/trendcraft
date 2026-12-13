import type { Trade } from "../types";

/** A trade as its dollar P&L and its return on account equity. */
export type AccountTrade = {
  pnl: number;
  accountReturn: number;
};

/**
 * Express each trade as a return on account equity rather than on its own
 * notional.
 *
 * `Trade.returnPercent` is P&L over the position's cost basis, so it only
 * equals the account's return when the whole account is in the trade
 * (`full-capital` sizing, no scale-outs). Compounding it against full equity
 * levers every other sizing up to 100% — a 20%-of-equity position that lost
 * 6.87% on its notional moved the account by -1.37%, not -6.87%. Dividing
 * the dollar P&L by the realised equity before the trade gives the account
 * return for any sizing, and treats each scale-out slice as the account
 * move it actually was instead of re-applying the per-share return per slice.
 *
 * Equity is reconstructed as `initialCapital` plus the realised P&L of the
 * preceding trades, in the order the backtest closed them. `Trade.return`
 * carries every cost of the round trip (both commissions, tax and margin
 * interest), so the unshuffled path ends at the engine's own final capital.
 */
export function toAccountReturns(trades: Trade[], initialCapital: number): AccountTrade[] {
  let equity = initialCapital;
  return trades.map((trade) => {
    // An account at or below zero has nothing left to return on; any further
    // trade is recorded as a total loss rather than a division by <= 0.
    const accountReturn = equity > 0 ? Math.max(-1, trade.return / equity) : -1;
    equity += trade.return;
    return { pnl: trade.return, accountReturn };
  });
}
