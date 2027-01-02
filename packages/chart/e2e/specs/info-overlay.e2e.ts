import { expect, type Page, test } from "@playwright/test";
import { chartBox, frames, openChart } from "./helpers";

/** The text of every readout, the price pane's first. */
const readouts = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".tc-info")].map((el) =>
      (el.textContent ?? "").replace(/\u00a0/g, " "),
    ),
  );

test("infoOverlay: false hides the values and keeps the pane titles", async ({ page }) => {
  await openChart(page);
  await page.evaluate(() => {
    const { chart, candles } = window.__tc;
    const points = (k: number) => candles.map((c) => ({ time: c.time, value: c.close * k }));
    chart.addIndicator(points(1.01), { label: "SMA 20", pane: "main" });
    chart.addIndicator(points(0.5), { label: "RSI 14", pane: "rsi" });
  });
  const box = await chartBox(page);
  const hover = async (dx: number) => {
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + 100);
    await frames(page, 3);
  };

  await hover(0);
  const shown = await readouts(page);
  expect(shown[0]).toMatch(/^O \d.* SMA 20 \d/);
  expect(shown).toContainEqual(expect.stringMatching(/^Volume +\d/));
  expect(shown).toContainEqual(expect.stringMatching(/^RSI 14 \d/));

  // It applies at once, with the pointer at rest, and stays for later moves.
  await page.evaluate(() => window.__tc.chart.applyOptions({ infoOverlay: false }));
  await frames(page, 3);
  expect((await readouts(page)).sort()).toEqual(["", "RSI 14", "Volume"]);
  const events = () =>
    page.evaluate(() => window.__tc.events.filter((e) => e.type === "crosshairMove").length);
  const before = await events();
  await hover(40);
  expect((await readouts(page)).sort()).toEqual(["", "RSI 14", "Volume"]);
  expect(await events()).toBeGreaterThan(before);

  await page.evaluate(() => window.__tc.chart.applyOptions({ infoOverlay: true }));
  await frames(page, 3);
  expect((await readouts(page))[0]).toMatch(/^O \d/);
});

test("infoOverlay: false works at creation", async ({ page }) => {
  await openChart(page, "?infoOverlay=0");
  const box = await chartBox(page);
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await frames(page, 3);
  expect(await readouts(page)).toEqual(["", "Volume"]);
});

test("a lower pane's title and value have a background, which follows the theme", async ({
  page,
}) => {
  await openChart(page);
  const title = page.locator(".tc-info-text", { hasText: "Volume" });
  /** Red, green, blue and opacity of the background, each from 0 to 1 */
  const background = () =>
    title.evaluate((el) =>
      (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? []).map((v) => Number(v)),
    );
  await page.evaluate(() => window.__tc.chart.setTheme("dark"));
  await expect.poll(async () => (await background())[0]).toBeLessThan(0.2);
  expect((await background())[3]).toBeCloseTo(0.75, 2);
  // The text itself starts 4 px in, as the price pane's readout does
  const left = await title.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const host = (el.closest("#chart") as HTMLElement).getBoundingClientRect();
    return range.getBoundingClientRect().left - host.left;
  });
  expect(left).toBe(4);

  await page.evaluate(() => window.__tc.chart.setTheme("light"));
  await expect.poll(async () => (await background())[0]).toBe(1);
});

test("a title of several lines covers neither the price axis nor the space beside it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openChart(page);
  const boxes = await page.evaluate(async () => {
    const { chart, candles } = window.__tc;
    chart.resize(390, 600);
    // Enough text for several lines in any font
    const names = ["RSI 14 long name", "Stochastic RSI smoothed", "Connors RSI", "Money Flow"];
    [...names, ...names, ...names].forEach((label, k) => {
      const data = candles.map((c) => ({ time: c.time, value: c.close + k }));
      chart.addIndicator(data, { label, pane: "osc" });
    });
    await new Promise((done) => setTimeout(done, 300));
    const text = [...document.querySelectorAll(".tc-info-text")].find((el) =>
      el.textContent?.includes("RSI"),
    ) as HTMLElement;
    const left = (document.querySelector("#chart") as HTMLElement).getBoundingClientRect().left;
    // The background is drawn in one box per line of text
    return [...text.getClientRects()].map((r) => r.right - left);
  });
  // The price axis takes the last 60 px
  const axis = 390 - 60;
  expect(boxes.length).toBeGreaterThan(1);
  expect(Math.max(...boxes)).toBeLessThanOrEqual(axis);
  expect(Math.min(...boxes)).toBeLessThan(axis - 5);
});
