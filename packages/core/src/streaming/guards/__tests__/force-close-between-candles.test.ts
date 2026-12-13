import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../../types";
import { rsiBelow } from "../../conditions";
import { createManagedSession } from "../../position-manager/managed-session";
import type { SessionEvent } from "../../types";
import { createGuardedSession } from "../guarded-session";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function constant(value: number) {
  return () => ({
    next: (c: NormalizedCandle) => ({ time: c.time, value }),
    peek: (c: NormalizedCandle) => ({ time: c.time, value }),
    getState: () => ({ value }),
  });
}

/** Trading 00:00-06:00 UTC, forced exit in the last 5 minutes. */
const TIME_GUARD = {
  tradingWindows: [{ startMs: 0, endMs: 6 * HOUR }],
  forceCloseBeforeEndMs: 5 * MINUTE,
};

function guarded(intervalMs: number) {
  return createGuardedSession(
    {
      intervalMs,
      pipeline: { indicators: [{ name: "rsi", create: constant(50) }] },
    },
    { timeGuard: TIME_GUARD },
  );
}

function forceCloses(events: SessionEvent[]) {
  return events.filter((e) => e.type === "force-close");
}

describe("TimeGuard forced exit with candles longer than the force-close zone", () => {
  it("forces the exit on the first trade in the zone when no candle closes there", () => {
    const s = guarded(HOUR);
    s.onTrade({ time: 5 * HOUR, price: 100, volume: 1 });
    expect(forceCloses(s.onTrade({ time: 5 * HOUR + 54 * MINUTE, price: 101, volume: 1 }))).toEqual(
      [],
    );
    const events = s.onTrade({ time: 5 * HOUR + 56 * MINUTE, price: 102, volume: 1 });
    const fc = forceCloses(events);
    expect(fc).toHaveLength(1);
    // The forming hourly candle, with the latest price.
    expect(fc[0].candle).toMatchObject({ time: 5 * HOUR, close: 102 });
    // Once per zone, unless a candle closes in it.
    expect(forceCloses(s.onTrade({ time: 5 * HOUR + 58 * MINUTE, price: 103, volume: 1 }))).toEqual(
      [],
    );
  });

  it("forces the exit when the trades skip over the zone", () => {
    const s = guarded(HOUR);
    s.onTrade({ time: 5 * HOUR + 50 * MINUTE, price: 100, volume: 1 });
    // The next trade is after the window has ended.
    const fc = forceCloses(s.onTrade({ time: 6 * HOUR + 10 * MINUTE, price: 99, volume: 1 }));
    expect(fc).toHaveLength(1);
    expect(fc[0].candle.time).toBe(5 * HOUR);
  });

  it("forces the exit when the next trade comes on a later day", () => {
    const s = guarded(HOUR);
    s.onTrade({ time: 3 * HOUR, price: 100, volume: 1 });
    expect(forceCloses(s.onTrade({ time: 24 * HOUR + HOUR, price: 99, volume: 1 }))).toHaveLength(
      1,
    );
  });

  it("still forces the exit on each one-minute candle that closes in the zone", () => {
    const s = guarded(MINUTE);
    let count = 0;
    for (let m = 5 * 60 + 50; m < 6 * 60; m++) {
      count += forceCloses(s.onTrade({ time: m * MINUTE, price: 100, volume: 1 })).length;
    }
    // 05:55 through 05:59: each completes the previous minute in the zone.
    expect(count).toBe(5);
  });

  it("keeps the latest trade time in its state", () => {
    const s = guarded(HOUR);
    s.onTrade({ time: 5 * HOUR + 50 * MINUTE, price: 100, volume: 1 });
    const restored = createGuardedSession(
      {
        intervalMs: HOUR,
        pipeline: { indicators: [{ name: "rsi", create: constant(50) }] },
      },
      { timeGuard: TIME_GUARD },
      s.getState(),
    );
    expect(
      forceCloses(restored.onTrade({ time: 6 * HOUR + 10 * MINUTE, price: 99, volume: 1 })),
    ).toHaveLength(1);
  });
});

describe("ManagedSession with hourly candles and a TimeGuard", () => {
  it("closes the position before the window ends instead of holding it overnight", () => {
    const session = createManagedSession(
      {
        intervalMs: HOUR,
        pipeline: {
          indicators: [{ name: "rsi", create: constant(20) }],
          entry: rsiBelow(30),
        },
      },
      { timeGuard: TIME_GUARD },
      { capital: 100_000 },
    );
    // A trade every minute from 00:00 to 23:59 UTC.
    for (let m = 0; m < 24 * 60; m++) {
      session.onTrade({ time: m * MINUTE, price: 100, volume: 1 });
    }
    expect(session.getPosition()).toBeNull();
    const trades = session.getTrades();
    expect(trades.length).toBeGreaterThan(0);
    const last = trades[trades.length - 1];
    // Closed in the 05:00 candle, the one forming when the zone began.
    expect(last.exitTime).toBe(5 * HOUR);
  });
});

describe("late trades and blackouts", () => {
  it("does not force an exit on a late trade stamped inside a past zone", () => {
    const DAY = 24 * HOUR;
    const session = createManagedSession(
      {
        intervalMs: MINUTE,
        pipeline: {
          indicators: [{ name: "rsi", create: constant(20) }],
          entry: rsiBelow(30),
        },
      },
      { timeGuard: TIME_GUARD },
      { capital: 100_000 },
    );
    session.onTrade({ time: DAY + 2 * HOUR, price: 100, volume: 1 });
    session.onTrade({ time: DAY + 2 * HOUR + MINUTE, price: 100, volume: 1 });
    expect(session.getPosition()).not.toBeNull();
    for (const late of [5 * HOUR + 58 * MINUTE, 5 * HOUR + 59 * MINUTE]) {
      const events = session.onTrade({ time: late, price: 90, volume: 1 });
      expect(events.filter((e) => e.type === "force-close")).toEqual([]);
    }
    expect(session.getPosition()).not.toBeNull();
  });

  it("forces the exit when the trades skip over a whole blackout", () => {
    const s = createGuardedSession(
      {
        intervalMs: HOUR,
        pipeline: { indicators: [{ name: "rsi", create: constant(50) }] },
      },
      {
        timeGuard: {
          tradingWindows: [{ startMs: 0, endMs: 12 * HOUR }],
          blackoutPeriods: [
            { startTime: 2 * HOUR + 10 * MINUTE, endTime: 2 * HOUR + 20 * MINUTE, reason: "CPI" },
          ],
        },
      },
    );
    s.onTrade({ time: 2 * HOUR, price: 100, volume: 1 });
    const fc = forceCloses(s.onTrade({ time: 2 * HOUR + 30 * MINUTE, price: 99, volume: 1 }));
    expect(fc).toHaveLength(1);
    expect(fc[0]).toMatchObject({ reason: "Blackout passed: CPI" });
    expect(forceCloses(s.onTrade({ time: 2 * HOUR + 40 * MINUTE, price: 99, volume: 1 }))).toEqual(
      [],
    );
  });
});
