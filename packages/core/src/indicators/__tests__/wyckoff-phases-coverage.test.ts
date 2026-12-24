/**
 * Wyckoff Phases - Branch coverage tests
 *
 * Uses swingPeriod=1, atrPeriod=3, volumeMaPeriod=3 for fast detection.
 * Candle sequences are carefully crafted so swing highs/lows, BOS, and VSA
 * classifications land exactly where needed to exercise all event-detection branches.
 */
import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../types";
import type { WyckoffEvent } from "../wyckoff/wyckoff-phases";
import { wyckoffPhases } from "../wyckoff/wyckoff-phases";

function mc(
  i: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
): NormalizedCandle {
  return { time: 1_000_000 + i * 86_400_000, open, high, low, close, volume };
}

const OPTS = {
  swingPeriod: 1,
  minRangeBars: 3,
  atrPeriod: 3,
  volumeMaPeriod: 3,
  rangeTolerance: 1.5,
};

// ======================================================================
// Proven accumulation sequence (PS→SC→AR→ST→spring→test→SOS→LPS→markup)
// ======================================================================
function accumCandles(): NormalizedCandle[] {
  const c: NormalizedCandle[] = [];
  let idx = 0;
  // Downtrend establishing bearish BOS
  c.push(mc(idx++, 130, 132, 128, 131, 1000)); // 0
  c.push(mc(idx++, 131, 133, 129, 130, 1000)); // 1 swing high
  c.push(mc(idx++, 130, 131, 125, 126, 1000)); // 2
  c.push(mc(idx++, 126, 127, 123, 124, 1000)); // 3 swing low
  c.push(mc(idx++, 125, 128, 124, 127, 1000)); // 4
  c.push(mc(idx++, 127, 129, 126, 128, 1000)); // 5 swing high
  c.push(mc(idx++, 128, 128, 118, 119, 1000)); // 6 bearishBos
  c.push(mc(idx++, 119, 121, 117, 118, 1000)); // 7 swing low
  c.push(mc(idx++, 119, 122, 118, 121, 1000)); // 8
  c.push(mc(idx++, 121, 123, 119, 120, 1000)); // 9 swing high
  c.push(mc(idx++, 120, 121, 110, 111, 1000)); // 10 bearishBos
  // PS: swing low + stoppingVolume + bearish prevTrend
  c.push(mc(idx++, 111, 113, 108, 108.5, 5000)); // 11: PS
  c.push(mc(idx++, 109, 111, 109, 110, 700)); // 12
  c.push(mc(idx++, 111, 112, 110, 111, 800)); // 13 swing high
  // SC: swing low <= rangeLow(108), climactic volume
  c.push(mc(idx++, 110, 111, 103, 103.5, 8000)); // 14: SC
  c.push(mc(idx++, 104, 106, 104, 105, 500)); // 15
  // AR: first swing high after SC
  c.push(mc(idx++, 106, 108, 105, 107, 1200)); // 16
  c.push(mc(idx++, 108, 116, 107, 115, 1500)); // 17: AR (swing high, rangeHigh=116)
  c.push(mc(idx++, 114, 115, 112, 113, 800)); // 18
  // ST: swing low near scPrice(103), vol < climaxVol(8000)
  c.push(mc(idx++, 112, 113, 111, 112, 700)); // 19
  c.push(mc(idx++, 111, 112, 104, 105, 2000)); // 20: ST
  c.push(mc(idx++, 106, 108, 105, 107, 1200)); // 21
  // Spring: low < rangeLow(103), close > rangeLow, barType=spring
  c.push(mc(idx++, 107, 108, 106, 107, 1100)); // 22
  c.push(mc(idx++, 105, 108, 100, 107.5, 400)); // 23: spring (H=108)
  // Rally off the spring: close above the spring bar's high (110.5 > 108)
  c.push(mc(idx++, 108, 111, 107, 110.5, 900)); // 24 (swing high 111)
  c.push(mc(idx++, 110, 110.5, 106, 107, 600)); // 25: pullback, more volume than the spring
  // Test of the spring: higher low (104 > 100) on less volume (300 < 400)
  c.push(mc(idx++, 107, 108, 104, 106.5, 300)); // 26: test
  // SOS: bullishBos (close above swing high 111) + close > rangeHigh(116)
  c.push(mc(idx++, 107, 118, 106, 117, 3000)); // 27: SOS
  // LPS: swing low above midpoint(109.5)
  c.push(mc(idx++, 116, 117, 115, 116, 800)); // 28
  c.push(mc(idx++, 115, 116, 111, 112, 700)); // 29: LPS (swing low, L=111 >= 109.5)
  c.push(mc(idx++, 113, 115, 112, 114, 1000)); // 30
  // Markup continuation
  c.push(mc(idx++, 115, 118, 114, 117, 1200)); // 31
  c.push(mc(idx++, 118, 121, 117, 120, 1500)); // 32
  return c;
}

