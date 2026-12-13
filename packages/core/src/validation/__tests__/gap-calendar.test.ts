import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../types";
import { detectGaps } from "../gap-detection";
import { validateCandles } from "../validate";

const MIN = 60_000;

/** 5-minute bars 14:30–21:00 UTC (US regular hours) on the given UTC dates. */
function session(dates: string[]): NormalizedCandle[] {
  const out: NormalizedCandle[] = [];
  for (const date of dates) {
    const open = Date.parse(`${date}T14:30:00Z`);
    for (let t = open; t < open + 390 * MIN; t += 5 * MIN) {
      out.push({ time: t, open: 100, high: 101, low: 99, close: 100, volume: 1 });
    }
  }
  return out;
}

const HOLIDAYS = new Set(["2025-01-20"]);
const NYSE = {
  isTradingDay: (d: Date) => d.getUTCDay() % 6 !== 0 && !HOLIDAYS.has(d.toISOString().slice(0, 10)),
};

// Two weeks: Mon 13 to Fri 17, (weekend), (Mon 20 holiday), Tue 21 to Fri 24
const WEEK = [
  "2025-01-13",
  "2025-01-14",
  "2025-01-15",
  "2025-01-16",
  "2025-01-17",
  "2025-01-21",
  "2025-01-22",
  "2025-01-23",
  "2025-01-24",
];

describe("detectGaps with a trading calendar", () => {
  it("reports every overnight break of intraday bars without one", () => {
    expect(detectGaps(session(WEEK)).length).toBeGreaterThan(0);
  });

  it("does not report overnight, weekend or holiday breaks with one", () => {
    expect(detectGaps(session(WEEK), { calendar: NYSE })).toEqual([]);
  });

  it("still reports a trading day that is missing", () => {
    // Wednesday 2025-01-22 present, Tuesday 2025-01-21 missing
    const findings = detectGaps(session(["2025-01-17", "2025-01-22"]), { calendar: NYSE });
    expect(findings).toHaveLength(1);
    expect(findings[0].time).toBe(Date.parse("2025-01-22T14:30:00Z"));
  });

  it("still reports a hole inside a day", () => {
    const bars = session(["2025-01-16"]).filter(
      (c) =>
        c.time < Date.parse("2025-01-16T16:00:00Z") || c.time >= Date.parse("2025-01-16T17:00:00Z"),
    );
    expect(detectGaps(bars, { calendar: NYSE })).toHaveLength(1);
  });

  it("does not report holidays on daily bars either", () => {
    const daily = ["2025-01-16", "2025-01-17", "2025-01-21", "2025-01-22", "2025-01-23"].map(
      (d) => ({
        time: Date.parse(`${d}T00:00:00Z`),
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: 1,
      }),
    );
    // Fri -> Tue spans a holiday Monday: 4 days, over 3x the 1-day interval
    expect(detectGaps(daily, { maxGapMultiplier: 3 }).length).toBe(1);
    expect(detectGaps(daily, { calendar: NYSE })).toEqual([]);
  });

  it("is read through validateCandles({ gaps: { calendar } })", () => {
    const bars = session(WEEK);
    const gapFindings = (r: ReturnType<typeof validateCandles>) =>
      [...r.errors, ...r.warnings].filter((f) => f.category === "gap");
    expect(gapFindings(validateCandles(bars, { gaps: {} })).length).toBeGreaterThan(0);
    expect(gapFindings(validateCandles(bars, { gaps: { calendar: NYSE } }))).toEqual([]);
  });

  it("still reports a hole that runs into the overnight break", () => {
    // Wed 16:00Z to Thu 19:00Z missing: about 1.4 sessions, no trading day between
    const from = Date.parse("2025-01-22T16:00:00Z");
    const to = Date.parse("2025-01-23T19:00:00Z");
    const bars = session(WEEK).filter((c) => c.time < from || c.time >= to);
    const findings = detectGaps(bars, { calendar: NYSE });
    expect(findings).toHaveLength(1);
    expect(findings[0].time).toBe(to);
  });

  it("still reports a hole that runs across a weekend and a holiday", () => {
    // Fri 15:00Z to Tue 20:00Z, across the holiday Monday
    const from = Date.parse("2025-01-17T15:00:00Z");
    const to = Date.parse("2025-01-21T20:00:00Z");
    const bars = session(WEEK).filter((c) => c.time < from || c.time >= to);
    expect(detectGaps(bars, { calendar: NYSE })).toHaveLength(1);
  });

  it("reports a hole across 00:00 UTC in a market that never closes", () => {
    const start = Date.parse("2025-01-13T00:00:00Z");
    const bars: NormalizedCandle[] = [];
    for (let t = start; t < start + 5 * 24 * 60 * MIN; t += 5 * MIN) {
      if (t >= Date.parse("2025-01-14T01:00:00Z") && t < Date.parse("2025-01-15T23:00:00Z"))
        continue;
      bars.push({ time: t, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    }
    expect(detectGaps(bars, { calendar: { isTradingDay: () => true } })).toHaveLength(1);
  });

  it("rejects a calendar without isTradingDay, such as a preset", () => {
    expect(() => detectGaps(session(WEEK), { calendar: {} as unknown as typeof NYSE })).toThrow(
      TypeError,
    );
  });
  it("does not let a hole in one of few breaks hide itself", () => {
    // Three sessions; Wednesday 16:00Z to Thursday 19:00Z missing
    const from = Date.parse("2025-01-22T16:00:00Z");
    const to = Date.parse("2025-01-23T19:00:00Z");
    const bars = session(["2025-01-21", "2025-01-22", "2025-01-23"]).filter(
      (c) => c.time < from || c.time >= to,
    );
    expect(detectGaps(bars, { calendar: NYSE }).map((f) => f.time)).toContain(to);
  });
});
