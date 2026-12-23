/**
 * A saved state belongs to the caller: restoring from it, and running what was
 * restored, leaves it as it was, so one state can be restored any number of
 * times.
 */

import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../../types";
import type { SessionOptions } from "../../types";
import { createManagedSession } from "../managed-session";
import { createPositionTracker } from "../position-tracker";
import type { ManagedSessionState, PositionManagerOptions } from "../types";

const MIN = 60_000;

const bar = (time: number, price: number, low = price): NormalizedCandle => ({
  time,
  open: price,
  high: price,
  low,
  close: price,
  volume: 1,
});

describe("restoring a position tracker", () => {
  const options = {
    capital: 100_000,
    trailingStop: 5,
    taxRate: 20,
    partialTakeProfit: { threshold: 10, sellPercent: 50 },
    breakevenStop: { threshold: 5 },
  };

  /** A tracker with a closed trade and an open position. */
  function savedState() {
    const tracker = createPositionTracker(options);
    tracker.openPosition(100, 10, 0);
    tracker.closePosition(90, MIN, "exit-signal");
    tracker.openPosition(100, 100, 2 * MIN);
    return tracker.getState();
  }

  it("leaves the saved state as it was", () => {
    const saved = savedState();
    const before = structuredClone(saved);

    const restored = createPositionTracker(options, saved);
    restored.updateStopLoss(80);
    restored.updateTakeProfit(200);
    // A new peak, a partial close and an armed breakeven stop
    expect(restored.updatePrice(bar(3 * MIN, 120)).partialFills).toHaveLength(1);
    expect(saved).toEqual(before);

    restored.closePosition(110, 4 * MIN, "exit-signal");
    restored.openPosition(110, 10, 5 * MIN);
    expect(saved).toEqual(before);
  });

  it("restores from a frozen state", () => {
    const saved = savedState();
    Object.freeze(saved.account);
    Object.freeze(saved.position);

    const restored = createPositionTracker(options, Object.freeze(saved));
    restored.updatePrice(bar(3 * MIN, 104));
    expect(restored.getPosition()?.peakPrice).toBe(104);
    expect(restored.getAccount().unrealizedPnl).toBe(400);
  });
});

describe("restoring a managed session", () => {
  const sessionOptions: SessionOptions = {
    intervalMs: MIN,
    pipeline: { indicators: [], entry: () => true, exit: () => false },
  };
  const positionOptions: PositionManagerOptions = { capital: 100_000, trailingStop: 5 };

  const restore = (state: ManagedSessionState) =>
    createManagedSession(sessionOptions, {}, positionOptions, state);

  it("gives the same result each time one state is restored", () => {
    const session = createManagedSession(sessionOptions, {}, positionOptions);
    session.onTrade({ time: 0, price: 100, volume: 1 });
    session.onTrade({ time: MIN, price: 100, volume: 1 });
    expect(session.getPosition()?.peakPrice).toBe(100);
    const saved = session.getState();
    const before = structuredClone(saved);

    const rise = restore(saved);
    rise.onTrade({ time: MIN + 1, price: 120, volume: 1 });
    rise.onTrade({ time: 2 * MIN, price: 120, volume: 1 });
    expect(rise.getPosition()?.peakPrice).toBe(120);
    expect(saved).toEqual(before);

    // 110 is below the trailing stop of a 120 peak, but not of the saved one.
    const flat = restore(saved);
    flat.onTrade({ time: 2 * MIN, price: 110, volume: 1 });
    flat.onTrade({ time: 3 * MIN, price: 110, volume: 1 });
    expect(flat.getTrades()).toEqual([]);
    expect(flat.getPosition()?.peakPrice).toBe(110);
  });
});
