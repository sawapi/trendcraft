/**
 * The volatility part of a fill's slippage comes from the bar before the fill:
 * the fill bar's own range and close are not known when the order trades.
 */
import { describe, expect, it } from "vitest";
import { atr } from "../../indicators/volatility/atr";
import type { BacktestOptions, NormalizedCandle } from "../../types";
import { runBacktest } from "../engine";

const DAY = 86_400_000;
const day = (i: number) => Date.UTC(2024, 0, 1) + i * DAY;
type Bar = [open: number, high: number, low: number, close: number, volume?: number];
const FLAT: Bar = [100, 101, 99, 100];

const candlesOf = (bars: Bar[]): NormalizedCandle[] =>
  bars.map(([open, high, low, close, volume = 10_000], i) => ({
    time: day(i),
    open,
    high,
    low,
    close,
    volume,
  }));

/** 20 flat bars (ATR 2 at 100), then `bars`; the entry signal is on bar 19. */
const setup = (...bars: Bar[]) => candlesOf([...Array<Bar>(20).fill(FLAT), ...bars]);

/** The trades of an entry signal on bar 19 and an exit signal on bar `exitBar`. */
function trades(candles: NormalizedCandle[], options: Partial<BacktestOptions>, exitBar = 22) {
  return runBacktest(
    candles,
    (_i, c) => c.time === day(19),
    (_i, c) => c.time === day(exitBar),
    { capital: 100_000, slippageModel: { type: "volatility", atrMultiplier: 0.1 }, ...options },
  ).trades;
}

describe("volatility slippage", () => {
  const WIDE: Bar = [100, 130, 70, 120];

  it("does not depend on the range or close of the bar an entry fills on", () => {
    const flat = trades(setup(FLAT, FLAT, FLAT, FLAT), {});
    const wide = trades(setup(WIDE, FLAT, FLAT, FLAT), {});
    // ATR 2 at a close of 100, times 0.1: 0.2%
    expect(flat[0].entryPrice).toBeCloseTo(100.2, 10);
    expect(wide[0].entryPrice).toBeCloseTo(100.2, 10);
  });

  it("does not depend on the range or close of the bar a signal exit fills on", () => {
    const [trade] = trades(setup(FLAT, FLAT, FLAT, WIDE), {});
    expect(trade.exitTime).toBe(day(23));
    expect(trade.exitPrice).toBeCloseTo(99.8, 10);
  });

  it("does not depend on the range of the bar a stop or a partial target fills on", () => {
    const stop = trades(setup(FLAT, [100, 101, 60, 70], FLAT), {
      slTpMode: "intraday",
      stopLoss: 5,
    });
    const level = stop[0].entryPrice * 0.95;
    expect(stop[0].exitReason).toBe("stopLoss");
    expect(stop[0].exitPrice).toBeCloseTo(level * 0.998, 8);

    const partial = trades(setup(FLAT, [100, 140, 99, 120], FLAT, FLAT), {
      slTpMode: "intraday",
      partialTakeProfit: { threshold: 5, sellPercent: 50 },
    });
    expect(partial[0].exitReason).toBe("partialTakeProfit");
    expect(partial[0].exitPrice).toBeCloseTo(partial[0].entryPrice * 1.05 * 0.998, 8);
  });

  it("does not depend on the range or close of the bar a limit order fills on", () => {
    const [trade] = trades(setup([100, 130, 70, 120], FLAT, FLAT, FLAT), {
      orderType: { type: "limit", price: 99 },
    });
    expect(trade.entryTime).toBe(day(20));
    expect(trade.entryPrice).toBeCloseTo(99 * 1.002, 10);
  });

  it("does not depend on the range of the bar a partial margin call fills on", () => {
    const [call] = trades(setup(FLAT, [100, 101, 60, 70], FLAT, FLAT), {
      margin: { leverage: 2, maintenanceMargin: 0.4, marginCallAction: "reduceToMaintenance" },
    });
    expect(call.exitReason).toBe("marginCall");
    expect(call.isPartial).toBe(true);
    expect(call.exitPrice).toBeCloseTo(70 * 0.998, 10);
  });

  it("uses the ATR and the close of the bar before the fill", () => {
    // Bar 19, the signal bar, is itself wide and closes away from 100
    const bars = setup(FLAT, FLAT, FLAT, FLAT);
    bars[19] = { ...bars[19], high: 125, low: 95, close: 120 };
    bars[20] = { ...bars[20], open: 120, high: 121, low: 119, close: 120 };
    const known = atr(bars, { period: 14 })[19].value as number;
    expect(known).toBeGreaterThan(3);
    const entry = 120 * (1 + ((known / 120) * 100 * 0.1) / 100);
    expect(trades(bars, {})[0].entryPrice).toBeCloseTo(entry, 8);
  });

  it("follows the same rule for a fill at the close", () => {
    const bars = setup(FLAT, FLAT, FLAT);
    bars[19] = { ...bars[19], high: 130, low: 70 };
    const [trade] = trades(bars, { fillMode: "same-bar-close" });
    expect(trade.entryTime).toBe(day(19));
    expect(trade.entryPrice).toBeCloseTo(100.2, 10);
  });

  it("is 0 on the first bar with an ATR, which has none before it", () => {
    const bars = setup(FLAT, FLAT, FLAT);
    const first = atr(bars, { period: 14 }).findIndex((a) => a.value !== null);
    const entryOn = (fill: number) =>
      runBacktest(
        bars,
        (_i, c) => c.time === day(fill - 1),
        () => false,
        { capital: 100_000, slippageModel: { type: "volatility", atrMultiplier: 0.1 } },
      ).trades[0].entryPrice;
    expect(entryOn(first)).toBe(100);
    expect(entryOn(first + 1)).toBeCloseTo(100.2, 10);
  });
});

describe("composite slippage", () => {
  it("takes the volatility from the bar before the fill and the volume from the fill bar", () => {
    const [trade] = trades(setup([100, 130, 70, 120, 2_500], FLAT, FLAT, FLAT), {
      slippageModel: { type: "composite", atrMultiplier: 0.1, impactCoeff: 0.1 },
    });
    // Half of 0.2% and half of 0.1 / sqrt(2500) = 0.2%
    expect(trade.entryPrice).toBeCloseTo(100.2, 10);
    const [thin] = trades(setup([100, 130, 70, 120, 100], FLAT, FLAT, FLAT), {
      slippageModel: { type: "composite", atrMultiplier: 0.1, impactCoeff: 0.1 },
    });
    // Half of 0.2% and half of 1%
    expect(thin.entryPrice).toBeCloseTo(100.6, 10);
  });
});
