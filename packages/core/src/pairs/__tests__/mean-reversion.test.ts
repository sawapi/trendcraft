import { describe, expect, it } from "vitest";
import { analyzeMeanReversion } from "../mean-reversion";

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

describe("analyzeMeanReversion (unit)", () => {
  it("detects fast mean-reversion with AR coefficient 0.5", () => {
    const rng = seededRandom(500);
    const n = 500;
    const spreads: number[] = [0];

    for (let i = 1; i < n; i++) {
      spreads.push(0.5 * spreads[i - 1] + normalRandom(rng) * 0.5);
    }

    const result = analyzeMeanReversion(spreads, 100);

    expect(result.lambda).toBeCloseTo(0.5, 1);
    // Half-life for lambda=0.5 is -ln2/ln(0.5) = 1
    expect(result.halfLife).toBeLessThan(5);
    expect(result.isMeanReverting).toBe(true);
  });

  it("lambda=1 (random walk) gives halfLife=Infinity", () => {
    const rng = seededRandom(600);
    const n = 500;
    const spreads: number[] = [0];

    for (let i = 1; i < n; i++) {
      spreads.push(spreads[i - 1] + normalRandom(rng) * 0.5);
    }

    const result = analyzeMeanReversion(spreads, 100);

    // Lambda close to 1, halfLife should be Infinity or very large
    expect(result.lambda).toBeGreaterThan(0.95);
    expect(result.isMeanReverting).toBe(false);
  });

  it("lambda > 1 (explosive) is not mean-reverting", () => {
    // Construct a series that looks explosive
    const n = 200;
    const spreads: number[] = [1];
    for (let i = 1; i < n; i++) {
      spreads.push(1.05 * spreads[i - 1] + 0.01);
    }

    const result = analyzeMeanReversion(spreads, 100);

    expect(result.isMeanReverting).toBe(false);
    expect(result.halfLife).toBe(Number.POSITIVE_INFINITY);
  });

  it("Hurst exponent is always in range [0, 1]", () => {
    const rng = seededRandom(700);
    const n = 500;
    const spreads: number[] = [0];

    for (let i = 1; i < n; i++) {
      spreads.push(0.7 * spreads[i - 1] + normalRandom(rng));
    }

    const result = analyzeMeanReversion(spreads, 100);

    expect(result.hurstExponent).toBeGreaterThanOrEqual(0);
    expect(result.hurstExponent).toBeLessThanOrEqual(1);
  });

  it("returns default values for very short series", () => {
    const result = analyzeMeanReversion([1, 2, 3, 4, 5], 100);

    expect(result.isMeanReverting).toBe(false);
    expect(result.halfLife).toBe(Number.POSITIVE_INFINITY);
    expect(result.lambda).toBe(1);
    expect(result.hurstExponent).toBe(0.5);
  });

  describe("Hurst exponent of the spread level", () => {
    function ar1(lambda: number, seed: number, n = 500): number[] {
      const rng = seededRandom(seed);
      const out = [0];
      for (let i = 1; i < n; i++) out.push(lambda * out[i - 1] + normalRandom(rng));
      return out;
    }

    // Averages over many paths so one unlucky path cannot decide the test.
    function meanHurst(lambda: number): number {
      let sum = 0;
      for (let k = 0; k < 50; k++) sum += analyzeMeanReversion(ar1(lambda, 1000 + k)).hurstExponent;
      return sum / 50;
    }

    it("is near 0 for a white-noise spread", () => {
      expect(meanHurst(0)).toBeLessThan(0.1);
    });

    it("is below 0.5 for mean-reverting AR(1) spreads", () => {
      expect(meanHurst(0.5)).toBeLessThan(0.15);
      expect(meanHurst(0.9)).toBeLessThan(0.4);
    });

    it("is not biased low for a short random walk", () => {
      for (const n of [60, 100]) {
        let sum = 0;
        for (let k = 0; k < 200; k++)
          sum += analyzeMeanReversion(ar1(1, 3000 + k, n)).hurstExponent;
        const h = sum / 200;
        expect(h).toBeGreaterThan(0.44);
        expect(h).toBeLessThan(0.56);
      }
    });

    it("is about 0.5 for a random walk", () => {
      const h = meanHurst(1);
      expect(h).toBeGreaterThan(0.4);
      expect(h).toBeLessThan(0.6);
    });

    it("rises with persistence", () => {
      expect(meanHurst(0)).toBeLessThan(meanHurst(0.9));
      expect(meanHurst(0.9)).toBeLessThan(meanHurst(1));
    });
  });

  it("white-noise spread (lambda = 0) reverts within a bar", () => {
    const spreads = (() => {
      const rng = seededRandom(42);
      return Array.from({ length: 500 }, () => normalRandom(rng));
    })();
    const result = analyzeMeanReversion(spreads, 100);
    expect(result.lambda).toBeLessThan(0.1);
    expect(result.halfLife).toBeLessThan(1);
    expect(result.isMeanReverting).toBe(true);
  });

  it("negative lambda: the half-life follows |lambda| and the spread is mean-reverting", () => {
    const rng = seededRandom(43);
    const spreads = [0];
    for (let i = 1; i < 2000; i++) spreads.push(-0.9 * spreads[i - 1] + normalRandom(rng));
    const result = analyzeMeanReversion(spreads, 100);
    expect(result.lambda).toBeCloseTo(-0.9, 1);
    // Sign flips every bar, but the size halves only every -ln2/ln(0.9) ≈ 6.6 bars
    expect(result.halfLife).toBeCloseTo(-Math.log(2) / Math.log(Math.abs(result.lambda)), 10);
    expect(result.halfLife).toBeGreaterThan(4);
    expect(result.halfLife).toBeLessThan(10);
    expect(result.isMeanReverting).toBe(true);
  });

  it("lambda <= -1 never reverts", () => {
    const spreads = [1];
    for (let i = 1; i < 100; i++) spreads.push(-1.05 * spreads[i - 1]);
    const result = analyzeMeanReversion(spreads, 100);
    expect(result.lambda).toBeLessThan(-1);
    expect(result.halfLife).toBe(Number.POSITIVE_INFINITY);
    expect(result.isMeanReverting).toBe(false);
  });
});
