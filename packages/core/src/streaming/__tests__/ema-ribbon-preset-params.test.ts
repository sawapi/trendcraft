/**
 * The EMA Ribbon presets had no parameter fields and read only a `periods`
 * list, which a form of number fields cannot hold, so the periods could not
 * be changed from a chart's settings. They take one period per line
 * (`period1` … `period5`) with a field each; a `periods` list still wins.
 * The series label names the periods and `__meta.lineLabels` names each line.
 */

import { describe, expect, it } from "vitest";
import { emaRibbon, indicatorPresets, livePresets } from "../../index";
import type { NormalizedCandle } from "../../types";
import type { TaggedSeries } from "../../types/candle";

const DAY = 86_400_000;
const candles: NormalizedCandle[] = Array.from({ length: 160 }, (_, i) => {
  const close = 100 + 8 * Math.sin(i / 6) + 3 * Math.sin(i / 2.3) + i * 0.1;
  return {
    time: Date.UTC(2024, 0, 1) + i * DAY,
    open: close - 0.4,
    high: close + 1 + (i % 7) * 0.3,
    low: close - 1.1,
    close,
    volume: 1000 + i,
  };
});

const preset = indicatorPresets.emaRibbon;

function compute(params: Record<string, unknown>): TaggedSeries<unknown> {
  if (!preset.compute) throw new Error("emaRibbon preset has no compute");
  return preset.compute(candles, params) as TaggedSeries<unknown>;
}

/** Params as a chart builds them: the schema defaults, with fields edited. */
function paramsFromSchema(edit: Record<string, number> = {}): Record<string, unknown> {
  const schema = preset.paramSchema ?? [];
  return { ...Object.fromEntries(schema.map((p) => [p.key, p.default])), ...edit };
}

describe("EMA Ribbon preset params", () => {
  it("has a number field for each period, with the indicator's default periods", () => {
    const schema = preset.paramSchema ?? [];
    expect(schema.map((p) => p.key)).toEqual([
      "period1",
      "period2",
      "period3",
      "period4",
      "period5",
    ]);
    expect(schema.map((p) => p.default)).toEqual([8, 13, 21, 34, 55]);
    expect(Object.keys(preset.defaultParams)).toEqual(schema.map((p) => p.key));
    for (const p of schema) expect(p.default).toBe(preset.defaultParams[p.key]);
    expect(livePresets.emaRibbon.defaultParams).toEqual(preset.defaultParams);
  });

  it("draws the indicator's own defaults from the schema defaults", () => {
    expect(compute(paramsFromSchema())).toEqual(emaRibbon(candles));
  });

  it("passes an edited field to the indicator", () => {
    const result = compute(paramsFromSchema({ period1: 5, period5: 89 }));
    expect(result).toEqual(emaRibbon(candles, { periods: [5, 13, 21, 34, 89] }));
    expect(result.__meta?.label).toBe("EMA Ribbon(5, 13, 21, 34, 89)");
  });

  it("lets a `periods` list win over the period fields", () => {
    const result = compute({ ...preset.defaultParams, periods: [5, 10, 20] });
    expect(result).toEqual(emaRibbon(candles, { periods: [5, 10, 20] }));
    expect(result.__meta?.label).toBe("EMA Ribbon(5, 10, 20)");
  });

  it("streams the same values as the batch preset for edited fields", () => {
    const params = paramsFromSchema({ period2: 10, period4: 40 });
    const factory = livePresets.emaRibbon.createFactory?.(params);
    if (!factory) throw new Error("emaRibbon preset has no createFactory");
    const live = factory();
    const streamed = candles.map((c) => live.next(c).value);
    expect(streamed).toEqual(compute(params).map((p) => p.value));
  });
});

describe("EMA Ribbon series metadata", () => {
  it("names the periods in the label and each line, shortest first", () => {
    const meta = (emaRibbon(candles, { periods: [21, 8, 13] }) as TaggedSeries<unknown>).__meta;
    expect(meta?.label).toBe("EMA Ribbon(8, 13, 21)");
    expect(meta?.lineLabels).toEqual(["EMA 8", "EMA 13", "EMA 21"]);
    expect(meta?.kind).toBe("emaRibbon");
  });
});
