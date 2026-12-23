/**
 * Tests for Signal Lifecycle Management (Feature 2)
 */
import { describe, expect, it } from "vitest";
import type { TradeSignal } from "../../types/trade-signal";
import { processSignalsBatch } from "../lifecycle/batch-adapter";
import { createSignalManager } from "../lifecycle/signal-manager";

function makeSignal(time: number, action: "BUY" | "SELL" = "BUY"): TradeSignal {
  return {
    id: `signal-${action}-${time}`,
    time,
    action,
    direction: action === "BUY" ? "LONG" : "SHORT",
    confidence: 70,
    reasons: [{ source: "test", name: "testSignal" }],
  };
}

describe("createSignalManager", () => {
  describe("basic operation", () => {
    it("passes through signals without options", () => {
      const manager = createSignalManager();
      const result = manager.onBar([makeSignal(1000)], 1000);
      expect(result.length).toBe(1);
    });

    it("tracks active count", () => {
      const manager = createSignalManager();
      manager.onBar([makeSignal(1000)], 1000);
      expect(manager.getActiveCount()).toBe(1);
    });
  });

  describe("cooldown", () => {
    it("suppresses duplicate signals within cooldown bars", () => {
      const manager = createSignalManager({ cooldown: { bars: 3 } });

      const r1 = manager.onBar([makeSignal(1000)], 1000);
      expect(r1.length).toBe(1);

      // Same signal on next bar - should be suppressed
      const r2 = manager.onBar([makeSignal(2000)], 2000);
      expect(r2.length).toBe(0);

      // Still within cooldown (bar 3, cooldown is 3)
      const r3 = manager.onBar([makeSignal(3000)], 3000);
      expect(r3.length).toBe(0);

      // After cooldown (bar 4)
      const r4 = manager.onBar([makeSignal(4000)], 4000);
      expect(r4.length).toBe(1);
    });

    it("allows different signals during cooldown", () => {
      const manager = createSignalManager({ cooldown: { bars: 5 } });

      manager.onBar([makeSignal(1000, "BUY")], 1000);
      const r2 = manager.onBar([makeSignal(2000, "SELL")], 2000);
      expect(r2.length).toBe(1); // Different signal, not suppressed
    });

    it("supports ms-based cooldown", () => {
      const manager = createSignalManager({ cooldown: { ms: 5000 } });

      manager.onBar([makeSignal(1000)], 1000);
      const r2 = manager.onBar([makeSignal(3000)], 3000);
      expect(r2.length).toBe(0); // Within 5000ms

      const r3 = manager.onBar([makeSignal(7000)], 7000);
      expect(r3.length).toBe(1); // After 5000ms
    });
  });

  describe("debounce", () => {
    it("requires N consecutive bars to activate", () => {
      const manager = createSignalManager({ debounce: { bars: 3 } });

      const r1 = manager.onBar([makeSignal(1000)], 1000);
      expect(r1.length).toBe(0); // Not enough consecutive

      const r2 = manager.onBar([makeSignal(2000)], 2000);
      expect(r2.length).toBe(0);

      const r3 = manager.onBar([makeSignal(3000)], 3000);
      expect(r3.length).toBe(1); // 3 consecutive bars
    });

    it("resets count when signal disappears", () => {
      const manager = createSignalManager({ debounce: { bars: 3 } });

      manager.onBar([makeSignal(1000)], 1000);
      manager.onBar([makeSignal(2000)], 2000);
      manager.onBar([], 3000); // Signal disappears
      manager.onBar([makeSignal(4000)], 4000);
      const r5 = manager.onBar([makeSignal(5000)], 5000);
      expect(r5.length).toBe(0); // Only 2 consecutive, not 3
    });

    it("debounce of 1 activates immediately", () => {
      const manager = createSignalManager({ debounce: { bars: 1 } });
      const r1 = manager.onBar([makeSignal(1000)], 1000);
      expect(r1.length).toBe(1);
    });
  });

  describe("expiry", () => {
    it("expires active signals after N bars", () => {
      const manager = createSignalManager({ expiry: { bars: 2 } });

      manager.onBar([makeSignal(1000)], 1000);
      expect(manager.getActiveCount()).toBe(1);

      manager.onBar([], 2000);
      expect(manager.getActiveCount()).toBe(1); // Not expired yet (1 bar)

      manager.onBar([], 3000);
      expect(manager.getActiveCount()).toBe(0); // Expired (2 bars)
    });

    it("expires signals based on ms", () => {
      const manager = createSignalManager({ expiry: { ms: 5000 } });

      manager.onBar([makeSignal(1000)], 1000);
      expect(manager.getActiveCount()).toBe(1);

      manager.onBar([], 5000);
      expect(manager.getActiveCount()).toBe(1); // 4000ms, not expired

      manager.onBar([], 7000);
      expect(manager.getActiveCount()).toBe(0); // 6000ms >= 5000ms
    });
  });

  describe("fill and cancel", () => {
    it("fills an active signal", () => {
      const manager = createSignalManager();
      const signals = manager.onBar([makeSignal(1000)], 1000);
      manager.fill(signals[0].id);

      const filled = manager.getSignals("FILLED");
      expect(filled.length).toBe(1);
      expect(manager.getActiveCount()).toBe(0);
    });

    it("cancels a signal", () => {
      const manager = createSignalManager();
      const signals = manager.onBar([makeSignal(1000)], 1000);
      manager.cancel(signals[0].id);

      const cancelled = manager.getSignals("CANCELLED");
      expect(cancelled.length).toBe(1);
    });
  });

  describe("custom signalKey", () => {
    it("uses custom key for deduplication", () => {
      const manager = createSignalManager({
        cooldown: { bars: 5 },
        signalKey: () => "same-key", // All signals treated as identical
      });

      const r1 = manager.onBar([makeSignal(1000, "BUY")], 1000);
      expect(r1.length).toBe(1);

      const r2 = manager.onBar([makeSignal(2000, "SELL")], 2000);
      expect(r2.length).toBe(0); // Suppressed because same key
    });
  });

  describe("state serialization", () => {
    it("serializes and restores state", () => {
      const manager = createSignalManager({ cooldown: { bars: 3 } });
      manager.onBar([makeSignal(1000)], 1000);

      const state = manager.getState();
      expect(state.barCount).toBe(1);
      expect(state.signals.length).toBe(1);

      // Restore from state
      const restored = createSignalManager({ cooldown: { bars: 3 } }, state);
      // Signal should still be in cooldown
      const r2 = restored.onBar([makeSignal(2000)], 2000);
      expect(r2.length).toBe(0); // Still in cooldown
    });

    /** A debounced BUY that became active on bar 2, and a pending SELL. */
    function savedMidway() {
      const options = { debounce: { bars: 2 }, expiry: { bars: 2 } };
      const manager = createSignalManager(options);
      const buy = makeSignal(1000, "BUY");
      const sell = makeSignal(2000, "SELL");
      manager.onBar([buy], 1000);
      manager.onBar([buy, sell], 2000);
      const saved = manager.getState();
      expect(saved.signals.map((s) => s.state)).toEqual(["ACTIVE", "PENDING"]);
      return { options, manager, buy, sell, saved, before: structuredClone(saved) };
    }

    it("keeps a saved state as it was while the manager runs on", () => {
      const { manager, buy, sell, saved, before } = savedMidway();
      manager.onBar([sell], 3000);
      manager.fill(buy.id);
      manager.cancel(sell.id);
      expect(manager.getSignals().map((s) => s.state)).toEqual(["FILLED", "CANCELLED"]);
      expect(saved).toEqual(before);
    });

    it("gives the same result each time one state is restored", () => {
      const { options, sell, saved, before } = savedMidway();
      const run = () => {
        const restored = createSignalManager(options, saved);
        const activated = [3000, 4000].map((time) => restored.onBar([sell], time).length);
        return { activated, states: restored.getSignals().map((s) => s.state) };
      };
      const first = run();
      expect(first).toEqual({ activated: [1, 0], states: ["EXPIRED", "ACTIVE", "PENDING"] });
      expect(saved).toEqual(before);
      expect(run()).toEqual(first);
    });
  });
});

