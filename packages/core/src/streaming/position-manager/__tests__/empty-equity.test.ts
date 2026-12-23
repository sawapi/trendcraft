import { describe, expect, it } from "vitest";
import { createManagedSession } from "../managed-session";
import type { PositionSizingConfig } from "../types";

const always = { type: "preset" as const, name: "always", evaluate: () => true };
const never = { type: "preset" as const, name: "never", evaluate: () => false };

describe("a managed session with no equity left", () => {
  it.each<PositionSizingConfig>([
    { method: "full-capital" },
    { method: "fixed-fractional", fractionPercent: 100 },
    { method: "risk-based", riskPercent: 5 },
    { method: "atr-based", riskPercent: 5, atrKey: "atr", atrMultiplier: 1 },
  ])("blocks entries with $method sizing", (sizing) => {
    const atr = {
      name: "atr",
      create: () => ({
        next: () => ({ value: 5 }),
        peek: () => ({ value: 5 }),
        getState: () => ({}),
      }),
    };
    const session = createManagedSession(
      { intervalMs: 1000, pipeline: { indicators: [atr], entry: always, exit: never } },
      {},
      { capital: 100_000, direction: "short", stopLoss: 5, sizing },
    );
    const at = (time: number, price: number) =>
      session.onTrade({ time, price, volume: 1 }).map((e) => e.type);
    at(0, 100);
    expect(at(1000, 300)).toEqual(["candle", "entry", "position-opened"]);
    // The short from 100 gapped through its stop to 300 and lost twice the equity.
    expect(at(2000, 300)).toEqual(["candle", "position-closed", "blocked"]);
    expect(session.getAccount().equity).toBeLessThan(0);
    expect(at(3000, 300)).toEqual(["candle", "blocked"]);
  });

  it("blocks entries at an equity of exactly zero", () => {
    const session = createManagedSession(
      { intervalMs: 1000, pipeline: { indicators: [], entry: always, exit: never } },
      {},
      { capital: 100_000, direction: "short", stopLoss: 5 },
    );
    session.onTrade({ time: 0, price: 100, volume: 1 });
    session.onTrade({ time: 1000, price: 200, volume: 1 });
    const events = session.onTrade({ time: 2000, price: 200, volume: 1 });
    expect(session.getAccount().equity).toBe(0);
    expect(events.map((e) => e.type)).toEqual(["candle", "position-closed", "blocked"]);
    expect(events[2]).toMatchObject({ reason: "No equity left to size a position (equity 0)" });
  });
});
