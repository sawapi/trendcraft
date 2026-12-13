/**
 * Triangle, wedge and channel detection must cover the whole series: adding
 * bars after a pattern must not make that pattern disappear.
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

describe("trendline pattern detection over the whole series", () => {
  const candles = makeRandomWalk(2000, 7);
  const prefixLength = 1000;
  // Largest swing scale (3 + 5) plus the breakout search window (20 bars)
  const settledBefore = candles[prefixLength - 1 - 8 - 20].time;

  for (const [name, detect] of detectors) {
    it(`${name} keeps patterns found on a prefix when more bars are added`, () => {
      const onPrefix = detect(candles.slice(0, prefixLength)).filter(
        (p) => p.pattern.endTime < settledBefore,
      );
      const onFull = new Set(detect(candles).map(key));

      expect(onPrefix.length).toBeGreaterThan(0);
      const missing = onPrefix.filter((p) => !onFull.has(key(p)));
      expect(missing.map(key)).toEqual([]);
    });
  }
});
