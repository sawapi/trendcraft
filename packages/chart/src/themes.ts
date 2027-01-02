/**
 * Optional themes for the chart's `theme` option and `setTheme()`. Apart from
 * the main entry, so only an app that uses one loads it.
 *
 * @example
 * ```ts
 * import { createChart } from "@trendcraft/chart";
 * import { BLUE_ORANGE_DARK_THEME } from "@trendcraft/chart/themes";
 *
 * const chart = createChart(el, { theme: BLUE_ORANGE_DARK_THEME });
 * ```
 */

import { DARK_THEME, LIGHT_THEME, type SemanticColors, type ThemeColors } from "./core/types/theme";

function blueOrange(
  base: ThemeColors,
  mode: "dark" | "light",
  up: [hex: string, rgb: string],
  down: [hex: string, rgb: string],
  palette: readonly string[],
  semantic: Omit<SemanticColors, "cloudUp" | "cloudDown">,
): ThemeColors {
  return {
    ...base,
    mode,
    upColor: up[0],
    downColor: down[0],
    upWick: up[0],
    downWick: down[0],
    volumeUp: `rgba(${up[1]},0.3)`,
    volumeDown: `rgba(${down[1]},0.3)`,
    palette,
    semantic: { ...semantic, cloudUp: `rgba(${up[1]},0.4)`, cloudDown: `rgba(${down[1]},0.4)` },
  };
}

/**
 * The dark theme with blue for up and orange for down, which stay apart with
 * red-green colour blindness (protanopia, deuteranopia). The line palette,
 * the profit and loss colours and the indicator lines drawn over candle
 * colours are chosen to go with them.
 */
export const BLUE_ORANGE_DARK_THEME: ThemeColors = /* @__PURE__ */ blueOrange(
  DARK_THEME,
  "dark",
  ["#3f8cff", "63,140,255"],
  ["#f5a623", "245,166,35"],
  [
    "#a1bcff",
    "#cb8913",
    "#b665e2",
    "#9ee083",
    "#c77ea1",
    "#72dee7",
    "#bcb87a",
    "#8c91d5",
    "#6cbc54",
    "#e098ee",
    "#fb998c",
    "#21b3ed",
  ],
  {
    profit: "#b2df5a",
    profitSoft: "#75a300",
    loss: "#f470a8",
    lossSoft: "#b8406a",
    neutral: "#856a2a",
    accent: "#5fe0ea",
    accentAlt: "#e03a6e",
  },
);

/** The light counterpart of {@link BLUE_ORANGE_DARK_THEME}. */
export const BLUE_ORANGE_LIGHT_THEME: ThemeColors = /* @__PURE__ */ blueOrange(
  LIGHT_THEME,
  "light",
  ["#1f6fe0", "31,111,224"],
  ["#d97000", "217,112,0"],
  [
    "#737efb",
    "#874d1d",
    "#7a36a9",
    "#499d3e",
    "#b6679c",
    "#027495",
    "#7b701e",
    "#4845ca",
    "#0c7202",
    "#824570",
    "#ba2f0c",
    "#1e93d5",
  ],
  {
    profit: "#3c6700",
    profitSoft: "#6b9a2a",
    loss: "#6b005e",
    lossSoft: "#b84790",
    neutral: "#5f6368",
    accent: "#3a1d8a",
    accentAlt: "#b0174f",
  },
);
