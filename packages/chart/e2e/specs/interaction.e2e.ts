import { expect, type Page, test } from "@playwright/test";
import {
  chartBox,
  frames,
  isFlinging,
  isMoving,
  logicalRange,
  openChart,
  scrollbarThumb,
  wheelFlick,
} from "./helpers";

test.describe("pan and zoom", () => {
  test("wheel up zooms in: fewer bars are visible", async ({ page }) => {
    await openChart(page);
    const before = await logicalRange(page);
    const box = await chartBox(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await page.mouse.wheel(0, -400);
    await expect
      .poll(async () => {
        const r = await logicalRange(page);
        return r.to - r.from;
      })
      .toBeLessThan(before.to - before.from);
  });

  test("dragging right pans back in time", async ({ page }) => {
    await openChart(page);
    const before = await logicalRange(page);
    const box = await chartBox(page);
    const y = box.y + box.height / 3;
    await page.mouse.move(box.x + 300, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 500, y, { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () => (await logicalRange(page)).from).toBeLessThan(before.from);
  });

  test("moving the pointer emits crosshairMove with the bar under it", async ({ page }) => {
    await openChart(page);
    const box = await chartBox(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.__tc.events.filter(
              (e) =>
                e.type === "crosshairMove" && (e.data as { index: number | null }).index !== null,
            ).length,
        ),
      )
      .toBeGreaterThan(0);
  });

  test("the crosshair over the right margin emits one move with no candle", async ({ page }) => {
    await openChart(page, "?volume=0");
    // 300 bars; show 250..330, so the right eighth of the data area is margin.
    await page.evaluate(() => window.__tc.chart.setVisibleLogicalRange(250, 330));
    await expect.poll(async () => (await logicalRange(page)).from).toBeCloseTo(250, 3);
    await expect.poll(() => isMoving(page), { intervals: [50] }).toBe(false);
    const box = await chartBox(page);
    const y = box.y + box.height / 3;
    const moves = () =>
      page.evaluate(() =>
        window.__tc.events
          .filter((e) => e.type === "crosshairMove")
          .map((e) => e.data as { index: number | null; paneId: string | null }),
      );

    await page.mouse.move(box.x + box.width * 0.3, y);
    await expect.poll(async () => (await moves()).at(-1)?.index ?? null).not.toBeNull();
    const before = (await moves()).length;

    // Several moves across the margin: a single emission, pane kept.
    for (const f of [0.8, 0.82, 0.84]) await page.mouse.move(box.x + box.width * f, y);
    await expect.poll(async () => (await moves()).length).toBe(before + 1);
    expect((await moves()).at(-1)).toMatchObject({ index: null, paneId: "main" });

    await page.mouse.move(box.x + box.width * 0.3, y);
    await expect.poll(async () => (await moves()).at(-1)?.index ?? null).not.toBeNull();
  });

  test("a horizontal wheel flick starts a fling", async ({ page }) => {
    await openChart(page);
    await wheelFlick(page);
    const afterEvents = await logicalRange(page);
    // Poll at a fixed short interval: the fling decays in under a second, and
    // expect.poll's default back-off (100, 250, 500, 1000 ms) can step over it.
    await expect.poll(() => isFlinging(page), { intervals: [50], timeout: 3_000 }).toBe(true);
    await expect.poll(() => isMoving(page), { intervals: [50], timeout: 5_000 }).toBe(false);
    // The fling carried the view well past where the events left it.
    const travel = afterEvents.from - (await logicalRange(page)).from;
    expect(travel).toBeGreaterThan(5);
  });

  // A press used to leave the fling running. The test above guards
  // the setup, and the skip keeps a fling that never started from passing
  // vacuously.
  test("pressing the mouse stops a wheel fling", async ({ page }) => {
    await openChart(page);
    const box = await chartBox(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await wheelFlick(page);
    let moving = false;
    for (let i = 0; i < 30 && !moving; i++) moving = await isFlinging(page);
    test.skip(!moving, "the fling did not start, so the press cannot be observed");

    // Grab the chart while it is still moving.
    await page.mouse.down();
    const held = await logicalRange(page);
    await frames(page, 10);
    const later = await logicalRange(page);
    await page.mouse.up();
    expect(Math.abs(later.from - held.from)).toBeLessThan(0.01);
  });
});

test.describe("a drag that leaves the canvas", () => {
  /** Add a labelled line; return its legend button's left edge and centre. */
  async function legendButton(page: Page): Promise<{ left: number; x: number; y: number }> {
    await page.evaluate(() => {
      const { chart, candles } = window.__tc;
      const line = candles.map((c) => ({ time: c.time, value: c.close }));
      chart.addIndicator(line, { label: "Close line" });
    });
    const box = await page.locator(".tc-legend-btn").boundingBox();
    expect(box).not.toBeNull();
    const b = box as { x: number; y: number; width: number; height: number };
    return { left: b.x, x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }

  const from = async (page: Page) => (await logicalRange(page)).from;

  test("a pan goes on over the legend, and releasing there hides nothing", async ({ page }) => {
    await openChart(page);
    const legend = await legendButton(page);
    await page.mouse.move(legend.x - 300, legend.y);
    await page.mouse.down();
    // Measure from the button's edge, so that only the move over it counts.
    await page.mouse.move(legend.left - 1, legend.y, { steps: 5 });
    const before = await from(page);
    await page.mouse.move(legend.x, legend.y, { steps: 5 });
    await expect.poll(() => from(page)).toBeLessThan(before - 1);
    await page.mouse.up();
    await expect(page.locator(".tc-legend-btn")).toHaveAttribute("aria-pressed", "true");

    // Released: moving on does not pan, and the legend still takes clicks.
    const released = await from(page);
    await page.mouse.move(legend.x - 200, legend.y, { steps: 5 });
    await frames(page, 3);
    expect(await from(page)).toBeCloseTo(released, 3);
    await page.mouse.click(legend.x, legend.y);
    await expect(page.locator(".tc-legend-btn")).toHaveAttribute("aria-pressed", "false");
  });

  /** Leave room above the chart, so that a drag can go out of it. */
  const roomAbove = (page: Page) =>
    page.evaluate(() => {
      document.body.style.paddingTop = "80px";
    });

  test("a scrollbar drag goes on outside the chart", async ({ page }) => {
    await openChart(page);
    await roomAbove(page);
    const thumb = await scrollbarThumb(page);
    const { y: top } = await chartBox(page);
    expect(top).toBeGreaterThan(40);
    await page.mouse.move(thumb.x, thumb.y);
    await page.mouse.down();
    await page.mouse.move(thumb.x - 20, top - 20, { steps: 5 });
    const before = await from(page);
    await page.mouse.move(thumb.x - 120, top - 30, { steps: 5 });
    await expect.poll(() => from(page)).toBeLessThan(before - 10);

    await page.mouse.up();
    const released = await from(page);
    await page.mouse.move(thumb.x, thumb.y - 100, { steps: 5 });
    await frames(page, 3);
    expect(await from(page)).toBeCloseTo(released, 3);
  });

  test("a pane divider dragged out of the chart comes back with the pointer", async ({ page }) => {
    await openChart(page);
    await roomAbove(page);
    await page.evaluate(() => {
      const heights: number[] = [];
      Object.assign(window, { heights });
      window.__tc.chart.on("paneResize", (d) => {
        if (d.paneId === "main") heights.push(d.height);
      });
    });
    const mainHeight = () =>
      page.evaluate(() => (window as unknown as { heights: number[] }).heights.at(-1) ?? -1);
    const box = await chartBox(page);
    const x = box.x + 200;
    // The cursor tells where the divider is.
    let y = box.y + box.height / 2;
    const cursor = () =>
      page.evaluate(() => (document.querySelector("#chart canvas") as HTMLElement).style.cursor);
    await page.mouse.move(x, y);
    while ((await cursor()) !== "ns-resize" && y < box.y + box.height) {
      y += 2;
      await page.mouse.move(x, y);
    }
    expect(await cursor()).toBe("ns-resize");

    await page.mouse.down();
    await page.mouse.move(x, y - 20, { steps: 3 });
    const start = await mainHeight();
    expect(start).toBeGreaterThan(100);
    await page.mouse.move(x, box.y - 60, { steps: 10 });
    expect(await mainHeight()).toBe(30);
    await page.mouse.move(x, y - 20, { steps: 10 });
    expect(Math.abs((await mainHeight()) - start)).toBeLessThanOrEqual(1);
    await page.mouse.up();
  });
});

test("hiding a pane's indicator from the legend clears its scale", async ({ page }) => {
  await openChart(page);
  await page.evaluate(() => {
    const { chart, candles } = window.__tc;
    const wave = candles.map((c, i) => ({ time: c.time, value: 50 + 30 * Math.sin(i / 6) }));
    chart.addIndicator(wave, { label: "Wave", pane: "wave", referenceLines: [30, 70] });
  });
  await frames(page, 3);
  // Where the pane's title is, and the pixels of its axis strip that differ
  // from the background.
  const painted = () =>
    page.evaluate(() => {
      const canvas = document.querySelector("#chart canvas") as HTMLCanvasElement;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const title = [...document.querySelectorAll<HTMLElement>("#chart span")].find(
        (s) => s.textContent === "Wave" && !s.closest(".tc-legend"),
      ) as HTMLElement;
      const top = title.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
      const [x, y, w, h] = [canvas.width - 55, Math.round(top), 50, 60];
      const d = ctx.getImageData(x, y, w, h).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 60) n++;
      }
      return { axis: n, top };
    });
  const before = await painted();
  expect(before.axis).toBeGreaterThan(20);

  const button = page.locator(".tc-legend-btn", { hasText: "Wave" });
  await button.click();
  await frames(page, 3);
  expect(await painted()).toEqual({ axis: 0, top: before.top });
  await button.click();
  await frames(page, 3);
  // Not an exact count: glyph edges can differ by a pixel between paints.
  const after = await painted();
  expect(after.axis).toBeGreaterThan(20);
  expect(after.top).toBe(before.top);
});
