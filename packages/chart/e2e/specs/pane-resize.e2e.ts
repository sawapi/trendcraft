import { expect, type Page, test } from "@playwright/test";
import { chartBox, frames, logicalRange, openChart } from "./helpers";

/** Dragging the divider between two panes. */

const X = 300;

/** Top of the volume pane below the chart's top, by its title. */
const volumeTop = (page: Page) =>
  page.evaluate(() => {
    const title = [...document.querySelectorAll(".tc-info")].find((e) =>
      e.textContent?.startsWith("Volume"),
    ) as HTMLElement;
    const canvas = document.querySelector("#chart canvas") as HTMLCanvasElement;
    return title.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
  });

const cursor = (page: Page) =>
  page.locator("#chart canvas").evaluate((e) => (e as HTMLElement).style.cursor);

/** Height of the main pane, as the last `paneResize` event gave it. */
const mainHeight = (page: Page) =>
  page.evaluate(() => {
    const last = window.__tc.events.filter((e) => e.type === "paneResize").pop();
    const data = last?.data as { paneId: string; height: number } | undefined;
    return data?.paneId === "main" ? data.height : Number.NaN;
  });

/** Find the divider as a user does: by the cursor over it. */
async function findDivider(page: Page): Promise<number> {
  const box = await chartBox(page);
  const top = await volumeTop(page);
  for (let y = top - 20; y < top + 10; y++) {
    await page.mouse.move(box.x + X, box.y + y);
    if ((await cursor(page)) === "ns-resize") return y;
  }
  throw new Error("no divider above the volume pane");
}

test("dragging the divider resizes the panes on both sides", async ({ page }) => {
  await openChart(page);
  await page.evaluate(() => {
    window.__tc.chart.on("paneResize", (data) =>
      window.__tc.events.push({ type: "paneResize", data }),
    );
  });
  const box = await chartBox(page);
  const top = await volumeTop(page);
  const range = await logicalRange(page);
  // Not its first row: the divider must keep its distance to the pointer.
  const y = (await findDivider(page)) + 2;
  await page.mouse.move(box.x + X, box.y + y);
  // Sideways too, which would pan the chart if the drag were not the divider's.
  const drag = (to: number) => page.mouse.move(box.x + X + 120, box.y + to, { steps: 5 });

  await page.mouse.down();
  await drag(y - 100);
  await expect.poll(() => volumeTop(page)).toBeCloseTo(top - 100, 0);

  // Each pane keeps 30 px, however far the pointer goes.
  await drag(5);
  await expect.poll(() => mainHeight(page)).toBeCloseTo(30, 0);
  await drag(box.height - 5);
  // Below the main pane: 4 px of divider, the volume pane, 32 px of time axis
  // and 16 px of scrollbar.
  await expect.poll(() => mainHeight(page)).toBeCloseTo(box.height - 4 - 30 - 32 - 16, 0);

  // Back at the start, the divider is under the pointer again.
  await drag(y);
  await expect.poll(() => volumeTop(page)).toBeCloseTo(top, 0);

  // Once released, the pointer no longer moves it.
  await page.mouse.up();
  await drag(y - 50);
  await frames(page, 3);
  expect(await volumeTop(page)).toBeCloseTo(top, 0);
  // Nor did the drag pan the chart.
  expect(await logicalRange(page)).toEqual(range);
});
