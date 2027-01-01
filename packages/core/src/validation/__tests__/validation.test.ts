import { describe, expect, it } from "vitest";
import { normalizeAndValidate } from "../../core/normalize";
import type { NormalizedCandle } from "../../types";
import { detectDuplicates, removeDuplicates } from "../duplicate-detection";
import { detectGaps } from "../gap-detection";
import { detectOhlcErrors, detectPriceSpikes, detectVolumeAnomalies } from "../outlier-detection";
import { detectSplitHints } from "../split-detection";
import { detectStaleData } from "../stale-detection";
import type { ValidationOptions } from "../types";

import { validateCandles } from "../validate";

// Helper to create test candles
function makeCandle(
  time: number,
  close: number,
  volume = 1000,
  open?: number,
  high?: number,
  low?: number,
): NormalizedCandle {
  const o = open ?? close;
  const h = high ?? Math.max(o, close) * 1.01;
  const l = low ?? Math.min(o, close) * 0.99;
  return { time, open: o, high: h, low: l, close, volume };
}

const DAY = 86400000;
/** Bar times must be epoch milliseconds, not a bare multiple of a day. */
const T0 = 1_700_000_000_000;

describe("gap-detection", () => {
  it("detects time gaps", () => {
    const candles = [
      makeCandle(DAY * 1, 100),
      makeCandle(DAY * 2, 101),
      makeCandle(DAY * 5, 102), // 3-day gap
      makeCandle(DAY * 6, 103),
    ];
    const findings = detectGaps(candles, {
      maxGapMultiplier: 2,
      skipWeekends: false,
    });
    expect(findings.length).toBe(1);
    expect(findings[0].severity).toBe("warning");
    expect(findings[0].category).toBe("gap");
  });

  it("skips weekend gaps when enabled", () => {
    // Create candles that span a weekend (Friday to Monday)
    // Jan 3, 2025 = Friday, Jan 6, 2025 = Monday
    const fri = new Date("2025-01-03T00:00:00Z").getTime();
    const mon = new Date("2025-01-06T00:00:00Z").getTime();
    const tue = new Date("2025-01-07T00:00:00Z").getTime();
    const candles = [makeCandle(fri, 100), makeCandle(mon, 101), makeCandle(tue, 102)];
    const findings = detectGaps(candles, {
      maxGapMultiplier: 2,
      skipWeekends: true,
    });
    expect(findings.length).toBe(0);
  });

  it("returns empty for fewer than 2 candles", () => {
    const findings = detectGaps([makeCandle(DAY, 100)]);
    expect(findings.length).toBe(0);
  });
});

describe("duplicate-detection", () => {
  it("detects duplicate timestamps", () => {
    const candles = [
      makeCandle(DAY, 100),
      makeCandle(DAY, 101), // duplicate
      makeCandle(DAY * 2, 102),
    ];
    const findings = detectDuplicates(candles);
    expect(findings.length).toBe(1);
    expect(findings[0].severity).toBe("error");
  });

  it("removeDuplicates keeps last occurrence", () => {
    const candles = [makeCandle(DAY, 100), makeCandle(DAY, 101), makeCandle(DAY * 2, 102)];
    const cleaned = removeDuplicates(candles);
    expect(cleaned.length).toBe(2);
    expect(cleaned[0].close).toBe(101);
  });

  it("returns empty for no duplicates", () => {
    const candles = [makeCandle(DAY, 100), makeCandle(DAY * 2, 101)];
    const findings = detectDuplicates(candles);
    expect(findings.length).toBe(0);
  });
});

