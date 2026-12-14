import { describe, expect, it } from "vitest";
import type { AlphaDecayResult, DecayObservation } from "../../types/alpha-decay";
import { analyzeAlphaDecay } from "../monitor";

// Seeded generator: signal ~ N(0,1), return correlated with the signal by `icAt(i)`
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function gauss(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

function seededSeries(n: number, seed: number, icAt: (i: number) => number): DecayObservation[] {
  const rand = lcg(seed);
  return Array.from({ length: n }, (_, i) => {
    const signal = gauss(rand);
    const b = icAt(i);
    return {
      time: 1000 + i,
      signal,
      forwardReturn: b * signal + Math.sqrt(1 - b * b) * gauss(rand),
    };
  });
}

const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);
const WINDOW = 60;

function runSeeds(n: number, icAt: (i: number) => number): AlphaDecayResult[] {
  return SEEDS.map((seed) => analyzeAlphaDecay(seededSeries(n, seed, icAt), { window: WINDOW }));
}

const hasDegradationBreak = (r: AlphaDecayResult) =>
  r.breaks.some((b) => b.direction === "degradation");

describe("CUSUM on non-overlapping block ICs", () => {
  it.each([300, 600, 1200])(
    "rarely flags a recent break on a stable IC of 0.5 (n=%i, 50 seeds)",
    (n) => {
      const results = runSeeds(n, () => 0.5);
      const recent = results.filter((r) => r.assessment.breaks.length > 0).length;
      // Measured: 1 of 50 at each length (threshold 4); 1-4% over 600 other seeds
      expect(recent).toBeLessThanOrEqual(2);
      for (const r of results) {
        if (r.assessment.breaks.length === 0) expect(r.assessment.status).not.toBe("degraded");
      }
    },
  );

  it.each([600, 1200])("detects a mid-series drop from 0.5 to 0.1 (n=%i, 50 seeds)", (n) => {
    const results = runSeeds(n, (i) => (i < n / 2 ? 0.5 : 0.1));
    for (const r of results) {
      const afterDrop = r.breaks.filter(
        (b) => b.direction === "degradation" && b.time >= 1000 + n / 2,
      );
      expect(afterDrop.length).toBeGreaterThan(0);
    }
    // A lasting drop breaks again every block or two, so the last two blocks
    // usually hold one. Measured: 42 of 50 at both lengths
    const recent = results.filter((r) => r.assessment.breaks.length > 0).length;
    expect(recent).toBeGreaterThanOrEqual(40);
  });

  it("does not call an old, recovered dip degraded", () => {
    // IC 0.1 for observations 180-419, back to 0.5 for the remaining 780
    const results = runSeeds(1200, (i) => (i >= 180 && i < 420 ? 0.1 : 0.5));
    expect(results.filter(hasDegradationBreak).length).toBe(50);
    const recent = results.filter((r) => r.assessment.breaks.length > 0).length;
    // Measured: 1 of 50
    expect(recent).toBeLessThanOrEqual(2);
    expect(results.filter((r) => r.assessment.status === "degraded").length).toBeLessThanOrEqual(2);
  });

  it("gives one point per block, timed at the block's last observation", () => {
    const obs = seededSeries(630, 7, () => 0.5);
    const result = analyzeAlphaDecay(obs, { window: WINDOW });
    // 630 = 30 + 10 blocks of 60, aligned to end at the latest observation
    const expected = Array.from({ length: 10 }, (_, j) => obs[30 + WINDOW * (j + 1) - 1].time);
    expect(result.cusumSeries.map((p) => p.time)).toEqual(expected);
    expect(result.cusumSeries[0].value).toBe(0);
    expect(result.cusumSeries[1].value).toBe(0);
    for (const b of result.breaks) expect(result.cusumSeries[b.index].time).toBe(b.time);
  });

  it("gives no CUSUM verdict with fewer than three blocks", () => {
    // 179 observations hold only two full blocks of 60: the reference and nothing to monitor
    const obs = seededSeries(179, 3, (i) => (i < 120 ? 0.9 : -0.9));
    const result = analyzeAlphaDecay(obs, { window: WINDOW });
    expect(result.rollingIC.length).toBeGreaterThan(0);
    expect(result.cusumSeries).toEqual([]);
    expect(result.breaks).toEqual([]);
    expect(result.assessment.breaks).toEqual([]);

    // One more observation makes a third block, and the collapse is flagged
    const longer = analyzeAlphaDecay(
      seededSeries(180, 3, (i) => (i < 120 ? 0.9 : -0.9)),
      {
        window: WINDOW,
      },
    );
    expect(longer.cusumSeries).toHaveLength(3);
    expect(longer.assessment.breaks).toHaveLength(1);
  });

  it("flags a recent break as degraded even when the IC is still positive", () => {
    // Blocks of 0.9, 0.9, then 0.1: still above the 0.05 floor, but a clear drop
    const results = runSeeds(180, (i) => (i < 120 ? 0.9 : 0.1));
    const flagged = results.filter((r) => r.assessment.breaks.length > 0);
    // Measured: 47 of 50
    expect(flagged.length).toBeGreaterThanOrEqual(45);
    for (const r of flagged) {
      if ((r.assessment.currentIC ?? 0) >= 0.05 && r.assessment.currentHitRate >= 0.5) {
        expect(r.assessment.status).toBe("degraded");
      }
    }
  });

  it("counts a break in the block before the latest, also when the latest has no IC", () => {
    // Blocks of 60: IC 1, 1, then -1 (a break), then a constant signal (no IC)
    // that wins every time, so the hit rate alone would say healthy
    const obs: DecayObservation[] = [];
    for (let i = 0; i < 240; i++) {
      const signal = i < 180 ? i : 1;
      const forwardReturn = i < 120 ? i : i < 180 ? -i : 1;
      obs.push({ time: 1000 + i, signal, forwardReturn });
    }
    const result = analyzeAlphaDecay(obs, { window: WINDOW });
    expect(result.assessment.currentIC).toBeNull();
    expect(result.assessment.currentHitRate).toBe(1);
    expect(result.cusumSeries).toHaveLength(3);
    expect(result.assessment.breaks.map((b) => b.time)).toEqual([1179]);
    expect(result.assessment.status).toBe("degraded");
  });

  it("gives no CUSUM verdict when there are fewer observations than one window", () => {
    // 45 observations: enough for the default minObservations (30), short of the window (60)
    const result = analyzeAlphaDecay(seededSeries(45, 1, () => 0.5));
    expect(result.rollingIC).toEqual([]);
    expect(result.cusumSeries).toEqual([]);
    expect(result.breaks).toEqual([]);
    expect(result.assessment.breaks).toEqual([]);
    expect(result.assessment.status).toBe("healthy");
    expect(result.assessment.reason).toBe("Insufficient data for assessment");
  });
});