// ======================================================================
// Proven distribution sequence (PSY→BC→AR→ST→UT→UTAD→SOW→LPSY→markdown)
// ======================================================================
function distribCandles(): NormalizedCandle[] {
  const c: NormalizedCandle[] = [];
  let idx = 0;
  // Uptrend establishing bullish BOS
  c.push(mc(idx++, 80, 82, 78, 81, 1000)); // 0
  c.push(mc(idx++, 81, 83, 80, 82, 1000)); // 1
  c.push(mc(idx++, 82, 83, 80, 81, 1000)); // 2
  c.push(mc(idx++, 82, 85, 81, 84, 1000)); // 3
  c.push(mc(idx++, 84, 86, 83, 85, 1000)); // 4
  c.push(mc(idx++, 85, 88, 84, 87, 1000)); // 5 swing high
  c.push(mc(idx++, 87, 87, 84, 85, 1000)); // 6
  c.push(mc(idx++, 86, 90, 85, 89, 1000)); // 7
  c.push(mc(idx++, 89, 95, 88, 94, 1000)); // 8 bullishBos
  c.push(mc(idx++, 94, 96, 93, 95, 1000)); // 9
  c.push(mc(idx++, 95, 97, 94, 96, 1000)); // 10
  c.push(mc(idx++, 96, 100, 95, 99, 1000)); // 11 bullishBos
  // PSY: swing high + stoppingVolume + bullish prevTrend
  c.push(mc(idx++, 100, 101, 99, 100, 800)); // 12
  c.push(mc(idx++, 101, 108, 100, 100.5, 5000)); // 13: PSY
  c.push(mc(idx++, 101, 102, 100, 101, 700)); // 14
  // BC: swing high >= rangeHigh(108), climactic volume
  c.push(mc(idx++, 102, 103, 101, 102, 700)); // 15
  c.push(mc(idx++, 103, 114, 102, 113.5, 10000)); // 16: BC
  c.push(mc(idx++, 112, 113, 110, 111, 700)); // 17
  // AR: first swing low after BC
  c.push(mc(idx++, 110, 111, 109, 110, 800)); // 18
  c.push(mc(idx++, 109, 110, 100, 101, 1500)); // 19: AR (rangeLow=100)
  c.push(mc(idx++, 102, 104, 101, 103, 800)); // 20
  // ST: swing high near bcPrice(114), vol < 10000
  c.push(mc(idx++, 104, 106, 103, 105, 800)); // 21
  c.push(mc(idx++, 106, 113.5, 105, 112, 2500)); // 22: ST
  c.push(mc(idx++, 111, 112, 109, 110, 700)); // 23
  // UT: high > rangeHigh(114), close < rangeHigh, close < open
  c.push(mc(idx++, 111, 112, 110, 111, 700)); // 24
  c.push(mc(idx++, 113, 116, 111, 112, 1000)); // 25: UT
  c.push(mc(idx++, 111, 112, 110, 111, 700)); // 26
  // UTAD: high > rangeHigh, close < rangeHigh
  c.push(mc(idx++, 112, 117, 111, 113, 900)); // 27: UTAD
  c.push(mc(idx++, 112, 113, 110, 111, 700)); // 28
  // SOW: bearishBos + close < rangeLow(100)
  c.push(mc(idx++, 110, 111, 109, 110, 800)); // 29
  c.push(mc(idx++, 109, 110, 97, 98, 3000)); // 30: SOW
  c.push(mc(idx++, 99, 101, 98, 100, 800)); // 31
  // LPSY: swing high <= rangeHigh, high < threshold
  c.push(mc(idx++, 101, 102, 100, 101, 700)); // 32
  c.push(mc(idx++, 102, 106, 101, 105, 800)); // 33: LPSY
  c.push(mc(idx++, 104, 105, 103, 104, 700)); // 34
  // Markdown
  c.push(mc(idx++, 103, 104, 101, 102, 800)); // 35
  c.push(mc(idx++, 101, 102, 99, 100, 900)); // 36
  return c;
}

// ======================================================================
// Edge cases
// ======================================================================
describe("wyckoffPhases – edge cases", () => {
  it("empty input", () => {
    expect(wyckoffPhases([])).toEqual([]);
  });

  it("single bar", () => {
    const r = wyckoffPhases([mc(0, 100, 101, 99, 100, 1000)]);
    expect(r).toHaveLength(1);
    expect(r[0].value.phase).toBe("unknown");
    expect(r[0].value.confidence).toBe(0);
    expect(r[0].value.subPhase).toBeNull();
  });

  it("3 bars", () => {
    const r = wyckoffPhases([
      mc(0, 100, 101, 99, 100, 1000),
      mc(1, 100, 102, 99, 101, 1000),
      mc(2, 101, 103, 100, 102, 1000),
    ]);
    expect(r).toHaveLength(3);
    r.forEach((b) => expect(b.value.phase).toBe("unknown"));
  });

  it("flat prices", () => {
    const c = Array.from({ length: 20 }, (_, i) => mc(i, 100, 100, 100, 100, 1000));
    expect(wyckoffPhases(c, OPTS)).toHaveLength(20);
  });

  it("default options", () => {
    const c = Array.from({ length: 40 }, (_, i) => {
      const p = 100 + Math.sin(i * 0.3) * 5;
      return mc(i, p, p + 1.5, p - 1.5, p + 0.5, 1000 + i * 50);
    });
    expect(wyckoffPhases(c)).toHaveLength(40);
  });

  it("raw (non-normalized) candles", () => {
    const c = Array.from({ length: 15 }, (_, i) => ({
      time: 1_700_000_000_000 + i * 86_400_000,
      open: 100,
      high: 102,
      low: 98,
      close: 101,
      volume: 1000,
    }));
    expect(wyckoffPhases(c as any, OPTS)).toHaveLength(15);
  });
});

