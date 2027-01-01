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
      await expect(button).toHaveAttribute("aria-pressed", "false");
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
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
      const hookTab = page.getByRole("button", { name: "Hook" });
      const componentTab = page.getByRole("button", { name: "Component" });
      await expect(hookTab).toHaveAttribute("aria-pressed", "true");
      await expect(componentTab).toHaveAttribute("aria-pressed", "false");
      // The line of text changes when the line is drawn; the chart stays put.
      await page.setViewportSize({ width: 320, height: 700 });
      const info = page.locator(".hook-demo-info");
      await expect(info).toContainText("click to draw a line");
      const canvas = page.locator("canvas");
      await expect.poll(async () => (await canvas.boundingBox())?.width).toBe(320);
      const box = await canvas.boundingBox();
      if (!box) throw new Error("no canvas");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3);
      await expect(info).toHaveText(/^\s*useTrendChart: line drawn at \d+\.\d\d\s*$/);
      expect(await canvas.boundingBox()).toEqual(box);
      await page.setViewportSize({ width: 1280, height: 720 });
      await componentTab.click();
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

test("indicator-showcase search and copies", async ({ page }) => {
  await open(page, "indicator-showcase");
  const search = page.getByPlaceholder("Search indicators...");
  await search.fill("no such thing");
  await expect(page.getByText('No indicators match "no such thing"')).toBeVisible();
  await search.fill("Simple Moving Average");
  const sidebar = page.locator("#sidebar");
  const name = sidebar.getByText("Simple Moving Average", { exact: true });
  await expect(name).toHaveCount(1);
  await expect(page.getByText("No indicators match")).toHaveCount(0);

  // The first "+" turns the row on, so no copy has the row's own params.
  const add = sidebar.getByText("+", { exact: true }).first();
  await add.click();
  await expect.poll(() => legend(page)).toEqual(["SMA(20)"]);
  await add.click();
  await expect.poll(() => legend(page)).toEqual(["SMA(20)", "SMA(30)"]);
  await name.click();
  await expect.poll(() => legend(page)).toEqual(["SMA(30)"]);
  await add.click();
  await expect.poll(async () => (await legend(page)).sort()).toEqual(["SMA(20)", "SMA(30)"]);

  // With a copy on the row's params, "+" adds another copy instead. MA Cross
  // adds copies with the periods 5 and 25.
  await name.click();
  await expect.poll(() => legend(page)).toEqual(["SMA(30)"]);
  await sidebar.getByText("▾", { exact: true }).first().click();
  await sidebar.getByRole("spinbutton").first().fill("5");
  await sidebar.getByRole("spinbutton").first().press("Enter");
  await sidebar.getByText("MA Cross (5/25)").click();
  await expect.poll(() => legend(page)).toEqual(["SMA(30)", "SMA(5)", "SMA(25)"]);
  await add.click();
  await expect.poll(() => legend(page)).toEqual(["SMA(30)", "SMA(5)", "SMA(25)", "SMA(8)"]);

  // A row turned on takes over the copy with its params.
  await name.click();
  await expect
    .poll(async () => (await legend(page)).sort())
    .toEqual(["SMA(25)", "SMA(30)", "SMA(5)", "SMA(8)"]);
  // The line is the user's now, so it outlives the signal.
  await sidebar.getByText("MA Cross (5/25)").click();
  await expect
    .poll(async () => (await legend(page)).sort())
    .toEqual(["SMA(30)", "SMA(5)", "SMA(8)"]);
  await name.click();
  await expect.poll(async () => (await legend(page)).sort()).toEqual(["SMA(30)", "SMA(8)"]);
  await name.click();
  await name.click();
  await expect.poll(async () => (await legend(page)).sort()).toEqual(["SMA(30)", "SMA(8)"]);

  // An invalid value in a pill does not swallow the click that ends the edit.
  await name.click();
  await page.getByTitle("Click to edit").first().click();
  await page.locator("#sidebar input[type=number]").last().fill("-3");
  await name.click();
  await expect.poll(async () => (await legend(page)).sort()).toEqual(["SMA(30)", "SMA(8)"]);
});

