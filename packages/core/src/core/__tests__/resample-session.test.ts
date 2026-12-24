/**
 * Periods cut by a trading session, in batch, streaming and multi-timeframe
 * use, and the periods cut in UTC without one.
 */

import { describe, expect, it } from "vitest";
import { runBacktest } from "../../backtest";
import { defineSession, type SessionDefinition } from "../../indicators/session/session-definition";
import { createCandleAggregator } from "../../streaming/candle-aggregator";
import { createCandleResampler } from "../../streaming/candle-resampler";
import { createLiveCandle } from "../../streaming/live-candle";
import { createStreamingMtf } from "../../streaming/mtf";
import type { NormalizedCandle, Timeframe } from "../../types";
import { createMtfContext } from "../mtf-context";
import { getPeriodStart, resample } from "../resample";
import { TrendCraft } from "../trendcraft";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const NYSE: SessionDefinition = {
  ...defineSession("NYSE", 9, 30, 16, 0),
  timezone: "America/New_York",
};
const TOKYO: SessionDefinition = {
  ...defineSession("Tokyo", 9, 0, 15, 30),
  timezone: "Asia/Tokyo",
  breaks: [{ startHour: 11, startMinute: 30, endHour: 12, endMinute: 30 }],
};
/** Opens the evening before the trading day. */
const FUTURES: SessionDefinition = {
  ...defineSession("Futures", 18, 0, 17, 0),
  timezone: "America/New_York",
};

/** Bars of `step` ms over [from, to), each with a volume of 1. */
function bars(from: string, to: string, step: number): NormalizedCandle[] {
  const out: NormalizedCandle[] = [];
  for (let time = Date.parse(from); time < Date.parse(to); time += step) {
    const price = 100 + (out.length % 7);
    out.push({ time, open: price, high: price + 1, low: price - 1, close: price, volume: 1 });
  }
  return out;
}

/** "MM-DDTHH:MM xN": the start of each candle and how many bars it holds. */
const summary = (candles: NormalizedCandle[]) =>
  candles.map((c) => `${new Date(c.time).toISOString().slice(5, 16)} x${c.volume}`);

function stream(
  candles: NormalizedCandle[],
  targetIntervalMs: number,
  session?: SessionDefinition,
) {
  const resampler = createCandleResampler({ targetIntervalMs, session });
  const out = candles.map((c) => resampler.addCandle(c));
  return [...out, resampler.flush()].filter((c) => c !== null);
}

describe("resample with a session", () => {
  it("counts hours from the open, in winter and in summer", () => {
    const winter = bars("2024-01-17T00:00Z", "2024-01-18T00:00Z", 30 * MINUTE);
    const summer = bars("2024-07-17T00:00Z", "2024-07-18T00:00Z", 30 * MINUTE);
    expect(summary(resample(winter, "4h", { session: NYSE }))).toEqual([
      "01-17T14:30 x8",
      "01-17T18:30 x5",
    ]);
    expect(summary(resample(summer, "4h", { session: NYSE }))).toEqual([
      "07-17T13:30 x8",
      "07-17T17:30 x5",
    ]);
  });

  it("starts a new period after a break and leaves the break out", () => {
    const day = bars("2024-01-17T00:00Z", "2024-01-17T08:00Z", 30 * MINUTE);
    expect(summary(resample(day, "1h", { session: TOKYO }))).toEqual([
      "01-17T00:00 x2",
      "01-17T01:00 x2",
      "01-17T02:00 x1",
      "01-17T03:30 x2",
      "01-17T04:30 x2",
      "01-17T05:30 x2",
    ]);
    expect(summary(resample(day, "1d", { session: TOKYO }))).toEqual(["01-17T00:00 x11"]);
  });

  it("puts an overnight session in the day it ends on", () => {
    // Sunday 2024-03-31 18:00 New York opens Monday's trading day, April 1.
    const candles = bars("2024-03-31T22:00Z", "2024-04-02T21:00Z", HOUR);
    expect(summary(resample(candles, "1d", { session: FUTURES }))).toEqual([
      "03-31T22:00 x23",
      "04-01T22:00 x23",
    ]);
    expect(resample(candles, "1w", { session: FUTURES })).toHaveLength(1);
    expect(resample(candles, "1M", { session: FUTURES })).toHaveLength(1);
  });

  it("keeps a session that ends at midnight in its own day", () => {
    const late = defineSession("Late", 8, 0, 0, 0);
    const candles = bars("2024-01-29T00:00Z", "2024-02-02T00:00Z", HOUR);
    expect(summary(resample(candles, "1M", { session: late }))).toEqual([
      "01-29T08:00 x48",
      "02-01T08:00 x16",
    ]);
  });

  it("does not join the two passes of the hour repeated in autumn", () => {
    const allDay = { ...defineSession("All day", 0, 0, 23, 59), timezone: "America/New_York" };
    const candles = bars("2024-11-03T04:00Z", "2024-11-03T08:00Z", 15 * MINUTE);
    const candlesOf30 = resample(candles, { value: 30, unit: "minute" }, { session: allDay });
    expect(candlesOf30.map((c) => c.volume)).toEqual(Array(8).fill(2));
    expect(stream(candles, 30 * MINUTE, allDay)).toEqual(candlesOf30);
  });

  it("gives the same periods from the fluent and the multi-timeframe API", () => {
    const candles = bars("2024-01-17T00:00Z", "2024-01-19T00:00Z", 30 * MINUTE);
    const expected = resample(candles, "4h", { session: NYSE });
    expect(TrendCraft.from(candles).resample("4h", { session: NYSE }).candles).toEqual(expected);
    const context = createMtfContext(candles, ["4h"], { session: NYSE });
    expect(context.datasets.get("4h")?.candles).toEqual(expected);
  });

  it("rejects an invalid session", () => {
    const candles = bars("2024-01-17T00:00Z", "2024-01-17T01:00Z", HOUR);
    expect(() => resample(candles, "4h", { session: { ...NYSE, startHour: 25 } })).toThrow(
      "session.startHour",
    );
  });
});

