import { expect, type Page, test } from "@playwright/test";
import { openChart, sourceUrl, TRENDCRAFT_URL } from "./helpers";

/** `addBacktest` with results of core's own `runBacktest` over the fixture's candles. */

const URLS = {
  chartUrl: sourceUrl("src/index.ts"),
  featuresUrl: sourceUrl("src/features/index.ts"),
  coreUrl: TRENDCRAFT_URL,
};

test("trades after the last loaded candle are not drawn", async ({ page }) => {
  await openChart(page, "?volume=0");
  const result = await page.evaluate(async ({ featuresUrl, coreUrl }) => {
    const { registerBacktest } = (await import(
      featuresUrl
    )) as typeof import("../../src/features/index");
    const { runBacktest } = (await import(coreUrl)) as typeof import("trendcraft");
    const { chart, candles } = window.__tc;
    // One trade in every 40 bars, bars 10 to 30 or so of each.
    const run = runBacktest(
      candles,
      (_ind, _candle, i) => i % 40 === 10,
      (_ind, _candle, i) => i % 40 === 30,
      { capital: 10_000 },
    );
    // Between two trades: the first five are over, the others not begun.
    const loaded = candles.slice(0, 200);
    const last = loaded[loaded.length - 1].time;
    const closed = run.trades.filter((t) => t.exitTime <= last);
    const straddling = run.trades.filter((t) => t.entryTime <= last && t.exitTime > last);

    registerBacktest(chart);
    chart.setCandles(loaded);
    chart.fitContent();
    const canvas = document.querySelector("#chart canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const read = async () => {
      for (let i = 0; i < 30; i++) await new Promise((r) => requestAnimationFrame(r));
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    /** Groups of neighbouring columns that hold the exact colour. */
    const marks = (data: Uint8ClampedArray, [r, g, b]: number[]) => {
      let groups = 0;
      let previous = Number.NEGATIVE_INFINITY;
      for (let x = 0; x < canvas.width; x++) {
        for (let y = 0; y < canvas.height; y++) {
          const i = (y * canvas.width + x) * 4;
          if (data[i] !== r || data[i + 1] !== g || data[i + 2] !== b) continue;
          if (x - previous > 2) groups++;
          previous = x;
          break;
        }
      }
      return groups;
    };

    chart.addBacktest(run);
    const all = await read();
    chart.addBacktest({ ...run, trades: closed });
    const onlyClosed = await read();
    let different = 0;
    for (let i = 0; i < all.length; i++) if (Math.abs(all[i] - onlyClosed[i]) > 12) different++;
    return {
      trades: run.trades.length,
      closed: closed.length,
      straddling: straddling.length,
      entries: marks(all, [0x21, 0x96, 0xf3]),
      exits: marks(all, [0xe0, 0x40, 0xfb]),
      different,
    };
  }, URLS);

  expect(result).toEqual({
    trades: 8,
    closed: 5,
    straddling: 0,
    entries: 5,
    exits: 5,
    different: 0,
  });
});

/**
 * Compare the equity curve with a line through `run.equityCurve`, added to
 * the same pane as an ordinary series: wide and cyan, under the green curve.
 */
async function curveAgainstCore(page: Page) {
  await openChart(page, "?volume=0");
  return page.evaluate(async ({ chartUrl, featuresUrl, coreUrl }) => {
    const { DARK_THEME } = (await import(chartUrl)) as typeof import("../../src/index");
    const { registerBacktest } = (await import(
      featuresUrl
    )) as typeof import("../../src/features/index");
    const { runBacktest } = (await import(coreUrl)) as typeof import("trendcraft");
    const { chart, candles } = window.__tc;
    // Part of the capital, partly closed on the way: compounding the trades'
    // returns gives another curve than the account's.
    const run = runBacktest(
      candles,
      (_ind, _candle, i) => i % 40 === 10,
      (_ind, _candle, i) => i % 40 === 30,
      {
        capital: 10_000,
        sizing: { method: "fixed-fractional", fractionPercent: 40 },
        partialTakeProfit: { threshold: 3, sellPercent: 50 },
      },
    );
    const curve = run.equityCurve ?? [];
    registerBacktest(chart);
    chart.setTheme({ ...DARK_THEME, upColor: "#00ff00", upWick: "#0000ff", downColor: "#ff0000" });
    chart.fitContent();
    chart.addBacktest(run);
    chart.addIndicator(
      candles.map((c, i) => ({ time: c.time, value: curve[i] })),
      { pane: "equity", color: "#00ffff", lineWidth: 10, label: "core" },
    );
    for (let i = 0; i < 30; i++) await new Promise((r) => requestAnimationFrame(r));

    const canvas = document.querySelector("#chart canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const is = (x: number, y: number, blue: boolean) => {
      const i = (y * canvas.width + x) * 4;
      return data[i] < 90 && data[i + 1] > 180 && data[i + 2] > 180 === blue;
    };
    let columns = 0;
    let withCurve = 0;
    let furthest = 0;
    for (let x = 0; x < canvas.width; x++) {
      const wide: number[] = [];
      for (let y = 0; y < canvas.height; y++) if (is(x, y, true)) wide.push(y);
      if (wide.length < 6) continue;
      columns++;
      const [top, bottom] = [wide[0], wide[wide.length - 1]];
      const thin: number[] = [];
      for (let y = top; y <= bottom; y++) if (is(x, y, false)) thin.push(y);
      if (thin.length === 0) continue;
      withCurve++;
      const middle = (thin[0] + thin[thin.length - 1]) / 2;
      furthest = Math.max(furthest, Math.abs(middle - (top + bottom) / 2));
    }
    return {
      lengths: [curve.length, candles.length],
      end: [curve[curve.length - 1], run.finalCapital],
      partials: run.trades.filter((t) => t.isPartial).length,
      columns,
      width: canvas.width,
      withCurve,
      // In CSS pixels, like the line width.
      furthest: (furthest * canvas.clientWidth) / canvas.width,
    };
  }, URLS);
}

test("the equity curve is the account's equity from core", async ({ page }) => {
  const seen = await curveAgainstCore(page);
  expect(seen.lengths[0]).toBe(seen.lengths[1]);
  expect(seen.end[0]).toBeCloseTo(seen.end[1], 0);
  expect(seen.partials).toBeGreaterThan(0);
  // The green curve runs along the middle of the wide line, all the way.
  expect(seen.columns).toBeGreaterThan(seen.width * 0.8);
  expect(seen.withCurve).toBeGreaterThan(seen.columns * 0.98);
  expect(seen.furthest).toBeLessThanOrEqual(5);
});
