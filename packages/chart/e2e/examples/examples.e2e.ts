import { expect, type Page, test } from "@playwright/test";
import { frames } from "../specs/helpers";

/**
 * Opens each built example the way a user does, works its controls and
 * expects no error or warning in the console. The React and Vue examples have
 * the same controls, so one test covers both wrappers: props that change,
 * plugins that come and go, unmounting, and the hook / composable. These are
 * production builds, so warnings that React and Vue give only in development
 * do not show up here.
 */

const problems: string[] = [];
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => {
    if (m.type() !== "error" && m.type() !== "warning") return;
    if (m.location().url.endsWith("/favicon.ico")) return;
    // About this file's own reading of the pixels
    if (m.text().startsWith("Canvas2D: Multiple readback")) return;
    problems.push(m.text());
  });
});
test.afterEach(() => expect(problems).toEqual([]));

async function open(page: Page, example: string): Promise<void> {
  const response = await page.goto(`/${example}/dist/`).catch(() => null);
  expect(response?.ok(), `${example} is not built: see e2e/README.md`).toBe(true);
}

const legend = (page: Page) => page.locator(".tc-legend-btn").allTextContents();
/** Titles of the panes below the price pane. */
const panes = async (page: Page) =>
  (await page.locator(".tc-info").allTextContents()).filter((t) => t !== "");

/** Keep the chart as it is now, for `changed` to compare with. */
function keep(page: Page): Promise<void> {
  return page.evaluate(() => {
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    (window as unknown as { __kept: Uint8ClampedArray }).__kept = data;
  });
}

/** `keep` the chart once it is at rest. */
async function keepAtRest(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      await keep(page);
      await frames(page, 5);
      return changed(page);
    })
    .toBe(0);
}

/** Colour values clearly different from the kept chart. */
function changed(page: Page): Promise<number> {
  return page.evaluate(() => {
    const kept = (window as unknown as { __kept: Uint8ClampedArray }).__kept;
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (data.length !== kept.length) return data.length;
    let n = 0;
    for (let i = 0; i < data.length; i++) if (Math.abs(data[i] - kept[i]) > 12) n++;
    return n;
  });
}

/**
 * Animation frames asked for per frame. A chart asks for one each time, so
 * this counts the charts that run, on the page or not.
 */
function runningCharts(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const original = window.requestAnimationFrame;
    const tick = () => new Promise((r) => original.call(window, r));
    let asked = 0;
    window.requestAnimationFrame = (callback) => {
      asked++;
      return original.call(window, callback);
    };
    await tick();
    asked = 0;
    for (let i = 0; i < 20; i++) await tick();
    window.requestAnimationFrame = original;
    return asked / 20;
  });
}

type Toggle = { button: string; legend?: string[]; panes?: string[] };

/** Turn each button on and off again: the chart changes, then is as before. */
async function workToggles(page: Page, toggles: Toggle[]): Promise<void> {
  const legendBefore = await legend(page);
  const panesBefore = await panes(page);
  await keepAtRest(page);
  for (const toggle of toggles) {
    await test.step(toggle.button, async () => {
      const button = page.locator(".controls").getByRole("button", { name: toggle.button });
      await button.click();
      await expect.poll(() => legend(page)).toEqual(toggle.legend ?? legendBefore);
      await expect.poll(() => panes(page)).toEqual(toggle.panes ?? panesBefore);
      await expect.poll(() => changed(page)).toBeGreaterThan(1000);
      await button.click();
      await expect.poll(() => legend(page)).toEqual(legendBefore);
      await expect.poll(() => panes(page)).toEqual(panesBefore);
      await expect.poll(() => changed(page)).toBe(0);
    });
  }
}

/** Switch the theme and back; the chart's own background follows. */
async function workTheme(page: Page): Promise<void> {
  const corner = () =>
    page.evaluate(() => {
      const canvas = document.querySelector("canvas") as HTMLCanvasElement;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      return ctx.getImageData(1, 1, 1, 1).data[0];
    });
  // Playwright's default colour scheme is light.
  const button = page.getByRole("button", { name: /^Theme:/ });
  await expect.poll(corner).toBeGreaterThan(200);
  await button.click();
  await expect(button).toHaveText("Theme: Dark");
  await expect.poll(corner).toBeLessThan(60);
  await button.click();
  await expect.poll(corner).toBeGreaterThan(200);
}

