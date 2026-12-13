import { describe, expect, it } from "vitest";
import { createSma } from "../../indicators/incremental/moving-average/sma";
import { restoreState } from "../../indicators/incremental/types";
import { createObv } from "../../indicators/incremental/volume/obv";
import type { NormalizedCandle } from "../../types";
import { createCandleAggregator } from "../candle-aggregator";
import { createCandleResampler } from "../candle-resampler";
import { createLiveCandle } from "../live-candle";
import { createStreamingMtf } from "../mtf";
import type { Trade } from "../types";

const MIN = 60_000;

function trade(time: number, price: number, volume = 1): Trade {
  return { time, price, volume };
}

function bar(time: number, close: number, volume = 100): NormalizedCandle {
  return { time, open: close, high: close + 1, low: close - 1, close, volume };
}

describe("createCandleAggregator with late trades", () => {
  it("ignores a trade from a period that has already been completed", () => {
    const agg = createCandleAggregator({ intervalMs: MIN });
    const completed: NormalizedCandle[] = [];
    for (const t of [trade(14 * MIN, 100), trade(15 * MIN, 110), trade(14 * MIN + 30_000, 90)]) {
      const c = agg.addTrade(t);
      if (c) completed.push(c);
    }
    // The 14-minute candle was completed once, by the 15-minute trade.
    expect(completed.map((c) => c.time)).toEqual([14 * MIN]);
    expect(agg.getCurrentCandle()).toEqual({
      time: 15 * MIN,
      open: 110,
      high: 110,
      low: 110,
      close: 110,
      volume: 1,
    });
    // The next period completes the 15-minute candle, not a rebuilt 14-minute one.
    expect(agg.addTrade(trade(16 * MIN, 120))?.time).toBe(15 * MIN);
  });

  it("ignores a late trade after a flush", () => {
    const agg = createCandleAggregator({ intervalMs: MIN });
    agg.addTrade(trade(5 * MIN, 100));
    agg.flush();
    expect(agg.addTrade(trade(4 * MIN, 90))).toBeNull();
    expect(agg.getCurrentCandle()).toBeNull();
  });

  it("keeps the close of the latest trade when an earlier one of the same period arrives late", () => {
    const agg = createCandleAggregator({ intervalMs: MIN });
    agg.addTrade(trade(10_000, 100, 1));
    agg.addTrade(trade(40_000, 105, 1));
    agg.addTrade(trade(20_000, 95, 2));
    expect(agg.getCurrentCandle()).toEqual({
      time: 0,
      open: 100,
      high: 105,
      low: 95,
      close: 105,
      volume: 4,
    });
  });

  it("carries the latest trade time through its state", () => {
    const agg = createCandleAggregator({ intervalMs: MIN });
    agg.addTrade(trade(5 * MIN, 100));
    agg.addTrade(trade(6 * MIN + 30_000, 101));
    const restored = createCandleAggregator({ intervalMs: MIN }, agg.getState());
    expect(restored.addTrade(trade(5 * MIN + 1, 90))).toBeNull();
    restored.addTrade(trade(6 * MIN + 10_000, 99));
    expect(restored.getCurrentCandle()?.close).toBe(101);
  });
});

describe("createCandleResampler with late or repeated candles", () => {
  it("ignores a candle that is not later than the last one it took", () => {
    const r = createCandleResampler({ targetIntervalMs: 5 * MIN });
    const out: NormalizedCandle[] = [];
    for (const c of [bar(0, 10), bar(MIN, 11), bar(MIN, 11), bar(5 * MIN, 12), bar(4 * MIN, 9)]) {
      const done = r.addCandle(c);
      if (done) out.push(done);
    }
    // One 0-minute candle from the first two bars: the repeat did not add volume.
    expect(out).toEqual([{ time: 0, open: 10, high: 12, low: 9, close: 11, volume: 200 }]);
    expect(r.getCurrentCandle()).toEqual({ ...bar(5 * MIN, 12), time: 5 * MIN });
  });
});

describe("createLiveCandle with a resent or late completed candle", () => {
  function live() {
    return createLiveCandle({
      indicators: [
        { name: "sma3", create: (s) => createSma({ period: 3 }, restoreState(s)) },
        { name: "obv", create: (s) => createObv({}, restoreState(s)) },
      ],
    });
  }

  const BARS = [bar(0, 10, 100), bar(1, 12, 150), bar(2, 11, 50), bar(3, 13.5, 200)];

  it("advances the indicators once per candle time", () => {
    const resent = live();
    const times: number[] = [];
    resent.on("candleComplete", ({ candle }) => times.push(candle.time));
    for (const c of [BARS[0], BARS[1], BARS[2], BARS[2], BARS[3]]) resent.addCandle(c);

    const clean = live();
    for (const c of BARS) clean.addCandle(c);

    expect(times).toEqual([0, 1, 2, 3]);
    expect(resent.completedCandles.map((c) => c.time)).toEqual([0, 1, 2, 3]);
    expect(resent.snapshot).toEqual(clean.snapshot);
  });

  it("ignores a completed or partial candle older than the last completed one", () => {
    const l = live();
    for (const c of BARS.slice(0, 3)) l.addCandle(c);
    const before = l.snapshot;
    let events = 0;
    l.on("candleComplete", () => events++);
    l.on("tick", () => events++);
    l.addCandle(bar(1, 99));
    l.addCandle(bar(2, 99), { partial: true });
    expect(events).toBe(0);
    expect(l.snapshot).toEqual(before);
    expect(l.completedCandles.map((c) => c.time)).toEqual([0, 1, 2]);
  });
});

