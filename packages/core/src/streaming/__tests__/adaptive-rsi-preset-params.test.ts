/**
 * The Adaptive RSI preset's first parameter field wrote `period`, while its
 * compute reads `basePeriod`. A chart that took its parameters from the
 * schema sent a period the indicator never read: the field said 7 and the
 * legend still said 14. The field now writes `basePeriod`.
 */

import { describe, expect, it } from "vitest";
import { adaptiveRsi, indicatorPresets } from "../../index";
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

const preset = indicatorPresets.adaptiveRsi;

/** Params as a chart builds them: the schema defaults, with one field edited. */
function paramsFromSchema(edit: Record<string, number> = {}): Record<string, unknown> {
  const schema = preset.paramSchema ?? [];
  return { ...Object.fromEntries(schema.map((p) => [p.key, p.default])), ...edit };
}

describe("Adaptive RSI preset params", () => {
  it("has a schema field for each param the preset reads, with the same defaults", () => {
    const schema = preset.paramSchema ?? [];
    expect(schema.map((p) => p.key)).toEqual(Object.keys(preset.defaultParams));
    for (const p of schema) expect(p.default).toBe(preset.defaultParams[p.key]);
  });

  it("passes the first field to the indicator", () => {
    const first = (preset.paramSchema ?? [])[0];
    const compute = preset.compute;
    if (!compute) throw new Error("adaptiveRsi preset has no compute");

    const result = compute(candles, paramsFromSchema({ [first.key]: 7 })) as TaggedSeries<unknown>;
    expect(result.__meta?.label).toBe("Adaptive RSI(7, 6, 28)");
    expect(result).toEqual(adaptiveRsi(candles, { basePeriod: 7, minPeriod: 6, maxPeriod: 28 }));
  });

  it("draws the indicator's own defaults from the schema defaults", () => {
    const compute = preset.compute;
    if (!compute) throw new Error("adaptiveRsi preset has no compute");
    expect(compute(candles, paramsFromSchema())).toEqual(adaptiveRsi(candles));
  });
});
