import { describe, expect, it } from "vitest";
import { runBacktest } from "../../../backtest";
import type { NormalizedCandle, PositionDirection } from "../../../types";
import { createManagedSession } from "../managed-session";
import { createPositionTracker } from "../position-tracker";
import type { PositionTrackerOptions } from "../types";

type Bar = readonly [open: number, high: number, low: number, close: number];

const DAY = 86_400_000;

function toCandle([open, high, low, close]: Bar, i: number): NormalizedCandle {
  return { time: (i + 1) * DAY, open, high, low, close, volume: 1000 };
}

/** Prices mirrored around 100, so a long's bar becomes the same bar for a short. */
function mirror([open, high, low, close]: Bar): Bar {
  return [200 - open, 200 - low, 200 - high, 200 - close];
}

/** Open 100 shares at 100, feed the bars, and list the exits as [reason, price, shares]. */
function exits(options: Partial<PositionTrackerOptions>, bars: Bar[]) {
  const tracker = createPositionTracker({ capital: 100_000, ...options });
  tracker.openPosition(100, 100, 0);
  const fills: [string, number, number][] = [];
  bars.forEach((bar, i) => {
    const { triggered, partialFills } = tracker.updatePrice(toCandle(bar, i));
    for (const fill of [...partialFills.map((p) => p.fill), ...(triggered ? [triggered] : [])]) {
      fills.push([fill.reason, Number(fill.price.toFixed(6)), fill.shares]);
    }
  });
  return { fills, tracker };
}

describe.each(["long", "short"] as const)("updatePrice fill rules (%s)", (direction) => {
  const run = (options: Partial<PositionTrackerOptions>, bars: Bar[]) =>
    exits({ direction, ...options }, direction === "short" ? bars.map(mirror) : bars);
  const at = (price: number) => (direction === "short" ? 200 - price : price);

  it("fills a stop the bar gapped through at the open", () => {
    const { fills, tracker } = run({ stopLoss: 5 }, [[80, 82, 79, 81]]);
    expect(fills).toEqual([["stop-loss", at(80), 100]]);
    // Held from the open to the exit, not down to the bar's extreme.
    expect(tracker.getTrades()[0].mae).toBe(20);
  });

  it("fills a stop reached during the bar at its price", () => {
    expect(run({ stopLoss: 5 }, [[99, 100, 90, 91]]).fills).toEqual([["stop-loss", at(95), 100]]);
  });

  it("fills a partial take profit on the way to the full target", () => {
    const { fills } = run(
      { takeProfit: 10, partialTakeProfit: { threshold: 5, sellPercent: 50 } },
      [[100, 111, 100, 109]],
    );
    expect(fills).toEqual([
      ["partial-take-profit", at(105), 50],
      ["take-profit", at(110), 50],
    ]);
  });

  it("does not test a trailing stop raised by a bar against the same bar", () => {
    const bars: Bar[] = [
      [100, 115, 100, 115],
      [114, 119, 107, 107],
    ];
    // For the long, 115 puts the stop at 103.5; this bar's own 119 would put it
    // at 107.1, above the low.
    expect(run({ trailingStop: 10 }, bars).fills).toEqual([]);
  });

  it("does not test a breakeven stop armed by a bar against the same bar", () => {
    const bars: Bar[] = [
      [100, 106, 99, 105],
      [104, 105, 99, 101],
    ];
    const breakevenStop = { threshold: 5 };
    expect(run({ breakevenStop }, bars.slice(0, 1)).fills).toEqual([]);
    expect(run({ breakevenStop }, bars).fills).toEqual([["breakeven", 100, 100]]);
  });

  it("fills a target the open reaches ahead of a stop reached later", () => {
    const options = { stopLoss: 5, takeProfit: 10 };
    expect(run(options, [[112, 113, 94, 95]]).fills).toEqual([["take-profit", at(110), 100]]);
    expect(run(options, [[100, 113, 94, 95]]).fills).toEqual([["stop-loss", at(95), 100]]);
  });

  it("fills the nearest of several stops", () => {
    const bars: Bar[] = [
      [101, 104, 101, 104],
      [103, 103, 90, 90],
    ];
    const { fills } = run({ stopLoss: 5, breakevenStop: { threshold: 3 } }, bars);
    expect(fills).toEqual([["breakeven", 100, 100]]);
  });

  it("leaves a partial take profit unfilled when the stop comes first", () => {
    const { fills } = run({ stopLoss: 5, partialTakeProfit: { threshold: 5, sellPercent: 50 } }, [
      [100, 106, 94, 95],
    ]);
    expect(fills).toEqual([["stop-loss", at(95), 100]]);
  });
});

describe("updatePrice results", () => {
  const bar = toCandle([100, 112, 100, 109], 0);

  it("uses a target price given to openPosition", () => {
    const tracker = createPositionTracker({ capital: 100_000, takeProfit: 10 });
    tracker.openPosition(100, 100, 0, { takeProfitPrice: 108 });
    expect(tracker.updatePrice(bar).triggered).toMatchObject({ reason: "take-profit", price: 108 });
  });

  it("returns the remaining position as it was after the partial fill", () => {
    const tracker = createPositionTracker({
      capital: 100_000,
      partialTakeProfit: { threshold: 5, sellPercent: 50 },
    });
    tracker.openPosition(100, 100, 0);
    const { partialFills } = tracker.updatePrice(bar);
    tracker.updateStopLoss(90);
    expect(partialFills[0].remainingPosition).toMatchObject({
      shares: 50,
      maxProfitPercent: 5,
      stopLossPrice: null,
    });
  });
});

