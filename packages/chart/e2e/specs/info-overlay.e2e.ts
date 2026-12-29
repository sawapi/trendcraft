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
