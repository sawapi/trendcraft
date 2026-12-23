import { describe, expect, it } from "vitest";
import { createGuardedSession } from "../../guards/guarded-session";
import { createRiskGuard } from "../../guards/risk-guard";
import type { RiskGuardOptions } from "../../guards/types";
import { createManagedSession } from "../managed-session";
import type { ManagedEvent, PositionManagerOptions } from "../types";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = 100 * DAY;

const always = { type: "preset" as const, name: "always", evaluate: () => true };
const never = { type: "preset" as const, name: "never", evaluate: () => false };

function sessionOptions(intervalMs: number) {
  return { intervalMs, pipeline: { indicators: [], entry: always, exit: never } };
}

function run(config: {
  intervalMs: number;
  riskGuard: RiskGuardOptions;
  position?: Partial<PositionManagerOptions>;
  candles?: number;
  start?: number;
  /** Which candles fall from 100 to 90 and stop a position out. Default: all. */
  falls?: (index: number) => boolean;
}) {
  const {
    intervalMs,
    riskGuard,
    position,
    candles = 40,
    start = START,
    falls = () => true,
  } = config;
  const session = createManagedSession(
    sessionOptions(intervalMs),
    { riskGuard },
    {
      capital: 100_000,
      stopLoss: 5,
      sizing: { method: "fixed-fractional", fractionPercent: 50 },
      ...position,
    },
  );
  const events: ManagedEvent[] = [];
  for (let i = 0; i < candles; i++) {
    const open = start + i * intervalMs;
    for (const [time, price] of [
      [open, 100],
      [open + intervalMs / 2, falls(i) ? 90 : 100],
      [open + intervalMs - 1, 100],
    ]) {
      events.push(...session.onTrade({ time, price, volume: 1 }));
    }
  }
  const opened = events.flatMap((e) => (e.type === "position-opened" ? [e.candle.time] : []));
  const blocked = events.flatMap((e) => (e.type === "blocked" ? [e.reason] : []));
  return { session, opened, blocked };
}

describe("risk limits on daily candles", () => {
  // 39 candles complete, each stopping out the position of the one before.
  // A day that reached its limit blocks its own entry; the next day opens again.
  it.each<[string, RiskGuardOptions]>([
    ["maxDailyLoss", { maxDailyLoss: -1000 }],
    ["maxDailyTrades", { maxDailyTrades: 1 }],
  ])("applies %s to the entry of the day that reached it", (_name, riskGuard) => {
    const { opened } = run({ intervalMs: DAY, riskGuard });
    expect(opened).toHaveLength(20);
    expect(opened.slice(0, 3)).toEqual([START, START + 2 * DAY, START + 4 * DAY]);
  });

  it("counts a losing streak across days when a cooldown ends it", () => {
    const { opened } = run({
      intervalMs: DAY,
      riskGuard: { maxConsecutiveLosses: 2, cooldownMs: 5 * DAY },
      candles: 10,
    });
    // Losses on days 1 and 2; the cooldown starts as day 2 completes, at the
    // start of day 3, and is over when day 7 completes, at the start of day 8.
    expect(opened.map((time) => (time - START) / DAY)).toEqual([0, 1, 7, 8]);
  });

  it("ends the losing streak with the day when there is no cooldown", () => {
    const { opened } = run({ intervalMs: DAY, riskGuard: { maxConsecutiveLosses: 2 } });
    expect(opened).toHaveLength(39);
  });

  it("follows resetTimeOffsetMs when it falls inside the candle", () => {
    const { opened } = run({
      intervalMs: DAY,
      riskGuard: { maxDailyLoss: -1000, resetTimeOffsetMs: 14 * HOUR },
    });
    expect(opened).toHaveLength(20);
  });
});

describe("the daily reset on one-minute candles", () => {
  const start = START - 3 * MINUTE;

  it("blocks the entry of the last candle of the day, and not the next day's", () => {
    // Opens at 23:57; the 23:59 candle stops it out and completes at 00:00.
    const { opened, blocked } = run({
      intervalMs: MINUTE,
      riskGuard: { maxDailyLoss: -1000 },
      candles: 6,
      start,
      falls: (i) => i === 2,
    });
    expect(opened).toEqual([start, START]);
    expect(blocked).toHaveLength(1);
  });

  it("carries a cooldown over the reset", () => {
    const { opened } = run({
      intervalMs: MINUTE,
      riskGuard: { maxConsecutiveLosses: 1, cooldownMs: 3 * MINUTE },
      candles: 8,
      start,
      falls: (i) => i === 2,
    });
    // The cooldown runs from 00:00 to 00:03, when the 00:02 candle completes.
    expect(opened).toEqual([start, START + 2 * MINUTE]);
  });
});

