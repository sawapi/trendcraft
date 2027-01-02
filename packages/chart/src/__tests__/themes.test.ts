/**
 * The blue and orange themes: the contrast of their colours, and the distance
 * between those drawn together. Up and down, profit and loss, and the lines of
 * one indicator are checked with protanopia and deuteranopia too.
 */

import { describe, expect, it } from "vitest";
import { BUILTIN_PALETTES, resolveSeriesColors, resolveThemeColor } from "../core/theme-colors";
import { DARK_THEME, LIGHT_THEME } from "../core/types";
import { INDICATOR_PRESETS, type IndicatorPreset } from "../integration/indicator-presets";
import { registerTrendCraftPresets } from "../presets";
import { BLUE_ORANGE_DARK_THEME, BLUE_ORANGE_LIGHT_THEME } from "../themes";
import { contrastRatio, deltaE, type Vision } from "./helpers/color-metrics";

const VISIONS: Vision[] = ["normal", "protan", "deutan"];
/** ΔE_OK of two colours for the kind of vision that tells them apart least. */
const worst = (a: string, b: string) => Math.min(...VISIONS.map((v) => deltaE(a, b, v)));

const presets = new Map<string, IndicatorPreset>(INDICATOR_PRESETS);
registerTrendCraftPresets({
  addRule() {},
  addPreset: (name: string, preset: IndicatorPreset) => presets.set(name, preset),
  registerRenderer() {},
  registerPrimitive() {},
} as never);

describe.each([
  ["dark", BLUE_ORANGE_DARK_THEME, DARK_THEME],
  ["light", BLUE_ORANGE_LIGHT_THEME, LIGHT_THEME],
] as const)("blue and orange %s theme", (mode, theme, base) => {
  const { upColor, downColor, background } = theme;
  const palette = theme.palette ?? [];
  const color = (token: string) => resolveThemeColor(token, theme);

  it("keeps up and down far apart, more than green and red", () => {
    expect(worst(upColor, downColor)).toBeGreaterThanOrEqual(0.25);
    expect(worst(upColor, downColor)).toBeGreaterThan(2 * worst(base.upColor, base.downColor));
  });

  it("has 3:1 contrast with the background for every colour", () => {
    const names = ["profit", "profitSoft", "loss", "lossSoft", "neutral", "accent", "accentAlt"];
    for (const c of [upColor, downColor, ...palette, ...names.map((n) => color(`@${n}`))]) {
      expect(contrastRatio(c, background), c).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps the palette clear of the candles and the text, and its colours apart", () => {
    // The same length as the built-in palette, so a switch never renumbers
    expect(palette).toHaveLength(BUILTIN_PALETTES[mode].length);
    palette.forEach((c, i) => {
      for (const candle of [upColor, downColor]) {
        expect(deltaE(c, candle), `${c} vs ${candle}`).toBeGreaterThanOrEqual(0.1);
      }
      for (const chrome of [theme.crosshair, theme.text, theme.textSecondary]) {
        expect(deltaE(c, chrome), `${c} vs ${chrome}`).toBeGreaterThanOrEqual(0.08);
      }
      for (let j = 0; j < i; j++) {
        expect(deltaE(c, palette[j]), `${c} vs ${palette[j]}`).toBeGreaterThanOrEqual(0.09);
        if (i < 5) expect(worst(c, palette[j]), `${c} vs ${palette[j]}`).toBeGreaterThan(0.119);
      }
    });
  });

  it("keeps profit and loss apart from each other and from the candles", () => {
    expect(worst(color("@profit"), color("@loss"))).toBeGreaterThanOrEqual(0.15);
    for (const name of ["profit", "profitSoft", "loss", "lossSoft", "neutral"]) {
      for (const candle of [upColor, downColor]) {
        expect(deltaE(color(`@${name}`), candle), name).toBeGreaterThanOrEqual(0.1);
      }
    }
  });

  it.each([
    "macd",
    "ppo",
    "klinger",
    "dmi",
    "stochastics",
    "trix",
    "vsa",
    "volumeTrend",
    "pivotPoints",
  ])("keeps the lines and bars of %s apart", (name) => {
    const channelColors = { ...presets.get(name)?.channelColors };
    const colors = resolveSeriesColors({ channelColors }, theme).channelColors;
    const drawn = [...new Set(Object.values(colors))];
    expect(drawn.length).toBeGreaterThan(1);
    drawn.forEach((c, i) => {
      for (let j = 0; j < i; j++) {
        expect(worst(c, drawn[j]), `${c} vs ${drawn[j]}`).toBeGreaterThanOrEqual(0.1);
      }
    });
  });

  it("gives the Ichimoku cloud its candle colours", () => {
    const rgb = (hex: string) =>
      [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join();
    expect(color("@cloudUp")).toBe(`rgba(${rgb(upColor)},0.4)`);
    expect(color("@cloudDown")).toBe(`rgba(${rgb(downColor)},0.4)`);
    expect(theme.volumeUp).toBe(`rgba(${rgb(upColor)},0.3)`);
    expect(theme.volumeDown).toBe(`rgba(${rgb(downColor)},0.3)`);
  });
});

it("swaps the two accents when the main line is given the other's colour", () => {
  const channelColors = { macd: "#FF9800", signal: "@accentAlt" };
  expect(resolveSeriesColors({ channelColors }, DARK_THEME).channelColors).toEqual({
    macd: "#FF9800",
    signal: "#2196F3",
  });
});
