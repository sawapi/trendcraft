import { describe, expect, it } from "vitest";
import { createManagedSession } from "../managed-session";
import type { ManagedEvent, ManagedSession, PositionManagerOptions } from "../types";

const never = { type: "preset" as const, name: "never", evaluate: () => false };
const sessionOptions = {
  intervalMs: 1000,
  pipeline: {
    indicators: [],
    entry: { type: "preset" as const, name: "always", evaluate: () => true },
    exit: never,
  },
};

/** A session that opened at 100 on the bar at 0, with the bar at 1000 forming. */
function start(position: Partial<PositionManagerOptions>, prices: number[]) {
  const session = createManagedSession(sessionOptions, {}, { capital: 100_000, ...position });
  session.onTrade({ time: 0, price: 100, volume: 1 });
  trade(session, prices);
  return session;
}

function trade(session: ManagedSession, prices: number[], from = 1000) {
  return prices.flatMap((price, i) => session.onTrade({ time: from + i, price, volume: 1 }));
}

function exits(events: ManagedEvent[]) {
  return events.flatMap((e) =>
    e.type === "position-closed" || e.type === "position-partial-close"
      ? [[e.fill.reason, Number(e.fill.price.toFixed(6))]]
      : [],
  );
}

const complete = (session: ManagedSession, price = 101) => exits(trade(session, [price], 2000));