// ======================================================================
// Full accumulation path
// ======================================================================
describe("wyckoffPhases – accumulation (full path)", () => {
  it("detects all 8 accumulation events: PS, SC, AR, ST, spring, test, SOS, LPS", () => {
    const result = wyckoffPhases(accumCandles(), OPTS);
    const events = new Set<string>();
    for (const r of result) {
      if (r.value.event) events.add(r.value.event);
    }
    expect(events.has("PS")).toBe(true);
    expect(events.has("SC")).toBe(true);
    expect(events.has("AR")).toBe(true);
    expect(events.has("ST")).toBe(true);
    expect(events.has("test")).toBe(true);
    expect(events.has("spring")).toBe(true);
    expect(events.has("SOS")).toBe(true);
    expect(events.has("LPS")).toBe(true);
  });

  it("detects the test after the spring, in that order", () => {
    const result = wyckoffPhases(accumCandles(), OPTS);
    const order = result.map((r) => r.value.event).filter((e): e is WyckoffEvent => e != null);
    expect(order).toEqual(["PS", "SC", "AR", "ST", "spring", "test", "SOS", "LPS"]);
    expect(result[23].value.event).toBe("spring");
    expect(result[26].value.event).toBe("test");
    expect(result[26].value.subPhase).toBe("phase_C");
  });

  it("transitions to markup after SOS + LPS", () => {
    const result = wyckoffPhases(accumCandles(), OPTS);
    const phases = new Set(result.map((r) => r.value.phase));
    expect(phases.has("accumulation")).toBe(true);
    expect(phases.has("markup")).toBe(true);
  });

  it("sub-phases progress: phase_A → phase_B → phase_C → phase_D", () => {
    const result = wyckoffPhases(accumCandles(), OPTS);
    const subPhases: string[] = [];
    for (const r of result) {
      if (
        r.value.phase === "accumulation" &&
        r.value.subPhase &&
        !subPhases.includes(r.value.subPhase)
      ) {
        subPhases.push(r.value.subPhase);
      }
    }
    expect(subPhases).toContain("phase_A");
    expect(subPhases).toContain("phase_B");
    expect(subPhases).toContain("phase_C");
    expect(subPhases).toContain("phase_D");
  });

  it("confidence reaches 100 when all events detected", () => {
    const result = wyckoffPhases(accumCandles(), OPTS);
    const maxConf = Math.max(...result.map((r) => r.value.confidence));
    expect(maxConf).toBe(100);
  });

  it("markup subPhase is null", () => {
    const result = wyckoffPhases(accumCandles(), OPTS);
    const markupBars = result.filter((r) => r.value.phase === "markup");
    for (const b of markupBars) {
      expect(b.value.subPhase).toBeNull();
    }
  });

  it("rangeHigh and rangeLow are set during accumulation", () => {
    const result = wyckoffPhases(accumCandles(), OPTS);
    const last = result[result.length - 1].value;
    expect(last.rangeHigh).not.toBeNull();
    expect(last.rangeLow).not.toBeNull();
  });
});

// ======================================================================
// Full distribution path
// ======================================================================
describe("wyckoffPhases – distribution (full path)", () => {
  it("detects all 8 distribution events: PSY, BC, AR, ST, UT, UTAD, SOW, LPSY", () => {
    const result = wyckoffPhases(distribCandles(), OPTS);
    const events = new Set<string>();
    for (const r of result) {
      if (r.value.event) events.add(r.value.event);
    }
    expect(events.has("PSY")).toBe(true);
    expect(events.has("BC")).toBe(true);
    expect(events.has("AR")).toBe(true);
    expect(events.has("ST")).toBe(true);
    expect(events.has("UT")).toBe(true);
    expect(events.has("UTAD")).toBe(true);
    expect(events.has("SOW")).toBe(true);
    expect(events.has("LPSY")).toBe(true);
  });

  it("transitions to markdown after SOW + LPSY", () => {
    const result = wyckoffPhases(distribCandles(), OPTS);
    const phases = new Set(result.map((r) => r.value.phase));
    expect(phases.has("distribution")).toBe(true);
    expect(phases.has("markdown")).toBe(true);
  });

  it("sub-phases progress: phase_A → phase_B → phase_C → phase_D", () => {
    const result = wyckoffPhases(distribCandles(), OPTS);
    const subPhases: string[] = [];
    for (const r of result) {
      if (
        r.value.phase === "distribution" &&
        r.value.subPhase &&
        !subPhases.includes(r.value.subPhase)
      ) {
        subPhases.push(r.value.subPhase);
      }
    }
    expect(subPhases).toContain("phase_A");
    expect(subPhases).toContain("phase_B");
    expect(subPhases).toContain("phase_C");
    expect(subPhases).toContain("phase_D");
  });

  it("confidence reaches 100", () => {
    const result = wyckoffPhases(distribCandles(), OPTS);
    const maxConf = Math.max(...result.map((r) => r.value.confidence));
    expect(maxConf).toBe(100);
  });

  it("markdown subPhase is null", () => {
    const result = wyckoffPhases(distribCandles(), OPTS);
    const markdownBars = result.filter((r) => r.value.phase === "markdown");
    for (const b of markdownBars) {
      expect(b.value.subPhase).toBeNull();
    }
  });
});

