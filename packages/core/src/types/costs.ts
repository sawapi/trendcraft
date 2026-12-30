/**
 * What trading cost, in currency, split by cause. On a `Trade` it covers the
 * shares that trade closed, from entry to exit; on a result it is the sum over
 * its trades.
 *
 * Every part is already included in the P&L, so `trade.return +
 * trade.costs.total` is what the trade made before costs.
 *
 * These are the costs the run paid, not what it would have gained without
 * them: a run without costs can size its trades differently.
 */
export type CostBreakdown = {
  /** Commission of the exit, plus the share of the entry commission */
  commission: number;
  /**
   * Loss to slippage on both fills: the distance between the price before
   * slippage and the fill price, times the shares.
   */
  slippage: number;
  /** Interest on the margin loan */
  marginInterest: number;
  /** Tax settled, equal to `Trade.tax`; negative when it is a refund */
  tax: number;
  /** Sum of the parts above. On a result it is rounded on its own, so it can differ by a cent. */
  total: number;
};
