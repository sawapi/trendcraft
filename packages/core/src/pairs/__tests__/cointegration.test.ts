import { describe, expect, it } from "vitest";
import { analyzePair } from "../analysis";
import { engleGrangerCriticalValues, engleGrangerPValue } from "../cointegration";

/** Simple seeded PRNG (mulberry32) for reproducible tests */
function seededRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generate normal-distributed random number using Box-Muller */
function normalRandom(rng: () => number): number {
  const u1 = rng();
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1 || 1e-10)) * Math.cos(2 * Math.PI * u2);
}

function randomWalk(rng: () => number, n: number, start: number): number[] {
  const out = [start];
  for (let i = 1; i < n; i++) out.push(out[i - 1] + normalRandom(rng));
  return out;
}

describe("engleGrangerCriticalValues", () => {
  it("matches the two-variable response surface at T = 250", () => {
    const cv = engleGrangerCriticalValues(250);
    expect(cv["1%"]).toBeCloseTo(-3.9406, 3);
    expect(cv["5%"]).toBeCloseTo(-3.3607, 3);
    expect(cv["10%"]).toBeCloseTo(-3.0615, 3);
  });

  it("tends to the asymptotic values for large samples", () => {
    const cv = engleGrangerCriticalValues(1e9);
    expect(cv["1%"]).toBeCloseTo(-3.89644, 4);
    expect(cv["5%"]).toBeCloseTo(-3.33613, 4);
    expect(cv["10%"]).toBeCloseTo(-3.04445, 4);
  });
});

describe("engleGrangerPValue", () => {
  it("agrees with the asymptotic critical values", () => {
    expect(engleGrangerPValue(-3.89644)).toBeCloseTo(0.01, 2);
    expect(engleGrangerPValue(-3.33613)).toBeCloseTo(0.05, 2);
    expect(engleGrangerPValue(-3.04445)).toBeCloseTo(0.1, 2);
  });

  it("is monotonic and bounded", () => {
    let prev = 0;
    for (let t = -20; t <= 2; t += 0.05) {
      const p = engleGrangerPValue(t);
      expect(p).toBeGreaterThanOrEqual(prev - 0.002);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
      prev = p;
    }
    expect(engleGrangerPValue(-30)).toBe(0);
    expect(engleGrangerPValue(5)).toBe(1);
  });
});

describe("analyzePair: Engle-Granger size", () => {
  // Two independent random walks are never cointegrated, so the share
  // flagged as cointegrated is the false-positive rate of the test. At a
  // nominal 5% it must stay close to 5% (one-variable ADF critical values
  // gave about 14% here).
  it("flags about 5% of independent random-walk pairs at the 5% level", () => {
    const rng = seededRandom(2024);
    const trials = 1000;
    const n = 500;
    let rejected = 0;
    let smallP = 0;
    for (let k = 0; k < trials; k++) {
      const a = randomWalk(rng, n, 100);
      const b = randomWalk(rng, n, 100);
      const r = analyzePair(
        a.map((value, time) => ({ time, value })),
        b.map((value, time) => ({ time, value })),
      );
      if (r.cointegration.isCointegrated) rejected++;
      if (r.cointegration.pValue < 0.05) smallP++;
    }
    const rate = rejected / trials;
    const pRate = smallP / trials;
    expect(rate).toBeGreaterThan(0.025);
    expect(rate).toBeLessThan(0.08);
    expect(pRate).toBeGreaterThan(0.025);
    expect(pRate).toBeLessThan(0.08);
  }, 60_000);

  it("reports the two-variable critical values for the sample size", () => {
    const rng = seededRandom(7);
    const a = randomWalk(rng, 250, 100);
    const b = randomWalk(rng, 250, 100);
    const r = analyzePair(
      a.map((value, time) => ({ time, value })),
      b.map((value, time) => ({ time, value })),
    );
    expect(r.cointegration.criticalValues).toEqual(engleGrangerCriticalValues(250));
  });
});
