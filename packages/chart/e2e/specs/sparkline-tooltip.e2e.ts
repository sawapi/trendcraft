import { expect, type Page, test } from "@playwright/test";
import { frames } from "./helpers";

test.use({ viewport: { width: 600, height: 400 } });

const TIP = "[data-tc-sparkline-tooltip]";

/** Two 100 px sparklines, one above the other, with values 100-109 and 200-209. */
async function openTwo(page: Page, css: string, format = "value"): Promise<void> {
  await page.goto("/sparkline.html");
  await page.waitForFunction(() => window.__spark?.ready === true);
  await page.evaluate(
    ({ css, format }) => {
      document.body.style.margin = "0";
      const box = document.createElement("div");
      box.id = "box";
      box.style.cssText = css;
      document.body.appendChild(box);
      const group = window.__spark.createSparklineGroup({
        container: box,
        hover: {
          format: ({ value }) => (format === "long" ? `a long label for ${value}` : String(value)),
        },
      });
      for (const base of [100, 200]) {
        const canvas = document.createElement("canvas");
        canvas.style.cssText = "display:block;width:100px;height:40px";
        box.appendChild(canvas);
        group.add(canvas, { type: "line", data: Array.from({ length: 10 }, (_, i) => base + i) });
      }
    },
    { css, format },
  );
}

const tip = (page: Page) =>
  page.evaluate((selector) => {
    const r = (document.querySelector(selector) as HTMLElement).getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }, TIP);

test.describe("sparkline tooltip", () => {
  test("sits above the pointer, centred on it", async ({ page }) => {
    await openTwo(page, "position:absolute;left:250px;top:200px");
    await page.mouse.move(300, 220);
    const r = await tip(page);
    expect(Math.abs((r.left + r.right) / 2 - 300)).toBeLessThanOrEqual(1);
    expect(r.bottom).toBeCloseTo(212, 0);
  });

  test("stays inside the window at its left and right edges", async ({ page }) => {
    await openTwo(page, "position:absolute;left:0;top:200px", "long");
    await page.mouse.move(2, 220);
    await expect(page.locator(TIP)).toBeVisible();
    expect((await tip(page)).left).toBeGreaterThanOrEqual(0);

    await openTwo(page, "position:absolute;left:500px;top:200px", "long");
    await page.mouse.move(597, 220);
    await expect(page.locator(TIP)).toBeVisible();
    expect((await tip(page)).right).toBeLessThan(600.1);
  });

  test("goes below the pointer at the top edge", async ({ page }) => {
    await openTwo(page, "position:absolute;left:250px;top:0");
    await page.mouse.move(300, 5);
    expect((await tip(page)).top).toBeGreaterThan(5);
  });

  test("stays inside a window too low to show it below the pointer", async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 60 });
    await openTwo(page, "position:absolute;left:250px;top:0");
    await page.mouse.move(300, 28);
    const r = await tip(page);
    expect(r.top).toBeGreaterThanOrEqual(0);
    expect(r.bottom).toBeLessThanOrEqual(60);
  });

  test("goes away when a scroll moves the sparkline from under the pointer", async ({ page }) => {
    await openTwo(page, "margin:200px 0 2000px 250px;width:100px");
    await page.mouse.move(300, 220);
    await expect(page.locator(TIP)).toHaveText(/^10\d$/);

    // The second sparkline comes to where the first one was.
    await page.mouse.wheel(0, 40);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(40);
    await frames(page, 2);
    // A browser that sends a mousemove after a scroll shows the new value at once.
    const text = page.locator(TIP);
    if (await text.isVisible()) await expect(text).toHaveText(/^20\d$/);

    await page.mouse.move(301, 220);
    await expect(text).toBeVisible();
    await expect(text).toHaveText(/^20\d$/);
  });

  test("goes away when its scrolling container moves it, not when another scrolls", async ({
    page,
  }) => {
    await openTwo(page, "position:absolute;left:250px;top:200px;height:60px;overflow:auto");
    await page.evaluate(() => {
      const other = document.createElement("div");
      other.id = "other";
      other.style.cssText = "width:100px;height:50px;overflow:auto";
      other.innerHTML = '<div style="height:500px"></div>';
      document.body.appendChild(other);
    });
    const scroll = async (id: string) => {
      await page.evaluate((id) => {
        (document.getElementById(id) as HTMLElement).scrollTop = 20;
      }, id);
      await frames(page, 3);
    };
    await page.mouse.move(300, 210);
    await scroll("other");
    await expect(page.locator(TIP)).toBeVisible();
    await scroll("box");
    await expect(page.locator(TIP)).toBeHidden();
  });
});
