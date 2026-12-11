/**
 * Renderers for TrendCraft indicators whose output is a state per bar, not
 * only a number: Volume Anomaly, Volume Trend, VSA and Volatility Regime.
 * Drawn as one plain line, the state was lost (a flagged bar looked like
 * any other, a confirmed trend like a divergent one). Each renderer draws
 * the number the state is read from and shows the state on the bar: a bar
 * colour, or a pane background for a regime. The colours come from the
 * series' `channelColors`, under the names its `channelLabels` give in the
 * legend, and the crosshair readout names the state. A key the series'
 * `channelColors` leaves out keeps its default colour, so a partial map
 * recolours only the states it names.
 *
 * Registered by `registerTrendCraftPresets`, keyed by the introspection rule
 * names in `presets.ts`.
 */

import { withAlpha } from "../core/color-utils";
import type { InternalSeries } from "../core/data-layer";
import { barFillSpans } from "../core/draw-helper";
import type { SeriesRenderContext, SeriesRendererPlugin } from "../core/plugin-types";
import { defineSeriesRenderer } from "../core/plugin-types";
import { resolveThemeColor } from "../core/theme-colors";
import type { SeriesConfig, ThemeColors } from "../core/types";
import { renderHistogram } from "../series/histogram";
import { renderChannelLine } from "../series/line";

type Values = (number | null)[];

/**
 * The default colours of each state renderer, by `channelColors` key: the
 * presets' own, and what a key a series' `channelColors` leaves out is
 * drawn in.
 */
export const STATE_COLORS = {
  // Amber and crimson stay apart from the candle colours, as a spike says
  // nothing of direction, with 3:1 contrast on both built-in themes.
  volumeAnomaly: { high: "@neutral", extreme: "#D81B60" },
  volumeTrend: { up: "@up", down: "@down", divergence: "@neutral" },
  vsa: { spread: "#2196F3", strength: "@up", weakness: "@down", climax: "@neutral" },
  // Calm blue to amber to crimson, apart from the candle colours, with 3:1
  // contrast on both built-in themes.
  volatilityRegime: {
    percentile: "#AB47BC",
    low: "#1E88E5",
    high: "@neutral",
    extreme: "#D81B60",
  },
} satisfies Record<string, Record<string, string>>;

type Built = { data: unknown; len: number; version: number; out: unknown };

/**
 * Per series and key, what was last built from its data, rebuilt when the
 * data changes, so a frame does not walk the whole series again.
 */
const built = new WeakMap<InternalSeries, Map<string, Built>>();

function memo<R>(s: InternalSeries, key: string, build: () => R): R {
  const version = s._dataVersion ?? 0;
  let cache = built.get(s);
  if (!cache) {
    cache = new Map();
    built.set(s, cache);
  }
  const hit = cache.get(key);
  if (hit && hit.data === s.data && hit.len === s.data.length && hit.version === version) {
    return hit.out as R;
  }
  const out = build();
  cache.set(key, { data: s.data, len: s.data.length, version, out });
  return out;
}

/**
 * The series' values split by state: for each state, an array as long as
 * the data holding `valueAt` at the bars in that state and `null` elsewhere,
 * so each state is drawn as a histogram of its own colour. A state of
 * `null` leaves the bar out.
 */
function byState<T>(
  s: InternalSeries,
  split: string,
  valueAt: (v: T, i: number) => number | null,
  stateOf: (v: T) => string | null,
): Map<string, Values> {
  return memo(s, split, () => {
    const out = new Map<string, Values>();
    const n = s.data.length;
    for (let i = 0; i < n; i++) {
      const v = s.data[i]?.value as T | null | undefined;
      if (v === null || v === undefined) continue;
      const state = stateOf(v);
      const value = valueAt(v, i);
      if (state === null || value === null || !Number.isFinite(value)) continue;
      let arr = out.get(state);
      if (!arr) {
        arr = new Array<number | null>(n).fill(null);
        out.set(state, arr);
      }
      arr[i] = value;
    }
    return out;
  });
}

/**
 * The colour of a state: the series' own channel colour for it, or else the
 * renderer's default, so a partial `channelColors` hides no state.
 */
function colorsOf(
  config: SeriesConfig,
  defaults: Record<string, string>,
  theme: ThemeColors,
): (state: string) => string | undefined {
  const cc = config.channelColors;
  return (state) => {
    const own = cc?.[state];
    if (own) return own;
    const fallback = defaults[state];
    if (fallback) return resolveThemeColor(fallback, theme);
    // Bars in no state of note: the secondary text colour, faint.
    return state === "normal" ? withAlpha(theme.textSecondary, 0.4) : undefined;
  };
}

/** Draw each state's bars in its colour, the unflagged ones first. */
function stateBars(
  { ctx, timeScale, priceScale }: SeriesRenderContext,
  states: Map<string, Values>,
  colorOf: (state: string) => string | undefined,
): void {
  const order = [...states.keys()].sort((a, b) => (a === "normal" ? -1 : b === "normal" ? 1 : 0));
  for (const state of order) {
    const color = colorOf(state);
    const values = states.get(state);
    if (!color || !values) continue;
    renderHistogram(ctx, values, timeScale, priceScale, { upColor: color, downColor: color });
  }
}

