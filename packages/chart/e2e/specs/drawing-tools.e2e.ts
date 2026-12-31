import { expect, type Page, test } from "@playwright/test";
import type { Drawing } from "../../src/index";
import { chartBox, frames, openChart, sourceUrl } from "./helpers";

/**
 * The drawing tools as a user works them: a key picks the tool, clicks on the
 * chart place it, Escape puts it away. Where a drawing lands is read from the
 * pixels, which must be under the clicked points.
 */

// The tests compare the canvas before and after. Chrome moves a canvas that is
// read back from the GPU to the CPU, which draws edges slightly differently;
// drawing on the CPU from the start keeps them the same.
test.use({ launchOptions: { args: ["--disable-accelerated-2d-canvas"] } });

type Point = { x: number; y: number };

/** Points snap to the middle of a bar (about 8 px wide), plus the line width. */
const BAR = 5;

/** Open a chart with the drawing tools, focused by a click as a user would. */
async function openDrawing(page: Page) {
  await openChart(page, "?volume=0");
  await page.evaluate(async (url) => {
    const { registerDrawingTools } = (await import(
      url
    )) as typeof import("../../src/features/index");
    registerDrawingTools(window.__tc.chart);
  }, sourceUrl("src/features/index.ts"));
  const box = await chartBox(page);
  await page.mouse.click(box.x + 50, box.y + 50);
  const at = ({ x, y }: Point) => [box.x + x, box.y + y] as const;
  return {
    click: (p: Point) => page.mouse.click(...at(p)),
    move: (p: Point) => page.mouse.move(...at(p)),
  };
}

const drawings = (page: Page): Promise<Drawing[]> =>
  page.evaluate(() => window.__tc.chart.getDrawings());

/** Move the pointer off the chart, so no crosshair is drawn, and wait. */
async function leave(page: Page): Promise<void> {
  const box = await chartBox(page);
  await page.mouse.move(box.x + box.width + 50, box.y + box.height + 50);
  await frames(page, 3);
}

