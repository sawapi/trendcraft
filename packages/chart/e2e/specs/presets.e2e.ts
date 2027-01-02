import { expect, test } from "@playwright/test";
import { indicatorPresets } from "trendcraft";
import { openChart, sourceUrl, TRENDCRAFT_URL } from "./helpers";

/**
 * Every preset of `indicatorPresets`, added the way an app does it: it has its
 * name in the legend, an overlay is on the price pane and any other preset on
 * a new pane with its name, it paints something, leaves nothing behind
 * when removed, and reports no error or warning. A new preset is covered as
 * soon as core has it.
 */

// A chart type since 0.9.0, no longer a series: adding it as one warns.
const NOT_A_SERIES = new Set(["heikinAshi"]);

const byCategory = new Map<string, string[]>();
for (const [id, preset] of Object.entries(indicatorPresets)) {
  if (NOT_A_SERIES.has(id)) continue;
  const category = preset.category ?? "Other";
  byCategory.set(category, [...(byCategory.get(category) ?? []), id]);
}

for (const [category, ids] of byCategory) {
  test(`every preset draws under its name: ${category}`, async ({ page }) => {
    test.setTimeout(60_000);
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("console", (m) => {
      const ours = m.text().includes("trendcraft/chart]");
      const favicon = m.location().url.endsWith("/favicon.ico");
      if ((m.type() === "error" && !favicon) || (m.type() === "warning" && ours)) {
        problems.push(m.text());
      }
    });
    await openChart(page, "?volume=0");

    const results = await page.evaluate(
      async ({ ids, chartUrl, presetsUrl, coreUrl }) => {
        const { connectIndicators, DARK_THEME } = (await import(
          chartUrl
        )) as typeof import("../../src/index");
        const { registerTrendCraftPresets } = (await import(
          presetsUrl
        )) as typeof import("../../src/presets");
        const { indicatorPresets } = (await import(coreUrl)) as typeof import("trendcraft");
        const { chart } = window.__tc;

        // Hourly bars with an opening gap every seventh bar and a volume spike
        // every fortieth, so the session, gap and anomaly presets have
        // something to show.
        let seed = 7;
        const rand = () => {
          seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
          return seed / 2_147_483_648;
        };
        let close = 100;
        const candles = Array.from({ length: 400 }, (_, i) => {
          const open = close * (i % 7 === 0 ? 1 + (rand() - 0.5) * 0.04 : 1);
          close = open * (1 + (rand() - 0.5) * 0.03);
          return {
            time: Date.UTC(2024, 0, 1) + i * 3_600_000,
            open,
            high: Math.max(open, close) * (1 + rand() * 0.01),
            low: Math.min(open, close) * (1 - rand() * 0.01),
            close,
            volume: Math.round(1_000_000 * (0.5 + rand()) * (i % 40 === 39 ? 5 : 1)),
          };
        });

        // Everything the chart draws itself is in the background colour, so
        // what can be seen is the preset. Many presets use the up and down
        // colours, so those stay: a black series covers the candles, and the
        // last-price line is counted before a preset is added.
        const blank = Object.fromEntries(
          Object.keys(DARK_THEME).map((key) => [key, "#000000"]),
        ) as unknown as typeof DARK_THEME;
        const { upColor, downColor, volumeUp, volumeDown } = DARK_THEME;
        const theme = { ...blank, upColor, downColor, volumeUp, volumeDown };

        registerTrendCraftPresets(chart);
        chart.setCandles(candles);
        chart.fitContent();
        const connection = connectIndicators(chart, { presets: indicatorPresets, candles });

        const canvas = document.querySelector("#chart canvas") as HTMLCanvasElement;
        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        const frames = async (n: number) => {
          for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r));
        };
        /** Pixels clearly apart from the background, from `top` (CSS pixels) down. */
        const painted = (top: number) => {
          const y = Math.round((top * canvas.height) / canvas.clientHeight);
          const { data } = ctx.getImageData(0, y, canvas.width, canvas.height - y);
          let n = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (Math.max(data[i], data[i + 1], data[i + 2]) > 12) n++;
          }
          return n;
        };

        chart.registerRenderer({
          type: "cover",
          render: ({ ctx, paneWidth }) => {
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, paneWidth, canvas.height);
          },
          priceRange: () => [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
        });
        chart.addIndicator(
          candles.map(({ time }) => ({ time, value: null })),
          { type: "cover", pane: "main", label: "cover" },
        );
        chart.setTheme(theme);
        await frames(30);
        const empty = painted(0);
        const out: {
          id: string;
          label: string;
          legend: string[];
          overlay: boolean;
          newPanes: number;
          title: string | undefined;
          painted: number;
          left: number;
        }[] = [];
        for (const id of ids) {
          const { overlay, label } = indicatorPresets[id].meta;
          const panesBefore = document.querySelectorAll(".tc-info").length;
          const handle = connection.add(id);
          await frames(3);
          const titles = [...document.querySelectorAll<HTMLElement>(".tc-info")];
          const pane = overlay ? undefined : titles[titles.length - 1];
          const seen = painted(
            pane ? pane.getBoundingClientRect().top - canvas.getBoundingClientRect().top : 0,
          );
          const legend = [...document.querySelectorAll(".tc-legend-btn")]
            .map((e) => e.textContent ?? "")
            .filter((text) => text !== "cover");
          handle.remove();
          await frames(2);
          out.push({
            id,
            label,
            legend,
            overlay,
            newPanes: titles.length - panesBefore,
            title: overlay ? undefined : (pane?.textContent ?? ""),
            painted: overlay ? seen - empty : seen,
            left: painted(0) - empty,
          });
        }
        return out;
      },
      {
        ids,
        chartUrl: sourceUrl("src/index.ts"),
        presetsUrl: sourceUrl("src/presets.ts"),
        coreUrl: TRENDCRAFT_URL,
      },
    );

    expect(results.map((r) => r.id)).toEqual(ids);
    for (const r of results) {
      expect.soft(r.legend, `${r.id}: legend`).toEqual([expect.stringMatching(/\S/)]);
      expect.soft(r.legend[0]?.startsWith(r.label), `${r.id}: "${r.legend[0]}"`).toBe(true);
      expect.soft(r.newPanes, `${r.id}: new panes`).toBe(r.overlay ? 0 : 1);
      if (r.title !== undefined) {
        expect.soft(r.title.startsWith(r.label), `${r.id}: pane "${r.title}"`).toBe(true);
      }
      expect.soft(r.painted, `${r.id}: painted pixels`).toBeGreaterThan(500);
      expect.soft(Math.abs(r.left), `${r.id}: pixels left after remove()`).toBeLessThan(50);
    }
    expect(problems).toEqual([]);
  });
}
