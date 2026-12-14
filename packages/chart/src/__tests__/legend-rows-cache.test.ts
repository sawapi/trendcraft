// @vitest-environment happy-dom
/**
 * The legend's rows are kept between frames instead of being built on every
 * one. They, and the colours of a multi-line series' lines, must still
 * follow a change to the theme, the data or the series.
 */

import { beforeAll, describe, expect, it, vi } from "vitest";
import { DataLayer, type InternalSeries } from "../core/data-layer";
import { DARK_THEME, LIGHT_THEME } from "../core/types/theme";
import { createChart } from "../index";
import { LegendOverlay } from "../renderer/legend-overlay";
import { dispatchSeries, plainLineColors } from "../renderer/series-dispatcher";
import { makePriceScale, makeTimeScale, mockCtx } from "./helpers/mock-ctx";

beforeAll(() => {
  // happy-dom has no canvas: keep the colour the legend's sanitiser sets
  let fill = "#000000";
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) =>
        prop === "fillStyle"
          ? fill
          : prop === "canvas"
            ? null
            : prop === "measureText"
              ? () => ({ width: 0 })
              : () => {},
      set: (_t, prop, value) => {
        if (prop === "fillStyle" && typeof value === "string") fill = value.toLowerCase();
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});

const times = Array.from({ length: 50 }, (_, i) => i * 60_000);

function dmiLayer() {
  const layer = new DataLayer();
  layer.setCandles(
    times.map((time) => ({ time, open: 10, high: 11, low: 9, close: 10, volume: 1 })),
  );
  const dmi = times.map((time, i) => ({
    time,
    value: { adx: 20 + (i % 5), plusDi: 25, minusDi: 15 },
  }));
  const handle = layer.addSeries(
    dmi,
    { label: "DMI", channelLabels: { adx: "ADX", plusDi: "+DI", minusDi: "-DI" } },
    "line",
  );
  const s = layer.getAllSeries()[0];
  return { layer, handle, s, dmi };
}

function draw(s: InternalSeries, layer: DataLayer, theme = DARK_THEME) {
  dispatchSeries(mockCtx(), s, makeTimeScale(50), makePriceScale(), layer, 800, theme);
}

describe("multi-line colours", () => {
  it("follow a theme change", () => {
    const { s, layer } = dmiLayer();
    draw(s, layer, DARK_THEME);
    const dark = s._lineColors;
    draw(s, layer, LIGHT_THEME);
    expect(s._lineColors).not.toBe(dark);
    // The lines with no colour of their own take the light palette
    expect(s._lineColors?.get("plusDi")).toBe(plainLineColors(s, LIGHT_THEME)?.get("plusDi"));
    expect(s._lineColors?.get("plusDi")).not.toBe(dark?.get("plusDi"));
  });

  it("follow new data with other lines", () => {
    const { s, layer, handle } = dmiLayer();
    draw(s, layer);
    expect([...(s._lineColors?.keys() ?? [])]).toEqual(["adx", "plusDi", "minusDi"]);
    handle.setData(times.map((time) => ({ time, value: { k: 50, d: 40 } })));
    draw(s, layer);
    expect([...(s._lineColors?.keys() ?? [])]).toEqual(["k", "d"]);
  });

  it("follow a colour given to the series", () => {
    const { s, layer } = dmiLayer();
    draw(s, layer);
    s.config.color = "#123456";
    draw(s, layer);
    expect(s._lineColors?.get("adx")).toBe("#123456");
  });
});

