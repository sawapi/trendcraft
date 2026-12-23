import { describe, expect, it } from "vitest";
import { createGuardedSession } from "../../guards/guarded-session";
import type { SessionOptions } from "../../types";
import { createManagedSession } from "../managed-session";
import type { ManagedEvent, PositionManagerOptions } from "../types";

const MINUTE = 60_000;
const always = { type: "preset" as const, name: "always", evaluate: () => true };
const never = { type: "preset" as const, name: "never", evaluate: () => false };

type Tick = readonly [minute: number, price: number];

/** Trading window of the first hour, with a force-close zone from minute 50. */
const guards = {
  riskGuard: { maxDailyTrades: 100 },
  timeGuard: {
    tradingWindows: [{ startMs: 0, endMs: 60 * MINUTE }],
    forceCloseBeforeEndMs: 10 * MINUTE,
  },
};

function options(candleMinutes: number, emitPartial = false): SessionOptions {
  return {
    intervalMs: candleMinutes * MINUTE,
    emitPartial,
    pipeline: { indicators: [], entry: always, exit: never },
  };
}

function run(candleMinutes: number, position: Partial<PositionManagerOptions>, ticks: Tick[]) {
  const session = createManagedSession(options(candleMinutes), guards, {
    capital: 100_000,
    ...position,
  });
  const events = feed(session, ticks);
  return { session, events, fills: fillsOf(events) };
}

function feed(session: ReturnType<typeof createManagedSession>, ticks: Tick[]): ManagedEvent[] {
  return ticks.flatMap(([minute, price]) =>
    session.onTrade({ time: minute * MINUTE, price, volume: 1 }),
  );
}

function fillsOf(events: ManagedEvent[]) {
  return events.flatMap((e) =>
    e.type === "position-closed" || e.type === "position-partial-close"
      ? [[e.fill.reason, Number(e.fill.price.toFixed(6)), e.fill.shares]]
      : [],
  );
}

/** 25-minute candles: the position opens at 100 on the first, the second completes at minute 50. */
const onCompletedCandle = (path: number[]): Tick[] => [
  [0, 100],
  ...path.map((price, i): Tick => [25 + i, price]),
  [50, path[path.length - 1]],
];

/** 40-minute candles: the second is still forming when the zone begins at minute 50. */
const onFormingCandle = (path: number[]): Tick[] => [
  [0, 100],
  ...path.map((price, i): Tick => [40 + i, price]),
  [50, path[path.length - 1]],
];

describe.each([
  ["a completed candle", 25, onCompletedCandle],
  ["a forming candle", 40, onFormingCandle],
] as const)("force-close on %s", (_name, minutes, ticks) => {
  it("fills a stop the candle reached instead of closing at its close", () => {
    const { fills, session } = run(minutes, { stopLoss: 5 }, ticks([100, 90, 104]));
    expect(fills).toEqual([["stop-loss", 95, 1000]]);
    expect(session.riskGuard?.getState()).toMatchObject({ dailyTradeCount: 1, dailyPnl: -5000 });
  });

  it("fills a stop for a short", () => {
    const { fills } = run(minutes, { stopLoss: 5, direction: "short" }, ticks([100, 110, 96]));
    expect(fills).toEqual([["stop-loss", 105, 1000]]);
  });

  it("closes what a partial take profit left", () => {
    const { fills, session } = run(
      minutes,
      { partialTakeProfit: { threshold: 5, sellPercent: 50 } },
      ticks([100, 107, 103]),
    );
    expect(fills).toEqual([
      ["partial-take-profit", 105, 500],
      ["force-close", 103, 500],
    ]);
    expect(session.riskGuard?.getState()).toMatchObject({ dailyTradeCount: 2, dailyPnl: 4000 });
    expect(session.getAccount().currentCapital).toBeCloseTo(104_000, 6);
  });

  it("closes at the candle's close when no level was reached", () => {
    const { fills, session } = run(minutes, { stopLoss: 5 }, ticks([100, 97, 102]));
    expect(fills).toEqual([["force-close", 102, 1000]]);
    // The closing candle counts toward the excursions.
    expect(session.getTrades()[0]).toMatchObject({ mfe: 2, mae: 3 });
  });
});

describe("force-close event order", () => {
  it("comes after the candle that completed with it, and before its entry", () => {
    // The next trade skips the zone, so the candle's entry is allowed.
    const { events } = run(25, { stopLoss: 5 }, [
      [0, 100],
      [25, 100],
      [26, 90],
      [27, 104],
      [24 * 60, 104],
    ]);
    expect(events.slice(-5).map((e) => e.type)).toEqual([
      "candle",
      "position-closed",
      "force-close",
      "entry",
      "position-opened",
    ]);
  });

  it("comes after the candle in a guarded session, and before the blocked entry", () => {
    const session = createGuardedSession(options(25), guards);
    const types = onCompletedCandle([100, 101]).flatMap(([minute, price]) => {
      const events = session.onTrade({ time: minute * MINUTE, price, volume: 1 });
      return minute === 50 ? events.map((e) => e.type) : [];
    });
    expect(types).toEqual(["candle", "force-close", "blocked"]);
  });

  it("carries the forming candle's stop with emitPartial on", () => {
    const session = createManagedSession(options(40, true), guards, {
      capital: 100_000,
      stopLoss: 5,
    });
    const events = feed(session, onFormingCandle([100, 90, 104]));
    expect(fillsOf(events)).toEqual([["stop-loss", 95, 1000]]);
  });

  it("tests the last candle of close() before closing on it", () => {
    const session = createManagedSession(options(25), guards, { capital: 100_000, stopLoss: 5 });
    feed(session, onCompletedCandle([100, 90, 104]).slice(0, -1));
    expect(fillsOf(session.close())).toEqual([["stop-loss", 95, 1000]]);
  });
});