test("indicator-showcase keeps the RSI pane of a copy that the row takes over", async ({
  page,
}) => {
  await open(page, "indicator-showcase");
  await page.getByPlaceholder("Search indicators...").fill("Relative Strength Index");
  const sidebar = page.locator("#sidebar");
  await expect(sidebar.getByText("Simple Moving Average")).toHaveCount(0);
  const row = sidebar.getByText("Relative Strength Index", { exact: true });
  const add = sidebar.getByText("+", { exact: true }).first();
  await add.click();
  await add.click();
  await row.click();
  await expect.poll(() => legend(page)).toEqual(["RSI(21)"]);
  await sidebar.getByText("RSI Divergence").click();
  await sidebar.getByText("▾", { exact: true }).first().click();
  await sidebar.getByRole("spinbutton").first().fill("21");
  await sidebar.getByRole("spinbutton").first().press("Enter");
  await keepAtRest(page);
  // The chart, with the signal's marks on the RSI pane, stays as it is.
  await row.click();
  await expect(page.getByText("1 active")).toBeVisible();
  await frames(page, 5);
  expect(await changed(page)).toBe(0);
  await expect.poll(() => legend(page)).toEqual(["RSI(21)"]);
  // Nor are the marks lost when the row goes off and on again.
  await row.click();
  await expect.poll(() => legend(page)).toEqual([]);
  await row.click();
  await expect.poll(() => legend(page)).toEqual(["RSI(21)"]);
  const names = () =>
    page.evaluate(() => {
      const showcase = window as unknown as { __showcase: { list(): string[] } };
      return showcase.__showcase.list();
    });
  // The signal draws on the pane of this name.
  expect(await names()).toEqual(["rsi#2"]);
  // An edit changes that line and adds no other.
  await sidebar.getByRole("spinbutton").first().fill("9");
  await sidebar.getByRole("spinbutton").first().press("Enter");
  await expect.poll(() => legend(page)).toEqual(["RSI(9)"]);
  expect(await names()).toEqual(["rsi#2"]);
});

test("indicator-showcase leaves nothing behind of a rejected indicator", async ({ page }) => {
  await open(page, "indicator-showcase");
  await page.getByPlaceholder("Search indicators...").fill("Convergence Divergence");
  const sidebar = page.locator("#sidebar");
  await expect(sidebar.getByText("Simple Moving Average")).toHaveCount(0);
  const row = sidebar.getByText("Moving Average Convergence Divergence", { exact: true });
  const add = sidebar.getByText("+", { exact: true });
  const fast = sidebar.getByRole("spinbutton").first();
  const setFast = async (value: string) => {
    await fast.fill(value);
    await fast.press("Enter");
  };
  const before = ["MACD(12, 26, 9)", "MACD(18, 26, 9)", "MACD(8, 26, 9)"];
  await page.getByRole("button", { name: "Live", exact: true }).click();
  for (let i = 0; i < 3; i++) await add.click();
  await expect.poll(() => legend(page)).toEqual(before);

  // Refused while the row is on: it stays as it was, and so do the copies.
  await sidebar.getByText("▾", { exact: true }).click();
  await setFast("30");
  await expect(fast).toHaveValue("12");
  await expect.poll(async () => (await legend(page)).sort()).toEqual(before);

  // Refused when the row is turned on: the copies stay.
  await row.click();
  await setFast("30");
  await row.click();
  await expect.poll(() => legend(page)).toEqual(before.slice(1));
  await setFast("12");
  await row.click();
  await expect.poll(async () => (await legend(page)).sort()).toEqual(before);

  const refused = problems.splice(0);
  expect(refused).toHaveLength(2);
  for (const text of refused) expect(text).toContain("macd: these params could not be applied");
});

test("indicator-showcase adds a new copy on every +", async ({ page }) => {
  await open(page, "indicator-showcase");
  const sidebar = page.locator("#sidebar");
  const instances = () =>
    page.evaluate(() => {
      type Handle = { presetId: string; params: object };
      const showcase = window as unknown as { __showcase: { conn: { list(): Handle[] } } };
      return showcase.__showcase.conn.list().map((h) => h.presetId + JSON.stringify(h.params));
    });
  const copies = 6;
  let expected = 0;
  // MACD and the Awesome Oscillator reject a fast period that is not below
  // the slow one; TSI and STC soon reach the largest value of their first field.
  // Steps of 0.01 (Parabolic SAR) add up to long decimals, and Williams
  // Fractals has only ten values in all.
  for (const name of [
    "Moving Average Convergence Divergence",
    "Awesome Oscillator",
    "True Strength Index",
    "Schaff Trend Cycle",
    "Parabolic SAR",
    "Williams Fractals",
  ]) {
    await page.getByPlaceholder("Search indicators...").fill(name);
    await expect(sidebar.getByText(name, { exact: true }).first()).toBeVisible();
    await expect(sidebar.getByText("+", { exact: true })).toHaveCount(1);
    for (let i = 0; i < copies; i++) await sidebar.getByText("+", { exact: true }).click();
    expected += copies;
    const list = await instances();
    expect(list, name).toHaveLength(expected);
    expect(new Set(list).size, name).toBe(expected);
    expect(list.join(), name).not.toMatch(/\d\.\d{6}/);
  }
});

