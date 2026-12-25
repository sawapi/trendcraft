/**
 * Live cross-validation against TA-Lib's official npm package (`ta-lib`, a devDependency):
 * more periods and more series than the frozen fixtures, with no Python or native TA-Lib install.
 */

import * as talib from "ta-lib/js";
import { describe, expect, it } from "vitest";
import {
  adxr,
  atr,
  bollingerBands,
  cci,
  cmo,
  connorsRsi,
  dema,
  dmi,
  ema,
  highest,
  lowest,
  mfi,
  roc,
  rsi,
  sma,
  standardDeviation,
  stochRsi,
  tema,
  tsi,
  williamsR,
  wma,
} from "../../src";
import { getPrice } from "../../src/core/normalize";
import { createAdxr } from "../../src/indicators/incremental/momentum/adxr";
import { createCmo } from "../../src/indicators/incremental/momentum/cmo";
import { createConnorsRsi } from "../../src/indicators/incremental/momentum/connors-rsi";
import { createDmi } from "../../src/indicators/incremental/momentum/dmi";
import { createRsi } from "../../src/indicators/incremental/momentum/rsi";
import { createStochRsi } from "../../src/indicators/incremental/momentum/stoch-rsi";
import { createTsi } from "../../src/indicators/incremental/momentum/tsi";
import type { IncrementalIndicator } from "../../src/indicators/incremental/types";
import type { NormalizedCandle } from "../../src/types";
import { loadOhlcv } from "./helpers";

/** Seeded random walk with 2-decimal prices, so runs are reproducible and values are not dyadic. */
function randomCandles(seed: number, length: number): NormalizedCandle[] {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const round2 = (x: number) => Math.round(x * 100) / 100;
  const candles: NormalizedCandle[] = [];
  let close = 100;
  for (let i = 0; i < length; i++) {
    const open = close;
    close = round2(Math.max(1, open * (1 + (rand() - 0.5) * 0.04)));
    const high = round2(Math.max(open, close) * (1 + rand() * 0.01));
    const low = round2(Math.min(open, close) * (1 - rand() * 0.01));
    candles.push({
      time: 1_700_000_000_000 + i * 86_400_000,
      open,
      high,
      low,
      close,
      volume: Math.round(1000 + rand() * 9000),
    });
  }
  return candles;
}

/** 2-decimal bars moving a few cents, so many widen by the same amount at both ends. */
function quietCandles(seed: number, length: number): NormalizedCandle[] {
  let s = seed;
  const cents = (max: number) => {
    s = (s * 16807) % 2147483647;
    return s % (max + 1);
  };
  let close = 6600;
  return Array.from({ length }, (_, i) => {
    const open = close;
    close = open + cents(6) - 3;
    return {
      time: 1_700_000_000_000 + i * 300_000,
      open: open / 100,
      high: (Math.max(open, close) + cents(3)) / 100,
      low: (Math.min(open, close) - cents(3)) / 100,
      close: close / 100,
      volume: 1000 + cents(9000),
    };
  });
}

const DATASETS: [string, NormalizedCandle[]][] = [
  ["fixture OHLCV", loadOhlcv()],
  ["random walk A", randomCandles(1, 600)],
  ["random walk B", randomCandles(2, 600)],
];
const PERIODS = [2, 5, 14, 30, 100];

/** TrendCraft's series must be null before TA-Lib's first output and within `tol` (relative) after it. */
function expectMatchesTalib(
  label: string,
  actual: (number | null)[],
  ta: { begIdx: number; values: ArrayLike<number> },
  tol = 1e-9,
): void {
  const first = ta.values.length > 0 ? ta.begIdx : actual.length;
  for (let i = 0; i < first; i++) expect(actual[i], `${label} index ${i}`).toBeNull();
  expect(actual.length, label).toBe(first + ta.values.length);
  for (let k = 0; k < ta.values.length; k++) {
    const a = actual[first + k];
    const b = ta.values[k];
    expect(a, `${label} index ${first + k}`).not.toBeNull();
    expect(
      Math.abs((a as number) - b),
      `${label} index ${first + k}: ${a} vs ${b}`,
    ).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));
  }
}

const values = (series: { value: number | null }[]) => series.map((p) => p.value);

