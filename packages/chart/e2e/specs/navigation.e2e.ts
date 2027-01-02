import { expect, test } from "@playwright/test";
import { frames, isMoving, logicalRange, openChart, scrollbarThumb } from "./helpers";

const width = (r: { from: number; to: number }) => r.to - r.from;

test.describe("navigation keeps the zoom", () => {
  // 20,000 bars fitted to the view is ~0.35 px per bar, below the 2 px floor
  // that setVisibleRange clamps to. A pan must not snap it back.
  test.beforeEach(async ({ page }) => {
    await openChart(page, "?bars=20000&volume=0");
    await page.evaluate(() => window.__tc.chart.fitContent());
    // fitContent animates: wait until the fitted range has settled, or the
    // test would measure a mid-animation width and prove nothing.
    await expect.poll(async () => width(await logicalRange(page))).toBeGreaterThan(1000);
    await expect.poll(() => isMoving(page), { intervals: [50] }).toBe(false);
  });

  test("End then Home move to each end without zooming in", async ({ page }) => {
    const fitted = await logicalRange(page);
    await page.evaluate(() => (document.querySelector("#chart canvas") as HTMLElement).focus());
    // The fitted view starts at bar 0; go to the end first so Home has to move.
    await page.keyboard.press("End");
    await expect.poll(async () => (await logicalRange(page)).from).toBeGreaterThan(1000);
    await page.keyboard.press("Home");
    await expect.poll(async () => (await logicalRange(page)).from).toBeLessThan(1);
    expect(width(await logicalRange(page))).toBeCloseTo(width(fitted), 0);
  });

  test("dragging the scrollbar thumb pans without zooming in", async ({ page }) => {
    const fitted = await logicalRange(page);
    const thumb = await scrollbarThumb(page);
    await page.mouse.move(thumb.x, thumb.y);
    await page.mouse.down();
    // The fitted view starts at bar 0, so drag toward the end.
    await page.mouse.move(thumb.x + 100, thumb.y, { steps: 5 });
    await page.mouse.up();
    const after = await logicalRange(page);
    expect(after.from).toBeGreaterThan(fitted.from + 100);
    expect(width(after)).toBeCloseTo(width(fitted), 0);
  });
});

test("End lands the window's right edge exactly on the right offset", async ({ page }) => {
  await openChart(page, "?volume=0");
  const bars = await page.evaluate(() => {
    window.__tc.chart.applyOptions({ timeScale: { rightOffset: 5 } });
    return window.__tc.candles.length;
  });
  // The pinned view moves to the new offset first; let it settle.
  await frames(page, 2);
  await expect.poll(() => isMoving(page), { intervals: [50] }).toBe(false);
  // A fractional span (73.3 bars): the old landing used the span ceiled to
  // whole bars and pushed the fraction of the margin off-screen.
  await page.evaluate(() => window.__tc.chart.setVisibleLogicalRange(100, 173.3));
  await expect.poll(async () => (await logicalRange(page)).from).toBeCloseTo(100, 3);
  await expect.poll(() => isMoving(page), { intervals: [50] }).toBe(false);

  await page.evaluate(() => (document.querySelector("#chart canvas") as HTMLElement).focus());
  await page.keyboard.press("End");
  await expect.poll(async () => (await logicalRange(page)).from).toBeGreaterThan(200);
  await expect.poll(() => isMoving(page), { intervals: [50] }).toBe(false);
  const end = await logicalRange(page);
  expect(end.to).toBeCloseTo(bars + 5, 3);
  expect(width(end)).toBeCloseTo(73.3, 3);
});

for (const how of ["wheel", "slow trackpad", "- key"] as const) {
  test(`zooming out with the ${how} gets back to all the bars`, async ({ page }) => {
    await openChart(page, "?bars=2000&volume=0");
    await page.evaluate(() => window.__tc.chart.fitContent());
    await expect.poll(async () => width(await logicalRange(page))).toBeGreaterThan(1900);
    await expect.poll(() => isMoving(page), { intervals: [50] }).toBe(false);
    const fitted = await logicalRange(page);

    await page.evaluate(() => window.__tc.chart.setVisibleLogicalRange(900, 1000));
    await expect.poll(async () => width(await logicalRange(page))).toBeCloseTo(100, 0);
    await expect.poll(() => isMoving(page), { intervals: [50] }).toBe(false);

    await page.evaluate(() => (document.querySelector("#chart canvas") as HTMLElement).focus());
    await page.mouse.move(600, 200);
    if (how === "slow trackpad") {
      // Hundreds of events of a few pixels each: sent from the page, in time
      await page.evaluate(() => {
        const canvas = document.querySelector("#chart canvas") as HTMLElement;
        const { left, top } = canvas.getBoundingClientRect();
        const at = { clientX: left + 600, clientY: top + 200, cancelable: true };
        for (let i = 0; i < 2000; i++) {
          canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 4, ...at }));
        }
      });
    } else {
      for (let i = 0; i < 60; i++) {
        if (how === "wheel") await page.mouse.wheel(0, 120);
        else await page.keyboard.press("-");
      }
    }
    await expect.poll(() => isMoving(page), { intervals: [50] }).toBe(false);
    const after = await logicalRange(page);
    expect(after.from).toBeCloseTo(fitted.from, 3);
    expect(after.to).toBeCloseTo(fitted.to, 3);
  });
}