describe("multi-line colours on a chart", () => {
  it("follow a theme object changed in place and set again", () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const theme = { ...DARK_THEME };
    const chart = createChart(el, { width: 800, height: 400, theme, legend: true });
    chart.setCandles(
      times.map((time) => ({ time, open: 10, high: 11, low: 9, close: 10, volume: 1 })),
    );
    chart.addIndicator(
      times.map((time) => ({ time, value: { adx: 20, plusDi: 25, minusDi: 15 } })),
      { label: "DMI" },
    );
    const internals = chart as unknown as {
      _render(): void;
      _data: DataLayer;
      _theme: typeof theme;
    };
    const s = internals._data.getAllSeries()[0];
    // Lines with no colour of their own take theme palette colours
    s.config.channelColors = undefined;
    internals._render();
    const before = s._lineColors?.get("plusDi");

    internals._theme.palette = ["#111111", "#222222", "#333333", "#444444"];
    chart.setTheme(internals._theme);
    internals._render();
    const after = s._lineColors?.get("plusDi");
    expect(after).not.toBe(before);
    expect(["#111111", "#222222", "#333333", "#444444"]).toContain(after);
    chart.destroy();
  });
});

describe("legend rows", () => {
  function legend() {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const overlay = new LegendOverlay(host, DARK_THEME);
    const build = vi.spyOn(
      overlay as unknown as { _renderRow: (s: InternalSeries) => string },
      "_renderRow",
    );
    return { host, overlay, build };
  }

  it("are not built again on frames that change nothing", () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const chart = createChart(el, { width: 800, height: 400, legend: true });
    chart.setCandles(
      times.map((time) => ({ time, open: 10, high: 11, low: 9, close: 10, volume: 1 })),
    );
    const handle = chart.addIndicator(
      times.map((time) => ({ time, value: { adx: 20, plusDi: 25, minusDi: 15 } })),
      { label: "DMI" },
    );
    const render = () => (chart as unknown as { _render(): void })._render();
    render();
    const build = vi.spyOn(
      LegendOverlay.prototype as unknown as { _renderRow: (s: InternalSeries) => string },
      "_renderRow",
    );
    render();
    render();
    expect(build).not.toHaveBeenCalled();

    // A change to the series, and a click on the row, build it again
    handle.setVisible(false);
    render();
    expect(build).toHaveBeenCalledTimes(1);
    const row = el.querySelector(".tc-legend-btn") as HTMLElement;
    expect(row.getAttribute("style")).toContain("line-through");
    row.click();
    render();
    expect(el.querySelector(".tc-legend-btn")?.getAttribute("style")).not.toContain("line-through");
    build.mockRestore();
    chart.destroy();
  });

  it("follow visibility, label, colour, theme and new line colours", () => {
    const { s, layer, handle } = dmiLayer();
    const { host, overlay } = legend();
    overlay.update([s]);
    const text = () => host.querySelector(".tc-legend-btn")?.textContent;
    const style = () => host.querySelector(".tc-legend-btn")?.getAttribute("style");
    const dots = () =>
      [...host.querySelectorAll(".tc-legend-dot")].map((d) => d.getAttribute("style"));

    s.visible = false;
    overlay.update([s]);
    expect(style()).toContain("line-through");

    s.config.label = "ADX/DMI";
    overlay.update([s]);
    expect(text()).toContain("ADX/DMI");

    const before = dots();
    overlay.setTheme(LIGHT_THEME);
    expect(dots()).not.toEqual(before);

    // New data with other lines: the frame works out their colours, and the
    // legend shows them on its next update
    handle.setData(times.map((time) => ({ time, value: { k: 50, d: 40 } })));
    s.config.channelLabels = { k: "%K", d: "%D" };
    draw(s, layer, LIGHT_THEME);
    overlay.update([s]);
    expect(dots()).toHaveLength(2);
    expect(text()).toContain("%K");
  });

  it("follow a series added or removed", () => {
    const a = dmiLayer().s;
    const b = dmiLayer().s;
    b.config.label = "Other";
    const { host, overlay } = legend();
    const rows = () => host.querySelectorAll(".tc-legend-row").length;
    overlay.update([a]);
    expect(rows()).toBe(1);
    overlay.update([a, b]);
    expect(rows()).toBe(2);
    overlay.update([b]);
    expect(rows()).toBe(1);
    overlay.update([]);
    expect(rows()).toBe(0);
  });
});
