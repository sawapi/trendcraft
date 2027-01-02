import { expect, test } from "@playwright/test";
import { openChart } from "./helpers";

/**
 * At a pixel ratio that is not a whole number, every volume bar still has
 * sharp edges: a row of pixels across the bars holds the bar colour and the
 * background, and nothing between the two.
 */
for (const ratio of [1, 1.25, 1.5, 1.75]) {
  test.describe(`at a pixel ratio of ${ratio}`, () => {
    test.use({ deviceScaleFactor: ratio });

    test("bars have sharp edges", async ({ page }) => {
      await openChart(page);
      const rows = await page.evaluate(async () => {
        const { chart } = window.__tc;
        const black = Object.fromEntries(
          ["background", "text", "textSecondary", "grid", "border", "crosshair"].map((k) => [
            k,
            "#000000",
          ]),
        );
        const white = Object.fromEntries(
          ["upColor", "downColor", "upWick", "downWick", "volumeUp", "volumeDown"].map((k) => [
            k,
            "#ffffff",
          ]),
        );
        chart.setTheme({ ...black, ...white } as unknown as Parameters<typeof chart.setTheme>[0]);
        const range = chart.getVisibleLogicalRange();
        if (range) chart.setVisibleLogicalRange(range.to - 90.4, range.to);
        for (let i = 0; i < 30; i++) await new Promise((r) => requestAnimationFrame(r));

        const canvas = document.querySelector("#chart canvas") as HTMLCanvasElement;
        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        // The plot without the price axis and the legend at the top
        const width = canvas.width - Math.round(80 * window.devicePixelRatio);
        const out: { bars: number; mixed: number }[] = [];
        for (let y = Math.round(canvas.height * 0.5); y < canvas.height; y++) {
          const { data } = ctx.getImageData(0, y, width, 1);
          let bars = 0;
          let mixed = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] > 8 && (i === 0 || data[i - 4] <= 8)) bars++;
            if (data[i] > 8 && data[i] < 247) mixed++;
          }
          out.push({ bars, mixed });
        }
        return out;
      });

      // The rows low in the volume pane, which every bar crosses: the number
      // of bars that the most rows have
      const count = new Map<number, number>();
      for (const { bars } of rows) if (bars > 60) count.set(bars, (count.get(bars) ?? 0) + 1);
      const [usual] = [...count].sort((a, b) => b[1] - a[1])[0];
      const full = rows.filter((r) => r.bars === usual);
      expect(full.length).toBeGreaterThan(8);
      expect(Math.min(...full.map((r) => r.mixed))).toBe(0);
    });
  });
}