describe("processSignalsBatch", () => {
  it("deduplicates signals in batch mode", () => {
    const signals = [
      makeSignal(1000),
      makeSignal(2000),
      makeSignal(3000),
      makeSignal(4000),
      makeSignal(5000),
    ];

    const filtered = processSignalsBatch(signals, { cooldown: { bars: 3 } });
    expect(filtered.length).toBe(2); // 1000 and 4000
  });

  it("returns all signals without options", () => {
    const signals = [makeSignal(1000), makeSignal(2000)];
    const filtered = processSignalsBatch(signals);
    expect(filtered.length).toBe(2);
  });

  it("handles empty array", () => {
    const result = processSignalsBatch([]);
    expect(result.length).toBe(0);
  });

  describe("with bars", () => {
    const DAY = 86_400_000;
    const bars = Array.from({ length: 80 }, (_, i) => ({ time: i * DAY }));

    function streamEveryBar(
      signalBars: number[],
      options: Parameters<typeof createSignalManager>[0],
    ) {
      const manager = createSignalManager(options);
      const out: TradeSignal[] = [];
      for (const bar of bars) {
        const index = bar.time / DAY;
        const incoming = signalBars.includes(index) ? [makeSignal(bar.time)] : [];
        out.push(...manager.onBar(incoming, bar.time));
      }
      return out.map((s) => s.time / DAY);
    }

    it("counts cooldown bars as bars of the data, not as signal occurrences", () => {
      const signalBars = [0, 20, 40, 60];
      const signals = signalBars.map((i) => makeSignal(i * DAY));
      const filtered = processSignalsBatch(signals, { cooldown: { bars: 3 } }, bars);
      expect(filtered.map((s) => s.time / DAY)).toEqual([0, 20, 40, 60]);
      expect(filtered.map((s) => s.time / DAY)).toEqual(
        streamEveryBar(signalBars, { cooldown: { bars: 3 } }),
      );
      // Same answer as the equivalent time-based cooldown
      const byMs = processSignalsBatch(signals, { cooldown: { ms: 3 * DAY } }, bars);
      expect(byMs.map((s) => s.time / DAY)).toEqual([0, 20, 40, 60]);
    });

    it("still suppresses a repeat inside the cooldown window", () => {
      const signalBars = [0, 2, 3, 10];
      const signals = signalBars.map((i) => makeSignal(i * DAY));
      const filtered = processSignalsBatch(signals, { cooldown: { bars: 3 } }, bars);
      expect(filtered.map((s) => s.time / DAY)).toEqual([0, 3, 10]);
      expect(filtered.map((s) => s.time / DAY)).toEqual(
        streamEveryBar(signalBars, { cooldown: { bars: 3 } }),
      );
    });

    it("counts a signal between bars at the last bar at or before it", () => {
      const tenBars = Array.from({ length: 30 }, (_, i) => ({ time: i * 10 }));
      const signals = [makeSignal(200), makeSignal(205), makeSignal(210)];
      // 205 falls on bar 200, so 210 is one bar after the first activation
      const filtered = processSignalsBatch(signals, { cooldown: { bars: 2 } }, tenBars);
      expect(filtered.map((s) => s.time)).toEqual([200]);
      // Two bars later the cooldown is over
      const later = processSignalsBatch(
        [makeSignal(200), makeSignal(205), makeSignal(220)],
        { cooldown: { bars: 2 } },
        tenBars,
      );
      expect(later.map((s) => s.time)).toEqual([200, 220]);
    });

    it("counts signals that land on the same bar once", () => {
      const tenBars = Array.from({ length: 30 }, (_, i) => ({ time: i * 10 }));
      // 200 and 205 both fall on bar 200: one bar, not two consecutive ones
      const debounced = processSignalsBatch(
        [makeSignal(200), makeSignal(205)],
        { debounce: { bars: 2 } },
        tenBars,
      );
      expect(debounced).toEqual([]);
      // Without settings, only the first of them is returned
      const plain = processSignalsBatch([makeSignal(200), makeSignal(205)], {}, tenBars);
      expect(plain.map((s) => s.time)).toEqual([200]);
      // Different signals on the same bar are both kept
      const both = processSignalsBatch(
        [makeSignal(200, "BUY"), makeSignal(205, "SELL")],
        {},
        tenBars,
      );
      expect(both.map((s) => s.time)).toEqual([200, 205]);
    });

    it("counts every signal after the last bar at the last bar", () => {
      const tenBars = Array.from({ length: 30 }, (_, i) => ({ time: i * 10 }));
      const filtered = processSignalsBatch(
        [makeSignal(5000), makeSignal(9999)],
        { cooldown: { bars: 3 } },
        tenBars,
      );
      expect(filtered.map((s) => s.time)).toEqual([5000]);
    });

    it("counts a signal before the first bar at the first bar", () => {
      const tenBars = Array.from({ length: 30 }, (_, i) => ({ time: 100 + i * 10 }));
      const filtered = processSignalsBatch(
        [makeSignal(50), makeSignal(100), makeSignal(110)],
        { cooldown: { bars: 2 } },
        tenBars,
      );
      expect(filtered.map((s) => s.time)).toEqual([50]);
    });

    it("returns the same signals whatever the expiry", () => {
      const signals = [0, 1, 5, 9].map((i) => makeSignal(i * DAY));
      const base = processSignalsBatch(signals, {}, bars);
      expect(processSignalsBatch(signals, { expiry: { bars: 1 } }, bars)).toEqual(base);
      expect(processSignalsBatch(signals, { expiry: { bars: 1000 } }, bars)).toEqual(base);
    });

    it("requires debounce bars to be consecutive bars of the data", () => {
      const signals = [makeSignal(0), makeSignal(50 * DAY)];
      const filtered = processSignalsBatch(signals, { debounce: { bars: 2 } }, bars);
      expect(filtered).toEqual([]);
      expect(streamEveryBar([0, 50], { debounce: { bars: 2 } })).toEqual([]);

      const consecutive = [makeSignal(10 * DAY), makeSignal(11 * DAY)];
      const activated = processSignalsBatch(consecutive, { debounce: { bars: 2 } }, bars);
      expect(activated.map((s) => s.time / DAY)).toEqual([11]);
    });
  });

  it("groups signals at same time", () => {
    const signals = [
      makeSignal(1000, "BUY"),
      makeSignal(1000, "SELL"), // Same time, different signal
    ];
    const filtered = processSignalsBatch(signals);
    expect(filtered.length).toBe(2);
  });
});
