import { describe, expect, it } from "vitest";
import { createSma } from "../../indicators/incremental/moving-average/sma";
import { restoreState } from "../../indicators/incremental/types";
import type { NormalizedCandle } from "../../types";
import { createStreamingMtf } from "../mtf";

const MIN = 60_000;

/** An indicator whose value is the higher-timeframe candle it is given. */
function candleEcho() {
  return {
    next(c: NormalizedCandle) {
      return { time: c.time, value: { ...c } };
    },
    peek(c: NormalizedCandle) {
      return { time: c.time, value: { ...c } };
    },
    getState() {
      return {};
    },
  };
}

function bar(minute: number, open: number, high: number, low: number, close: number) {
  return { time: minute * MIN, open, high, low, close, volume: 10 };
}

function mtf() {
  return createStreamingMtf({
    timeframes: [
      {
        intervalMs: 5 * MIN,
        indicators: [
          { name: "bar", create: () => candleEcho() },
          {
            name: "sma2",
            create: (s) => createSma({ period: 2 }, restoreState(s)),
          },
        ],
      },
    ],
  });
}

// Minutes 0-9 fill two 5-minute bars; minute 10 starts the third.
const HISTORY = [
  bar(0, 100, 101, 99, 100),
  bar(1, 100, 102, 99, 101),
  bar(2, 101, 103, 100, 102),
  bar(3, 102, 104, 101, 103),
  bar(4, 103, 105, 102, 104),
  bar(5, 104, 106, 104, 105),
  bar(6, 105, 106, 104, 105),
  bar(7, 105, 107, 104, 106),
  bar(8, 106, 107, 105, 106),
  bar(9, 106, 108, 105, 107),
];
const NEW_PERIOD = bar(10, 200, 201, 199, 200);

describe("createStreamingMtf peek across a period boundary", () => {
  it("peeks a candle that starts a new period as the new period's bar", () => {
    const m = mtf();
    for (const c of HISTORY) m.next(c);
    const peeked = m.peek(NEW_PERIOD);
    expect(peeked["5m"].bar).toEqual({ ...NEW_PERIOD, time: 10 * MIN });
  });

  it("gives the same snapshot as next() for that candle", () => {
    const a = mtf();
    const b = mtf();
    for (const c of HISTORY) {
      a.next(c);
      b.next(c);
    }
    expect(a.peek(NEW_PERIOD)).toEqual(b.next(NEW_PERIOD));
  });

  it("leaves the state alone", () => {
    const a = mtf();
    const b = mtf();
    for (const c of HISTORY) {
      a.next(c);
      b.next(c);
    }
    a.peek(NEW_PERIOD);
    expect(a.getState()).toEqual(b.getState());
    expect(a.next(bar(11, 200, 202, 198, 201))).toEqual(b.next(bar(11, 200, 202, 198, 201)));
  });

  it("stamps the first peeked candle at its period's start", () => {
    const m = mtf();
    expect((m.peek(bar(2, 100, 101, 99, 100))["5m"].bar as NormalizedCandle).time).toBe(0);
  });

  it("still merges a candle of the current period", () => {
    const m = mtf();
    for (const c of HISTORY.slice(0, 7)) m.next(c);
    expect(m.peek(bar(7, 105, 110, 103, 109))["5m"].bar).toEqual({
      time: 5 * MIN,
      open: 104,
      high: 110,
      low: 103,
      close: 109,
      volume: 30,
    });
  });

  it("peeks the new period's candle with an indicator whose factory ignores the state", () => {
    const m = createStreamingMtf({
      timeframes: [
        {
          intervalMs: 5 * MIN,
          indicators: [
            { name: "bar", create: () => candleEcho() },
            { name: "sma2", create: () => createSma({ period: 2 }) },
          ],
        },
      ],
    });
    for (const c of HISTORY) m.next(c);
    // Without the completed bar (close 107): the bar before it (104) and 200.
    const peeked = m.peek(NEW_PERIOD)["5m"];
    expect(peeked.bar).toEqual({ ...NEW_PERIOD, time: 10 * MIN });
    expect(peeked.sma2).toBe(152);
  });
});
