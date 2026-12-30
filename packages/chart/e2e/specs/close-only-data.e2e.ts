import { expect, test } from "@playwright/test";
import { chartBox, frames, openChart } from "./helpers";

test("{ time, value } points draw a line and read out the close alone", async ({ page }) => {
  await openChart(page);
  const box = await chartBox(page);
  /** The readouts with the pointer mid-chart, the announced text and the canvas label. */
  const state = async (dx: number) => {
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + 100);
    await frames(page, 3);
    // The announcement waits 300 ms for the pointer to rest.
    await page.waitForTimeout(400);
    return page.evaluate(() => ({
      readouts: [...document.querySelectorAll(".tc-info")].map((e) =>
        (e.textContent ?? "").replace(/\u00a0/g, " "),
      ),
      live: document.querySelector("[aria-live]")?.textContent,
      label: document.querySelector("#chart canvas")?.getAttribute("aria-label"),
    }));
  };

  await page.evaluate(() => {
    const { chart, candles } = window.__tc;
    chart.setCandles(candles.map((c) => ({ time: c.time, value: c.close })));
  });
  const points = await state(0);
  expect(points.readouts).toEqual([expect.stringMatching(/^C \d+\.\d+$/)]);
  expect(points.live).toMatch(/^C \d+\.\d+$/);
  expect(points.label).toMatch(/^line chart/);
  // The event keeps its shape: four equal prices and no volume.
  const ohlcv = await page.evaluate(() => {
    const moves = window.__tc.events.filter((e) => e.type === "crosshairMove");
    return (moves[moves.length - 1].data as { ohlcv: Record<string, number> }).ohlcv;
  });
  const { close } = ohlcv;
  expect(ohlcv).toEqual({ open: close, high: close, low: close, close, volume: 0 });

  // A volume pane asked for keeps its title, with no volume to read out.
  await page.evaluate(() => window.__tc.chart.setShowVolume(true));
  expect((await state(15)).readouts[1]).toBe("Volume");

  await page.evaluate(() => window.__tc.chart.setCandles(window.__tc.candles));
  const bars = await state(30);
  expect(bars.readouts[0]).toMatch(/^O \d.* V +\d/);
  expect(bars.readouts[1]).toMatch(/^Volume +\d/);
  expect(bars.label).toMatch(/^candlestick chart/);
});
