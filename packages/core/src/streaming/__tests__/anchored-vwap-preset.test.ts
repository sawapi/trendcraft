/**
 * The Anchored VWAP preset takes its anchor as `anchorTime`, a timestamp,
 * and starts at the first bar without one. Its description said the anchor
 * was "user-specified", so a host building a settings panel from the preset
 * could not tell that the anchor has to be passed in, or where the line
 * starts when it is not.
 */

import { describe, expect, it } from "vitest";
import { indicatorPresets } from "../../index";
import type { NormalizedCandle } from "../../types";

const DAY = 86_400_000;
const candles: NormalizedCandle[] = Array.from({ length: 40 }, (_, i) => {
  const close = 100 + 3 * Math.sin(i / 5) + i * 0.1;
  return {
    time: Date.UTC(2024, 0, 1) + i * DAY,
    open: close - 0.2,
    high: close + 0.5,
    low: close - 0.5,
    close,
    volume: 1000 + 10 * i,
  };
});

type Row = { time: number; value: { vwap: number | null } };

function compute(params: Record<string, unknown>): Row[] {
  const fn = indicatorPresets.anchoredVwap.compute;
  if (!fn) throw new Error("anchoredVwap preset has no compute");
  return fn(candles, params) as Row[];
}

/** VWAP of the typical price from bar `from` through bar `to`. */
function vwapFrom(from: number, to: number): number {
  let pv = 0;
  let v = 0;
  for (let i = from; i <= to; i++) {
    const c = candles[i];
    pv += ((c.high + c.low + c.close) / 3) * c.volume;
    v += c.volume;
  }
  return pv / v;
}

describe("anchoredVwap preset: the anchor", () => {
  it("description names anchorTime and the first-bar fallback", () => {
    const { description } = indicatorPresets.anchoredVwap;
    expect(description).toMatch(/anchorTime/);
    expect(description).toMatch(/first bar/i);
    expect(description).not.toMatch(/user-specified/i);
  });

  it("starts at the first bar without anchorTime", () => {
    const rows = compute({});
    expect(rows[0].value.vwap).toBeCloseTo(vwapFrom(0, 0), 9);
    expect(rows[39].value.vwap).toBeCloseTo(vwapFrom(0, 39), 9);
  });

  it("starts at the bar at anchorTime, with nothing before it", () => {
    const rows = compute({ anchorTime: candles[25].time });
    expect(rows.slice(0, 25).every((r) => r.value.vwap === null)).toBe(true);
    expect(rows[25].value.vwap).toBeCloseTo(vwapFrom(25, 25), 9);
    expect(rows[39].value.vwap).toBeCloseTo(vwapFrom(25, 39), 9);
  });
});
