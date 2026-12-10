/**
 * Pivot levels hold for a whole period, so each period's level is drawn as
 * one flat segment. They were drawn as a line through every bar, which
 * joined one period's level to the next with a slanted stroke, and R3 / S3
 * were left out.
 */

import { livePresets, pivotPoints } from "trendcraft";
import { describe, expect, it } from "vitest";
import type { InternalSeries } from "../core/data-layer";
import { defaultRegistry } from "../core/series-registry";
import { DARK_THEME } from "../core/types";
import { computeBackfill } from "../integration/helpers";
import { dispatchSeries } from "../renderer/series-dispatcher";
import { makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

const HOUR = 3_600_000;
/** Four UTC days of six-hourly bars: three days carry levels. */
const candles = Array.from({ length: 16 }, (_, i) => {
  const close = 100 + 4 * Math.sin(i) + i * 0.5;
  return {
    time: Date.UTC(2024, 0, 1) + i * 6 * HOUR,
    open: close - 0.5,
    high: close + 2,
    low: close - 2,
    close,
    volume: 1,
  };
});

function series(data: unknown[]): InternalSeries {
  return {
    id: "p",
    paneId: "main",
    scaleId: "right",
    type: "line",
    config: {},
    data: data as InternalSeries["data"],
    visible: true,
  };
}

/** Every moveTo / lineTo, in order. */
function strokes(s: InternalSeries) {
  const ctx = mockCtx();
  const ops: { op: "move" | "line"; x: number; y: number }[] = [];
  (ctx as unknown as Record<string, unknown>).moveTo = (x: number, y: number) =>
    ops.push({ op: "move", x, y });
  (ctx as unknown as Record<string, unknown>).lineTo = (x: number, y: number) =>
    ops.push({ op: "line", x, y });
  const ts = makeTimeScale(candles.length, 800);
  dispatchSeries(ctx, s, ts, makePriceScale(400, 80, 130), undefined, 800, DARK_THEME);
  return { ops, ts };
}

describe("pivot levels", () => {
  it("decomposes into all seven levels", () => {
    const data = pivotPoints(candles, { period: "day" });
    const rule = defaultRegistry.detect(data);
    expect(rule?.name).toBe("pivotPoints");
    expect([...defaultRegistry.decomposeAll(data, rule!).keys()]).toEqual([
      "pivot",
      "r1",
      "r2",
      "r3",
      "s1",
      "s2",
      "s3",
    ]);
  });

  it("draws each period's level as one flat segment, with nothing joining periods", () => {
    const { ops, ts } = strokes(series(pivotPoints(candles, { period: "day" })));
    // 7 levels × 3 days with levels, each a moveTo and one lineTo.
    expect(ops.length).toBe(7 * 3 * 2);
    for (let k = 0; k < ops.length; k += 2) {
      expect(ops[k].op).toBe("move");
      expect(ops[k + 1].op).toBe("line");
      // Flat: no slanted stroke anywhere.
      expect(ops[k + 1].y).toBe(ops[k].y);
    }
    // A day's segment spans its four bars' slots.
    const half = ts.barSpacing / 2;
    expect(ops[0].x).toBeCloseTo(ts.indexToX(4) - half, 6);
    expect(ops[1].x).toBeCloseTo(ts.indexToX(7) + half, 6);
  });

  it("draws per-bar levels as one short segment per bar", () => {
    const { ops } = strokes(series(pivotPoints(candles)));
    // Every bar but the first has its own level for each of the seven.
    expect(ops.filter((o) => o.op === "move").length).toBe(7 * (candles.length - 1));
    for (let k = 0; k < ops.length; k += 2) expect(ops[k + 1].y).toBe(ops[k].y);
  });
});

describe("Pivot Points back-filled from the live preset", () => {
  // 15-minute bars of a 14:30–21:00 UTC weekday session, from the last bar
  // of a session: the first gap spans the night, the typical gap is 15
  // minutes, so the batch picks daily levels.
  const bars: typeof candles = [];
  for (let d = 0; d < 15; d++) {
    const day = Date.UTC(2024, 0, 1) + d * 24 * HOUR;
    const dow = new Date(day).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (let m = 14 * 60 + 30; m < 21 * 60; m += 15) {
      const close = 100 + 3 * Math.sin(bars.length / 7);
      bars.push({
        time: day + m * 60_000,
        open: close - 0.3,
        high: close + 0.8,
        low: close - 0.9,
        close,
        volume: 1,
      });
    }
  }
  const fromLastBar = bars.slice(25);

  it("picks the period the batch picks", () => {
    const preset = livePresets.pivotPoints;
    const backfill = computeBackfill(preset.createFactory, preset.defaultParams, fromLastBar);
    const batch = pivotPoints(fromLastBar, { period: "auto" });
    expect(batch).toEqual(pivotPoints(fromLastBar, { period: "day" }));
    expect(backfill.map((p) => p.value)).toEqual(batch.map((r) => r.value));
  });
});
