import { expect, type Page, test } from "@playwright/test";
import type { ChartEvent } from "../../src/index";
import { chartBox, openChart, sourceUrl } from "./helpers";

/**
 * A listener of any event may destroy the chart: nothing throws afterwards, and
 * nothing of the chart stays in the page.
 */

type Trigger = {
  /** Runs in the page before the listener is added. */
  setup?: () => void;
  /** Runs in the page with the listener in place. */
  call?: () => void;
  /** Real input, for the events that come from it. */
  input?: (page: Page, at: { x: number; y: number }) => Promise<void>;
};

const click: Trigger["input"] = (page, { x, y }) => page.mouse.click(x, y);
const addLine = () => {
  const { chart, candles } = window.__tc;
  const line = candles.map(({ time, close }) => ({ time, value: close }));
  chart.addIndicator(line, { label: "Line" });
};
const chooseTool = () => window.__tc.chart.setDrawingTool("hline");

/** At least one way to cause each event; a new event needs an entry here. */
const TRIGGERS: Record<ChartEvent, Record<string, Trigger>> = {
  crosshairMove: { "a mouse move": { input: (page, { x, y }) => page.mouse.move(x, y) } },
  visibleRangeChange: {
    "a wheel turn": {
      input: async (page, { x, y }) => {
        await page.mouse.move(x, y);
        await page.mouse.wheel(0, -120);
      },
    },
    "a range set": { call: () => window.__tc.chart.setVisibleLogicalRange(10, 50) },
  },
  click: { "a click": { input: click } },
  doubleClick: { "a double click": { input: (page, { x, y }) => page.mouse.dblclick(x, y) } },
  resize: { "a resize": { call: () => window.__tc.chart.resize(500, 300) } },
  paneResize: {
    "a divider drag": {
      input: async (page, { x }) => {
        const box = await chartBox(page);
        const cursor = () =>
          page.evaluate(
            () => document.querySelector<HTMLCanvasElement>("#chart canvas")?.style.cursor,
          );
        let y = box.y + 100;
        for (; y < box.y + box.height; y += 2) {
          await page.mouse.move(x, y);
          if ((await cursor()) === "ns-resize") break;
        }
        await page.mouse.down();
        await page.mouse.move(x, y - 30, { steps: 3 });
        await page.mouse.up();
      },
    },
  },
  seriesAdded: { "an added series": { call: addLine } },
  seriesRemoved: {
    "a removed series": {
      call: () => {
        const { chart, candles } = window.__tc;
        const line = candles.map(({ time, close }) => ({ time, value: close }));
        chart.addIndicator(line, { label: "Line" }).remove();
      },
    },
  },
  seriesEditRequest: {
    "the legend button": {
      setup: addLine,
      input: (page) => page.locator('[data-action="edit"]').dispatchEvent("click"),
    },
  },
  seriesRemoveRequest: {
    "the legend button": {
      setup: addLine,
      input: (page) => page.locator('[data-action="remove"]').dispatchEvent("click"),
    },
  },
  dataFiltered: {
    "an invalid candle": {
      call: () => {
        const { chart, candles } = window.__tc;
        chart.setCandles([...candles, { ...candles[0], close: Number.NaN }]);
      },
    },
  },
  drawingComplete: { "a placed drawing": { setup: chooseTool, input: click } },
  drawingToolChanged: {
    "a chosen tool": { call: chooseTool },
    "a placed drawing": { setup: chooseTool, input: click },
  },
  error: {
    "a rejected candle": {
      call: () => window.__tc.chart.updateCandle({ time: 1, value: Number.NaN }),
    },
    "a refused option in a call that turns the legend on": {
      setup: () => window.__tc.chart.applyOptions({ legend: false }),
      call: () => window.__tc.chart.applyOptions({ legend: true, timeZone: "No/Such_Zone" }),
    },
    "a plugin that throws while drawing": {
      call: () =>
        window.__tc.chart.registerPrimitive({
          name: "broken",
          pane: "main",
          zOrder: "above",
          defaultState: {},
          render() {
            throw new Error("broken plugin");
          },
        }),
    },
  },
};

for (const [event, triggers] of Object.entries(TRIGGERS) as [
  ChartEvent,
  Record<string, Trigger>,
][]) {
  for (const [name, { setup, call, input }] of Object.entries(triggers)) {
    test(`the chart can be destroyed in a listener of ${event} (${name})`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await openChart(page);
      const box = await chartBox(page);
      await page.evaluate(async (url) => {
        const { registerAll } = (await import(url)) as typeof import("../../src/features/index");
        registerAll(window.__tc.chart);
      }, sourceUrl("src/features/index.ts"));
      if (setup) await page.evaluate(setup);
      await page.evaluate((type) => {
        const { chart } = window.__tc;
        chart.on(type, () => {
          document.body.dataset.fired = "1";
          chart.destroy();
        });
      }, event);
      // Let the legend draw the buttons of a just added listener
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      );

      if (call) await page.evaluate(call);
      await input?.(page, { x: box.x + 300, y: box.y + 120 });

      await expect(page.locator("body")).toHaveAttribute("data-fired", "1");
      // Time for work the chart had already queued
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      );
      expect(errors).toEqual([]);
      expect(await page.locator("#chart").innerHTML()).toBe("");
    });
  }
}
