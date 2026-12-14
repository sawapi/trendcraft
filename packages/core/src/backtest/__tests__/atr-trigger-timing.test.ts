import { describe, expect, it } from "vitest";
import { atr } from "../../indicators/volatility/atr";
import type { BacktestOptions } from "../../types";
import { runBacktest } from "../engine";
import { runBacktestScaled } from "../scaled-entry";
import { at, makeCandles, never } from "./step-candles";

// Five quiet bars (true range 2, so a 2-bar ATR of 2), the entry at bar 4's
// close (100), then a wide bar 5 whose low of 90 lifts its own ATR to 6.5.
//   ATR known before bar 5: 2   → 2 × ATR stop at 100 − 4  = 96 (low 90 hits it)
//   bar 5's own ATR:        6.5 → 2 × ATR stop at 100 − 13 = 87 (low 90 misses it)
const QUIET = { o: 100, h: 101, l: 99, c: 100 };
const candles = makeCandles([QUIET, QUIET, QUIET, QUIET, QUIET, { o: 100, h: 101, l: 90, c: 95 }]);
const WIDE_BAR = 5;

const INTRADAY: BacktestOptions = {
  capital: 100_000,
  fillMode: "same-bar-close",
  slTpMode: "intraday",
};

describe("ATR levels tested within a bar use the ATR known before it", () => {
  it("the fixture's ATRs are what the cases below assume", () => {
    const series = atr(candles, { period: 2 });
    expect(series[WIDE_BAR - 1].value).toBe(2);
    expect(series[WIDE_BAR].value).toBe(6.5);
  });

  it("atrRisk stop: intraday uses the previous bar's ATR", () => {
    const result = runBacktest(candles, at(4), never, {
      ...INTRADAY,
      atrRisk: { atrPeriod: 2, atrStopMultiplier: 2 },
    });
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0].exitReason).toBe("stopLoss");
    expect(result.trades[0].exitTime).toBe(candles[WIDE_BAR].time);
    expect(result.trades[0].exitPrice).toBe(96);
  });

  it("atrRisk trailing stop: intraday uses the previous bar's ATR", () => {
    const result = runBacktest(candles, at(4), never, {
      ...INTRADAY,
      atrRisk: { atrPeriod: 2, atrTrailingMultiplier: 2 },
    });
    expect(result.trades[0].exitReason).toBe("trailing");
    expect(result.trades[0].exitTime).toBe(candles[WIDE_BAR].time);
    expect(result.trades[0].exitPrice).toBe(96);
  });

  it("atrTrailingStop: intraday uses the previous bar's ATR", () => {
    const result = runBacktest(candles, at(4), never, {
      ...INTRADAY,
      atrTrailingStop: { period: 2, multiplier: 2 },
    });
    expect(result.trades[0].exitReason).toBe("trailing");
    expect(result.trades[0].exitTime).toBe(candles[WIDE_BAR].time);
    expect(result.trades[0].exitPrice).toBe(96);
  });

  it("atrRisk take profit: intraday uses the previous bar's ATR", () => {
    // Mirror image: bar 5 reaches 110. Target 100 + 2 × 2 = 104 is hit;
    // with bar 5's own ATR (6.5) it would be 113 and missed.
    const up = makeCandles([QUIET, QUIET, QUIET, QUIET, QUIET, { o: 100, h: 110, l: 99, c: 105 }]);
    const result = runBacktest(up, at(4), never, {
      ...INTRADAY,
      atrRisk: { atrPeriod: 2, atrTakeProfitMultiplier: 2 },
    });
    expect(result.trades[0].exitReason).toBe("takeProfit");
    expect(result.trades[0].exitTime).toBe(up[WIDE_BAR].time);
    expect(result.trades[0].exitPrice).toBe(104);
  });

  it("runBacktestScaled: intraday uses the previous bar's ATR", () => {
    const result = runBacktestScaled(candles, at(4), never, {
      ...INTRADAY,
      atrRisk: { atrPeriod: 2, atrStopMultiplier: 2 },
      scaledEntry: { tranches: 2, strategy: "equal", intervalType: "price", priceInterval: -50 },
    });
    expect(result.trades[0].exitReason).toBe("stopLoss");
    expect(result.trades[0].exitTime).toBe(candles[WIDE_BAR].time);
    expect(result.trades[0].exitPrice).toBe(96);
  });

  it("skips the ATR levels on a bar with no earlier ATR, as for any missing ATR", () => {
    // A 3-bar ATR first exists at bar 3. The entry fills at bar 2's close, so
    // bar 3 has no ATR before it and its low of 50 must not hit an ATR stop
    // (bar 3's own ATR of 18.3 would put one at 81.7).
    const early = makeCandles([QUIET, QUIET, QUIET, { o: 100, h: 101, l: 50, c: 100 }]);
    const series = atr(early, { period: 3 });
    expect(series[2].value).toBeNull();
    expect(series[3].value).not.toBeNull();
    const result = runBacktest(early, at(2), never, {
      ...INTRADAY,
      atrRisk: { atrPeriod: 3, atrStopMultiplier: 1 },
    });
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0].exitReason).toBe("endOfData");
  });

  it("close-only keeps the bar's own ATR, known once the bar has closed", () => {
    // Close 95 is above the 87 stop from bar 5's ATR (below the 96 one).
    const result = runBacktest(candles, at(4), never, {
      ...INTRADAY,
      slTpMode: "close-only",
      atrRisk: { atrPeriod: 2, atrStopMultiplier: 2 },
    });
    expect(result.trades[0].exitReason).toBe("endOfData");
  });
});