/** The series label followed by the readout. */
function readout(s: InternalSeries, text: string): string {
  const label = s.config.label;
  return label ? `${label} ${text}` : text;
}

function num(n: number, digits = 2): string {
  return n.toFixed(digits);
}

// ---- Volume Anomaly ----

type AnomalyValue = {
  ratio: number;
  zScore: number | null;
  isAnomaly: boolean;
  level: "normal" | "high" | "extreme" | null;
};

/**
 * Volume over its average as bars; a bar flagged as an anomaly takes the
 * colour of its level ("high" or "extreme"), every other bar a faint one.
 * The warm-up bars, which have no average yet, are left out.
 */
const volumeAnomalyRenderer = defineSeriesRenderer({
  type: "volumeAnomaly",
  render: (context: SeriesRenderContext, config: SeriesConfig) => {
    const states = byState<AnomalyValue>(
      context.series,
      "bars",
      (v) => (v.level === null ? null : v.ratio),
      (v) => (v.level === null ? null : v.isAnomaly ? (v.level ?? "high") : "normal"),
    );
    stateBars(context, states, colorsOf(config, STATE_COLORS.volumeAnomaly, context.theme));
  },
  formatValue: (s, index) => {
    const v = s.data[index]?.value as AnomalyValue | null | undefined;
    if (!v || v.level === null) return null;
    const z = v.zScore === null ? "" : ` · z ${num(v.zScore)}`;
    return readout(s, `${num(v.ratio)}× average${z}${v.isAnomaly ? ` · ${v.level}` : ""}`);
  },
});

// ---- Volume Trend ----

type TrendValue = {
  priceTrend: "up" | "down" | "neutral";
  isConfirmed: boolean;
  hasDivergence: boolean;
  confidence: number;
};

/** The state a Volume Trend bar is drawn in, or `null` for none. */
function trendState(v: TrendValue): string | null {
  if (v.priceTrend === "neutral" || v.confidence === 0) return null;
  if (v.hasDivergence) return "divergence";
  return v.isConfirmed ? (v.priceTrend === "up" ? "up" : "down") : null;
}

/**
 * Confidence as bars above zero in a price uptrend and below it in a
 * downtrend, in the up / down colour where volume confirms the trend and in
 * the divergence colour where it does not. Bars with no reading (no price
 * trend, or volume neither confirming nor diverging) are left out.
 */
const volumeTrendRenderer = defineSeriesRenderer({
  type: "volumeTrend",
  render: (context: SeriesRenderContext, config: SeriesConfig) => {
    const states = byState<TrendValue>(
      context.series,
      "bars",
      (v) => (v.priceTrend === "down" ? -v.confidence : v.confidence),
      trendState,
    );
    stateBars(context, states, colorsOf(config, STATE_COLORS.volumeTrend, context.theme));
  },
  formatValue: (s, index) => {
    const v = s.data[index]?.value as TrendValue | null | undefined;
    if (!v) return null;
    if (v.priceTrend === "neutral") return readout(s, "no trend");
    const state = v.isConfirmed ? "confirmed" : v.hasDivergence ? "divergence" : "unconfirmed";
    return readout(s, `${v.priceTrend} · ${state} · ${v.confidence}`);
  },
});

// ---- VSA ----

type VsaValue = { barType: string; spreadRelative: number; volumeRelative: number };

/**
 * The side each VSA bar type points to: signs of strength (demand), signs
 * of weakness (supply), and high-effort bars whose side the bars around them
 * decide (a climax, absorption).
 */
const VSA_GROUPS: Record<string, string> = {
  noSupply: "strength",
  stoppingVolume: "strength",
  test: "strength",
  spring: "strength",
  effortUp: "strength",
  noDemand: "weakness",
  upthrust: "weakness",
  effortDown: "weakness",
  climacticAction: "climax",
  absorption: "climax",
};

/** `stoppingVolume` → "stopping volume" */
function words(name: string): string {
  return name.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
}

/**
 * How many bars at the start of a VSA series have no volume average and no
 * ATR yet. Until it has them, VSA reports volume and spread as exactly 1,
 * never measured; that leading run of 1s is the warm-up.
 */
function vsaWarmUp(s: InternalSeries): { volume: number; spread: number } {
  return memo(s, "warmUp", () => {
    const lead = (key: "volumeRelative" | "spreadRelative") => {
      let i = 0;
      while (i < s.data.length && (s.data[i]?.value as VsaValue | null)?.[key] === 1) i++;
      return i;
    };
    return { volume: lead("volumeRelative"), spread: lead("spreadRelative") };
  });
}

/**
 * Volume over its average as bars coloured by the side the bar's VSA type
 * points to (faint for a normal bar), with spread over ATR as a line on top.
 * The warm-up bars, which have no average or ATR yet, are left out.
 */