test("simple-chart", async ({ page }) => {
  await open(page, "simple-chart");
  await expect.poll(() => legend(page)).toEqual(["SMA(50)", "RSI(14)"]);
  await workToggles(page, [
    { button: "Bollinger", legend: ["SMA(50)", "RSI(14)", "BB(20, 2)"] },
    {
      button: "MACD",
      legend: ["SMA(50)", "RSI(14)", "MACD(12, 26, 9)"],
      panes: ["Volume", "RSI(14)", "MACD(12, 26, 9)"],
    },
    { button: "Backtest" },
  ]);
  await workTheme(page);
  await expect.poll(() => changed(page)).toBe(0);
  await page.getByRole("button", { name: "SMA 50" }).click();
  await expect.poll(() => legend(page)).toEqual(["RSI(14)"]);
});

for (const [name, example] of [
  ["React", "simple-react-chart"],
  ["Vue", "simple-vue-chart"],
]) {
  test(`${name} wrapper: ${example}`, async ({ page }) => {
    await open(page, example);
    await expect.poll(() => legend(page)).toEqual(["SMA(50)"]);
    await workToggles(page, [
      { button: "BB", legend: ["SMA(50)", "BB(20, 2)"] },
      { button: "RSI", legend: ["SMA(50)", "RSI(14)"], panes: ["Volume", "RSI(14)"] },
      {
        button: "MACD",
        legend: ["SMA(50)", "MACD(12, 26, 9)"],
        panes: ["Volume", "MACD(12, 26, 9)"],
      },
      { button: "Backtest" },
      { button: "S/R Zones" },
      { button: "Trail Stop", legend: ["SMA(50)", "Trail Stop"] },
      // An option (`volume: false`) and a series at once
      { button: "Vol Overlay", legend: ["SMA(50)", "Volume"], panes: [] },
    ]);
    await test.step("the renderer passed in plugins", async () => {
      // Its own readout; the chart's fallback line would say "Trail Stop".
      const button = page.locator(".controls").getByRole("button", { name: "Trail Stop" });
      await button.click();
      const canvas = await page.locator("canvas").boundingBox();
      if (!canvas) throw new Error("no canvas");
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 3);
      await expect(page.locator(".tc-info").first()).toContainText(/Trail: \d+\.\d\d/);
      await button.click();
      await expect.poll(() => changed(page)).toBe(0);
    });

    await workTheme(page);
    await expect.poll(() => changed(page)).toBe(0);

    await test.step("hook", async () => {
      await page.getByRole("button", { name: "Hook" }).click();
      await expect.poll(() => legend(page)).toEqual(["SMA(20)"]);
      // The component's chart went away with it, and no longer runs.
      await expect(page.locator("canvas")).toHaveCount(1);
      await expect.poll(() => runningCharts(page)).toBe(1);
      const box = await page.locator("canvas").boundingBox();
      if (!box) throw new Error("no canvas");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3);
      await expect(page.locator(".hook-demo-info")).toContainText("drawingComplete");
      await page.getByRole("button", { name: "Component" }).click();
      await expect.poll(() => legend(page)).toEqual(["SMA(50)"]);
      await expect(page.locator("canvas")).toHaveCount(1);
      await expect.poll(() => runningCharts(page)).toBe(1);
    });

    await page.locator(".controls").getByRole("button", { name: "SMA 50" }).click();
    await expect.poll(() => legend(page)).toEqual([]);
  });
}

test("sparkline-showcase", async ({ page }) => {
  await open(page, "sparkline-showcase");
  const painted = () =>
    page.evaluate(() => {
      const canvases = [...document.querySelectorAll("canvas")];
      const drawn = canvases.filter((canvas) => {
        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return data.some((v, i) => i % 4 === 3 && v > 0);
      });
      return { canvases: canvases.length, drawn: drawn.length };
    });
  await expect.poll(painted).toEqual({ canvases: 200, drawn: 200 });
  await keepAtRest(page); // the first sparkline
  await page.locator("#mode").selectOption("candle");
  await expect.poll(() => changed(page)).toBeGreaterThan(100);
  await expect.poll(painted).toEqual({ canvases: 200, drawn: 200 });
  await page.locator("canvas").first().hover();
  await expect(page.locator("[data-tc-sparkline-tooltip]")).toBeVisible();
});

