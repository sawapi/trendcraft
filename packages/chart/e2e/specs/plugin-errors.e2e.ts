import { expect, type Page, test } from "@playwright/test";
import { frames, openChart } from "./helpers";

/** Every pixel of the chart canvas. */
async function pixels(page: Page): Promise<string> {
  await frames(page, 3);
  return page.evaluate(() =>
    (document.querySelector("#chart canvas") as HTMLCanvasElement).toDataURL(),
  );
}

test.describe("a primitive that throws", () => {
  for (const zOrder of ["below", "above"] as const) {
    test(`leaves the rest of the chart as it was (${zOrder})`, async ({ page }) => {
      await openChart(page);
      const before = await pixels(page);
      await page.evaluate((order) => {
        window.__tc.chart.registerPrimitive({
          name: "broken",
          pane: "all",
          zOrder: order,
          defaultState: null,
          render: ({ ctx }) => {
            ctx.save();
            ctx.translate(40, 25);
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, 50, 50);
            ctx.clip();
            ctx.globalAlpha = 0.2;
            throw new Error("boom");
          },
        });
      }, zOrder);
      expect(await pixels(page)).toBe(before);
    });
  }

  test("leaves the chart as it was with a save() left open on every bar", async ({ page }) => {
    await openChart(page);
    const before = await pixels(page);
    await page.evaluate(() => {
      window.__tc.chart.registerPrimitive({
        name: "leaky",
        pane: "main",
        zOrder: "below",
        defaultState: null,
        render: ({ ctx, draw }) => {
          for (let i = draw.startIndex; i < draw.endIndex; i++) {
            ctx.save();
            ctx.translate(1, 1);
          }
        },
      });
    });
    expect(await pixels(page)).toBe(before);
  });

  test("does not stop the chart when its update hook throws", async ({ page }) => {
    await openChart(page);
    await page.evaluate(() => {
      window.__tc.chart.registerPrimitive({
        name: "broken",
        pane: "main",
        zOrder: "below",
        defaultState: null,
        render: () => {},
        update: () => {
          throw new Error("boom");
        },
      });
    });
    const before = await pixels(page);
    await page.evaluate(() => {
      const { chart, candles } = window.__tc;
      chart.removePrimitive("broken");
      chart.setCandles(candles.slice(0, 100));
    });
    expect(await pixels(page)).not.toBe(before);
  });
});