describe("cooldownMs in a managed session", () => {
  it("holds for an entry on the losing candle when it is shorter than a candle", () => {
    const { opened } = run({
      intervalMs: HOUR,
      riskGuard: { maxConsecutiveLosses: 1, cooldownMs: 30 * MINUTE },
      candles: 5,
    });
    // Each loss blocks its own candle; the cooldown is over at the next.
    expect(opened.map((time) => (time - START) / HOUR)).toEqual([0, 2]);
  });

  it("starts at the time given to closePosition()", () => {
    const session = createManagedSession(
      sessionOptions(MINUTE),
      { riskGuard: { maxConsecutiveLosses: 1, cooldownMs: 30 * MINUTE } },
      { capital: 100_000 },
    );
    session.onTrade({ time: START, price: 100, volume: 1 });
    session.onTrade({ time: START + MINUTE, price: 100, volume: 1 });
    session.closePosition(START + 1.5 * MINUTE, 90);
    expect(session.riskGuard?.getState().cooldownUntil).toBe(START + 31.5 * MINUTE);
  });

  it("does not block a signal that comes long after the losses", () => {
    let signal = true;
    const session = createManagedSession(
      {
        intervalMs: MINUTE,
        pipeline: {
          indicators: [],
          entry: { type: "preset" as const, name: "on demand", evaluate: () => signal },
          exit: never,
        },
      },
      { riskGuard: { maxConsecutiveLosses: 1, cooldownMs: 30 * MINUTE } },
      { capital: 100_000, stopLoss: 5 },
    );
    const at = (minute: number, price: number) =>
      session.onTrade({ time: START + minute * MINUTE, price, volume: 1 }).map((e) => e.type);
    at(0, 100);
    at(1, 100);
    signal = false;
    at(1.5, 90);
    expect(at(2, 100)).toEqual(["candle", "position-closed"]);
    signal = true;
    expect(at(31, 100)).toEqual(["candle", "blocked"]);
    expect(at(32, 100)).toEqual(["candle", "entry", "position-opened"]);
  });
});

describe("maxPositionPercent in a managed session", () => {
  it("blocks an entry above the limit and reports its size", () => {
    const { opened, blocked } = run({
      intervalMs: MINUTE,
      riskGuard: { maxPositionPercent: 40 },
      candles: 3,
    });
    expect(opened).toEqual([]);
    expect(blocked[0]).toBe("Position size 50.0% exceeds limit 40%");
  });

  it.each(["long", "short"] as const)("opens a %s sized at the limit", (direction) => {
    for (const fractionPercent of [10, 30, 70, 100]) {
      const { opened, blocked } = run({
        intervalMs: MINUTE,
        riskGuard: { maxPositionPercent: fractionPercent },
        position: {
          direction,
          capital: 123_456.7,
          slippage: 0.1,
          sizing: { method: "fixed-fractional", fractionPercent },
        },
        candles: 2,
        falls: () => false,
      });
      expect(opened).toHaveLength(1);
      expect(blocked).toEqual([]);
    }
  });
});

