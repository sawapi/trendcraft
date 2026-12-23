import { describe, expect, it } from "vitest";
import type { RiskGuardOptions } from "../../guards/types";
import { createManagedSession } from "../managed-session";
import type { ManagedEvent, PositionManagerOptions } from "../types";

const always = { type: "preset" as const, name: "always", evaluate: () => true };
const never = { type: "preset" as const, name: "never", evaluate: () => false };

function createSession(riskGuard: RiskGuardOptions, position: Partial<PositionManagerOptions>) {
  return createManagedSession(
    { intervalMs: 1000, pipeline: { indicators: [], entry: always, exit: never } },
    { riskGuard },
    { capital: 100_000, stopLoss: 5, ...position },
  );
}

/** Feed prices as trades: the first of a pair opens a one-second candle, the second ends it. */
function feed(session: ReturnType<typeof createSession>, candles: [number, number][], from = 0) {
  return candles.map(([open, close], i) => {
    const time = (from + i) * 1000;
    return [
      ...session.onTrade({ time, price: open, volume: 1 }),
      ...session.onTrade({ time: time + 500, price: close, volume: 1 }),
    ];
  });
}

const types = (events: ManagedEvent[]) => events.map((e) => e.type);

/** Opens at 100 on the first candle; the second stops out at 95. */
const STOPPED_OUT: [number, number][] = [
  [100, 100],
  [100, 90],
  [90, 90],
];

describe("an entry on the candle that closed the position", () => {
  it.each<[string, RiskGuardOptions, RegExp]>([
    ["maxDailyLoss", { maxDailyLoss: -3000 }, /Daily loss limit reached/],
    ["maxDailyTrades", { maxDailyTrades: 1 }, /Daily trade limit reached/],
    ["maxConsecutiveLosses", { maxConsecutiveLosses: 1 }, /Consecutive loss limit reached/],
    ["maxDrawdownPercent", { maxDrawdownPercent: 4 }, /Max drawdown reached/],
  ])("is blocked when the loss reaches %s", (_name, riskGuard, reason) => {
    const session = createSession(riskGuard, {});
    const last = feed(session, STOPPED_OUT)[2];
    expect(types(last)).toEqual(["candle", "position-closed", "blocked"]);
    expect(last[2]).toMatchObject({ reason: expect.stringMatching(reason) });
    expect(session.getPosition()).toBeNull();
  });

  it("starts the cooldown at the trade that completed the candle", () => {
    const session = createSession({ maxConsecutiveLosses: 1, cooldownMs: 5000 }, {});
    feed(session, STOPPED_OUT);
    expect(session.riskGuard?.getState().cooldownUntil).toBe(2000 + 5000);
  });

  it("is still taken while the limits leave room", () => {
    const session = createSession({ maxDailyLoss: -6000, maxDailyTrades: 2 }, {});
    expect(types(feed(session, STOPPED_OUT)[2])).toEqual([
      "candle",
      "position-closed",
      "entry",
      "position-opened",
    ]);
  });

  it("is judged after a win that ends a losing streak", () => {
    const session = createSession({ maxConsecutiveLosses: 1 }, { takeProfit: 5 });
    feed(session, [
      [100, 100],
      [100, 100],
    ]);
    // A loss reported while the position is open; the win then clears it.
    session.riskGuard?.reportTrade(-10, 1500);
    const [first] = feed(session, [[100, 110]], 2).slice(-1);
    expect(types(first)).toContain("blocked");
    const [last] = feed(session, [[110, 110]], 3);
    expect(types(last)).toEqual(["candle", "position-closed", "entry", "position-opened"]);
  });

  it("is blocked by a loss on the candle during which a cooldown runs out", () => {
    const session = createSession({ maxConsecutiveLosses: 1, cooldownMs: 1200 }, {});
    feed(session, [
      [100, 100],
      [100, 100],
    ]);
    // Blocked at 2000 by a loss from elsewhere: the cooldown runs to 3200,
    // inside the candle that starts at 3000 and stops the position out.
    session.riskGuard?.reportTrade(-10, 1600);
    feed(session, [[100, 100]], 2);
    expect(session.riskGuard?.getState().cooldownUntil).toBe(3200);
    feed(session, [[100, 90]], 3);
    const [last] = feed(session, [[90, 90]], 4);
    expect(types(last)).toEqual(["candle", "position-closed", "blocked"]);
    expect(session.riskGuard?.getState()).toMatchObject({
      consecutiveLosses: 1,
      cooldownUntil: 4000 + 1200,
    });
  });

  it("keeps a loss already counted for the new day when the candle began the day before", () => {
    const day = 86_400_000;
    const session = createSession({ maxDailyLoss: -3000 }, {});
    session.onTrade({ time: day - 2000, price: 100, volume: 1 });
    session.onTrade({ time: day - 1000, price: 100, volume: 1 });
    session.onTrade({ time: day - 500, price: 90, volume: 1 });
    session.riskGuard?.reportTrade(-5000, day + 100);
    const events = session.onTrade({ time: day + 200, price: 90, volume: 1 });
    expect(types(events)).toEqual(["candle", "position-closed", "blocked"]);
    expect(session.riskGuard?.getState().dailyPnl).toBe(-5000);
  });

  it("is judged after the exits of the candle close() flushes", () => {
    const session = createSession({ maxDailyLoss: -3000 }, {});
    feed(session, STOPPED_OUT.slice(0, 2));
    expect(types(session.close())).toEqual(["candle", "position-closed", "blocked"]);
  });
});

describe("a session called again while it handles a trade", () => {
  it("keeps the events of the two calls apart", () => {
    let inner: ManagedEvent[] | null = null;
    const session = createManagedSession(
      {
        intervalMs: 1000,
        pipeline: {
          indicators: [],
          entry: {
            type: "preset" as const,
            name: "reenter",
            evaluate: () => {
              inner ??= session.close();
              return true;
            },
          },
          exit: never,
        },
      },
      {},
      { capital: 100_000 },
    );
    session.onTrade({ time: 0, price: 100, volume: 1 });
    const outer = session.onTrade({ time: 1000, price: 100, volume: 1 });
    // The inner close() ends the session's forming candle and takes no entry.
    expect(types(inner ?? [])).toEqual(["candle", "entry"]);
    expect(types(outer)).toEqual(["candle", "entry", "position-opened"]);
  });
});