describe.each(DATASETS)("live TA-Lib cross-validation (%s)", (_name, candles) => {
  const close = candles.map((c) => c.close);
  const hlc = {
    high: candles.map((c) => c.high),
    low: candles.map((c) => c.low),
    close,
  };

  it.each(PERIODS)("close-based averages and oscillators, period %d", (period) => {
    expectMatchesTalib(
      "sma",
      values(sma(candles, { period })),
      talib.sma(close, { timePeriod: period }),
    );
    expectMatchesTalib(
      "ema",
      values(ema(candles, { period })),
      talib.ema(close, { timePeriod: period }),
    );
    expectMatchesTalib(
      "wma",
      values(wma(candles, { period })),
      talib.wma(close, { timePeriod: period }),
    );
    expectMatchesTalib(
      "dema",
      values(dema(candles, { period })),
      talib.dema(close, { timePeriod: period }),
    );
    expectMatchesTalib(
      "tema",
      values(tema(candles, { period })),
      talib.tema(close, { timePeriod: period }),
    );
    expectMatchesTalib(
      "rsi",
      values(rsi(candles, { period })),
      talib.rsi(close, { timePeriod: period }),
    );
    expectMatchesTalib(
      "cmo",
      values(cmo(candles, { period })),
      talib.cmo(close, { timePeriod: period }),
    );
    expectMatchesTalib(
      "roc",
      values(roc(candles, { period })),
      talib.roc(close, { timePeriod: period }),
    );
    expectMatchesTalib(
      "standardDeviation",
      values(standardDeviation(candles, { period })),
      talib.stddev(close, { timePeriod: period, nbDev: 1 }),
    );
  });

  it.each(PERIODS)("high/low/close indicators, period %d", (period) => {
    expectMatchesTalib(
      "atr",
      values(atr(candles, { period })),
      talib.atr(hlc, { timePeriod: period }),
    );
    expectMatchesTalib(
      "williamsR",
      values(williamsR(candles, { period })),
      talib.willr(hlc, { timePeriod: period }),
    );
    expectMatchesTalib(
      "highest",
      values(highest(candles, period)),
      talib.max(hlc.high, { timePeriod: period }),
    );
    expectMatchesTalib(
      "lowest",
      values(lowest(candles, period)),
      talib.min(hlc.low, { timePeriod: period }),
    );
  });

  it.each(PERIODS)("cci, period %d", (period) => {
    expectMatchesTalib(
      "cci",
      values(cci(candles, { period })),
      talib.cci(hlc, { timePeriod: period }),
    );
  });

  // A window with no money flow reads 50 here and 0 in TA-Lib; these datasets
  // have none.
  it.each(PERIODS)("mfi, period %d", (period) => {
    expectMatchesTalib(
      "mfi",
      values(mfi(candles, { period })),
      talib.mfi({ ...hlc, volume: candles.map((c) => c.volume) }, { timePeriod: period }),
    );
  });

  it.each(PERIODS)("bollingerBands, period %d", (period) => {
    const bb = bollingerBands(candles, { period, stdDev: 2 });
    const ta = talib.bbands(close, {
      timePeriod: period,
      nbDevUp: 2,
      nbDevDn: 2,
      maType: talib.MAType.SMA,
    });
    const band = (key: "upper" | "middle" | "lower") => bb.map((p) => p.value[key]);
    expectMatchesTalib("BB upper", band("upper"), { begIdx: ta.begIdx, values: ta.outUpperBand });
    expectMatchesTalib("BB middle", band("middle"), {
      begIdx: ta.begIdx,
      values: ta.outMiddleBand,
    });
    expectMatchesTalib("BB lower", band("lower"), { begIdx: ta.begIdx, values: ta.outLowerBand });
  });
});

// Whether the up move and the down move of a bar are equal is decided on the
// computed values, rounding included. That has to stay the same as in TA-Lib:
// one bar read differently moves ADX for many bars after it.
describe("live TA-Lib cross-validation of DMI and ADXR", () => {
  const quiet = quietCandles(7, 2000);

  it("stimulus: rounding splits equal moves in the quiet series", () => {
    const cents = (price: number) => Math.round(price * 100);
    let split = 0;
    for (let i = 1; i < quiet.length; i++) {
      const [prev, bar] = [quiet[i - 1], quiet[i]];
      const up = cents(bar.high) - cents(prev.high);
      const down = cents(prev.low) - cents(bar.low);
      if (up > 0 && up === down && bar.high - prev.high !== prev.low - bar.low) split++;
    }
    expect(split).toBeGreaterThan(20);
  });

  describe.each([...DATASETS, ["quiet 2-decimal bars", quiet] as const])("%s", (_name, candles) => {
    const hlc = {
      high: candles.map((c) => c.high),
      low: candles.map((c) => c.low),
      close: candles.map((c) => c.close),
    };

    it.each(PERIODS)("dmi and adxr, batch and streaming, period %d", (period) => {
      const options = { timePeriod: period };
      const dmiOptions = { period, adxPeriod: period };
      const adxrOptions = { period, dmiPeriod: period, adxPeriod: period };
      const dmiStream = createDmi(dmiOptions);
      const adxrStream = createAdxr(adxrOptions);
      const ta = {
        plusDi: talib.plusDi(hlc, options),
        minusDi: talib.minusDi(hlc, options),
        adx: talib.adx(hlc, options),
      };
      for (const [mode, result] of [
        ["dmi", dmi(candles, dmiOptions)],
        ["createDmi", candles.map((c) => dmiStream.next(c))],
      ] as const) {
        for (const key of ["plusDi", "minusDi", "adx"] as const) {
          expectMatchesTalib(
            `${mode} ${key}`,
            result.map((p) => p.value[key]),
            ta[key],
          );
        }
      }
      const taAdxr = talib.adxr(hlc, options);
      expectMatchesTalib("adxr", values(adxr(candles, adxrOptions)), taAdxr);
      expectMatchesTalib("createAdxr", values(candles.map((c) => adxrStream.next(c))), taAdxr);
    });
  });
});