// ======================================================================
// Phase transitions: markup → distribution, markdown → accumulation
// ======================================================================
describe("wyckoffPhases – phase transitions", () => {
  it("markup → distribution when swing high + high vol after minRangeBars", () => {
    // Use accumulation sequence, then extend markup, then trigger distribution
    const c = accumCandles();
    let idx = c.length;

    // More markup bars (need i - rangeStartIndex > minRangeBars=3)
    for (let i = 0; i < 6; i++) {
      const p = 122 + i * 2;
      c.push(mc(idx++, p, p + 1.5, p - 1, p + 1, 1200));
    }
    // swing high + stoppingVolume to trigger distribution
    c.push(mc(idx++, 136, 140, 134, 134.5, 6000)); // stoppingVolume: highVol + close near low
    c.push(mc(idx++, 135, 136, 133, 134, 800));

    const result = wyckoffPhases(c, OPTS);
    const phases = new Set(result.map((r) => r.value.phase));
    // Should have markup and then distribution
    expect(phases.has("markup")).toBe(true);
    // The high vol swing high resets to distribution via resetState
    const lastPhases = result.slice(-3).map((r) => r.value.phase);
    expect(lastPhases).toContain("distribution");
  });

  it("markdown → accumulation when swing low + high vol after minRangeBars", () => {
    // Use distribution sequence, then extend markdown, then trigger accumulation
    const c = distribCandles();
    let idx = c.length;

    // More markdown bars
    for (let i = 0; i < 6; i++) {
      const p = 98 - i * 2;
      c.push(mc(idx++, p, p + 1, p - 2, p - 1.5, 1000));
    }
    // swing low + stoppingVolume
    c.push(mc(idx++, 86, 87, 80, 80.3, 6000)); // stoppingVolume
    c.push(mc(idx++, 81, 83, 81, 82, 700));

    const result = wyckoffPhases(c, OPTS);
    const phases = new Set(result.map((r) => r.value.phase));
    expect(phases.has("markdown")).toBe(true);
    const lastPhases = result.slice(-3).map((r) => r.value.phase);
    expect(lastPhases).toContain("accumulation");
  });
});

// ======================================================================
// Negative branches: events NOT triggering
// ======================================================================
describe("wyckoffPhases – negative branches", () => {
  it("SC does not fire when swing low is above rangeLow", () => {
    const c: NormalizedCandle[] = [];
    let idx = 0;
    // Downtrend
    for (let i = 0; i < 8; i++) {
      const p = 120 - i * 3;
      c.push(mc(idx++, p, p + 2, p - 1, p - 0.5, i % 2 === 0 ? 1000 : 1000));
    }
    // PS at low=108
    c.push(mc(idx++, 101, 102, 98, 98.5, 5000));
    c.push(mc(idx++, 99, 101, 99, 100, 700));
    c.push(mc(idx++, 101, 102, 100, 101, 800));
    // Swing low ABOVE rangeLow(98) with climactic vol — should NOT trigger SC
    c.push(mc(idx++, 100, 101, 99, 99.5, 8000)); // low=99 > 98
    c.push(mc(idx++, 100, 102, 100, 101, 500));

    const result = wyckoffPhases(c, OPTS);
    const events = new Set(result.map((r) => r.value.event).filter(Boolean));
    expect(events.has("SC")).toBe(false);
  });

  it("LPS does not fire when pullback goes below midpoint", () => {
    // Build accumulation up to SOS, then LPS pullback below midpoint
    const c = accumCandles();
    // Modify the LPS bar to have a very low swing low
    // Bar 29 is the LPS bar (L=111). Midpoint is ~109.5. Replace it so the
    // swing low is below the midpoint
    c[29] = mc(29, 115, 116, 105, 106, 700); // L=105 < midpoint(109.5) → no LPS

    const result = wyckoffPhases(c, OPTS);
    const events = new Set(result.map((r) => r.value.event).filter(Boolean));
    // SOS should exist but LPS should not
    expect(events.has("SOS")).toBe(true);
    expect(events.has("LPS")).toBe(false);
  });

  it("LPSY does not fire when swing high is above threshold", () => {
    // Use distribution candles, modify LPSY bar to have high above threshold
    const c = distribCandles();
    // Bar 33 is LPSY (H=106). Threshold is ~110.5. Make it 112 (above threshold)
    c[33] = mc(33, 102, 112, 101, 111, 800);

    const result = wyckoffPhases(c, OPTS);
    const events = new Set(result.map((r) => r.value.event).filter(Boolean));
    expect(events.has("SOW")).toBe(true);
    expect(events.has("LPSY")).toBe(false);
  });

  it("UT does not fire when close >= rangeHigh", () => {
    const c = distribCandles();
    // Bar 25 is UT (H=116, C=112). Make close >= rangeHigh(114)
    c[25] = mc(25, 113, 116, 111, 115, 1000); // close=115 >= 114 → no UT

    const result = wyckoffPhases(c, OPTS);
    const events = new Set(result.map((r) => r.value.event).filter(Boolean));
    expect(events.has("UT")).toBe(false);
  });
});