describe("outlier-detection", () => {
  it("detects OHLC inconsistencies", () => {
    const candles: NormalizedCandle[] = [
      { time: DAY, open: 100, high: 95, low: 90, close: 98, volume: 1000 }, // high < open
    ];
    const findings = detectOhlcErrors(candles);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].severity).toBe("error");
  });

  it("detects high < low", () => {
    const candles: NormalizedCandle[] = [
      { time: DAY, open: 100, high: 90, low: 95, close: 92, volume: 1000 },
    ];
    const findings = detectOhlcErrors(candles);
    const highLow = findings.find((f) => f.message.includes("High") && f.message.includes("< Low"));
    expect(highLow).toBeDefined();
  });

  it("detects NaN OHLCV fields (regression — NaN propagates silently through rolling indicators otherwise)", () => {
    const candles: NormalizedCandle[] = [
      { time: DAY, open: Number.NaN, high: 105, low: 95, close: 100, volume: 1000 },
      { time: 2 * DAY, open: 100, high: 105, low: 95, close: Number.NaN, volume: 1000 },
      { time: 3 * DAY, open: 100, high: 105, low: 95, close: 100, volume: Number.NaN },
    ];
    const findings = detectOhlcErrors(candles);
    expect(findings.find((f) => f.message.includes("open") && f.index === 0)).toBeDefined();
    expect(findings.find((f) => f.message.includes("close") && f.index === 1)).toBeDefined();
    expect(findings.find((f) => f.message.includes("volume") && f.index === 2)).toBeDefined();
  });

  it("detects Infinity OHLCV fields", () => {
    const candles: NormalizedCandle[] = [
      {
        time: DAY,
        open: 100,
        high: Number.POSITIVE_INFINITY,
        low: 95,
        close: 100,
        volume: 1000,
      },
    ];
    const findings = detectOhlcErrors(candles);
    expect(
      findings.find((f) => f.message.includes("high") && f.message.includes("Infinity")),
    ).toBeDefined();
  });

  it("skips relational checks once a non-finite price field is found (avoids confusing NaN < x findings)", () => {
    const candles: NormalizedCandle[] = [
      { time: DAY, open: 100, high: Number.NaN, low: 95, close: 100, volume: 1000 },
    ];
    const findings = detectOhlcErrors(candles);
    // Only the NaN finding, not also "High < Low" (which would be false anyway since NaN comparisons return false).
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain("high");
    expect(findings[0].message).toContain("NaN");
  });

  it("still reports OHLC inequalities when only `volume` is non-finite (regression)", () => {
    // volume NaN alone shouldn't suppress the price-structure checks —
    // the inequalities don't reference volume and stay meaningful.
    const candles: NormalizedCandle[] = [
      { time: DAY, open: 100, high: 90, low: 95, close: 92, volume: Number.NaN },
    ];
    const findings = detectOhlcErrors(candles);
    expect(findings.find((f) => f.message.includes("volume"))).toBeDefined();
    // The High < Low / High < max(O,C) / Low > min(O,C) findings must
    // still surface even though volume failed.
    expect(
      findings.find((f) => f.message.includes("High") && f.message.includes("< Low")),
    ).toBeDefined();
  });

  it("detects price spikes", () => {
    const candles = [
      makeCandle(DAY, 100),
      makeCandle(DAY * 2, 130), // 30% jump
    ];
    const findings = detectPriceSpikes(candles, {
      maxPriceChangePercent: 20,
    });
    expect(findings.length).toBe(1);
  });

  it("does not flag normal price changes", () => {
    const candles = [
      makeCandle(DAY, 100),
      makeCandle(DAY * 2, 105), // 5% change
    ];
    const findings = detectPriceSpikes(candles, {
      maxPriceChangePercent: 20,
    });
    expect(findings.length).toBe(0);
  });

  it("detects volume anomalies", () => {
    // 20 normal volume bars with slight variation + 1 extreme spike
    const candles = Array.from({ length: 21 }, (_, i) =>
      makeCandle(DAY * (i + 1), 100 + i, i < 20 ? 1000 + (i % 3) * 10 : 100000),
    );
    const findings = detectVolumeAnomalies(candles, {
      zScoreThreshold: 4,
      lookback: 20,
    });
    expect(findings.length).toBe(1);
    expect(findings[0].category).toBe("volume");
  });
});

describe("stale-detection", () => {
  it("detects stale data", () => {
    const candles = Array.from({ length: 10 }, (_, i) => makeCandle(DAY * (i + 1), 100, 1000 + i));
    const findings = detectStaleData(candles, { minConsecutive: 5 });
    expect(findings.length).toBe(1);
  });

  it("does not flag varying prices", () => {
    const candles = Array.from({ length: 10 }, (_, i) => makeCandle(DAY * (i + 1), 100 + i));
    const findings = detectStaleData(candles, { minConsecutive: 5 });
    expect(findings.length).toBe(0);
  });

  it("detects stale streak at end of data", () => {
    const candles = [
      makeCandle(DAY, 100),
      makeCandle(DAY * 2, 105),
      ...Array.from({ length: 6 }, (_, i) => makeCandle(DAY * (i + 3), 110)),
    ];
    const findings = detectStaleData(candles, { minConsecutive: 5 });
    expect(findings.length).toBe(1);
  });
});

