/**
 * Triangle, wedge and channel detection must cover the whole series: once a
 * pattern is settled (its last pivot confirmed and its breakout window inside
 * the data), adding bars after it must not make it disappear.
 */
import { describe, expect, it } from "vitest";
import { mulberry32 } from "../../../core/random";
import type { NormalizedCandle } from "../../../types";
import { detectChannel } from "../channel";
import { detectTriangle } from "../triangle";
import type { PatternSignal } from "../types";
import { detectWedge } from "../wedge";

function makeRandomWalk(bars: number, seed: number): NormalizedCandle[] {
  const random = mulberry32(seed);
  const candles: NormalizedCandle[] = [];
  let price = 100;
  for (let i = 0; i < bars; i++) {
    const open = price;
    price = Math.max(1, price * (1 + (random() - 0.5) * 0.04));
    const close = price;
    candles.push({
      time: 1_700_000_000_000 + i * 86_400_000,
      open,
      high: Math.max(open, close) * (1 + random() * 0.01),
      low: Math.min(open, close) * (1 - random() * 0.01),
      close,
      volume: 1000 + random() * 500,
    });
  }
  return candles;
}

const key = (p: PatternSignal) => `${p.type}|${p.pattern.startTime}|${p.pattern.endTime}`;

const detectors = [
  ["detectTriangle", detectTriangle],
  ["detectWedge", detectWedge],
  ["detectChannel", detectChannel],
] as const;

const SEEDS = [1, 2, 3, 4, 5, 6];
const PREFIXES = [500, 700, 1000, 1300, 1600];
// A pattern is settled once its last pivot is confirmed (largest swing scale:
// 3 + 5 bars) and its breakout window (20 bars) lies inside the data.
const SETTLE_BARS = 8 + 20;

describe("trendline pattern detection over the whole series", () => {
  for (const [name, detect] of detectors) {
    it(`${name} keeps every settled pattern when more bars are added`, () => {
      let checked = 0;
      const missing: string[] = [];
      for (const seed of SEEDS) {
        const candles = makeRandomWalk(2000, seed);
        const onFull = new Set(detect(candles).map(key));
        for (const prefixLength of PREFIXES) {
          const settledBefore = candles[prefixLength - 1 - SETTLE_BARS].time;
          const onPrefix = detect(candles.slice(0, prefixLength)).filter(
            (p) => p.pattern.endTime < settledBefore,
          );
          checked += onPrefix.length;
          for (const p of onPrefix) {
            if (!onFull.has(key(p)))
              missing.push(`seed ${seed}, prefix ${prefixLength}: ${key(p)}`);
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
      expect(missing).toEqual([]);
    });

    it(`${name} keeps every pattern reported on a prefix, from the bar it is detectable`, () => {
      const missing: string[] = [];
      let checked = 0;
      for (const seed of [3, 11]) {
        const candles = makeRandomWalk(800, seed);
        const onFull = new Set(detect(candles).map(key));
        // Cut the series at every bar: whatever is reported then must stay
        for (let cut = 30; cut < candles.length; cut++) {
          for (const p of detect(candles.slice(0, cut + 1))) {
            checked++;
            if (!onFull.has(key(p))) missing.push(`seed ${seed}, cut ${cut}: ${key(p)}`);
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
      expect([...new Set(missing.map((m) => m.split(": ")[1]))]).toEqual([]);
    });

    it(`${name} fits both trendlines to the same stretch of bars`, () => {
      const candles = makeRandomWalk(3000, 7);
      const patterns = detect(candles);
      expect(patterns.length).toBeGreaterThan(0);
      for (const p of patterns) {
        const upper = p.pattern.keyPoints
          .filter((k) => k.label === "upper_touch")
          .map((k) => k.index);
        const lower = p.pattern.keyPoints
          .filter((k) => k.label === "lower_touch")
          .map((k) => k.index);
        // Every lower touch lies within the span of the upper touches
        for (const i of lower) {
          expect(i).toBeGreaterThanOrEqual(Math.min(...upper));
          expect(i).toBeLessThanOrEqual(Math.max(...upper));
        }
      }
    });

    it(`${name} reports one pattern per overlapping cluster of the same type`, () => {
      const candles = makeRandomWalk(3000, 7);
      const patterns = detect(candles);
      const indexOf = new Map(candles.map((c, i) => [c.time, i]));
      const spans = patterns.map((p) => ({
        type: p.type,
        start: indexOf.get(p.pattern.startTime) ?? -1,
        end: indexOf.get(p.pattern.endTime) ?? -1,
      }));
      for (let a = 0; a < spans.length; a++) {
        for (let b = a + 1; b < spans.length; b++) {
          if (spans[a].type !== spans[b].type) continue;
          const overlap =
            Math.min(spans[a].end, spans[b].end) - Math.max(spans[a].start, spans[b].start);
          const shorter = Math.min(spans[a].end - spans[a].start, spans[b].end - spans[b].start);
          expect(overlap).toBeLessThanOrEqual(0.5 * shorter);
        }
      }
    });
  }
});