describe("updatePrice against the backtest", () => {
  /** Deterministic generator, so a failure names a reproducible seed. */
  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
      return state / 4_294_967_296;
    };
  }

  /** Bars on whole prices with gaps, so opens and extremes often land on a level. */
  function randomBars(next: () => number): Bar[] {
    // Two flat bars: the backtest takes its first entry on the second.
    const bars: Bar[] = [
      [100, 100, 100, 100],
      [100, 100, 100, 100],
    ];
    let last = 100;
    for (let i = 0; i < 25; i++) {
      const move = (size: number) => Math.round((next() - 0.5) * size);
      const open = last + move(12);
      const close = open + move(10);
      const high = Math.max(open, close) + Math.round(next() * 6);
      const low = Math.min(open, close) - Math.round(next() * 6);
      bars.push([open, high, low, close]);
      last = Math.min(130, Math.max(70, close));
    }
    return bars;
  }

  it("gives the same exits as slTpMode intraday on random bars", () => {
    let compared = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const next = random(seed);
      const pick = <T>(...values: T[]): T => values[Math.floor(next() * values.length)];
      const direction = pick<PositionDirection>("long", "short");
      const options = {
        direction,
        stopLoss: pick(undefined, 5, 8),
        takeProfit: pick(undefined, 6, 10),
        trailingStop: pick(undefined, 4, 10),
        partialTakeProfit: pick(undefined, { threshold: 5, sellPercent: pick(50, 100) }),
        breakevenStop: pick(undefined, { threshold: 3 }, { threshold: 5, buffer: 1 }),
      };
      const candles = randomBars(next).map(toCandle);

      const backtest = runBacktest(
        candles,
        (_indicators, candle) => candle.time === candles[1].time,
        () => false,
        {
          capital: 100_000,
          fillMode: "same-bar-close",
          slTpMode: "intraday",
          ...options,
        },
      );
      const tracker = createPositionTracker({ capital: 100_000, ...options });
      tracker.openPosition(candles[1].close, 1000, candles[1].time);
      for (const candle of candles.slice(2)) tracker.updatePrice(candle);

      const summary = (trades: typeof backtest.trades) =>
        trades
          .filter((trade) => trade.exitReason !== "endOfData")
          .map((t) => [
            t.exitTime,
            t.exitReason,
            t.exitPrice.toFixed(6),
            t.return.toFixed(4),
            t.isPartial,
            t.mfe,
            t.mae,
          ]);
      const expected = summary(backtest.trades);
      expect(summary(tracker.getTrades()), `seed ${seed}`).toEqual(expected);
      // The backtest closes what is left at the last close, where the tracker
      // marks it, so the two agree with or without an open position.
      expect(tracker.getAccount().equity, `seed ${seed}`).toBeCloseTo(backtest.finalCapital, 4);
      compared += expected.length;
    }
    expect(compared).toBeGreaterThan(500);
  });
});

describe("managed session events for a bar with a partial and a full exit", () => {
  const always = { type: "preset" as const, name: "always", evaluate: () => true };
  const never = { type: "preset" as const, name: "never", evaluate: () => false };

  function run(sellPercent: number, high: number) {
    const session = createManagedSession(
      { intervalMs: 1000, pipeline: { indicators: [], entry: always, exit: never } },
      { riskGuard: { maxDailyTrades: 100 } },
      { capital: 100_000, takeProfit: 10, partialTakeProfit: { threshold: 5, sellPercent } },
    );
    // The first bar opens the position at 100; the second runs from 100 to `high`.
    const ticks = [
      [0, 100],
      [1000, 100],
      [1500, high],
      [2000, high],
    ];
    const events = ticks.flatMap(([time, price]) => session.onTrade({ time, price, volume: 1 }));
    return { events, session };
  }

  it("reports the partial close, then the full close", () => {
    const { events, session } = run(50, 111);
    const closes = events.filter(
      (e) => e.type === "position-partial-close" || e.type === "position-closed",
    );
    expect(closes.map((e) => [e.type, e.fill.price, e.fill.shares])).toEqual([
      ["position-partial-close", 105, 500],
      ["position-closed", expect.closeTo(110, 6), 500],
    ]);
    expect(closes[0]).toMatchObject({ remainingPosition: { shares: 500, partialTaken: true } });
    expect(session.riskGuard?.getState().dailyTradeCount).toBe(2);
  });

  it("reports a partial take profit of the whole position to the risk guard once", () => {
    const { events, session } = run(100, 107);
    expect(events.filter((e) => e.type === "position-closed")).toHaveLength(1);
    expect(events.filter((e) => e.type === "position-partial-close")).toHaveLength(0);
    expect(session.riskGuard?.getState().dailyTradeCount).toBe(1);
  });
});