describe("split-detection", () => {
  it("detects 2:1 split hint", () => {
    const candles = [
      makeCandle(DAY, 200),
      makeCandle(DAY * 2, 100), // 50% drop = possible 2:1 split
    ];
    const findings = detectSplitHints(candles);
    expect(findings.length).toBe(1);
    expect(findings[0].severity).toBe("info");
    expect(findings[0].category).toBe("split");
    expect(findings[0].message).toContain("2:1 split");
  });

  it("detects reverse split hint", () => {
    const candles = [
      makeCandle(DAY, 50),
      makeCandle(DAY * 2, 100), // 2x = possible 1:2 reverse split
    ];
    const findings = detectSplitHints(candles);
    expect(findings.length).toBe(1);
    expect(findings[0].message).toContain("reverse split");
  });

  it("finds ratios beyond 10, on a day when the price also moves", () => {
    const quiet = Array.from({ length: 10 }, (_, i) =>
      makeCandle(DAY * (i + 1), 1 + (i % 2) / 100),
    );
    const split = { ...makeCandle(DAY * 11, 15), open: 20 }; // opens at about 20x, closes at 15x
    const findings = detectSplitHints([...quiet, split]);
    expect(findings.length).toBe(1);
    expect(findings[0].message).toContain("1:20 reverse split at index 10");
  });

  it("does not take a jump on news for a split: far more money is traded", () => {
    const quiet = Array.from({ length: 10 }, (_, i) =>
      makeCandle(DAY * (i + 1), 1 + (i % 2) / 100),
    );
    const onDay11 = (volume: number) =>
      detectSplitHints([...quiet, makeCandle(DAY * 11, 3, volume)]);
    expect(onDay11(1000 / 3)).toHaveLength(1);
    expect(onDay11(1_000_000)).toEqual([]);
  });

  it("needs a jump of 1.8 times", () => {
    const to = (close: number) =>
      detectSplitHints([makeCandle(DAY, 100), makeCandle(DAY * 2, close)]);
    expect(to(175)).toEqual([]);
    expect(to(185)).toHaveLength(1);
    expect(to(57)).toEqual([]);
    expect(to(54)).toHaveLength(1);
  });

  it("compares turnover with the median of the 20 bars before, without empty ones", () => {
    // Turnover of each bar before the jump; the jump's own is `times` x 100.
    const found = (before: number[], times: number) =>
      detectSplitHints([
        ...before.map((t, i) => makeCandle(DAY * (i + 1), 1, t)),
        makeCandle(DAY * (before.length + 1), 4, (times * 100) / 4),
      ]).length;
    const usual = new Array(20).fill(100);
    expect(found(usual, 49)).toBe(1);
    expect(found(usual, 51)).toBe(0);
    // Older bars do not count, and neither do a few odd ones, high or low
    expect(found([...new Array(30).fill(1e6), ...usual], 51)).toBe(0);
    expect(found([...usual.slice(3), 1e6, 1e6, 1e6], 51)).toBe(0);
    expect(found([...usual.slice(10), 1e6, ...usual.slice(11)], 51)).toBe(0);
    expect(found([1, 1, 1, ...usual.slice(3)], 49)).toBe(1);
    expect(found([...new Array(15).fill(0), ...usual.slice(15)], 49)).toBe(1);
  });

  it("does not read a fall during the day as a split", () => {
    const fall = { ...makeCandle(DAY * 2, 50), open: 99 };
    expect(detectSplitHints([makeCandle(DAY, 100), fall])).toEqual([]);
  });

  it("skips prices that are zero or not a number", () => {
    const candles = [100, 0, 100, Number.NaN, 100].map((p, i) => makeCandle(DAY * (i + 1), p));
    expect(detectSplitHints(candles)).toEqual([]);
  });

  it("does not flag normal price changes", () => {
    const candles = [
      makeCandle(DAY, 100),
      makeCandle(DAY * 2, 95), // 5% drop, not a split ratio
    ];
    const findings = detectSplitHints(candles);
    expect(findings.length).toBe(0);
  });
});

