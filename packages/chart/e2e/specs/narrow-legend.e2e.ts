import { expect, type Page, test } from "@playwright/test";
import { frames, logicalRange, openChart, touchDriver } from "./helpers";

/**
 * On a narrow screen (480 px or less) the legend is one row at the top that
 * scrolls sideways, clear of the time axis and the scrollbar.
 */
test.use({ viewport: { width: 375, height: 500 }, hasTouch: true });

const NAMES = ["SMA 20", "EMA 50", "BB 20, 2", "VWAP", "Supertrend 10, 3", "SMA 200", "EMA 9"];

async function openNarrow(page: Page): Promise<void> {
  await openChart(page);
  await page.addStyleTag({ content: "#chart{width:375px!important;height:420px!important}" });
  await page.evaluate((names) => {
    const { chart, candles } = window.__tc;
    names.forEach((label, k) => {
      const line = candles.map((c) => ({ time: c.time, value: c.close * (1 + k / 100) }));
      chart.addIndicator(line, { label, pane: "main" });
    });
  }, NAMES);
  await frames(page, 4);
}

const rect = (page: Page, selector: string) =>
  page.evaluate((s) => {
    const { top, bottom, left, right } = (
      document.querySelector(s) as HTMLElement
    ).getBoundingClientRect();
    return { top, bottom, left, right };
  }, selector);

const button = (page: Page, name: string) => page.locator(".tc-legend-btn", { hasText: name });

test("the narrow legend is one row at the top", async ({ page }) => {
  await openNarrow(page);
  const tops = await page
    .locator(".tc-legend-row")
    .evaluateAll((rows) => rows.map((r) => Math.round(r.getBoundingClientRect().top)));
  expect(tops).toHaveLength(NAMES.length);
  expect(new Set(tops).size).toBe(1);
  // Far above the time axis, and left of the price axis.
  const legend = await rect(page, ".tc-legend");
  expect(legend.bottom).toBeLessThan(100);
  expect(legend.right).toBeLessThanOrEqual(375 - 60);
});

test("a swipe along the narrow legend reaches its last entry", async ({ page }) => {
  await openNarrow(page);
  const last = button(page, "EMA 9");
  const legend = await rect(page, ".tc-legend");
  expect((await last.boundingBox())?.x).toBeGreaterThan(legend.right);
  const range = await logicalRange(page);

  const first = await rect(page, ".tc-legend-btn");
  // The canvas is at the page's origin, so page and canvas coordinates agree.
  const touch = await touchDriver(page);
  const y = (first.top + first.bottom) / 2;
  const left = () =>
    page.evaluate(() => {
      const el = document.querySelector(".tc-legend") as HTMLElement;
      return Math.round(el.scrollWidth - el.clientWidth - el.scrollLeft);
    });
  for (let swipe = 0; swipe < 3; swipe++) {
    await touch("touchStart", [{ id: 1, x: 290, y }]);
    for (let x = 270; x >= 10; x -= 20) {
      await touch("touchMove", [{ id: 1, x, y }]);
      await frames(page, 1);
    }
    await touch("touchEnd", []);
  }
  await expect.poll(left, "pixels of the row left to scroll").toBeLessThanOrEqual(1);
  // The swipe moved the legend, not the chart.
  expect(await logicalRange(page)).toEqual(range);

  await last.tap();
  await expect(last).toHaveAttribute("aria-pressed", "false");
  // Still scrolled to the end after its rows were redrawn.
  expect((await last.boundingBox())?.x).toBeLessThan(legend.right);
});

test("the narrow legend moves below a readout of several lines", async ({ page }) => {
  await openNarrow(page);
  const rest = await rect(page, ".tc-legend");
  await page.mouse.move(150, 200);
  await frames(page, 3);
  const readout = await rect(page, ".tc-info");
  expect(readout.bottom).toBeGreaterThan(rest.top + 5); // it would overlap
  const moved = await rect(page, ".tc-legend");
  expect(moved.top).toBeGreaterThanOrEqual(readout.bottom);

  // Entering the legend clears the readout. The legend stays under the
  // pointer, or it would jump away from it.
  const b = await rect(page, ".tc-legend-btn");
  await page.mouse.move(b.left + 20, b.bottom - 3);
  await frames(page, 5);
  expect((await rect(page, ".tc-legend")).top).toBe(moved.top);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator(".tc-legend-btn").first()).toHaveAttribute("aria-pressed", "false");

  // Up onto the chart again: the readout returns, so the legend stays. The
  // pointer is then where the legend sits without a readout.
  await page.mouse.move(b.left + 20, moved.top - 3);
  await frames(page, 6);
  expect((await rect(page, ".tc-legend")).top).toBe(moved.top);
  expect((await rect(page, ".tc-info")).bottom).toBe(readout.bottom);

  // Out of the chart: back to its place.
  await page.mouse.move(150, 470);
  await expect.poll(async () => (await rect(page, ".tc-legend")).top).toBe(rest.top);
});

test("a focused entry of the narrow legend shows its whole ring", async ({ page }) => {
  await openNarrow(page);
  const first = page.locator(".tc-legend-btn").first();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    if (await first.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(first).toBeFocused();
  // The row clips what lies outside it, so the ring is drawn inside the entry.
  const ring = await first.evaluate((el) => {
    const s = getComputedStyle(el);
    return Number.parseFloat(s.outlineOffset) + Number.parseFloat(s.outlineWidth);
  });
  expect(ring).toBeLessThanOrEqual(0);
});