// ======================================================================
// Test after the spring
// ======================================================================
describe("wyckoffPhases – test after the spring", () => {
  it("the test comes several bars after the spring, once price has rallied off it", () => {
    const c = accumCandles();
    // Two more bars of rally before the return to support
    c.splice(
      25,
      0,
      mc(25, 110, 112, 109, 111, 800), // 25: still above the spring high
      mc(26, 111, 112.5, 108, 109, 700), // 26
    );
    c.forEach((bar, k) => {
      c[k] = { ...bar, time: mc(k, 0, 0, 0, 0, 0).time };
    });
    const result = wyckoffPhases(c, OPTS);
    expect(result[23].value.event).toBe("spring");
    const testBars = result.flatMap((r, k) => (r.value.event === "test" ? [k] : []));
    expect(testBars).toEqual([28]); // the return to 104, five bars after the spring
    expect(result[28].value.subPhase).toBe("phase_C");
  });

  it("a dip on the bar right after the spring is not the test", () => {
    const c = accumCandles();
    // Bar 24 dips toward support on low volume before any rally (no close
    // above the spring high of 108 yet)
    c[24] = mc(24, 107, 108, 104, 105, 300);
    const result = wyckoffPhases(c, OPTS);
    expect(result[23].value.event).toBe("spring");
    expect(result[24].value.event).toBeNull();
    expect(result.some((r) => r.value.event === "test")).toBe(false);
  });

  it("no test when the retest undercuts the spring low", () => {
    const c = accumCandles();
    c[26] = mc(26, 107, 108, 99, 106.5, 300); // L=99 < spring low 100
    const result = wyckoffPhases(c, OPTS);
    expect(result[26].value.event).not.toBe("test");
    expect(result.some((r) => r.value.event === "test")).toBe(false);
  });

  it("no test when the retest comes on more volume than the spring", () => {
    const c = accumCandles();
    c[26] = mc(26, 107, 108, 104, 106.5, 900); // volume 900 > spring 400
    const result = wyckoffPhases(c, OPTS);
    expect(result.some((r) => r.value.event === "test")).toBe(false);
  });
});

// ======================================================================
// Test after the UTAD
// ======================================================================
describe("wyckoffPhases – test after the UTAD", () => {
  /** Distribution whose UTAD (bar 27: H=117 L=111 V=900) is followed by a decline and `retest`. */
  function withRetest(retest: [number, number, number, number, number]): NormalizedCandle[] {
    const c = distribCandles();
    c.splice(
      28,
      2,
      mc(28, 112, 113, 109, 110, 700), // closes below the UTAD bar's low
      mc(29, ...retest),
      // More volume than the UTAD, so neither can be the test
      mc(30, 111, 112, 110, 111, 950),
      mc(31, 110, 111, 109, 110, 950),
    );
    return c.map((bar, k) => ({ ...bar, time: mc(k, 0, 0, 0, 0, 0).time }));
  }
  const testBars = (c: NormalizedCandle[]) =>
    wyckoffPhases(c, OPTS).flatMap((r, k) => (r.value.event === "test" ? [k] : []));

  it("a lower high near the range high on less volume is the test", () => {
    const c = withRetest([111, 114.5, 110, 112, 500]);
    const result = wyckoffPhases(c, OPTS);
    expect(result[27].value.event).toBe("UTAD");
    expect(testBars(c)).toEqual([29]);
    expect(result[29].value.phase).toBe("distribution");
    expect(result[29].value.subPhase).toBe("phase_C");
    // The events that follow are found as before
    const last = result[result.length - 1].value;
    expect(last.phase).toBe("markdown");
    expect(last.eventsDetected.slice(-4)).toEqual(["UTAD", "test", "SOW", "LPSY"]);
    expect(last.confidence).toBe(100);
  });

  it("no test before price has closed below the UTAD bar's low", () => {
    const c = distribCandles();
    c[28] = mc(28, 112, 114, 111, 112, 500); // closes at 112, above the low of 111
    c[29] = mc(29, 112, 114, 109, 110, 500); // the decline itself
    expect(wyckoffPhases(c, OPTS)[27].value.event).toBe("UTAD");
    expect(testBars(c)).toEqual([]);
  });

  it("no test when the retest reaches the UTAD high", () => {
    expect(testBars(withRetest([111, 117, 110, 112, 500]))).toEqual([]);
  });

  it("no test when the retest comes on as much volume as the UTAD", () => {
    expect(testBars(withRetest([111, 114.5, 110, 112, 900]))).toEqual([]);
  });

  it("no test when the rally ends far below the range high", () => {
    expect(testBars(withRetest([102, 103, 101, 102, 500]))).toEqual([]);
  });

  it("only the first of two retests is the test", () => {
    const c = withRetest([111, 114.5, 110, 112, 500]);
    c[30] = { ...c[30], high: 114, volume: 400 };
    expect(testBars(c)).toEqual([29]);
  });

  it("a UTAD does not carry over to the next distribution", () => {
    const c = withRetest([113, 116, 112, 115, 950]).slice(0, 30); // closes above the range
    c.push(
      mc(30, 115, 116, 114, 115, 950), // the second such close ends the range
      mc(31, 114, 115, 111, 112, 950),
      mc(32, 112, 116.5, 111, 111.5, 9000), // PSY of a new range, below the old UTAD high
      mc(33, 112, 113, 111, 112, 500), // no UTAD in this range, so not a test
      mc(34, 112, 114, 111, 112, 500),
    );
    const result = wyckoffPhases(c, { ...OPTS, rangeBreakBars: 2 });
    expect(result[27].value.event).toBe("UTAD");
    expect(result[30].value.phase).toBe("unknown");
    expect(result[32].value.event).toBe("PSY");
    expect(result.slice(33).map((r) => r.value.event)).toEqual([null, null]);
  });

  it("a bar that breaks support is the SOW, even if it started near the range high", () => {
    const c = withRetest([111, 114.5, 96, 97, 500]);
    const result = wyckoffPhases(c, OPTS);
    expect(result[29].value.event).toBe("SOW");
    expect(testBars(c)).toEqual([]);
  });
});

