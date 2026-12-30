import { expect, test } from "@playwright/test";
import { logicalRange, openChart, touchDriver } from "./helpers";

const width = (r: { from: number; to: number }) => r.to - r.from;

test.describe("touch", () => {
  test("two quick swipes pan, two quick taps fit the content", async ({ page }) => {
    await openChart(page);
    await page.evaluate(() => window.__tc.chart.setVisibleLogicalRange(150, 210));
    await expect.poll(async () => width(await logicalRange(page))).toBeCloseTo(60, 1);
    const touch = await touchDriver(page);
    const at = (x: number) => [{ id: 1, x, y: 200 }];
    for (let k = 0; k < 2; k++) {
      await touch("touchStart", at(300));
      for (const x of [320, 340, 360]) await touch("touchMove", at(x));
      await touch("touchEnd", []);
    }
    const swiped = await logicalRange(page);
    expect(width(swiped)).toBeCloseTo(60, 1);
    expect(swiped.from).toBeLessThan(145);

    // A finger wobbles a little during a tap.
    await page.waitForTimeout(350);
    await touch("touchStart", at(300));
    await touch("touchMove", at(304));
    await touch("touchEnd", []);
    await touch("touchStart", at(302));
    await touch("touchEnd", []);
    await expect.poll(async () => width(await logicalRange(page))).toBeGreaterThan(290);
  });

  test("lifting one finger after a pinch lets the other pan", async ({ page }) => {
    await openChart(page);
    const touch = await touchDriver(page);
    const y = 200;
    await touch("touchStart", [
      { id: 1, x: 300, y },
      { id: 2, x: 500, y },
    ]);
    await touch("touchMove", [
      { id: 1, x: 280, y },
      { id: 2, x: 520, y },
    ]);
    const pinched = await logicalRange(page);
    expect(width(pinched)).toBeLessThan(90); // the pinch zoomed in

    await touch("touchEnd", [{ id: 2, x: 520, y }]);
    for (const x of [300, 320, 340, 360]) await touch("touchMove", [{ id: 1, x, y }]);
    const panned = await logicalRange(page);
    await touch("touchEnd", [{ id: 1, x: 360, y }]);

    // Dragging right reveals the past; the zoom is unchanged.
    expect(panned.from).toBeLessThan(pinched.from - 3);
    expect(width(panned)).toBeCloseTo(width(pinched), 6);
  });
});