describe("validateCandles", () => {
  it("passes each check its settings", () => {
    const candles = [100, 101, 102, 102, 102, 103, 111].map((p, i) =>
      makeCandle(DAY * 200 * 365 + DAY * i, p, i === 6 ? 1300 : 1000 + (i % 2) * 50),
    );
    const found = (options: ValidationOptions) =>
      validateCandles(candles, options).warnings.map((w) => [w.category, w.index]);
    expect(found({})).toEqual([]);
    expect(found({ stale: { minConsecutive: 3 } })).toEqual([["stale", 2]]);
    expect(found({ stale: { minConsecutive: 4 } })).toEqual([]);
    expect(found({ spikes: { maxPriceChangePercent: 5 } })).toEqual([["spike", 6]]);
    expect(found({ volumeAnomalies: { lookback: 5 } })).toEqual([["volume", 6]]);
  });

  it("returns valid for clean data", () => {
    const candles = Array.from({ length: 10 }, (_, i) => makeCandle(DAY * (i + 1), 100 + i));
    const result = validateCandles(candles);
    expect(result.valid).toBe(true);
    expect(result.errors.length).toBe(0);
  });

  it("autoClean removes duplicates and sorts", () => {
    const candles = [
      makeCandle(T0 + DAY * 2, 102),
      makeCandle(T0 + DAY, 100),
      makeCandle(T0 + DAY, 101), // duplicate
    ];
    const result = validateCandles(candles, { autoClean: true });
    expect(result.cleanedCandles).toBeDefined();
    expect(result.cleanedCandles?.length).toBe(2);
    expect(result.cleanedCandles?.[0].time).toBe(T0 + DAY);
  });

  it("accepts raw Candle[] with string time", () => {
    const candles = [
      {
        time: "2025-01-01",
        open: 100,
        high: 105,
        low: 95,
        close: 102,
        volume: 1000,
      },
      {
        time: "2025-01-02",
        open: 102,
        high: 106,
        low: 100,
        close: 104,
        volume: 1100,
      },
    ];
    const result = validateCandles(candles);
    expect(result.valid).toBe(true);
  });

  it("respects disabled checks", () => {
    const candles = [
      makeCandle(DAY, 100),
      makeCandle(DAY, 101), // duplicate
    ];
    const result = validateCandles(candles, { duplicates: false });
    // Should not find duplicate errors when disabled
    expect(result.errors.filter((e) => e.category === "duplicate").length).toBe(0);
  });

  it("split hints are disabled by default", () => {
    const candles = [
      makeCandle(DAY, 200),
      makeCandle(DAY * 2, 100), // 2:1 split
    ];
    const result = validateCandles(candles);
    expect(result.info.filter((f) => f.category === "split").length).toBe(0);

    // Enable splits
    const resultWithSplits = validateCandles(candles, { splits: true });
    expect(resultWithSplits.info.filter((f) => f.category === "split").length).toBe(1);
  });
});