/** Bars whose typical price never moves, though its computed value steps by rounding. */
function stillCandles(length: number): NormalizedCandle[] {
  const bars = [
    [66.1, 65.98, 66.1],
    [66.12, 66.0, 66.06],
  ];
  return Array.from({ length }, (_, i) => {
    const [high, low, close] = bars[i % 7 < 3 ? 0 : 1];
    const time = 1_700_000_000_000 + i * 300_000;
    return { time, open: close, high, low, close, volume: 1000 };
  });
}

// Indicators built on RSI-type gains and losses compare prices as computed, as
// TA-Lib does. A rounding tolerance would change them on prices that hardly move,
// and Connors RSI on ordinary ones too: it resets the streak of up or down bars.
describe("live TA-Lib cross-validation of RSI-type indicators with a computed source", () => {
  const random = randomCandles(8, 2000);
  const still = stillCandles(300);
  const cases = [
    ["hlc3", "random walk", random],
    ["hl2", "random walk", random],
    ["ohlc4", "random walk", random],
    ["hlc3", "still price", still],
  ] as const;

  it.each(cases)("stimulus: %s, %s has moves of rounding size", (source, _name, candles) => {
    const prices = candles.map((c) => getPrice(c, source));
    const moves = prices.slice(1).map((p, i) => Math.abs(p - prices[i]));
    expect(moves.filter((m) => m > 0 && m < 1e-11).length).toBeGreaterThan(0);
  });

  it.each(cases)("%s, %s", (source, name, candles) => {
    const prices = candles.map((c) => getPrice(c, source));
    const stream = <T>(ind: Pick<IncrementalIndicator<T>, "next" | "peek">) =>
      candles.map((c) => {
        const peeked = ind.peek(c);
        const next = ind.next(c);
        expect(peeked).toEqual(next);
        return next.value;
      });
    const timePeriod = 14;
    const check = (
      label: string,
      batch: (number | null)[],
      streamed: (number | null)[],
      ta: { begIdx: number; values: ArrayLike<number> },
    ) => {
      expectMatchesTalib(label, batch, ta);
      expectMatchesTalib(`${label} streaming`, streamed, ta);
    };

    check(
      "rsi",
      values(rsi(candles, { source })),
      stream(createRsi({ source })),
      talib.rsi(prices, { timePeriod }),
    );
    check(
      "cmo",
      values(cmo(candles, { source })),
      stream(createCmo({ source })),
      talib.cmo(prices, { timePeriod }),
    );
    check(
      "tsi",
      tsi(candles, { source }).map((p) => p.value?.tsi ?? null),
      stream(createTsi({ source })).map((v) => v?.tsi ?? null),
      talib.tsi(prices),
    );

    // These two give values before TA-Lib's first output, so compare from there
    const from = (begIdx: number, all: (number | null)[]) => all.slice(begIdx);
    const stoch = talib.stochrsi(prices, { timePeriod, fastKPeriod: 14, fastDPeriod: 3 });
    check(
      "stochRsi",
      from(
        stoch.begIdx,
        stochRsi(candles, { source }).map((p) => p.value.stochRsi),
      ),
      from(
        stoch.begIdx,
        stream(createStochRsi({ source })).map((v) => v.stochRsi),
      ),
      { begIdx: 0, values: stoch.outFastK },
    );
    // Equal one-bar returns can rank differently in the two libraries. The random
    // walks have none that do; a still price has little else.
    if (name === "still price") return;
    const crsi = talib.crsi(prices);
    check(
      "connorsRsi",
      from(
        crsi.begIdx,
        connorsRsi(candles, { source }).map((p) => p.value.crsi),
      ),
      from(
        crsi.begIdx,
        stream(createConnorsRsi({ source })).map((v) => v.crsi),
      ),
      { begIdx: 0, values: crsi.values },
    );
  });
});
