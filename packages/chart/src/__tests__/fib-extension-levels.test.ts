// @vitest-environment happy-dom
import { fibonacciExtension } from "trendcraft";
import { describe, expect, it } from "vitest";
import { DEFAULT_FIB_EXTENSION_LEVELS } from "../integration/drawing-helpers";

/** Candles with a low → high → higher-low swing, confirmed by 2 bars each side. */
function abcCandles() {
  const closes = [110, 108, 100, 108, 112, 120, 114, 110, 105, 109, 112, 115, 118];
  return closes.map((close, i) => ({
    time: 1_000 * (i + 1),
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1000,
  }));
}

describe("DEFAULT_FIB_EXTENSION_LEVELS", () => {
  it("matches the default levels of trendcraft's fibonacciExtension", () => {
    const series = fibonacciExtension(abcCandles(), { leftBars: 2, rightBars: 2 });
    const levels = series[series.length - 1].value.levels;
    expect(levels).not.toBeNull();
    // Integer-like keys ("0", "1", "2") come first in an object, so compare in order.
    const ratios = Object.keys(levels ?? {})
      .map(Number)
      .sort((a, b) => a - b);
    expect(ratios).toEqual(DEFAULT_FIB_EXTENSION_LEVELS);
  });
});