describe("a level changed while a bar is forming", () => {
  it.each([
    ["long", 98, 101, 99],
    ["short", 102, 99, 101],
  ] as const)(
    "does not fill a %s at a price from before the change",
    (direction, dip, now, stop) => {
      const session = start({ direction, stopLoss: 5 }, [100, dip, now]);
      expect(session.updateStopLoss(stop)).toEqual([]);
      expect(complete(session, now)).toEqual([]);
      expect(session.getPosition()?.stopLossPrice).toBe(stop);
    },
  );

  it("does not take a profit reached before the target was lowered to it", () => {
    const session = start({ takeProfit: 10 }, [100, 108, 103]);
    session.updateTakeProfit(105);
    expect(complete(session)).toEqual([]);
  });

  it("fills a stop reached after the change, and one already passed at the price then", () => {
    const reached = start({ stopLoss: 5 }, [100, 101]);
    reached.updateStopLoss(99);
    trade(reached, [98, 101], 1500);
    expect(complete(reached)).toEqual([["stop-loss", 99]]);

    const passed = start({ stopLoss: 5 }, [104, 101]);
    passed.updateStopLoss(103);
    expect(complete(passed)).toEqual([["stop-loss", 101]]);
  });

  it("fills a short's stop and a long's target reached after the change", () => {
    const short = start({ direction: "short", stopLoss: 5 }, [100, 99]);
    short.updateStopLoss(101);
    trade(short, [102, 99], 1500);
    expect(complete(short, 99)).toEqual([["stop-loss", 101]]);

    const long = start({ takeProfit: 10 }, [100, 101]);
    long.updateTakeProfit(105);
    trade(long, [106, 101], 1500);
    expect(complete(long)).toEqual([["take-profit", 105]]);
  });

  it("splits a later bar as well", () => {
    const session = start({ stopLoss: 5 }, [100, 101]);
    session.updateStopLoss(96);
    expect(complete(session)).toEqual([]);
    session.updateStopLoss(99);
    trade(session, [98, 101], 2500);
    expect(exits(trade(session, [101], 3000))).toEqual([["stop-loss", 99]]);
  });

  it("leaves the first trade of the next bar out of the split one", () => {
    const session = start({ stopLoss: 5 }, [100, 101]);
    session.updateStopLoss(99);
    expect(complete(session, 90)).toEqual([]);
    expect(session.getState().levelBar).toBeUndefined();
    expect(exits(trade(session, [101], 3000))).toEqual([["stop-loss", 90]]);
  });

  it("ends a bar cut short at UTC midnight there", () => {
    const HOUR = 3_600_000;
    // 5-hour bars start again at each midnight: the one at 20:00 lasts 4 hours.
    const session = createManagedSession(
      { ...sessionOptions, intervalMs: 5 * HOUR },
      {},
      { capital: 100_000, stopLoss: 5 },
    );
    const at = (hour: number, price: number) =>
      exits(session.onTrade({ time: hour * HOUR, price, volume: 1 }));
    at(15, 100);
    at(20, 100);
    session.updateStopLoss(98.5);
    expect(at(23, 102)).toEqual([]);
    expect(at(24, 90)).toEqual([]);
    expect(at(29, 91)).toEqual([["stop-loss", 90]]);
  });

  it.each([
    { price: Number.NaN, volume: 1 },
    { price: 50, volume: Number.NaN },
  ])("is not disturbed by a rejected trade ($price, $volume)", (bad) => {
    const kept = start({ stopLoss: 5 }, [100, 101]);
    kept.updateStopLoss(99);
    expect(() => kept.onTrade({ time: 1500, ...bad })).toThrow("non-finite");
    expect(complete(kept)).toEqual([]);

    const fell = start({ stopLoss: 5 }, [100, 101]);
    fell.updateStopLoss(99);
    expect(() => fell.onTrade({ time: 1500, ...bad })).toThrow("non-finite");
    trade(fell, [97, 101], 1600);
    expect(complete(fell)).toEqual([["stop-loss", 99]]);
  });

  it("returns the exit the old stop had reached, and drops the change", () => {
    const session = start({ stopLoss: 5 }, [100, 94]);
    const events = session.updateStopLoss(90);
    expect(exits(events)).toEqual([["stop-loss", 95]]);
    expect(events[0]).toMatchObject({ candle: { time: 1000, open: 100, high: 100, low: 94 } });
    expect(session.getPosition()).toBeNull();
    // The bar opens a new position at its close, 94, with a stop of its own.
    trade(session, [100], 2000);
    expect(session.getPosition()?.stopLossPrice).toBeCloseTo(94 * 0.95, 6);
  });

  it("returns the exit the old target had reached", () => {
    const session = start({ takeProfit: 10 }, [100, 111]);
    expect(exits(session.updateTakeProfit(120))).toEqual([["take-profit", 110]]);
  });

  it("reports an exit it finds to the risk guard at the time of the latest trade", () => {
    const session = createManagedSession(
      sessionOptions,
      { riskGuard: { maxConsecutiveLosses: 1, cooldownMs: 5000 } },
      { capital: 100_000, stopLoss: 5 },
    );
    session.onTrade({ time: 0, price: 100, volume: 1 });
    trade(session, [100, 94]);
    session.updateStopLoss(90);
    expect(session.riskGuard?.getState()).toMatchObject({
      dailyTradeCount: 1,
      cooldownUntil: 1001 + 5000,
    });
    const types = trade(session, [100], 2000).map((e) => e.type);
    expect(types).toEqual(["candle", "blocked"]);
  });

  it("tests each part of a bar against its own levels", () => {
    const session = start({ stopLoss: 5 }, [100, 97, 104]);
    session.updateStopLoss(102);
    trade(session, [103, 106], 1500);
    session.updateStopLoss(105);
    trade(session, [105.5], 1600);
    // 97 and 103 were traded before the stop was at 105.
    expect(complete(session, 106)).toEqual([]);
    // From the next bar on, the whole bar counts.
    trade(session, [104.5], 2500);
    expect(exits(trade(session, [106], 3000))).toEqual([["stop-loss", 105]]);
  });

  it("does not split the bar for a level that stays the same", () => {
    const session = start({ stopLoss: 5, trailingStop: 5 }, [100, 110]);
    expect(session.updateStopLoss(95)).toEqual([]);
    expect(session.getState().levelBar).toBeUndefined();
    trade(session, [104], 1500);
    // The order of the high and low is not used: the trail hangs from 100.
    expect(complete(session, 104)).toEqual([]);
  });

  it("takes the bar before the change as an earlier one for trailing and breakeven stops", () => {
    const trailing = start({ trailingStop: 5 }, [100, 110]);
    trailing.updateStopLoss(80);
    trade(trailing, [104], 1500);
    expect(complete(trailing, 104)).toEqual([["trailing-stop", 104.5]]);

    const breakeven = start({ breakevenStop: { threshold: 5 } }, [100, 106]);
    breakeven.updateStopLoss(80);
    trade(breakeven, [99], 1500);
    expect(complete(breakeven)).toEqual([["breakeven", 100]]);
  });

  it("fills a partial target once", () => {
    const session = start({ partialTakeProfit: { threshold: 5, sellPercent: 50 } }, [100, 106]);
    expect(exits(session.updateStopLoss(90))).toEqual([["partial-take-profit", 105]]);
    trade(session, [107], 1500);
    expect(complete(session, 107)).toEqual([]);
  });

  it("holds for a force-close on the forming bar", () => {
    const session = createManagedSession(
      sessionOptions,
      {
        timeGuard: {
          tradingWindows: [{ startMs: 0, endMs: 86_400_000 }],
          blackoutPeriods: [{ startTime: 1500, endTime: 9000 }],
        },
      },
      { capital: 100_000, stopLoss: 5 },
    );
    session.onTrade({ time: 0, price: 100, volume: 1 });
    trade(session, [100, 104]);
    expect(session.getPosition()).not.toBeNull();
    session.updateStopLoss(103);
    expect(exits(trade(session, [104], 1600))).toEqual([["force-close", 104]]);
  });

  it("keeps the split across a saved state, and ignores a late trade of an earlier bar", () => {
    const first = start({ stopLoss: 5 }, [100, 98, 101]);
    first.updateStopLoss(99);
    const state = JSON.parse(JSON.stringify(first.getState()));
    const options = { capital: 100_000, stopLoss: 5 };
    const kept = createManagedSession(sessionOptions, {}, options, state);
    kept.onTrade({ time: 500, price: 90, volume: 1 });
    expect(complete(kept)).toEqual([]);
    const fell = createManagedSession(sessionOptions, {}, options, state);
    trade(fell, [98.5], 1500);
    expect(complete(fell)).toEqual([["stop-loss", 99]]);
  });
});