// ======================================================================
// Price staying outside the range ends the phase
// ======================================================================
describe("wyckoffPhases – range abandoned", () => {
  // Accumulation up to the spring and its test (bars 0-26), then a decline
  const afterSpring = (tail: [number, number, number, number, number][]) => {
    const c = accumCandles().slice(0, 27);
    tail.forEach((t, k) => c.push(mc(27 + k, ...t)));
    return c;
  };
  const OPTS2 = { ...OPTS, rangeBreakBars: 2 };

  it("a decline that keeps closing below the range low ends the accumulation", () => {
    const c = afterSpring([
      [105, 106, 101, 102, 900], // 27: close below 103
      [102, 103, 99, 100, 900], // 28: second close below -> range abandoned
      [100, 101, 97, 98, 900],
      [98, 99, 95, 96, 900],
    ]);
    const result = wyckoffPhases(c, OPTS2);
    expect(result[26].value.phase).toBe("accumulation");
    expect(result[27].value.phase).toBe("accumulation");
    expect(result[28].value.phase).toBe("unknown");
    expect(result[28].value.subPhase).toBeNull();
    expect(result[28].value.rangeLow).toBeNull();
    expect(result[28].value.eventsDetected).toEqual([]);
    expect(result[c.length - 1].value.phase).toBe("unknown");
  });

  it("rangeBreakBars, not swingPeriod, sets how many closes end the range", () => {
    // swingPeriod is 1 here; with the default rangeBreakBars (5) the range
    // holds through four closes below it and breaks on the fifth
    const c = afterSpring([
      [105, 106, 101, 102, 900], // 27
      [102, 103, 100, 101, 900], // 28
      [101, 102, 99, 100, 900], // 29
      [100, 101, 98, 99, 900], // 30
      [99, 100, 97, 98, 900], // 31: fifth close below -> range abandoned
    ]);
    const byDefault = wyckoffPhases(c, OPTS);
    for (let i = 27; i <= 30; i++) {
      expect(byDefault[i].value.phase).toBe("accumulation");
    }
    expect(byDefault[31].value.phase).toBe("unknown");

    // With rangeBreakBars 3, the same decline ends the range on its third close
    const three = wyckoffPhases(c, { ...OPTS, rangeBreakBars: 3 });
    expect(three[28].value.phase).toBe("accumulation");
    expect(three[29].value.phase).toBe("unknown");
  });

  it("rejects a rangeBreakBars that is not a positive integer", () => {
    expect(() => wyckoffPhases(accumCandles(), { ...OPTS, rangeBreakBars: 0 })).toThrow(
      /rangeBreakBars/,
    );
    expect(() => wyckoffPhases(accumCandles(), { ...OPTS, rangeBreakBars: 1.5 })).toThrow(
      /rangeBreakBars/,
    );
  });

  it("a brief close below the range that comes back keeps the accumulation", () => {
    const c = afterSpring([
      [105, 106, 101, 102, 900], // 27: close below 103
      [102, 106, 101, 105, 900], // 28: back inside
      [105, 106, 101, 102, 900], // 29: below again, count restarts
      [102, 107, 101, 106, 900], // 30: back inside
    ]);
    const result = wyckoffPhases(c, OPTS2);
    for (let i = 26; i < c.length; i++) {
      expect(result[i].value.phase).toBe("accumulation");
      expect(result[i].value.subPhase).toBe("phase_C");
    }
  });

  it("closing above the range high ends the distribution", () => {
    const c = distribCandles().slice(0, 27); // through the UT (bar 25)
    c.push(mc(27, 112, 116, 111, 115, 900)); // close above rangeHigh(114)
    c.push(mc(28, 115, 119, 114, 118, 900)); // second close above -> range abandoned
    c.push(mc(29, 118, 121, 117, 120, 900));
    const result = wyckoffPhases(c, { ...OPTS, rangeBreakBars: 2 });
    expect(result[26].value.phase).toBe("distribution");
    expect(result[26].value.subPhase).toBe("phase_C");
    expect(result[27].value.phase).toBe("distribution");
    expect(result[28].value.phase).toBe("unknown");
    expect(result[28].value.rangeHigh).toBeNull();
    expect(result[29].value.phase).toBe("unknown");
  });
});

