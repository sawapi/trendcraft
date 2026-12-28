import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../../types";
import { rsiBelow } from "../../conditions";
import { createGuardedSession } from "../../guards/guarded-session";
import type { SessionOptions } from "../../types";
import { createManagedSession } from "../managed-session";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function constant(value: number) {
  return () => ({
    next: (c: NormalizedCandle) => ({ time: c.time, value }),
    peek: (c: NormalizedCandle) => ({ time: c.time, value }),
    getState: () => ({ value }),
  });
}

const SESSION: SessionOptions = {
  intervalMs: MINUTE,
  pipeline: { indicators: [{ name: "rsi", create: constant(20) }], entry: rsiBelow(30) },
};

/** Trading 00:00-06:00 UTC. */
const TIME_GUARD = { tradingWindows: [{ startMs: 0, endMs: 6 * HOUR }] };

describe("GuardedSession.close()", () => {
  it("blocks an entry outside the trading window, as the next trade would", () => {
    const viaTrade = createGuardedSession(SESSION, { timeGuard: TIME_GUARD });
    viaTrade.onTrade({ time: 6 * HOUR + 30 * MINUTE, price: 105, volume: 1 });
    const next = viaTrade.onTrade({ time: 6 * HOUR + 31 * MINUTE, price: 106, volume: 1 });
    expect(next.filter((e) => e.type === "entry")).toEqual([]);
    expect(next.some((e) => e.type === "blocked")).toBe(true);

    const viaClose = createGuardedSession(SESSION, { timeGuard: TIME_GUARD });
    viaClose.onTrade({ time: 6 * HOUR + 30 * MINUTE, price: 105, volume: 1 });
    const closed = viaClose.close();
    expect(closed.filter((e) => e.type === "entry")).toEqual([]);
    const blocked = closed.filter((e) => e.type === "blocked");
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ reason: "Outside trading window" });
  });

  it("blocks an entry once the risk guard's daily trade limit is reached", () => {
    const s = createGuardedSession(SESSION, { riskGuard: { maxDailyTrades: 1 } });
    s.onTrade({ time: HOUR, price: 105, volume: 1 });
    s.riskGuard?.reportTrade(10, HOUR);
    const closed = s.close();
    expect(closed.filter((e) => e.type === "entry")).toEqual([]);
    expect(closed.some((e) => e.type === "blocked")).toBe(true);
  });

  it("judges a candle cut short at UTC midnight there, not a whole interval on", () => {
    // The 5-hour candle at 20:00 ends at 00:00, where the window opens.
    const s = createGuardedSession(
      { ...SESSION, intervalMs: 5 * HOUR },
      { timeGuard: { tradingWindows: [{ startMs: 0, endMs: HOUR }] } },
    );
    s.onTrade({ time: 21 * HOUR, price: 105, volume: 1 });
    expect(s.close().filter((e) => e.type === "entry")).toHaveLength(1);
  });

  it("lets an allowed entry through", () => {
    const s = createGuardedSession(SESSION, { timeGuard: TIME_GUARD });
    s.onTrade({ time: HOUR, price: 105, volume: 1 });
    expect(s.close().filter((e) => e.type === "entry")).toHaveLength(1);
  });
});

describe("ManagedSession.close()", () => {
  it("does not open a position on an entry from the closing candle", () => {
    const session = createManagedSession(
      SESSION,
      { riskGuard: { maxDailyTrades: 5 } },
      { capital: 100_000, commissionRate: 0.1 },
    );
    session.onTrade({ time: HOUR, price: 105, volume: 1 });
    const events = session.close();

    // The entry signal is still reported.
    expect(events.filter((e) => e.type === "entry")).toHaveLength(1);
    expect(events.filter((e) => e.type === "position-opened")).toEqual([]);
    expect(events.filter((e) => e.type === "position-closed")).toEqual([]);
    expect(session.getTrades()).toEqual([]);
    expect(session.getAccount().equity).toBe(100_000);
    expect(session.riskGuard?.getState().dailyTradeCount).toBe(0);
  });

  it("still closes a position opened before, at the closing candle", () => {
    const session = createManagedSession(SESSION, {}, { capital: 100_000 });
    session.onTrade({ time: HOUR, price: 100, volume: 1 });
    session.onTrade({ time: HOUR + MINUTE, price: 105, volume: 1 });
    expect(session.getPosition()).not.toBeNull();
    const closed = session.close().filter((e) => e.type === "position-closed");
    expect(closed).toHaveLength(1);
    expect(session.getPosition()).toBeNull();
    expect(session.getTrades()).toHaveLength(1);
  });
});