describe("validateCandles: non-finite time", () => {
  const T0 = Date.UTC(2024, 0, 1);
  const good = (day: number) => ({
    time: T0 + day * DAY,
    open: 100,
    high: 105,
    low: 95,
    close: 100,
    volume: 1,
  });

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["missing", undefined],
    ["unparseable", "not a date"],
  ])("reports a %s time as an ohlc error, without NaN gap warnings", (_name, bad) => {
    const candles = [good(1), { ...good(2), time: bad as number }, good(3), good(4)];
    const result = validateCandles(candles);
    expect(result.valid).toBe(false);
    const timeErrors = result.errors.filter((f) => f.message.startsWith("time ("));
    expect(timeErrors).toHaveLength(1);
    expect(timeErrors[0].category).toBe("ohlc");
    expect(result.warnings.filter((f) => f.message.includes("NaN"))).toEqual([]);
  });

  it("still checks the prices of a row whose time is bad", () => {
    const candles = [
      good(1),
      { time: Number.NaN, open: 100, high: 90, low: 95, close: 92, volume: 1 },
    ];
    const messages = validateCandles(candles).errors.map((f) => f.message);
    expect(messages.some((m) => m.startsWith("time ("))).toBe(true);
    expect(messages.some((m) => m.includes("< Low"))).toBe(true);
  });

  it("reports the bad row's position in the input when times are already epoch ms", () => {
    const candles = [good(1), { ...good(2), time: Number.NaN }, good(3)];
    const timeError = validateCandles(candles).errors.find((f) => f.message.startsWith("time ("));
    expect(timeError?.index).toBe(1);
  });

  it("puts a row with a bad time last when it parses times, so the others keep their order", () => {
    const iso = (day: number) => new Date(T0 + day * DAY).toISOString();
    const candles = [
      { ...good(0), time: iso(3) },
      { ...good(0), time: "not a date" },
      { ...good(0), time: iso(1) },
    ];
    const timeError = validateCandles(candles).errors.find((f) => f.message.startsWith("time ("));
    expect(timeError?.index).toBe(2);
  });

  it.each([
    ["NaN", Number.NaN],
    ["missing", undefined],
  ])("keeps the input position when the first row's time is %s", (_name, bad) => {
    const candles = [{ ...good(0), time: bad as number }, good(1), good(2), good(3)];
    const timeError = validateCandles(candles).errors.find((f) => f.message.startsWith("time ("));
    expect(timeError?.index).toBe(0);
  });

  it("does not treat two rows with a bad time as duplicates, and keeps both", () => {
    const candles = [
      good(1),
      { ...good(2), time: Number.NaN },
      good(3),
      { ...good(4), time: Number.NaN },
    ];
    const result = validateCandles(candles, { autoClean: true });
    expect(result.errors.filter((f) => f.category === "duplicate")).toEqual([]);
    expect(result.errors.filter((f) => f.message.startsWith("time ("))).toHaveLength(2);
    expect(result.cleanedCandles).toHaveLength(4);
    expect(removeDuplicates(candles).map((c) => c.time)).toEqual([
      T0 + DAY,
      T0 + 3 * DAY,
      Number.NaN,
      Number.NaN,
    ]);
  });

  it("normalizeAndValidate reports an unparseable time instead of throwing", () => {
    const iso = (day: number) => new Date(T0 + day * DAY).toISOString();
    const raw = [
      { ...good(0), time: iso(1) },
      { ...good(0), time: "not a date" },
      { ...good(0), time: iso(2) },
    ];
    const { candles, validation } = normalizeAndValidate(raw, {});
    expect(validation?.valid).toBe(false);
    expect(candles).toHaveLength(3);
    expect(Number.isNaN(candles[2].time)).toBe(true);
    // Without options it is plain normalization, which still throws
    expect(() => normalizeAndValidate(raw)).toThrow();
  });

  it("keeps finite rows in time order when a bad row is present", () => {
    const candles = [good(3), { ...good(0), time: Number.NaN }, good(1), good(2)];
    const result = validateCandles(candles, { autoClean: true });
    expect(result.cleanedCandles?.slice(0, 3).map((c) => c.time)).toEqual([
      T0 + DAY,
      T0 + 2 * DAY,
      T0 + 3 * DAY,
    ]);
  });
});

describe("normalizeAndValidate", () => {
  it("normalizes and validates", () => {
    const candles = [
      {
        time: "2025-01-01",
        open: 100,
        high: 105,
        low: 95,
        close: 102,
        volume: 1000,
      },
      {
        time: "2025-01-02",
        open: 102,
        high: 106,
        low: 100,
        close: 104,
        volume: 1100,
      },
    ];
    const result = normalizeAndValidate(candles, {
      gaps: false,
      spikes: false,
      stale: false,
      volumeAnomalies: false,
    });
    expect(result.candles.length).toBe(2);
    expect(result.validation).toBeDefined();
    expect(result.validation?.valid).toBe(true);
  });

  it("returns candles without validation when no options", () => {
    const candles = [
      {
        time: "2025-01-01",
        open: 100,
        high: 105,
        low: 95,
        close: 102,
        volume: 1000,
      },
    ];
    const result = normalizeAndValidate(candles);
    expect(result.candles.length).toBe(1);
    expect(result.validation).toBeUndefined();
  });
});
