/**
 * The documented `create` form for pipeline indicators restores the state it
 * is given. These tests show why: resuming from `fromState` continues the
 * indicator only when `create` passes that state on.
 */
import { describe, expect, it } from "vitest";
import { createSma, restoreState } from "../../indicators/incremental";
import type { NormalizedCandle } from "../../types";
import { createStreamingMtf } from "../mtf";
import { createPipeline } from "../pipeline";
import { createTradingSession } from "../session";
import type { PipelineIndicatorConfig } from "../types";

const MIN = 60_000;

function candle(i: number): NormalizedCandle {
  const close = 100 + i;
  return { time: i * MIN, open: close, high: close + 1, low: close - 1, close, volume: 10 };
}

/** The documented form: the saved state is passed on to the indicator. */
const restoring: PipelineIndicatorConfig = {
  name: "sma5",
  create: (s) => createSma({ period: 5 }, restoreState(s)),
};

/** A form that discards the saved state: the indicator starts over. */
const discarding: PipelineIndicatorConfig = {
  name: "sma5",
  create: () => createSma({ period: 5 }),
};

describe("create restores the state passed when resuming from fromState", () => {
  it("createPipeline continues the indicator with the restoring create", () => {
    const first = createPipeline({ indicators: [restoring] });
    for (let i = 0; i < 10; i++) first.next(candle(i));
    const state = first.getState();

    // Continuous SMA(5) at candle 10 = mean(closes 106..110) = 108
    const resumed = createPipeline({ indicators: [restoring] }, state);
    expect(resumed.next(candle(10)).snapshot.sma5).toBe(108);

    const restarted = createPipeline({ indicators: [discarding] }, state);
    expect(restarted.next(candle(10)).snapshot.sma5).toBeNull();
  });

  it("createStreamingMtf continues the indicator with the restoring create", () => {
    const options = (config: PipelineIndicatorConfig) => ({
      timeframes: [{ intervalMs: 5 * MIN, indicators: [config] }],
    });
    const run = (config: PipelineIndicatorConfig) => {
      const first = createStreamingMtf(options(config));
      // 30 one-minute candles complete six 5-minute periods
      for (let i = 0; i < 30; i++) first.next(candle(i));
      const resumed = createStreamingMtf(options(config), first.getState());
      return resumed.next(candle(30))["5m"].sma5;
    };

    const continuous = createStreamingMtf(options(restoring));
    let expected: unknown;
    for (let i = 0; i <= 30; i++) expected = continuous.next(candle(i))["5m"].sma5;
    expect(expected).toEqual(expect.any(Number));

    expect(run(restoring)).toBe(expected);
    expect(run(discarding)).toBeNull();
  });

  it("createStreamingMtf peek() matches next() at a period change only with the restoring create", () => {
    const peekAndNext = (config: PipelineIndicatorConfig) => {
      const mtf = createStreamingMtf({
        timeframes: [{ intervalMs: 5 * MIN, indicators: [config] }],
      });
      for (let i = 0; i < 30; i++) mtf.next(candle(i));
      // candle 30 opens a new 5-minute period and completes the one before
      const peeked = mtf.peek(candle(30))["5m"].sma5;
      return { peeked, next: mtf.next(candle(30))["5m"].sma5 };
    };

    const restored = peekAndNext(restoring);
    expect(restored.peeked).toBe(restored.next);

    const discarded = peekAndNext(discarding);
    expect(discarded.peeked).not.toBe(discarded.next);
  });

  it("createTradingSession continues the indicator with the restoring create", () => {
    const run = (config: PipelineIndicatorConfig) => {
      const options = {
        intervalMs: MIN,
        emitPartial: true,
        pipeline: { indicators: [config] },
        warmUp: Array.from({ length: 10 }, (_, i) => candle(i)),
      };
      const first = createTradingSession(options);
      const resumed = createTradingSession(options, first.getState());
      const events = resumed.onTrade({ time: 10 * MIN, price: 110, volume: 1 });
      const partial = events.find((e) => e.type === "partial");
      return partial?.type === "partial" ? partial.snapshot.sma5 : undefined;
    };

    expect(run(restoring)).toBe(108);
    expect(run(discarding)).toBeNull();
  });
});