describe("streaming with a session", () => {
  it.each([
    ["NYSE", NYSE],
    ["Tokyo", TOKYO],
    ["Futures", FUTURES],
  ])("gives the candles of resample(): %s", (_name, session) => {
    // Covers the change to daylight saving time on 2024-03-10.
    const candles = bars("2024-02-26T00:00Z", "2024-03-25T00:00Z", 30 * MINUTE);
    const cases: [number, Timeframe][] = [
      [90 * MINUTE, { value: 90, unit: "minute" }],
      [4 * HOUR, { value: 4, unit: "hour" }],
      [DAY, { value: 1, unit: "day" }],
      [7 * DAY, { value: 1, unit: "week" }],
    ];
    for (const [ms, timeframe] of cases) {
      const values = (list: NormalizedCandle[]) => list.map(({ time: _time, ...rest }) => rest);
      expect(values(stream(candles, ms, session))).toEqual(
        values(resample(candles, timeframe, { session })),
      );
    }
  });

  it("goes on from a saved state", () => {
    const candles = bars("2024-01-17T00:00Z", "2024-01-20T00:00Z", 30 * MINUTE);
    const options = { targetIntervalMs: 4 * HOUR, session: NYSE };
    const whole = stream(candles, options.targetIntervalMs, NYSE);
    for (let cut = 1; cut < candles.length; cut++) {
      const first = createCandleResampler(options);
      const head = candles.slice(0, cut).map((c) => first.addCandle(c));
      const second = createCandleResampler(options, JSON.parse(JSON.stringify(first.getState())));
      const tail = candles.slice(cut).map((c) => second.addCandle(c));
      expect([...head, ...tail, second.flush()].filter((c) => c !== null)).toEqual(whole);
    }
  });

  it("peek() of a multi-timeframe context matches next()", () => {
    const mtf = createStreamingMtf({
      timeframes: [
        {
          intervalMs: 4 * HOUR,
          session: NYSE,
          indicators: [
            {
              name: "last",
              create: (state) => {
                let close = (state as number | undefined) ?? null;
                return {
                  next: (c) => {
                    close = c.close;
                    return { value: close };
                  },
                  peek: (c) => ({ value: [close, c.open, c.high, c.close, c.volume] }),
                  getState: () => close,
                };
              },
            },
          ],
        },
      ],
    });
    for (const candle of bars("2024-01-17T14:30Z", "2024-01-20T00:00Z", 30 * MINUTE)) {
      const peeked = mtf.peek(candle);
      expect(peeked).toEqual(mtf.next(candle));
    }
  });
});

describe("createStreamingMtf with a session", () => {
  const indicators = [
    {
      name: "close",
      create: () => ({
        next: (c: NormalizedCandle) => ({ value: c.close }),
        peek: (c: NormalizedCandle) => ({ value: c.close }),
        getState: () => null,
      }),
    },
  ];

  it("gives null before the first candle inside the session", () => {
    const mtf = createStreamingMtf({
      timeframes: [{ intervalMs: 4 * HOUR, session: NYSE, indicators }],
    });
    const [early, first] = bars("2024-01-17T14:00Z", "2024-01-17T15:00Z", 30 * MINUTE);
    expect(mtf.peek(early)).toEqual({ "4h": { close: null } });
    expect(mtf.next(early)).toEqual({ "4h": { close: null } });
    expect(mtf.next(first)).toEqual({ "4h": { close: first.close } });
  });

  it("rejects two timeframes with one interval", () => {
    const timeframe = { intervalMs: 4 * HOUR, indicators };
    expect(() =>
      createStreamingMtf({ timeframes: [timeframe, { ...timeframe, session: NYSE }] }),
    ).toThrow("intervalMs");
  });
});

