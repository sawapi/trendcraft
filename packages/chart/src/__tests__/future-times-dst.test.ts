/**
 * Times of the slots after the last bar step in the chart's time zone: bars
 * at midnight stay at midnight across a daylight saving change.
 */

import { describe, expect, it } from "vitest";
import { fromWallClock, wallClock } from "../core/time-zone";
import type { CandleData } from "../core/types";
import { futureBarTimes } from "../renderer/time-axis-marks";
import { makeCandle } from "./helpers/mock-ctx";

describe("across daylight saving changes in New York", () => {
  const tz = "America/New_York";
  /** Wall clock in New York as "YYYY-MM-DD HH:MM" */
  const local = (t: number) => wallClock(t, tz).toISOString().slice(0, 16).replace("T", " ");
  /** Epoch time of a New York wall-clock date at midnight */
  const at = (y: number, m: number, d: number) => fromWallClock(Date.UTC(y, m, d), tz);

  it.each([
    ["fall", 2024, 9, 28],
    ["spring", 2025, 2, 3],
  ] as const)("keeps daily bars at midnight (%s)", (_name, y, m, d) => {
    // Weekdays at midnight New York time, up to the Friday before the change
    const candles: CandleData[] = [];
    for (let k = -40; k <= 4; k++) {
      const t = at(y, m, d + k);
      const wd = wallClock(t, tz).getUTCDay();
      if (wd !== 0 && wd !== 6) candles.push(makeCandle(t, 100));
    }
    const times = futureBarTimes(candles, 10, tz);
    for (const t of times) expect(local(t).slice(11)).toBe("00:00");
    expect(times.map((t) => wallClock(t, tz).getUTCDay())).not.toContain(0);
  });

  it.each([
    ["fall", 2024, 7, 5],
    ["spring", 2025, 0, 6],
  ] as const)("keeps weekly bars on Monday at midnight (%s)", (_name, y, m, d) => {
    const candles = Array.from({ length: 12 }, (_, i) => makeCandle(at(y, m, d + 7 * i), 100));
    const times = futureBarTimes(candles, 8, tz);
    for (const t of times) {
      expect(local(t).slice(11)).toBe("00:00");
      expect(wallClock(t, tz).getUTCDay()).toBe(1);
    }
  });

  it.each([
    ["fall", 2024, 4],
    ["spring", 2024, 10],
  ] as const)("keeps monthly bars on the 1st at midnight (%s)", (_name, y, m) => {
    const candles = Array.from({ length: 6 }, (_, i) => makeCandle(at(y, m + i, 1), 100));
    const times = futureBarTimes(candles, 4, tz);
    for (const t of times) expect(local(t).slice(8)).toBe("01 00:00");
  });
});