describe("maxPositionPercent details", () => {
  function firstEntry(
    riskGuard: RiskGuardOptions,
    position: Partial<PositionManagerOptions>,
    price: number,
  ) {
    const session = createManagedSession(
      sessionOptions(MINUTE),
      { riskGuard },
      { capital: 100_000, ...position },
    );
    session.onTrade({ time: START, price, volume: 1 });
    return {
      session,
      types: session.onTrade({ time: START + MINUTE, price, volume: 1 }).map((e) => e.type),
    };
  }

  it("does not block a full position over a rounding error", () => {
    // 274738 shares * 0.1 is a hair above 27473.8.
    const { types } = firstEntry({ maxPositionPercent: 100 }, { capital: 27_473.8 }, 0.1);
    expect(types).toEqual(["candle", "entry", "position-opened"]);
  });

  it("counts slippage, and emits blocked in place of entry", () => {
    const sizing = { method: "risk-based" as const, riskPercent: 1 };
    // 1% risk over a 2% stop is half the equity, whatever the slippage adds.
    const fits = firstEntry({ maxPositionPercent: 50 }, { sizing, stopLoss: 2 }, 100);
    expect(fits.types).toEqual(["candle", "entry", "position-opened"]);
    const short = { capital: 100_000, direction: "short" as const, slippage: 10 };
    // Sized at 110, sold at 90: 909 shares are 81.8% of the equity.
    expect(firstEntry({ maxPositionPercent: 82 }, short, 100).types).toContain("position-opened");
    expect(firstEntry({ maxPositionPercent: 81 }, short, 100).types).toEqual(["candle", "blocked"]);
  });

  it("still applies after riskGuard.reset()", () => {
    const { session, types } = firstEntry({ maxPositionPercent: 40 }, {}, 100);
    expect(types).toEqual(["candle", "blocked"]);
    session.riskGuard?.reset();
    const next = session.onTrade({ time: START + 2 * MINUTE, price: 100, volume: 1 });
    expect(next.map((e) => e.type)).toEqual(["candle", "blocked"]);
  });
});

describe("RiskGuard days", () => {
  it("keeps the last candle's loss when a cooldown ends as that candle completes", () => {
    // Two losses at 23:57 start a cooldown that is over at 00:00, as the 23:59 candle
    // completes with a loss that passes the daily limit of its own day.
    const session = createManagedSession(
      sessionOptions(MINUTE),
      { riskGuard: { maxConsecutiveLosses: 2, cooldownMs: 3 * MINUTE, maxDailyLoss: -300 } },
      { capital: 100_000, stopLoss: 5 },
    );
    const at = (minute: number, price: number) =>
      session.onTrade({ time: START + minute * MINUTE, price, volume: 1 });
    at(-4, 100);
    at(-3, 100); // opens on the 23:56 candle
    session.riskGuard?.reportTrade(-1, START - 3 * MINUTE);
    session.riskGuard?.reportTrade(-1, START - 3 * MINUTE);
    at(-2, 100);
    at(-1, 100);
    at(-0.5, 90);
    expect(at(0, 100).map((e) => e.type)).toEqual(["candle", "position-closed", "blocked"]);
  });

  it("ignores a late trade for a streak that ends with the day", () => {
    const guard = createRiskGuard({ maxConsecutiveLosses: 2 });
    guard.reportTrade(-10, START);
    guard.reportTrade(-10, START - 1);
    expect(guard.getState()).toMatchObject({ dailyTradeCount: 1, consecutiveLosses: 1 });
  });

  it("judges an entry by its candle's day, but never by one before the latest seen", () => {
    const guard = createRiskGuard({ maxDailyLoss: -1000 });
    guard.reportTrade(-2000, START);
    expect(guard.check(START + DAY, START).allowed).toBe(false);
    expect(guard.check(START + DAY, START + DAY).allowed).toBe(true);
    guard.reportTrade(-2000, START + DAY);
    expect(guard.check(START + DAY + 1, START).allowed).toBe(false);
    expect(guard.getState().dailyPnl).toBe(-2000);
  });

  it("counts a loss of an earlier day toward a streak that a cooldown ends", () => {
    const guard = createRiskGuard({ maxConsecutiveLosses: 2, cooldownMs: HOUR });
    guard.reportTrade(-10, START);
    guard.reportTrade(-10, START - 1);
    expect(guard.getState()).toMatchObject({ dailyTradeCount: 1, consecutiveLosses: 2 });
  });

  it("applies to a guarded session whose trades are reported at the candle's time", () => {
    const session = createGuardedSession(sessionOptions(DAY), {
      riskGuard: { maxDailyLoss: -1000 },
    });
    session.onTrade({ time: START, price: 100, volume: 1 });
    session.riskGuard?.reportTrade(-2000, START);
    const day1 = session.onTrade({ time: START + DAY, price: 100, volume: 1 });
    expect(day1.map((e) => e.type)).toEqual(["candle", "blocked"]);
    const day2 = session.onTrade({ time: START + 2 * DAY, price: 100, volume: 1 });
    expect(day2.map((e) => e.type)).toEqual(["candle", "entry"]);
  });
});
