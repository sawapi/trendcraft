import { describe, expect, it } from "vitest";
import { createObv } from "../../indicators/incremental/volume/obv";
import type { NormalizedCandle } from "../../types";
import { createLiveCandle } from "../live-candle";

const MIN = 60_000;
const START = Date.UTC(2024, 0, 2);

function bars(from: number, count: number): NormalizedCandle[] {
  return Array.from({ length: count }, (_, k) => {
    const i = from + k;
    const close = 100 + Math.sin(i / 3) * 4 + (i % 7) * 0.3;
    return {
      time: START + i * MIN,
      open: close - 0.2,
      high: close + 1,
      low: close - 1,
      close,
      volume: 1_000 + (i % 11) * 40,
    };
  });
}

/** Counts the candles it has taken; its state is the count. */
function counter(fromState?: unknown, history?: readonly NormalizedCandle[]) {
  let count = (fromState as { count?: number } | undefined)?.count ?? 0;
  const seen = history ? history.length : 0;
  return {
    next(c: NormalizedCandle) {
      count++;
      return { time: c.time, value: count };
    },
    peek(c: NormalizedCandle) {
      return { time: c.time, value: count + 1 };
    },
    getState() {
      return { count };
    },
    get count() {
      return count;
    },
    get isWarmedUp() {
      return count > 0 || seen > 0;
    },
  };
}

const HISTORY = bars(0, 30);
const LIVE = bars(30, 30);

function obvOver(candles: NormalizedCandle[]): number {
  const obv = createObv();
  let value = 0;
  for (const c of candles) value = obv.next(c).value as number;
  return value;
}

describe("LiveCandle.addIndicator warms up from the latest unbroken run of candles", () => {
  it("uses the history and every completed candle while none has been dropped", () => {
    const live = createLiveCandle({ history: HISTORY });
    for (const c of LIVE) live.addCandle(c);
    live.addIndicator("n", counter);
    const late = createLiveCandle({ history: [...HISTORY, ...LIVE] });
    late.addIndicator("n", counter);
    live.addCandle(bars(60, 1)[0]);
    late.addCandle(bars(60, 1)[0]);
    expect(live.snapshot.n).toBe(61);
    expect(late.snapshot.n).toBe(61);
  });

  it("leaves the history out once maxHistory has dropped completed candles", () => {
    const live = createLiveCandle({ history: HISTORY, maxHistory: 10 });
    for (const c of LIVE) live.addCandle(c);
    live.addIndicator("n", counter);
    live.addIndicator("obv", () => createObv());
    const next = bars(60, 1)[0];
    live.addCandle(next);
    // The 10 kept candles and the new one, with no gap before them.
    expect(live.snapshot.n).toBe(11);
    expect(live.snapshot.obv).toBe(obvOver([...LIVE.slice(-10), next]));
  });

  it("leaves the history out with maxHistory: 0, which keeps no candle to warm up from", () => {
    const live = createLiveCandle({ history: HISTORY, maxHistory: 0 });
    live.addIndicator("before", counter);
    for (const c of LIVE) live.addCandle(c);
    live.addIndicator("after", counter);
    live.addCandle(bars(60, 1)[0]);
    expect(live.snapshot).toEqual({ before: 61, after: 1 });
  });

  it("uses a history passed on restore up to the last completed candle", () => {
    const first = createLiveCandle({ history: HISTORY, maxHistory: 0 });
    for (const c of LIVE.slice(0, 10)) first.addCandle(c);
    const history = [...HISTORY, ...LIVE.slice(0, 15)];
    const restored = createLiveCandle({ history, maxHistory: 0 }, first.getState());
    restored.addIndicator("n", counter);
    for (const c of LIVE.slice(10)) restored.addCandle(c);
    expect(restored.snapshot.n).toBe(60);
  });

  it("treats an older state's completed list at maxHistory as possibly trimmed", () => {
    const first = createLiveCandle({ history: HISTORY, maxHistory: 10 });
    for (const c of LIVE.slice(0, 10)) first.addCandle(c);
    const { historyJoinsCompleted: _, ...older } = first.getState();
    const restored = createLiveCandle({ history: HISTORY, maxHistory: 10 }, older);
    restored.addIndicator("n", counter);
    restored.addCandle(LIVE[10]);
    expect(restored.snapshot.n).toBe(11);
  });

  it("remembers the drop across a restore with a larger or no maxHistory", () => {
    const first = createLiveCandle({ history: HISTORY, maxHistory: 10 });
    for (const c of LIVE) first.addCandle(c);
    const state = first.getState();
    for (const maxHistory of [20, undefined]) {
      const restored = createLiveCandle({ history: HISTORY, maxHistory }, state);
      restored.addIndicator("n", counter);
      restored.addCandle(bars(60, 1)[0]);
      expect(restored.snapshot.n).toBe(11);
    }
  });

  it("keeps the history for a state that dropped nothing", () => {
    const first = createLiveCandle({ history: HISTORY, maxHistory: 10 });
    for (const c of LIVE.slice(0, 10)) first.addCandle(c);
    const restored = createLiveCandle({ history: HISTORY, maxHistory: 10 }, first.getState());
    restored.addIndicator("n", counter);
    restored.addCandle(LIVE[10]);
    expect(restored.snapshot.n).toBe(41);
  });
});