test("sparkline-showcase draws the dashed line at the chosen baseline", async ({ page }) => {
  await open(page, "sparkline-showcase");
  // Height of the dashed line on TSLA, from 0 (top) to 1: the grayest row.
  const dashed = () =>
    page
      .locator("canvas")
      .nth(6)
      .evaluate((e) => {
        const canvas = e as HTMLCanvasElement;
        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const gray = new Array<number>(canvas.height).fill(0);
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b, a] = data.subarray(i, i + 4);
          if (a > 100 && Math.max(r, g, b) - Math.min(r, g, b) < 40)
            gray[Math.floor(i / 4 / canvas.width)]++;
        }
        return gray.indexOf(Math.max(...gray)) / canvas.height;
      });
  // It starts at its first price and falls, but stays far above 125.
  await expect.poll(dashed).toBeLessThan(0.3);
  await page.locator("#color").selectOption("baseline");
  await expect.poll(dashed).toBeGreaterThan(0.9);
});

test("sparkline-showcase on a phone and on another screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, "sparkline-showcase");
  const overflowing = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll(".symbol, .price, .change")]
      .filter((e) => e.scrollWidth > e.clientWidth)
      .map((e) => e.className || e.tagName),
  );
  expect(overflowing).toEqual([]);

  // The note says when candles are drawn as lines, and only then.
  const note = page.getByText("too narrow for candles");
  await expect(note).toBeHidden();
  await page.locator("#mode").selectOption("candle");
  // The tooltip gives open, high, low and close only where candles are drawn.
  const candles = async () => {
    const canvas = page.locator("canvas").first();
    await canvas.hover({ position: { x: 5, y: 5 } });
    await canvas.hover({ position: { x: 20, y: 15 } });
    const readout = page.locator("body > div").last();
    await expect(readout).toHaveText(/\d+\.\d\d$/);
    return ((await readout.textContent()) ?? "").startsWith("O ");
  };
  for (const [session, width, drawn] of [
    ["full", 320, false],
    ["full", 430, true],
    // 136 px of sparkline: just enough for the JPX day and its lunch gap.
    ["jpx", 340, true],
    ["jpx", 334, false],
  ] as const) {
    await page.locator("#session").selectOption(session);
    await page.setViewportSize({ width, height: 700 });
    await expect.poll(candles, `${session} at ${width} px`).toBe(drawn);
    // Checked last: right after the resize it would still be the old note.
    await expect(note).toBeVisible({ visible: !drawn });
  }

  // A move to a screen with another pixel ratio, at the same width. (Chrome
  // reports an emulated ratio to the page only along with a new size.)
  const ratio = () =>
    page
      .locator("canvas")
      .first()
      .evaluate((e) => (e as HTMLCanvasElement).width / e.clientWidth);
  const cdp = await page.context().newCDPSession(page);
  for (const [deviceScaleFactor, height] of [
    [2, 710],
    [3, 720],
  ]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 334,
      height,
      deviceScaleFactor,
      mobile: false,
    });
    await expect.poll(ratio).toBeCloseTo(deviceScaleFactor, 1);
  }
});

test("indicator-showcase", async ({ page }) => {
  await open(page, "indicator-showcase");
  await page.getByPlaceholder("Search indicators...").fill("Relative Strength Index");
  await page.locator("#sidebar").getByText("Relative Strength Index").first().click();
  await expect.poll(() => legend(page)).toEqual(["RSI(14)"]);

  // Hourly data, which the session plugins need. The indicator is carried over.
  await page.getByRole("button", { name: "Timeframe: Daily" }).click();
  await expect(page.getByRole("button", { name: "Timeframe: 1H" })).toBeVisible();
  await expect.poll(() => legend(page)).toEqual(["RSI(14)"]);

  await keepAtRest(page);
  const plugins = page.locator("[data-role=plugins-panel] > div:nth-child(n + 2)");
  const count = await plugins.count();
  expect(count).toBeGreaterThanOrEqual(12);
  for (let i = 0; i < count; i++) {
    const plugin = plugins.nth(i);
    await test.step((await plugin.textContent()) ?? "", async () => {
      await plugin.click();
      await expect.poll(() => changed(page)).toBeGreaterThan(200);
      await plugin.click();
      await expect.poll(() => changed(page)).toBe(0);
    });
  }

  await page.getByRole("button", { name: "Live", exact: true }).click();
  // Live mode fits its candles with an animation, which is not a new bar.
  await keepAtRest(page);
  await page.getByRole("button", { name: "▶ Play" }).click();
  await expect(page.getByRole("button", { name: "⏸ Pause" })).toBeVisible();
  await expect.poll(() => legend(page)).toEqual(["RSI(14)"]);
  // New bars keep coming.
  for (let i = 0; i < 3; i++) {
    await keep(page);
    await expect.poll(() => changed(page)).toBeGreaterThan(0);
  }
});
