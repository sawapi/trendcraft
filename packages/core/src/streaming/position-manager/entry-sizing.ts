/**
 * Entry sizing of a ManagedSession: how many shares an entry signal buys
 */

import { applySlippage } from "../../backtest/engine-utils";
import { atrBasedSize } from "../../position-sizing/atr-based";
import { fixedFractionalSize } from "../../position-sizing/fixed-fractional";
import { riskBasedSize } from "../../position-sizing/risk-based";
import { keywords } from "../../utils/validate-keyword";
import type { IndicatorSnapshot } from "../types";
import type { PositionSizingConfig } from "./types";

/** Every sizing method a managed session accepts. */
export const SIZING_METHODS = keywords<PositionSizingConfig["method"]>()([
  "fixed-fractional",
  "risk-based",
  "atr-based",
  "full-capital",
]);

/**
 * Calculate number of shares based on sizing config
 */
export function calculateShares(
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