/** Keep the chart as it is now, for `changedPixels` to compare with. */
async function keep(page: Page): Promise<void> {
  await leave(page);
  await page.evaluate(() => {
    const canvas = document.querySelector("#chart canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    (window as unknown as { __kept: Uint8ClampedArray }).__kept = data;
  });
}

/** The pixels that changed since `keep`, in CSS pixels of the canvas. */
async function changedPixels(page: Page): Promise<Point[]> {
  await frames(page, 3);
  return page.evaluate(() => {
    const kept = (window as unknown as { __kept: Uint8ClampedArray }).__kept;
    const canvas = document.querySelector("#chart canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const scale = canvas.clientWidth / canvas.width;
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < data.length; i += 4) {
      const d = Math.max(
        Math.abs(data[i] - kept[i]),
        Math.abs(data[i + 1] - kept[i + 1]),
        Math.abs(data[i + 2] - kept[i + 2]),
      );
      if (d <= 12) continue;
      const pixel = i / 4;
      out.push({
        x: (pixel % canvas.width) * scale,
        y: Math.floor(pixel / canvas.width) * scale,
      });
    }
    return out;
  });
}

const near = (pixels: Point[], p: Point, dx: number, dy: number) =>
  pixels.some((q) => Math.abs(q.x - p.x) <= dx && Math.abs(q.y - p.y) <= dy);

/** Rows where at least `width` pixels changed. */
function rows(pixels: Point[], width: number): number[] {
  const perRow = new Map<number, number>();
  for (const { y } of pixels) perRow.set(y, (perRow.get(y) ?? 0) + 1);
  return [...perRow].filter(([, n]) => n >= width).map(([y]) => y);
}

const A = { x: 200, y: 120 };
const B = { x: 500, y: 300 };

test("Alt+H and a click draw a horizontal line at the pointer", async ({ page }) => {
  const chart = await openDrawing(page);
  await keep(page);
  await page.keyboard.press("Alt+KeyH");
  await chart.click({ x: 400, y: 150 });
  expect(await drawings(page)).toMatchObject([{ type: "hline" }]);
  await leave(page);
  const line = await changedPixels(page);
  // Dashed, across the whole pane.
  expect(rows(line, 350)).toEqual([150]);
  for (const x of [10, 390, 700]) expect(near(line, { x, y: 150 }, 10, 0)).toBe(true);

  // One line per key press: the next click is an ordinary one.
  await chart.click({ x: 300, y: 250 });
  expect(await drawings(page)).toHaveLength(1);
});

test("Alt+V and a click draw a vertical line at the pointer", async ({ page }) => {
  const chart = await openDrawing(page);
  await keep(page);
  await page.keyboard.press("Alt+KeyV");
  await chart.click({ x: 400, y: 150 });
  expect(await drawings(page)).toMatchObject([{ type: "vline" }]);
  await leave(page);
  const line = await changedPixels(page);
  // Dashed, from top to bottom, on the bar under the pointer.
  expect(line.length).toBeGreaterThan(200);
  expect(line.every((p) => Math.abs(p.x - 400) <= BAR)).toBe(true);
  expect(near(line, { x: 400, y: 10 }, BAR, 10)).toBe(true);
  expect(near(line, { x: 400, y: 440 }, BAR, 10)).toBe(true);
});

test("Alt+T and two clicks draw a trend line, with a preview in between", async ({ page }) => {
  const chart = await openDrawing(page);
  await keep(page);
  await page.keyboard.press("Alt+KeyT");
  await chart.click(A);
  await chart.move(B);
  await frames(page, 3);
  const middle = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  expect(await drawings(page)).toHaveLength(0);
  const preview = await changedPixels(page);
  expect(near(preview, middle, BAR, 2)).toBe(true);
  expect(near(preview, { x: 600, y: 360 }, 10, 10), "goes on past the pointer").toBe(false);

  await chart.click(B);
  expect(await drawings(page)).toMatchObject([{ type: "trendline" }]);
  await leave(page);
  const line = await changedPixels(page);
  for (const p of [A, middle, B]) expect(near(line, p, BAR, 2), JSON.stringify(p)).toBe(true);
  // From one point to the other, and nowhere else.
  const inside = (p: Point) => p.x >= A.x - 8 && p.x <= B.x + 8 && p.y >= A.y - 8 && p.y <= B.y + 8;
  expect(line.every(inside)).toBe(true);
});

test("Alt+F and two clicks draw the Fibonacci levels between them", async ({ page }) => {
  const chart = await openDrawing(page);
  await keep(page);
  await page.keyboard.press("Alt+KeyF");
  await chart.click(A);
  await chart.click(B);
  expect(await drawings(page)).toMatchObject([{ type: "fibRetracement" }]);
  await leave(page);
  const pixels = await changedPixels(page);
  // Across the whole pane, not only between the points.
  for (const x of [10, 390, 700]) expect(near(pixels, { x, y: B.y }, 10, 1)).toBe(true);
  const levels = rows(pixels, 250);
  const expected = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((r) => B.y + r * (A.y - B.y));
  expected.sort((a, b) => a - b);
  expect(levels).toHaveLength(expected.length);
  levels.sort((a, b) => a - b);
  for (const [i, y] of levels.entries()) expect(Math.abs(y - expected[i])).toBeLessThanOrEqual(1);
});

test("Alt+C and two clicks draw a channel from the clicked line", async ({ page }) => {
  const chart = await openDrawing(page);
  await keep(page);
  await page.keyboard.press("Alt+KeyC");
  await chart.click(A);
  await chart.click(B);
  expect(await drawings(page)).toMatchObject([{ type: "channel" }]);
  await leave(page);
  const channel = await changedPixels(page);
  for (const p of [A, B]) expect(near(channel, p, BAR, 2), JSON.stringify(p)).toBe(true);
  // Two parallel lines with a fill, not one line.
  const column = channel.filter((p) => Math.abs(p.x - 350) < 1).map((p) => p.y);
  expect(Math.max(...column) - Math.min(...column)).toBeGreaterThan(40);
});

test("Escape puts the tool away, also after the first of two clicks", async ({ page }) => {
  const chart = await openDrawing(page);
  await keep(page);
  await page.keyboard.press("Alt+KeyH");
  await page.keyboard.press("Escape");
  await chart.click(A);
  expect(await drawings(page)).toEqual([]);

  await page.keyboard.press("Alt+KeyT");
  await chart.click(A);
  await page.keyboard.press("Escape");
  // Two clicks: were the tool still chosen, they would place a line.
  await chart.click(B);
  await chart.click({ x: 350, y: 200 });
  expect(await drawings(page)).toEqual([]);
  await leave(page);
  expect(await changedPixels(page)).toEqual([]);
});

test("a drawing stays on its bars when the chart pans", async ({ page }) => {
  const chart = await openDrawing(page);
  await page.keyboard.press("Alt+KeyT");
  await chart.click(A);
  await chart.click(B);
  const [before] = await drawings(page);
  const box = await chartBox(page);
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 400, box.y + 200, { steps: 10 });
  await page.mouse.up();
  await leave(page);
  expect(await drawings(page)).toEqual([before]);

  // Where the line is now: what changes when it goes away.
  await frames(page, 30);
  await keep(page);
  await page.evaluate((id) => window.__tc.chart.removeDrawing(id), before.id);
  const line = await changedPixels(page);
  const xs = line.map((p) => p.x);
  expect(Math.abs(Math.min(...xs) - (A.x + 100))).toBeLessThanOrEqual(BAR + 4);
  expect(Math.abs(Math.max(...xs) - (B.x + 100))).toBeLessThanOrEqual(BAR + 4);
  // The ends have dots of their own, so check the line between them as well.
  const middle = { x: (A.x + B.x) / 2 + 100, y: (A.y + B.y) / 2 };
  expect(near(line, middle, 2, 3)).toBe(true);
});

