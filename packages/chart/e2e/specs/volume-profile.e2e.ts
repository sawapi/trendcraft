import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { openChart } from "./helpers";

test("volume profile bars draw under the candles, its lines over them", async ({ page }) => {
  await openChart(page, "?volume=0");
  const painted = await page.evaluate(
    async (source) => {
      const { chart, candles } = window.__tc;
      // The fixture page's own copy of the package source, served by Vite.
      const { connectVolumeProfile, DARK_THEME } = (await import(
        source
      )) as typeof import("../../src/index");
      const canvas = document.querySelector("#chart canvas") as HTMLCanvasElement;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const read = async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return new Uint32Array(data.buffer);
      };
      // Candle colours no other part of the chart uses.
      chart.setTheme({
        ...DARK_THEME,
        upColor: "#00ff00",
        downColor: "#ff0000",
      });
      const view = candles.slice(-40);
      const low = Math.min(...view.map((c) => c.low));
      const high = Math.max(...view.map((c) => c.high));
      const step = (high - low) / 10;
      const profile = {
        levels: Array.from({ length: 10 }, (_, i) => ({
          priceLow: low + i * step,
          priceHigh: low + (i + 1) * step,
          priceMid: low + (i + 0.5) * step,
          volume: 100,
          volumePercent: 0.1,
        })),
        poc: (low + high) / 2,
        vah: high - 2 * step,
        val: low + 2 * step,
        periodHigh: high,
        periodLow: low,
      };
      const GREEN = 0xff00ff00;
      const RED = 0xff0000ff;
      const isCandle = (px: number) => px === GREEN || px === RED;
      // From before to after: candle pixels kept and lost, other pixels changed.
      const compare = (before: Uint32Array, after: Uint32Array) => {
        const n = { kept: 0, lost: 0, background: 0 };
        for (let i = 0; i < before.length; i++) {
          if (isCandle(before[i])) n[before[i] === after[i] ? "kept" : "lost"]++;
          else if (before[i] !== after[i]) n.background++;
        }
        return n;
      };

      const plain = await read();
      const colors = { widthFraction: 1, barColor: "#0000ff", valueAreaColor: "#0000ff" };
      const handle = connectVolumeProfile(chart, profile, {
        ...colors,
        showPoc: false,
        showValueAreaBounds: false,
      });
      const bars = compare(plain, await read());
      handle.update(profile, { ...colors, pocColor: "#ffff00", showValueAreaBounds: false });
      const withPoc = await read();
      let pocOverCandles = 0;
      for (let i = 0; i < plain.length; i++) {
        if (isCandle(plain[i]) && !isCandle(withPoc[i])) pocOverCandles++;
      }
      return { bars, pocOverCandles };
    },
    `/@fs${fileURLToPath(new URL("../../src/index.ts", import.meta.url))}`,
  );

  expect(painted.bars.background).toBeGreaterThan(10_000);
  expect(painted.bars.kept).toBeGreaterThan(1_000);
  expect(painted.bars.lost).toBe(0);
  expect(painted.pocOverCandles).toBeGreaterThan(0);
});