test("indicator-showcase copies of Anchored VWAP", async ({ page }) => {
  await open(page, "indicator-showcase");
  await page.getByPlaceholder("Search indicators...").fill("Anchored VWAP");
  const sidebar = page.locator("#sidebar");
  const row = sidebar.getByText("Anchored VWAP", { exact: true });
  await expect(row).toHaveCount(1);
  await sidebar.getByText("▾", { exact: true }).click();
  await sidebar.getByRole("spinbutton").first().fill("700");
  await sidebar.getByRole("spinbutton").first().press("Enter");
  const add = sidebar.getByText("+", { exact: true });
  await add.click(); // the row, on bar 700
  await add.click(); // a copy, on bar 800
  await row.click(); // the row off
  // The hourly data ends before both bars, so both would be on its last one.
  await page.getByRole("button", { name: "Timeframe: Daily" }).click();
  await add.click();
  const anchors = await page.evaluate(() => {
    type Handle = { params: { anchorTime: number } };
    const showcase = window as unknown as { __showcase: { conn: { list(): Handle[] } } };
    return showcase.__showcase.conn.list().map((h) => h.params.anchorTime);
  });
  expect(anchors).toHaveLength(2);
  expect(anchors[0]).not.toBe(anchors[1]);

  // Turning the row on there keeps the copies that are apart on daily data.
  const pills = sidebar.getByTitle("Click to edit");
  const bars = async () => (await pills.allTextContents()).sort();
  const before = await bars();
  await row.click();
  await expect(pills).toHaveCount(3);
  await row.click();
  expect(await bars()).toEqual(before);
});

test("indicator-showcase keeps a hidden series hidden when its period changes", async ({
  page,
}) => {
  await open(page, "indicator-showcase");
  await page.locator("#sidebar").getByText("Simple Moving Average", { exact: true }).click();
  await page.getByRole("button", { name: "Toggle SMA(20) visibility" }).click();
  await page.getByTitle("Click to edit").click();
  await page.locator("#sidebar").getByRole("spinbutton").fill("22");
  await page.locator("#sidebar").getByRole("spinbutton").press("Enter");
  const sma = page.getByRole("button", { name: "Toggle SMA(22) visibility" });
  await expect(sma).toHaveAttribute("aria-pressed", "false");
});

test("indicator-showcase keeps its state across rebuilds", async ({ page }) => {
  await open(page, "indicator-showcase");
  await page.evaluate(() => {
    const showcase = window as unknown as { __showcase: { add(id: string): void } };
    showcase.__showcase.add("ema");
    showcase.__showcase.add("ichimoku");
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const ema = button("Toggle EMA(20) visibility");
  const ichimoku = button("Toggle Ichimoku(9, 26, 52) visibility");
  const hidden = async () => {
    await expect(ema).toHaveAttribute("aria-pressed", "false");
    await expect(ichimoku).toHaveAttribute("aria-pressed", "true");
  };
  await ema.click();
  await hidden();
  await page.getByRole("button", { name: "Timeframe: Daily" }).click();
  await expect(page.getByRole("button", { name: "Timeframe: 1H" })).toBeVisible();
  await hidden();

  const note = page.getByText("Chikou Span");
  await expect(note).toBeHidden();
  await button("Live").click();
  await expect(note).toBeVisible();
  await hidden();
  const background = (name: string) =>
    button(name).evaluate((e) => (e as HTMLElement).style.background);
  await button("16×").click();
  const on = await background("16×");
  expect(await background("1×")).not.toBe(on);
  await button("↺ Reset").click();
  expect(await background("16×")).toBe(on);
  // Well out of reach at 1×, which plays 4 bars a second.
  await button("▶ Play").click();
  const progress = () =>
    page
      .locator('#sidebar [style*="linear-gradient"]')
      .evaluate((e) => Number.parseFloat((e as HTMLElement).style.width));
  await expect.poll(progress, { timeout: 3000 }).toBeGreaterThan(20);
  await button("Static").click();
  await expect(note).toBeHidden();
  await hidden();
  await button("Live").click();
  expect(await background("16×")).toBe(on);
});
