/**
 * The Keltner Channel presets defaulted to a multiplier of 1.5 while
 * `keltnerChannel()` and `createKeltnerChannel()` default to 2, so a chart
 * that filled its parameters from a preset drew a narrower channel than the
 * function the preset wraps. The presets now use the function's default.
 */

import { describe, expect, it } from "vitest";
import { indicatorPresets, keltnerChannel } from "../../index";
import type { NormalizedCandle } from "../../types";
import { livePresets } from "../live-presets";

const DAY = 86_400_000;
const candles: NormalizedCandle[] = Array.from({ length: 120 }, (_, i) => {
  const close = 100 + 8 * Math.sin(i / 6) + i * 0.1;
  return {
    time: Date.UTC(2024, 0, 1) + i * DAY,
    open: close - 0.4,
    high: close + 1.2,
    low: close - 1.1,
    close,
    volume: 1000 + i,
  };
});

describe("Keltner Channel preset defaults", () => {
  it("the live preset's default multiplier is the function's default", () => {
    expect(livePresets.keltner.defaultParams).toMatchObject({ multiplier: 2 });
  });

  it("the indicator preset's schema default draws the function's default channel", () => {
    const schema = indicatorPresets.keltner.paramSchema ?? [];
    const params = Object.fromEntries(schema.map((p) => [p.key, p.default]));
    expect(params.multiplier).toBe(2);

    const compute = indicatorPresets.keltner.compute;
    if (!compute) throw new Error("keltner preset has no compute");
    const fromPreset = compute(candles, params);
    expect(fromPreset).toEqual(keltnerChannel(candles));
  });
});
