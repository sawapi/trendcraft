/**
 * Cost breakdown of trades and results. Not part of the public API; see
 * {@link CostBreakdown} for what each part means.
 */

import type { CostBreakdown, Trade } from "../types";

/** Currency lost to slippage when `shares` quoted at `quotedPrice` fill at `fillPrice`. */
export function slippageCost(
  quotedPrice: number,
  fillPrice: number,
  shares: number,
  side: "buy" | "sell",
): number {
  return (side === "buy" ? fillPrice - quotedPrice : quotedPrice - fillPrice) * shares;
}

/** Add the total to the parts of a breakdown. */
export function costBreakdown(parts: Omit<CostBreakdown, "total">): CostBreakdown {
  const { commission, slippage, marginInterest, tax } = parts;
  return {
    commission,
    slippage,
    marginInterest,
    tax,
    total: commission + slippage + marginInterest + tax,
  };
}

/** The breakdown of a trade scaled to `factor` of its size. */
export function scaleCosts(costs: CostBreakdown, factor: number): CostBreakdown {
  return {
    commission: costs.commission * factor,
    slippage: costs.slippage * factor,
    marginInterest: costs.marginInterest * factor,
    tax: costs.tax * factor,
    total: costs.total * factor,
  };
}

/** Round to 2 decimals like the other currency totals of a result; never `-0`. */
function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100 + 0;
}

/**
 * Sum the costs of `trades`, rounded to 2 decimals. Returns `undefined` when a
 * trade carries no breakdown (hand-built, or saved by an earlier version): a
 * sum over the rest would pass for the whole.
 */
export function sumCosts(trades: readonly Trade[]): CostBreakdown | undefined {
  const sum = { commission: 0, slippage: 0, marginInterest: 0, tax: 0, total: 0 };
  for (const { costs } of trades) {
    if (!costs) return undefined;
    sum.commission += costs.commission;
    sum.slippage += costs.slippage;
    sum.marginInterest += costs.marginInterest;
    sum.tax += costs.tax;
    sum.total += costs.total;
  }
  return {
    commission: roundCurrency(sum.commission),
    slippage: roundCurrency(sum.slippage),
    marginInterest: roundCurrency(sum.marginInterest),
    tax: roundCurrency(sum.tax),
    total: roundCurrency(sum.total),
  };
}