describe("createStreamingMtf with a repeated candle", () => {
  it("does not count a repeated lower-timeframe candle twice", () => {
    const m = createStreamingMtf({
      timeframes: [
        {
          intervalMs: 5 * MIN,
          indicators: [{ name: "obv", create: (s) => createObv({}, restoreState(s)) }],
        },
      ],
    });
    const once = createStreamingMtf({
      timeframes: [
        {
          intervalMs: 5 * MIN,
          indicators: [{ name: "obv", create: (s) => createObv({}, restoreState(s)) }],
        },
      ],
    });
    const seq = [bar(0, 10), bar(5 * MIN, 12), bar(6 * MIN, 13), bar(10 * MIN, 9)];
    for (const c of seq) once.next(c);
    for (const c of [seq[0], seq[1], seq[2], seq[2], seq[3]]) m.next(c);
    const [got] = m.getState().timeframes;
    const [want] = once.getState().timeframes;
    expect(got.indicatorStates).toEqual(want.indicatorStates);
    expect({ ...got.resamplerState, ignoredInputs: 0 }).toEqual(want.resamplerState);
    expect(got.resamplerState.ignoredInputs).toBe(1);
  });
});

describe("flush() closes the period it returns", () => {
  it("does not let a later trade of the flushed period reopen it", () => {
    const agg = createCandleAggregator({ intervalMs: MIN });
    agg.addTrade(trade(10, 100));
    expect(agg.flush()?.time).toBe(0);
    expect(agg.addTrade(trade(20, 101))).toBeNull();
    expect(agg.flush()).toBeNull();
    expect(agg.getState().ignoredInputs).toBe(1);
    // The next period is taken as usual.
    agg.addTrade(trade(MIN, 102));
    expect(agg.flush()?.time).toBe(MIN);
  });

  it("does not let a later candle of the flushed period reopen it in the resampler", () => {
    const r = createCandleResampler({ targetIntervalMs: 5 * MIN });
    r.addCandle(bar(0, 10));
    expect(r.flush()?.time).toBe(0);
    expect(r.addCandle(bar(MIN, 11))).toBeNull();
    expect(r.flush()).toBeNull();
    expect(r.getState().ignoredInputs).toBe(1);
  });
});

describe("ignored inputs are counted", () => {
  it("counts the trades the aggregator ignores", () => {
    const agg = createCandleAggregator({ intervalMs: MIN });
    agg.addTrade(trade(14 * MIN, 100));
    agg.addTrade(trade(15 * MIN, 110));
    agg.addTrade(trade(14 * MIN + 30_000, 90));
    agg.addTrade(trade(13 * MIN, 90));
    expect(agg.getState().ignoredInputs).toBe(2);
    const restored = createCandleAggregator({ intervalMs: MIN }, agg.getState());
    restored.addTrade(trade(MIN, 1));
    expect(restored.getState().ignoredInputs).toBe(3);
  });

  it("counts the candles the resampler ignores", () => {
    const r = createCandleResampler({ targetIntervalMs: 5 * MIN });
    for (const c of [bar(0, 10), bar(MIN, 11), bar(MIN, 11), bar(0, 9)]) r.addCandle(c);
    expect(r.getState().ignoredInputs).toBe(2);
  });

  it("counts the candles and trades LiveCandle ignores", () => {
    const l = createLiveCandle({ intervalMs: MIN, indicators: [] });
    l.addCandle(bar(0, 10));
    l.addCandle(bar(0, 10));
    l.addCandle(bar(0, 10), { partial: true });
    expect(l.getState().ignoredInputs).toBe(2);
  });
});

describe("LiveCandle ticks in the period of the last history candle", () => {
  function hist() {
    return createLiveCandle({
      intervalMs: MIN,
      history: [bar(0, 10), bar(MIN, 12)],
      indicators: [{ name: "obv", create: (s) => createObv({}, restoreState(s)) }],
    });
  }

  it("does not complete that period again", () => {
    const l = hist();
    const completed: number[] = [];
    let ticks = 0;
    l.on("candleComplete", ({ candle }) => completed.push(candle.time));
    l.on("tick", () => ticks++);
    l.addTick(trade(MIN + 10, 50, 1000));
    l.addTick(trade(2 * MIN + 10, 13, 5));
    expect(completed).toEqual([]);
    // Only the tick of the new period is shown.
    expect(ticks).toBe(1);
    expect(l.candle?.time).toBe(2 * MIN);
    expect(l.getState().ignoredInputs).toBe(1);
  });

  it("gives the same values as a feed that starts after it", () => {
    const a = hist();
    a.addTick(trade(MIN + 10, 50, 1000));
    a.addTick(trade(2 * MIN + 10, 13, 5));
    a.addTick(trade(3 * MIN + 10, 14, 5));
    const b = hist();
    b.addTick(trade(2 * MIN + 10, 13, 5));
    b.addTick(trade(3 * MIN + 10, 14, 5));
    expect(a.snapshot).toEqual(b.snapshot);
    expect(a.completedCandles).toEqual(b.completedCandles);
  });
});

describe("LiveCandle partial candles in candle mode", () => {
  it("ignores a partial candle earlier than the forming one", () => {
    const l = createLiveCandle({ history: [bar(0, 10)], indicators: [] });
    let ticks = 0;
    l.on("tick", () => ticks++);
    l.addCandle(bar(3 * MIN, 13), { partial: true });
    l.addCandle(bar(2 * MIN, 12), { partial: true });
    expect(l.candle?.time).toBe(3 * MIN);
    expect(ticks).toBe(1);
    expect(l.getState().ignoredInputs).toBe(1);
    // An update of the same forming candle is still taken.
    l.addCandle(bar(3 * MIN, 14), { partial: true });
    expect(l.candle?.close).toBe(14);
  });
});