const vsaRenderer = defineSeriesRenderer({
  type: "vsa",
  render: (context: SeriesRenderContext, config: SeriesConfig) => {
    const { series } = context;
    const warm = vsaWarmUp(series);
    const colorOf = colorsOf(config, STATE_COLORS.vsa, context.theme);
    const states = byState<VsaValue>(
      series,
      "bars",
      (v, i) => (i < warm.volume ? null : v.volumeRelative),
      (v) => VSA_GROUPS[v.barType] ?? "normal",
    );
    stateBars(context, states, colorOf);
    const spread = byState<VsaValue>(
      series,
      "line",
      (v, i) => (i < warm.spread ? null : v.spreadRelative),
      () => "spread",
    ).get("spread");
    if (!spread) return;
    renderChannelLine(context.ctx, spread, context.timeScale, context.priceScale, {
      color:
        config.channelColors?.spread ??
        config.color ??
        resolveThemeColor(STATE_COLORS.vsa.spread, context.theme),
      lineWidth: config.lineWidth ?? 1.5,
    });
  },
  // Bars stand on zero, so the range keeps zero in view.
  priceRange: (s, start, end) => {
    const warm = vsaWarmUp(s);
    let max = 0;
    for (let i = Math.max(0, start); i < end && i < s.data.length; i++) {
      const v = s.data[i]?.value as VsaValue | null | undefined;
      if (!v) continue;
      if (i >= warm.volume && Number.isFinite(v.volumeRelative)) {
        max = Math.max(max, v.volumeRelative);
      }
      if (i >= warm.spread && Number.isFinite(v.spreadRelative)) {
        max = Math.max(max, v.spreadRelative);
      }
    }
    return [0, max];
  },
  formatValue: (s, index) => {
    const v = s.data[index]?.value as VsaValue | null | undefined;
    if (!v) return null;
    const warm = vsaWarmUp(s);
    const spread = index < warm.spread ? "" : ` · spread ${num(v.spreadRelative)}`;
    const volume = index < warm.volume ? "" : ` · volume ${num(v.volumeRelative)}`;
    return readout(s, `${words(v.barType)}${spread}${volume}`);
  },
});

// ---- Volatility Regime ----

type RegimeValue = {
  regime: string;
  atrPercentile: number | null;
  bandwidthPercentile: number | null;
};

/**
 * The percentile a Volatility Regime bar is classified by: the average of
 * the ATR and bandwidth percentiles it has, or `null` before either.
 */
export function regimePercentile(v: RegimeValue): number | null {
  const a = v.atrPercentile;
  const b = v.bandwidthPercentile;
  if (a === null && b === null) return null;
  if (a === null) return b;
  if (b === null) return a;
  return (a + b) / 2;
}

/**
 * The pane background shaded per bar in the colour of its regime ("normal"
 * is left clear), under the percentile line the regime is classified by.
 */
const volatilityRegimeRenderer = defineSeriesRenderer({
  type: "volatilityRegime",
  render: (context: SeriesRenderContext, config: SeriesConfig) => {
    const { ctx, series, timeScale, priceScale } = context;
    const colorOf = colorsOf(config, STATE_COLORS.volatilityRegime, context.theme);
    const regimes = byState<RegimeValue>(series, "shade", regimePercentile, (v) => v.regime);
    const height = priceScale.height;
    for (const [regime, values] of regimes) {
      const color = regime === "normal" ? undefined : colorOf(regime);
      if (!color) continue;
      // Zoomed out below a pixel a bar, one rect per pixel column.
      const span = barFillSpans(timeScale.barSpacing);
      ctx.fillStyle = withAlpha(color, 0.16);
      const end = Math.min(timeScale.endIndex, values.length);
      for (let i = Math.max(0, timeScale.startIndex); i < end; i++) {
        if (values[i] === null) continue;
        const sp = span(timeScale.indexToX(i));
        if (sp) ctx.fillRect(sp[0], 0, sp[1], height);
      }
    }
    const line = byState<RegimeValue>(series, "line", regimePercentile, () => "line").get("line");
    if (!line) return;
    renderChannelLine(ctx, line, timeScale, priceScale, {
      color:
        config.channelColors?.percentile ??
        config.color ??
        resolveThemeColor(STATE_COLORS.volatilityRegime.percentile, context.theme),
      lineWidth: config.lineWidth ?? 1.5,
    });
  },
  formatValue: (s, index) => {
    const v = s.data[index]?.value as RegimeValue | null | undefined;
    const p = v ? regimePercentile(v) : null;
    if (!v || p === null) return null;
    return readout(s, `${v.regime} · ${num(p, 1)}`);
  },
});

/** The state renderers `registerTrendCraftPresets` registers. */
export const STATE_RENDERERS: SeriesRendererPlugin[] = [
  volumeAnomalyRenderer,
  volumeTrendRenderer,
  vsaRenderer,
  volatilityRegimeRenderer,
] as SeriesRendererPlugin[];
