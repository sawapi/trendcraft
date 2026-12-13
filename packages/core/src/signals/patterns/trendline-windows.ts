/**
 * Window selection and de-duplication shared by the trendline pattern
 * detectors (triangle, wedge, channel).
 *
 * Both steps only look at swing points and patterns that end at or before a
 * given bar, so a pattern found on part of a series is found the same way on
 * a longer series once its pivots and breakout window are complete.
 */

import type { PatternSignal } from "./types";

/**
 * Points whose bar index lies in `[from, to]`, from a list sorted by index
 *
 * @example
 * ```ts
 * pointsInRange([{ index: 2 }, { index: 5 }, { index: 9 }], 3, 9); // [{ index: 5 }, { index: 9 }]
 * ```
 */
export function pointsInRange<T extends { index: number }>(
  points: readonly T[],
  from: number,
  to: number,
): T[] {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].index < from) lo = mid + 1;
    else hi = mid;
  }
  const out: T[] = [];
  for (let i = lo; i < points.length && points[i].index <= to; i++) out.push(points[i]);
  return out;
}

/** A detected pattern with the bar span it covers */
export type PatternCandidate = {
  signal: PatternSignal;
  startIndex: number;
  endIndex: number;
  /** First bar at which the pattern can be detected: its last pivot confirmed */
  detectIndex: number;
};

/**
 * Keep one pattern per cluster of overlapping patterns of the same type
 *
 * Patterns are taken in order of the bar at which they become detectable
 * (then their first bar). A pattern is dropped when it shares more than
 * `maxOverlap` of the shorter of the two spans with a pattern of the same
 * type already kept. The pattern of a cluster that is detectable first is
 * kept, so a pattern detected later can never replace one already reported.
 *
 * @param candidates - Patterns in detection order
 * @param maxOverlap - Overlap share of the shorter span above which a pattern is a duplicate (default 0.5)
 * @returns The kept patterns, ordered by the bar at which they become detectable
 *
 * @example
 * ```ts
 * const candidates: PatternCandidate[] = []; // filled by a detector
 * const kept = keepFirstOfOverlapping(candidates);
 * ```
 */
export function keepFirstOfOverlapping(
  candidates: PatternCandidate[],
  maxOverlap = 0.5,
): PatternSignal[] {
  // Array.prototype.sort is stable, so ties keep detection order
  const ordered = [...candidates].sort(
    (a, b) => a.detectIndex - b.detectIndex || a.startIndex - b.startIndex,
  );
  const kept: PatternCandidate[] = [];
  for (const cand of ordered) {
    let duplicate = false;
    // `kept` is ordered by detection bar, which is after each pattern's last
    // bar: once it is at or before this start, no earlier pattern can overlap
    for (let i = kept.length - 1; i >= 0 && kept[i].detectIndex > cand.startIndex; i--) {
      const k = kept[i];
      if (k.signal.type !== cand.signal.type) continue;
      const overlap = Math.min(k.endIndex, cand.endIndex) - Math.max(k.startIndex, cand.startIndex);
      const shorter = Math.min(k.endIndex - k.startIndex, cand.endIndex - cand.startIndex);
      if (overlap > maxOverlap * shorter) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) kept.push(cand);
  }
  return kept.map((k) => k.signal);
}