const cursor = (page: Page) =>
  page.locator("#chart canvas").evaluate((e) => (e as HTMLElement).style.cursor);

test("choosing a tool changes the cursor, putting it away changes it back", async ({ page }) => {
  await openDrawing(page);
  await page.keyboard.press("Alt+KeyH");
  expect(await cursor(page)).toBe("cell");
  await page.keyboard.press("Escape");
  expect(await cursor(page)).toBe("crosshair");
});

test("the cursor of a chosen tool stays until the drawing is placed", async ({ page }) => {
  const chart = await openDrawing(page);
  await page.keyboard.press("Alt+KeyT");
  await chart.move(A);
  expect(await cursor(page)).toBe("cell");
  await chart.click(A);
  await chart.move(B);
  expect(await cursor(page)).toBe("cell");
  // Changes back with the click itself, not with the next move.
  await chart.click(B);
  expect(await cursor(page)).toBe("crosshair");
  await chart.move(A);
  expect(await cursor(page)).toBe("crosshair");
});

test("the cursor follows a listener that chooses or refuses a tool", async ({ page }) => {
  await openDrawing(page);
  // Stay in drawing mode: choose the tool again whenever it is put away.
  const active = await page.evaluate(() => {
    const { chart } = window.__tc;
    const canvas = document.querySelector("#chart canvas") as HTMLElement;
    const again = ({ tool }: { tool: string | null }) => {
      if (tool === null) chart.setDrawingTool("hline");
    };
    chart.on("drawingToolChanged", again);
    chart.setDrawingTool("hline");
    chart.setDrawingTool(null);
    chart.off("drawingToolChanged", again);
    return canvas.style.cursor;
  });
  expect(active).toBe("cell");

  const refused = await page.evaluate(() => {
    const { chart } = window.__tc;
    const canvas = document.querySelector("#chart canvas") as HTMLElement;
    chart.setDrawingTool(null);
    chart.on("drawingToolChanged", ({ tool }) => {
      if (tool !== null) chart.setDrawingTool(null);
    });
    chart.setDrawingTool("hline");
    return canvas.style.cursor;
  });
  expect(refused).toBe("crosshair");
});
