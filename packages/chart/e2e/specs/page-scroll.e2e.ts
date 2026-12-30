import { expect, type Page, test } from "@playwright/test";
import { logicalRange, openChart, touchDriver } from "./helpers";

/** `interaction.pageScroll`: which gestures scroll the page and which move the chart. */
test.use({ hasTouch: true });

const X = 400;
const Y = 200;

/** The chart part-way down a long page, zoomed in on bars 150-210. */
async function open(page: Page, pageScroll: boolean) {
  await openChart(page, pageScroll ? "?pageScroll=1" : "");
  await page.evaluate(() => {
    document.body.style.padding = "100px 0 3000px";
    window.__tc.chart.setVisibleLogicalRange(150, 210);
  });
  await expect.poll(async () => (await logicalRange(page)).from).toBeCloseTo(150, 1);
  const touch = await touchDriver(page);
  /** One finger along `path`, in steps the browser can tell apart. */
  const swipe = async (path: Array<[number, number]>, hold = 0) => {
    await touch("touchStart", [{ id: 1, x: X, y: Y }]);
    if (hold > 0) await page.waitForTimeout(hold);
    let [px, py] = [0, 0];
    for (const [dx, dy] of path) {
      for (let i = 1; i <= 8; i++) {
        const x = X + px + ((dx - px) * i) / 8;
        const y = Y + py + ((dy - py) * i) / 8;
        await touch("touchMove", [{ id: 1, x, y }]);
      }
      [px, py] = [dx, dy];
    }
    await touch("touchEnd", []);
  };
  /** Wait for the page and the chart to rest, then read both. */
  const settled = async () => {
    const read = async () => {
      const r = await logicalRange(page);
      return { page: await page.evaluate(() => scrollY), from: r.from, bars: r.to - r.from };
    };
    let last = await read();
    await expect(async () => {
      const before = last;
      await page.waitForTimeout(120);
      last = await read();
      expect(last).toEqual(before);
    }).toPass();
    return last;
  };
  return { touch, swipe, settled };
}

const wheel = async (page: Page, dx: number, dy: number, key?: "Control" | "Meta") => {
  await page.mouse.move(X, 100 + Y);
  if (key) await page.keyboard.down(key);
  await page.mouse.wheel(dx, dy);
  if (key) await page.keyboard.up(key);
};

test.describe("pageScroll: true", () => {
  test("a vertical wheel scrolls the page; sideways pans and Ctrl or ⌘ zooms", async ({ page }) => {
    const { settled } = await open(page, true);
    await wheel(page, 0, 120);
    const down = await settled();
    expect(down.page).toBeGreaterThan(50);
    expect([down.from, down.bars]).toEqual([expect.closeTo(150, 1), expect.closeTo(60, 1)]);

    await page.evaluate(() => scrollTo(0, 0));
    await wheel(page, 120, 0);
    const panned = await settled();
    expect(panned.page).toBe(0);
    expect(panned.from).toBeGreaterThan(153);
    for (const key of ["Control", "Meta"] as const) {
      await page.evaluate(() => window.__tc.chart.setVisibleLogicalRange(150, 210));
      await expect.poll(async () => (await settled()).bars).toBeCloseTo(60, 1);
      await wheel(page, 0, -100, key);
      const zoomed = await settled();
      expect(zoomed.page).toBe(0);
      expect(zoomed.bars).toBeLessThan(55);
      expect(zoomed.bars).toBeGreaterThan(35); // a step, not all the way in
    }
  });

  test("vertical swipes scroll the page and leave the chart alone", async ({ page }) => {
    const { swipe, settled } = await open(page, true);
    await swipe([[10, -120]]);
    await swipe([[-10, -120]]);
    const after = await settled();
    expect(after.page).toBeGreaterThan(100);
    expect([after.from, after.bars]).toEqual([expect.closeTo(150, 1), expect.closeTo(60, 1)]);
  });

  test("a sideways swipe pans, also when it turns down later", async ({ page }) => {
    const { swipe, settled } = await open(page, true);
    await swipe([
      [100, 8],
      [100, -140],
    ]);
    const after = await settled();
    expect(after.page).toBe(0);
    expect(after.from).toBeLessThan(145);
    expect(after.bars).toBeCloseTo(60, 1);
  });

  test("two fingers zoom, and a long press keeps the crosshair", async ({ page }) => {
    const { touch, swipe, settled } = await open(page, true);
    await touch("touchStart", [
      { id: 1, x: X - 50, y: Y },
      { id: 2, x: X + 50, y: Y },
    ]);
    for (const d of [60, 70, 80]) {
      await touch("touchMove", [
        { id: 1, x: X - d, y: Y - d },
        { id: 2, x: X + d, y: Y + d },
      ]);
    }
    await touch("touchEnd", []);
    const pinched = await settled();
    expect(pinched.page).toBe(0);
    expect(pinched.bars).toBeLessThan(50);

    await swipe([[40, 120]], 650);
    const held = await settled();
    expect(held).toEqual(pinched);
  });

  test("applyOptions switches it", async ({ page }) => {
    const { swipe, settled } = await open(page, false);
    const set = (pageScroll: boolean) =>
      page.evaluate(
        (on) => window.__tc.chart.applyOptions({ interaction: { pageScroll: on } }),
        pageScroll,
      );
    await set(true);
    await swipe([[0, -120]]);
    expect((await settled()).page).toBeGreaterThan(50);
    await page.evaluate(() => scrollTo(0, 0));
    await set(false);
    await swipe([[0, -120]]);
    expect((await settled()).page).toBe(0);
  });
});

test("by default the page does not move over the chart", async ({ page }) => {
  const { swipe, settled } = await open(page, false);
  await swipe([[10, -120]]);
  await wheel(page, 0, 120);
  const after = await settled();
  expect(after.page).toBe(0);
  expect(after.bars).toBeGreaterThan(65);
});