describe("a week saved half built when weeks started on Thursday", () => {
  // Thursday 2024-01-04 to Saturday, then a trade a day from Sunday.
  const saved = {
    intervalMs: 7 * DAY,
    currentPeriodStart: Date.parse("2024-01-04T00:00Z"),
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 3,
    lastTradeTime: Date.parse("2024-01-06T00:00Z"),
  };
  const trades = bars("2024-01-07T00:00Z", "2024-01-17T00:00Z", DAY).map((c) => ({
    time: c.time,
    price: c.close,
    volume: 1,
  }));

  it("runs to the next Monday in the aggregator", () => {
    const aggregator = createCandleAggregator({ intervalMs: 7 * DAY }, saved);
    const completed = trades.map((t) => aggregator.addTrade(t)).filter((c) => c !== null);
    expect(summary(completed)).toEqual(["01-04T00:00 x4", "01-08T00:00 x7"]);
  });

  it("loses no trade in a live candle", () => {
    const live = createLiveCandle(
      { intervalMs: 7 * DAY },
      { ...createLiveCandle({ intervalMs: 7 * DAY }).getState(), aggregatorState: saved },
    );
    for (const trade of trades) live.addTick(trade);
    expect(summary([...live.completedCandles])).toEqual(["01-04T00:00 x4", "01-08T00:00 x7"]);
    expect(live.getState().ignoredInputs).toBe(0);
  });
});

describe("backtest mtfSession", () => {
  it("shows conditions only closed candles, cut by the session", () => {
    const candles = bars("2024-01-17T00:00Z", "2024-01-20T00:00Z", 30 * MINUTE);
    const seen = new Set<string>();
    runBacktest(
      candles,
      {
        type: "mtf-preset",
        name: "watch",
        requiredTimeframes: ["4h"],
        evaluate: (mtf, _indicators, candle) => {
          const higher = mtf.datasets.get("4h")?.candles ?? [];
          const index = mtf.indices.get("4h") ?? -1;
          if (index >= 0) {
            expect(higher[index + 1].time).toBeLessThanOrEqual(candle.time);
            seen.add(new Date(higher[index].time).toISOString().slice(11, 16));
          }
          return false;
        },
      },
      () => false,
      { capital: 1000, mtfTimeframes: ["4h"], mtfSession: NYSE },
    );
    expect([...seen].sort()).toEqual(["14:30", "18:30"]);
  });
});

describe("periods in UTC", () => {
  it("keep the length of minute periods that do not divide an hour", () => {
    const day = bars("2024-01-17T00:00Z", "2024-01-18T00:00Z", 15 * MINUTE);
    const lengths = (value: number) =>
      new Set(resample(day, { value, unit: "minute" }).map((c) => c.volume * 15));
    expect(lengths(45)).toEqual(new Set([45]));
    expect(lengths(90)).toEqual(new Set([90]));
  });

  it("keep the length of hour periods over a day", () => {
    const candles = bars("1970-01-01T00:00Z", "1970-01-07T00:00Z", HOUR);
    expect(resample(candles, { value: 36, unit: "hour" }).map((c) => c.volume)).toEqual([
      36, 36, 36, 36,
    ]);
  });

  it("start streaming weeks on Monday, as resample() does", () => {
    const candles = bars("2024-01-01T00:00Z", "2024-01-29T00:00Z", DAY);
    const weekly = resample(candles, "1w");
    expect(summary(weekly)[0]).toBe("01-01T00:00 x7");
    expect(stream(candles, 7 * DAY)).toEqual(weekly);

    const aggregator = createCandleAggregator({ intervalMs: 7 * DAY });
    aggregator.addTrade({ time: Date.parse("2024-01-03T00:00Z"), price: 1, volume: 1 });
    expect(aggregator.getCurrentCandle()?.time).toBe(Date.parse("2024-01-01T00:00Z"));
  });

  it("restart streaming intraday periods each day, as resample() does", () => {
    const candles = bars("2024-01-01T00:00Z", "2024-01-04T00:00Z", HOUR);
    expect(stream(candles, 5 * HOUR)).toEqual(resample(candles, { value: 5, unit: "hour" }));
  });

  it("stay as they were for days, weeks and months", () => {
    const time = Date.parse("2024-08-15T13:47Z");
    const start = (value: number, unit: Timeframe["unit"]) =>
      new Date(getPeriodStart(time, { value, unit })).toISOString().slice(0, 16);
    expect(start(15, "minute")).toBe("2024-08-15T13:45");
    expect(start(4, "hour")).toBe("2024-08-15T12:00");
    expect(start(1, "day")).toBe("2024-08-15T00:00");
    expect(start(4, "day")).toBe("2024-08-13T00:00");
    expect(start(1, "week")).toBe("2024-08-12T00:00");
    expect(start(2, "week")).toBe("2024-08-05T00:00");
    expect(start(3, "month")).toBe("2024-07-01T00:00");
  });
});
