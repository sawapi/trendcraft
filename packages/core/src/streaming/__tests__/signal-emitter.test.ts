import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../types";
import type { TradeSignal } from "../../types/trade-signal";
import { crossOver } from "../conditions/cross";
import { createTradingSession } from "../session";
import { createSignalEmitter } from "../signal-emitter";
import type { PipelineOptions, Trade } from "../types";

const INTERVAL = 60_000;

/** An indicator whose value is the bar's close. */
function closeIndicator() {
  let count = 0;
  return {
    next(candle: NormalizedCandle) {
      count++;
      return { time: candle.time, value: candle.close };
    },
    peek(candle: NormalizedCandle) {
      return { time: candle.time, value: candle.close };
    },
    getState() {
      return { count };
    },
    get count() {
      return count;
    },
    get isWarmedUp() {
      return count > 0;
    },
  };
}

/** An indicator whose value is how many candles it has taken. */
function countIndicator() {
  let count = 0;
  return {
    next(candle: NormalizedCandle) {
      count++;
      return { time: candle.time, value: count };
    },
    peek(candle: NormalizedCandle) {
      return { time: candle.time, value: count + 1 };
    },
    getState() {
      return { count };
    },
    get count() {
      return count;
    },
    get isWarmedUp() {
      return count > 0;
    },
  };
}

/** An indicator that always reports the same value. */
function constantIndicator(value: number) {
  let count = 0;
  return {
    next(candle: NormalizedCandle) {
      count++;
      return { time: candle.time, value };
    },
    peek(candle: NormalizedCandle) {
      return { time: candle.time, value };
    },
    getState() {
      return { count };
    },
    get count() {
      return count;
    },
    get isWarmedUp() {
      return count > 0;
    },
  };
}

function pipelineOptions(): PipelineOptions {
  return {
    indicators: [
      { name: "fast", create: () => closeIndicator() },
      { name: "slow", create: () => constantIndicator(100) },
      { name: "n", create: () => countIndicator() },
    ],
    entry: crossOver("fast", "slow"),
  };
}

// One trade per minute: closes below 100, then above it from the 5th bar on.
const PRICES = [96, 97, 98, 99, 101, 102, 103, 104];
const TRADES: Trade[] = PRICES.map((price, i) => ({ time: i * INTERVAL, price, volume: 1 }));

describe("createSignalEmitter", () => {
  it("calls onSignal on the bar a crossOver entry fires", () => {
    const options = pipelineOptions();
    const signals: TradeSignal[] = [];
    const emitter = createSignalEmitter({
      intervalMs: INTERVAL,
      pipeline: options,
      onSignal: (s) => signals.push(s),
    });
    const entries: number[] = [];
    for (const t of TRADES) {
      for (const e of emitter.onTrade(t)) if (e.type === "entry") entries.push(e.candle.time);
    }
    for (const e of emitter.close()) if (e.type === "entry") entries.push(e.candle.time);

    expect(entries).toEqual([4 * INTERVAL]);
    expect(signals.map((s) => [s.action, s.time])).toEqual([["BUY", 4 * INTERVAL]]);
  });

  it("emits the same events as a trading session with the same options", () => {
    const emitter = createSignalEmitter({
      intervalMs: INTERVAL,
      pipeline: pipelineOptions(),
      onSignal: () => {},
    });
    const session = createTradingSession({ intervalMs: INTERVAL, pipeline: pipelineOptions() });
    for (const t of TRADES) {
      expect(emitter.onTrade(t)).toEqual(session.onTrade(t));
    }
    expect(emitter.close()).toEqual(session.close());
  });

  it("gives onSignal a snapshot of its own", () => {
    const signals: TradeSignal[] = [];
    const emitter = createSignalEmitter({
      intervalMs: INTERVAL,
      pipeline: pipelineOptions(),
      onSignal: (s) => {
        signals.push(s);
        (s.metadata?.snapshot as Record<string, unknown>).fast = -1;
      },
    });
    const events = TRADES.flatMap((t) => emitter.onTrade(t));
    const entry = events.find((e) => e.type === "entry");
    expect(signals).toHaveLength(1);
    expect(entry?.type === "entry" && entry.snapshot.fast).toBe(101);
  });

  it("feeds the warm-up candles to the indicators once", () => {
    const warmUp: NormalizedCandle[] = [95, 96].map((close, i) => ({
      time: (i - 2) * INTERVAL,
      open: close,
      high: close,
      low: close,
      close,
      volume: 1,
    }));
    const signals: TradeSignal[] = [];
    const emitter = createSignalEmitter({
      intervalMs: INTERVAL,
      pipeline: pipelineOptions(),
      warmUp,
      onSignal: (s) => signals.push(s),
    });
    for (const t of TRADES) emitter.onTrade(t);
    emitter.close();
    expect(signals.map((s) => s.time)).toEqual([4 * INTERVAL]);
    // Two warm-up candles and the five bars up to the cross, each counted once.
    expect(signals[0].metadata?.snapshot).toEqual({ fast: 101, slow: 100, n: 7 });
  });
});