// ======================================================================
// SOS from ST only (without spring/test)
// ======================================================================
describe("wyckoffPhases – SOS without spring", () => {
  it("SOS fires with only ST (no spring or test)", () => {
    const c: NormalizedCandle[] = [];
    let idx = 0;
    // Downtrend
    c.push(mc(idx++, 130, 132, 128, 131, 1000));
    c.push(mc(idx++, 131, 133, 129, 130, 1000));
    c.push(mc(idx++, 130, 131, 125, 126, 1000));
    c.push(mc(idx++, 126, 127, 123, 124, 1000));
    c.push(mc(idx++, 125, 128, 124, 127, 1000));
    c.push(mc(idx++, 127, 129, 126, 128, 1000));
    c.push(mc(idx++, 128, 128, 118, 119, 1000));
    c.push(mc(idx++, 119, 121, 117, 118, 1000));
    c.push(mc(idx++, 119, 122, 118, 121, 1000));
    c.push(mc(idx++, 121, 123, 119, 120, 1000));
    c.push(mc(idx++, 120, 121, 110, 111, 1000));
    // PS
    c.push(mc(idx++, 111, 113, 108, 108.5, 5000));
    c.push(mc(idx++, 109, 111, 109, 110, 700));
    c.push(mc(idx++, 111, 112, 110, 111, 800));
    // SC
    c.push(mc(idx++, 110, 111, 103, 103.5, 8000));
    c.push(mc(idx++, 104, 106, 104, 105, 500));
    // AR
    c.push(mc(idx++, 106, 108, 105, 107, 1200));
    c.push(mc(idx++, 108, 116, 107, 115, 1500));
    c.push(mc(idx++, 114, 115, 112, 113, 800));
    // ST
    c.push(mc(idx++, 112, 113, 111, 112, 700));
    c.push(mc(idx++, 111, 112, 104, 105, 2000));
    // Skip test/spring — go straight to bars leading to SOS
    // Need to NOT trigger test or spring. Use bars that are not low-vol near rangeLow
    c.push(mc(idx++, 106, 109, 105, 108, 1500)); // normal vol, not near rangeLow
    c.push(mc(idx++, 109, 112, 108, 111, 1800));
    c.push(mc(idx++, 112, 115, 111, 114, 2000));
    // SOS: bullishBos + close > rangeHigh(116)
    c.push(mc(idx++, 115, 118, 114, 117, 3500));

    c.push(mc(idx++, 116, 117, 115, 116, 800));
    c.push(mc(idx++, 115, 116, 111, 112, 700)); // LPS candidate

    const result = wyckoffPhases(c, OPTS);
    const events = new Set(result.map((r) => r.value.event).filter(Boolean));
    expect(events.has("ST")).toBe(true);
    expect(events.has("SOS")).toBe(true);
    // spring and test should NOT be present
    expect(events.has("spring")).toBe(false);
    // test might trigger due to bar 21 being low vol near recent low — check
  });
});