describe("a level changed from inside a condition", () => {
  /** Opens at 100 on the first bar; `onBar` runs in the condition of the second. */
  function run(prices: number[], onBar: (session: ManagedSession) => void, reenter = false) {
    let bars = 0;
    const entry = {
      type: "preset" as const,
      name: "changes a level",
      evaluate: () => {
        bars++;
        if (bars === 2) onBar(session);
        return bars === 1 || reenter;
      },
    };
    const session: ManagedSession = createManagedSession(
      { intervalMs: 1000, pipeline: { indicators: [], entry, exit: never } },
      {},
      { capital: 100_000, stopLoss: 5 },
    );
    session.onTrade({ time: 0, price: 100, volume: 1 });
    trade(session, prices);
    return session;
  }

  it("tests the completed bar against the old stop", () => {
    const session = run([100, 94], (s) => expect(s.updateStopLoss(90)).toEqual([]));
    expect(complete(session)).toEqual([["stop-loss", 95]]);
  });

  it("does not test the completed bar against the new stop", () => {
    const session = run([100, 98, 101], (s) => s.updateStopLoss(99));
    expect(complete(session)).toEqual([]);
    expect(session.getPosition()?.stopLossPrice).toBe(99);
    trade(session, [98.5], 2500);
    expect(exits(trade(session, [101], 3000))).toEqual([["stop-loss", 99]]);
  });

  it("returns an exit the next bar's first trade reached from onTrade()", () => {
    const session = run([100, 101], (s) => s.updateStopLoss(90));
    expect(complete(session, 94)).toEqual([["stop-loss", 94]]);
  });

  it("waits for the outer call when the condition also feeds a trade", () => {
    const session = run([100, 94], (s) => {
      s.updateStopLoss(90);
      s.onTrade({ time: 2001, price: 101, volume: 1 });
    });
    expect(complete(session)).toEqual([["stop-loss", 95]]);
  });

  it("does not touch a position opened since", () => {
    const session = run([100, 94, 101], (s) => s.updateStopLoss(90), true);
    expect(complete(session)).toEqual([["stop-loss", 95]]);
    expect(session.getPosition()?.stopLossPrice).toBeCloseTo(101 * 0.95, 6);
  });

  it("ignores a late trade the condition feeds into the completed bar", () => {
    const session = run([100, 101], (s) => s.onTrade({ time: 1500, price: 90, volume: 1 }));
    session.updateStopLoss(99);
    expect(complete(session)).toEqual([]);
  });

  it("still tests the completed bar from the change on when the condition completes another", () => {
    const session = run([100, 98, 101], (s) => s.onTrade({ time: 3000, price: 101, volume: 1 }));
    session.updateStopLoss(99);
    expect(complete(session)).toEqual([]);
    expect(session.getPosition()).not.toBeNull();
  });

  it("does not overwrite a later change after the condition threw", () => {
    const session = run([100, 101], (s) => {
      s.updateStopLoss(99);
      throw new Error("from the condition");
    });
    expect(() => trade(session, [101], 2000)).toThrow("from the condition");
    session.updateStopLoss(97);
    trade(session, [101], 2001);
    expect(session.getPosition()?.stopLossPrice).toBe(97);
  });

  it("is not lost when the condition then throws", () => {
    const session = run([100, 101], (s) => {
      s.updateStopLoss(99);
      throw new Error("from the condition");
    });
    expect(() => trade(session, [101], 2000)).toThrow("from the condition");
    trade(session, [101], 2001);
    expect(session.getPosition()?.stopLossPrice).toBe(99);
  });
});
