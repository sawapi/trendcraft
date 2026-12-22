/**
 * A `null` in the input of a chained indicator is a bar without a value, not a
 * price of 0.
 */

import { describe, expect, it } from "vitest";
import { marketProfile, srZonesSeries, zigzag } from "../../index";
import { ema } from "../../indicators/moving-average/ema";
import { sma } from "../../indicators/moving-average/sma";
import { bollingerBands } from "../../indicators/volatility/bollinger-bands";
import type { Candle, Series } from "../../types";
import type { TaggedSeries } from "../../types/candle";
import { seriesToCandles } from "../adapters";
import { applyIndicator, through } from "../pipe";

const series = (...values: (number | null)[]): Series<number | null> =>
  values.map((value, i) => ({ time: 1_700_000_000_000 + i * 86_400_000, value }));

const values = <T>(s: Series<T>) => s.map((p) => p.value);

describe("null input bars", () => {
  it("leading: the warm-up counts from the first value", () => {
    const input = series(null, null, 70, 72, 74, 76);
    expect(values(applyIndicator(input, sma, { period: 3 }))).toEqual([
      null,
      null,
      null,
      null,
      72,
      74,
    ]);
    const smoothed = applyIndicator(input, ema, { period: 2 });
    expect(values(smoothed).slice(0, 3)).toEqual([null, null, null]);
    // seeded with the average of 70 and 72, not pulled toward 0
    expect(smoothed[3].value).toBe(71);
  });

  it("in the middle: the bar is skipped and has no output", () => {
    const input = series(10, 20, null, 30, 40);
    expect(values(applyIndicator(input, sma, { period: 2 }))).toEqual([null, 15, null, 25, 35]);
  });

  it("a value of 0 is a value", () => {
    expect(values(applyIndicator(series(null, 0, 2), sma, { period: 2 }))).toEqual([null, null, 1]);
  });

  it("keeps every bar's time", () => {
    const input = series(null, 1, null, 2);
    expect(applyIndicator(input, sma, { period: 1 }).map((p) => p.time)).toEqual(
      input.map((p) => p.time),
    );
  });

  it("carries through several steps", () => {
    const input = series(null, 2, 4, 6, 8);
    const twice = through(sma, { period: 2 })(through(sma, { period: 2 })(input));
    expect(values(twice)).toEqual([null, null, null, 4, 6]);
  });

  it("an indicator with several fields gives an object with null numbers", () => {
    const bands = applyIndicator(series(null, null, 10, 12, 14), bollingerBands, { period: 2 });
    for (const i of [0, 1, 2]) {
      expect(bands[i].value).toEqual({
        upper: null,
        middle: null,
        lower: null,
        percentB: null,
        bandwidth: null,
      });
    }
    expect(bands[3].value.middle).toBe(11);
  });

  it("copies nothing from the first bar with a value", () => {
    const rich = (candles: Candle[]) =>
      candles.map((c) => ({
        time: c.time as number,
        value: { last: c.close, up: true, side: "high", zones: [c.close], at: { price: c.close } },
      }));
    const out = applyIndicator(series(null, 5, null), rich);
    const empty = { last: null, up: null, side: null, zones: [], at: { price: null } };
    expect(values(out)).toEqual([empty, rich(seriesToCandles(series(5)))[0].value, empty]);
    // each bar has its own object, as in any indicator's output
    expect(out[0].value).not.toBe(out[2].value);
  });

  it("invents no pivots or zones on the bars without a value", () => {
    const wave = Array.from({ length: 60 }, (_, i) => 50 + 20 * Math.sin(i / 4));
    const input = series(null, null, ...wave.slice(0, 30), null, ...wave.slice(30));
    const pivots = applyIndicator(input, zigzag, {});
    const zones = applyIndicator(input, srZonesSeries, {});
    for (const i of [0, 1, 32]) {
      expect(pivots[i].value.point).toBeNull();
      expect(zones[i].value).toEqual([]);
    }
  });

  it("a field that is not a plain object is null, not an empty copy of it", () => {
    const out = applyIndicator(series(null, 50, 51, 52), marketProfile, {});
    expect(out[0].value.profile).toBeNull();
    expect(out[1].value.profile).toBeInstanceOf(Map);
  });

  it("no value at all gives an output of the same length with no value", () => {
    expect(values(applyIndicator(series(null, null), sma, { period: 1 }))).toEqual([null, null]);
    expect(applyIndicator(series(null), bollingerBands, { period: 1 })[0].value.upper).toBeNull();
    expect(applyIndicator([], sma, { period: 1 })).toEqual([]);
  });

  it("keeps the chart metadata", () => {
    const out: TaggedSeries<number | null> = applyIndicator(series(null, 1, 2), sma, { period: 2 });
    expect(out.__meta?.label).toBe("SMA(2)");
    expect(Object.keys(out)).toEqual(["0", "1", "2"]);
  });

  it("an output that is not one entry per bar is returned as is", () => {
    const highest = (candles: Candle[]) =>
      candles
        .filter((c) => c.close === Math.max(...candles.map((x) => x.close)))
        .map((c) => ({ time: c.time as number, value: c.close }));
    expect(values(applyIndicator(series(null, 1, 3, 2), highest))).toEqual([3]);
    expect(applyIndicator(series(null, null, null), () => [])).toEqual([]);
  });

  it("input without null is unchanged", () => {
    const input = series(1, 2, 3, 4);
    expect(applyIndicator(input, ema, { period: 2 })).toEqual(
      ema(seriesToCandles(input), { period: 2 }),
    );
  });
});