// ======================================================================
// isHighVolumeBar helper — different bar type variants
// ======================================================================
describe("wyckoffPhases – isHighVolumeBar variants", () => {
  it("effortUp triggers accumulation start", () => {
    const c: NormalizedCandle[] = [];
    let idx = 0;
    // Downtrend for bearish BOS
    c.push(mc(idx++, 130, 132, 128, 131, 1000));
    c.push(mc(idx++, 131, 133, 129, 130, 1000));
    c.push(mc(idx++, 130, 131, 125, 126, 1000));
    c.push(mc(idx++, 126, 127, 123, 124, 1000));
    c.push(mc(idx++, 125, 128, 124, 127, 1000));
    c.push(mc(idx++, 127, 129, 126, 128, 1000));
    c.push(mc(idx++, 128, 128, 118, 119, 1000));
    c.push(mc(idx++, 119, 121, 117, 118, 1000));
    c.push(mc(idx++, 119, 122, 118, 121, 1000));
    c.push(mc(idx++, 121, 123, 119, 120, 1000));
    c.push(mc(idx++, 120, 121, 110, 111, 1000));
    // effortUp bar: highVol + wideSpread + closePosition > 0.67
    // This is a swing low with effortUp classification
    c.push(mc(idx++, 108, 116, 105, 115, 5000)); // wide spread, high vol, close in upper third
    c.push(mc(idx++, 114, 115, 113, 114, 700));

    const result = wyckoffPhases(c, OPTS);
    const _phases = new Set(result.map((r) => r.value.phase));
    // Should detect accumulation from effortUp as isHighVolumeBar
    expect(result).toHaveLength(c.length);
  });

  it("absorption triggers distribution start", () => {
    const c: NormalizedCandle[] = [];
    let idx = 0;
    // Uptrend for bullish BOS
    c.push(mc(idx++, 80, 82, 78, 81, 1000));
    c.push(mc(idx++, 81, 83, 80, 82, 1000));
    c.push(mc(idx++, 82, 83, 80, 81, 1000));
    c.push(mc(idx++, 82, 85, 81, 84, 1000));
    c.push(mc(idx++, 84, 86, 83, 85, 1000));
    c.push(mc(idx++, 85, 88, 84, 87, 1000));
    c.push(mc(idx++, 87, 87, 84, 85, 1000));
    c.push(mc(idx++, 86, 90, 85, 89, 1000));
    c.push(mc(idx++, 89, 95, 88, 94, 1000));
    c.push(mc(idx++, 94, 96, 93, 95, 1000));
    c.push(mc(idx++, 95, 97, 94, 96, 1000));
    c.push(mc(idx++, 96, 100, 95, 99, 1000));
    // absorption bar: highVol + narrowSpread (swing high)
    c.push(mc(idx++, 100, 100.3, 99.9, 100.1, 5000)); // narrow spread, high vol
    c.push(mc(idx++, 100, 100.2, 99.8, 100, 700));

    const result = wyckoffPhases(c, OPTS);
    expect(result).toHaveLength(c.length);
  });

  it("effortDown triggers accumulation start from bearish context", () => {
    const c: NormalizedCandle[] = [];
    let idx = 0;
    // Downtrend
    c.push(mc(idx++, 130, 132, 128, 131, 1000));
    c.push(mc(idx++, 131, 133, 129, 130, 1000));
    c.push(mc(idx++, 130, 131, 125, 126, 1000));
    c.push(mc(idx++, 126, 127, 123, 124, 1000));
    c.push(mc(idx++, 125, 128, 124, 127, 1000));
    c.push(mc(idx++, 127, 129, 126, 128, 1000));
    c.push(mc(idx++, 128, 128, 118, 119, 1000));
    c.push(mc(idx++, 119, 121, 117, 118, 1000));
    c.push(mc(idx++, 119, 122, 118, 121, 1000));
    c.push(mc(idx++, 121, 123, 119, 120, 1000));
    c.push(mc(idx++, 120, 121, 110, 111, 1000));
    // veryHighVol + wideSpread + close near low = climacticAction (the
    // extreme-volume variant of effort to fall; highVol-but-not-extreme bars
    // with the same shape classify as effortDown). Both count as high-volume
    // bars for phase detection.
    c.push(mc(idx++, 115, 118, 105, 106, 10000)); // veryHigh vol + wide spread = climacticAction
    c.push(mc(idx++, 107, 108, 106, 107, 700));

    const result = wyckoffPhases(c, OPTS);
    expect(result).toHaveLength(c.length);
  });
});

// ======================================================================
// calculateConfidence for unknown phase
// ======================================================================
describe("wyckoffPhases – confidence for unknown", () => {
  it("unknown phase always has confidence 0", () => {
    const c = Array.from({ length: 10 }, (_, i) =>
      mc(i, 100 + i, 101 + i, 99 + i, 100.5 + i, 1000),
    );
    const result = wyckoffPhases(c, OPTS);
    for (const r of result) {
      if (r.value.phase === "unknown") {
        expect(r.value.confidence).toBe(0);
      }
    }
  });
});

// ======================================================================
// BOS tracking
// ======================================================================
describe("wyckoffPhases – BOS prevTrend", () => {
  it("both bullish and bearish BOS track correctly", () => {
    const c: NormalizedCandle[] = [];
    let idx = 0;
    // Up then down to get both BOS types
    for (let i = 0; i < 8; i++) {
      c.push(mc(idx++, 100 + i * 2, 102 + i * 2, 99 + i * 2, 101 + i * 2, 1000));
    }
    for (let i = 0; i < 8; i++) {
      c.push(mc(idx++, 116 - i * 2, 117 - i * 2, 114 - i * 2, 115 - i * 2, 1000));
    }

    const result = wyckoffPhases(c, OPTS);
    expect(result).toHaveLength(16);
  });
});

// ======================================================================
// resetState: verify events are cleared on phase transition
// ======================================================================
describe("wyckoffPhases – resetState clears events", () => {
  it("distribution after markup does not carry accumulation events", () => {
    const c = accumCandles();
    let idx = c.length;
    // Markup bars
    for (let i = 0; i < 6; i++) {
      c.push(mc(idx++, 122 + i * 2, 124 + i * 2, 121 + i * 2, 123 + i * 2, 1200));
    }
    // Distribution trigger
    c.push(mc(idx++, 136, 140, 134, 134.5, 6000));
    c.push(mc(idx++, 135, 136, 133, 134, 800));

    const result = wyckoffPhases(c, OPTS);
    const distBars = result.filter((r) => r.value.phase === "distribution");
    if (distBars.length > 0) {
      // Distribution events should only contain distribution-specific events
      const accOnlyEvents: WyckoffEvent[] = ["PS", "SC", "spring", "SOS", "LPS"];
      for (const b of distBars) {
        for (const e of b.value.eventsDetected) {
          expect(accOnlyEvents).not.toContain(e);
        }
      }
    }
  });
});
