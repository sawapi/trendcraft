/**
 * The streaming position tracker nets tax within the tax year like the
 * backtest engine, and its saved state carries the tax year across a
 * restore. A state saved before the tax ledger existed still loads.
 */

import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../../types";
import type { SessionOptions } from "../../types";
import { createManagedSession } from "../managed-session";
import { createPositionTracker } from "../position-tracker";
import type { PositionManagerOptions, PositionTrackerState } from "../types";

const JUNE = Date.UTC(2024, 5, 1);
const JULY = Date.UTC(2024, 6, 1);
const AUGUST = Date.UTC(2024, 7, 1);

describe("PositionTracker tax state", () => {
  const options = { capital: 1_000_000, taxRate: 20 };

  it("refunds within the year after a restore", () => {
    const tracker = createPositionTracker(options);
    tracker.openPosition(100, 1000, JUNE);
    const gain = tracker.closePosition(110, JUNE + 86_400_000, "exit-signal").trade;
    expect(gain.tax).toBe(2000);

    const saved: PositionTrackerState = JSON.parse(JSON.stringify(tracker.getState()));
    expect(saved.taxState).toEqual({
      year: 2024,
      yearNet: 10000,
      yearTaxPaid: 2000,
      carryforward: [],
    });

    const restored = createPositionTracker(options, saved);
    restored.openPosition(110, 1000, JULY);
    const loss = restored.closePosition(104, JULY + 86_400_000, "exit-signal").trade;
    // The year now nets 4,000: 800 due, 1,200 refunded.
    expect(loss.tax).toBeCloseTo(-1200, 9);
    expect(loss.return).toBeCloseTo(-6000 + 1200, 9);
    expect(restored.getAccount().currentCapital).toBeCloseTo(1_000_000 + 4000 - 800, 6);
  });

  it("loads a state saved without a tax ledger, starting a fresh tax year", () => {
    const tracker = createPositionTracker(options);
    tracker.openPosition(100, 1000, JUNE);
    tracker.closePosition(110, JUNE + 86_400_000, "exit-signal");
    const { taxState: _dropped, ...oldState } = tracker.getState();

    const restored = createPositionTracker(options, oldState);
    restored.openPosition(110, 1000, JULY);
    const loss = restored.closePosition(104, JULY + 86_400_000, "exit-signal").trade;
    // The gain before the save is unknown to the new ledger, so the loss
    // refunds nothing and is carried forward instead.
    expect(loss.tax).toBe(0);
    expect(restored.getState().taxState).toEqual({
      year: 2024,
      yearNet: -6000,
      yearTaxPaid: 0,
      carryforward: [],
    });
    expect(restored.getTrades()).toHaveLength(2);
  });

  it("settles a close dated before the current tax year in the current year", () => {
    const tracker = createPositionTracker(options);
    tracker.openPosition(100, 1000, Date.UTC(2025, 0, 5));
    tracker.closePosition(110, Date.UTC(2025, 0, 10), "exit-signal");
    tracker.openPosition(110, 1000, Date.UTC(2025, 0, 11));
    // Dated in 2024, but 2025 is already open: it nets against 2025's gain.
    const late = tracker.closePosition(100, Date.UTC(2024, 11, 20), "exit-signal").trade;
    expect(late.tax).toBeCloseTo(-2000, 9);
    expect(tracker.getState().taxState?.year).toBe(2025);
  });

  it("records no tax state without a taxRate", () => {
    const tracker = createPositionTracker({ capital: 1_000_000 });
    tracker.openPosition(100, 1000, JUNE);
    const { trade } = tracker.closePosition(110, JULY, "exit-signal");
    expect(trade).not.toHaveProperty("tax");
    expect(tracker.getState()).not.toHaveProperty("taxState");
  });
});

describe("ManagedSession tax options", () => {
  const sessionOptions: SessionOptions = {
    intervalMs: 1000,
    pipeline: {
      indicators: [
        {
          name: "price",
          create: () => ({
            next: (c: NormalizedCandle) => ({ value: c.close }),
            peek: (c: NormalizedCandle) => ({ value: c.close }),
            getState: () => ({}),
          }),
        },
      ],
      entry: { type: "preset", name: "always-enter", evaluate: () => true },
      exit: { type: "preset", name: "never-exit", evaluate: () => false },
    },
  };

  function openAt(session: ReturnType<typeof createManagedSession>, t: number, price: number) {
    session.onTrade({ time: t, price, volume: 10 });
    session.onTrade({ time: t + 1000, price, volume: 10 });
    expect(session.getPosition()).not.toBeNull();
  }

  it("passes the tax year options to the tracker and keeps the ledger in its state", () => {
    // UK tax year: 2024-04-05 and 2024-04-06 fall in different tax years.
    const positionOptions: PositionManagerOptions = {
      capital: 100_000,
      sizing: { method: "fixed-fractional", fractionPercent: 50 },
      taxRate: 20,
      taxYearStart: { month: 4, day: 6 },
    };
    const session = createManagedSession(sessionOptions, {}, positionOptions);
    openAt(session, Date.UTC(2024, 3, 1), 100);
    session.closePosition(Date.UTC(2024, 3, 5, 12), 110);
    const gain = session.getTrades()[0];
    expect(gain.tax).toBeGreaterThan(0);

    const saved = JSON.parse(JSON.stringify(session.getState()));
    expect(saved.trackerState.taxState.year).toBe(2023);
    const restored = createManagedSession(sessionOptions, {}, positionOptions, saved);
    openAt(restored, Date.UTC(2024, 3, 5, 18), 110);
    restored.closePosition(Date.UTC(2024, 3, 6, 12), 100);
    const loss = restored.getTrades()[1];
    // A new tax year: the loss is carried forward, not set against the gain.
    expect(loss.tax).toBe(0);
    expect(restored.getState().trackerState.taxState?.year).toBe(2024);

    expect(() =>
      createManagedSession(
        sessionOptions,
        {},
        { ...positionOptions, taxYearStart: { month: 13, day: 1 } },
      ),
    ).toThrow(/taxYearStart.month/);
  });

  it("settles the same year as the backtest clock with taxTimezoneOffsetMs", () => {
    const positionOptions: PositionManagerOptions = {
      capital: 100_000,
      sizing: { method: "fixed-fractional", fractionPercent: 50 },
      taxRate: 20,
      taxTimezoneOffsetMs: 9 * 3_600_000,
    };
    const session = createManagedSession(sessionOptions, {}, positionOptions);
    openAt(session, AUGUST, 100);
    // 2024-12-31 20:00 UTC is 2025 in JST.
    session.closePosition(Date.UTC(2024, 11, 31, 20), 110);
    expect(session.getState().trackerState.taxState?.year).toBe(2025);
  });
});
