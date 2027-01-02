/**
 * Overlay Renderer — Price line, timeframe overlays, pane titles and series
 * badges. Signal and trade markers live in `marker-renderer.ts`, which only
 * the markers feature imports.
 * Extracted from canvas-chart.ts for maintainability.
 */

import { isUpBar } from "../core/close-points";
import type { DataLayer, InternalSeries } from "../core/data-layer";
import { crispLineWidth, snapLine } from "../core/draw-helper";
import { canvasFont, DEFAULT_FONT_FAMILY } from "../core/font";
import { autoFormatPrice, measureTextWidth } from "../core/format";
import type { PriceScale, TimeScale } from "../core/scale";
import { defaultRegistry } from "../core/series-registry";
import { resolveSeriesColors, resolveThemeColor } from "../core/theme-colors";
import type { CandleData, DataPoint, PaneRect, ThemeColors, TimeframeOverlay } from "../core/types";
import { isFiniteOHLC } from "../core/validation";
import type { AxisExcludeRange } from "./axis-renderer";
import { seriesColor } from "./series-color";
import { getCachedChannels } from "./series-dispatcher";

/**
 * Render current price line (dashed horizontal line at latest close).
 */
export function renderPriceLine(
  ctx: CanvasRenderingContext2D,
  candles: readonly CandleData[],
  paneRects: readonly PaneRect[],
  priceScales: Map<string, PriceScale>,
  theme: ThemeColors,
  fontSize: number,
  /**
   * Which candle to anchor the badge + dashed line on. Defaults to the last
   * bar in the array. Passing `min(candles.length, timeScale.endIndex) - 1`
   * makes the badge follow the right edge of the viewport (visible-mode).
   */
  candleIndex?: number,
  fontFamily: string = DEFAULT_FONT_FAMILY,
  /**
   * Heikin-Ashi bars, when the chart draws them. The real close keeps the
   * filled label and the dashed line; the Heikin-Ashi close gets a second,
   * outlined label above or below it, so the price scale shows both.
   */
  ha?: readonly CandleData[],
  closeOnly = false,
): void {
  if (candles.length === 0) return;

  const mainPane = paneRects.find((p) => p.id === "main");
  if (!mainPane) return;

  const ps = priceScales.get("main");
  if (!ps) return;

  const idx = candleIndex !== undefined ? candleIndex : candles.length - 1;
  if (idx < 0 || idx >= candles.length) return;
  const lastCandle = candles[idx];
  const price = lastCandle.close;
  const y = ps.priceToY(price) + mainPane.y;
  const isUp = isUpBar(candles, idx, closeOnly);
  const color = isUp ? theme.upColor : theme.downColor;
  const top = mainPane.y;
  const bottom = mainPane.y + mainPane.height;

  // The dashed line marks the price inside the pane only; outside it would
  // run across the pane below (volume, indicators).
  if (y >= top && y <= bottom) {
    ctx.strokeStyle = color;
    ctx.lineWidth = crispLineWidth();
    ctx.setLineDash([4, 3]);
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(mainPane.x, snapLine(y));
    ctx.lineTo(mainPane.x + mainPane.width, snapLine(y));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  ctx.font = canvasFont(fontSize, fontFamily);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const padX = 6;
  const labelH = currentPriceLabelHeight(fontSize);
  const labelX = mainPane.x + mainPane.width;
  // Like the series badges, the label stays inside the price pane: pinned to
  // its top or bottom edge when the price is out of view.
  const haBar = ha?.[idx];
  const [labelY, haY] = currentPriceLabelYs(ps, mainPane, fontSize, lastCandle, haBar);
  // Both labels start at the price axis's edge, so neither reaches into the
  // pane over the newest bars; the Heikin-Ashi one carries no tag and is told
  // apart by its outline and by the dashed line staying with the real close.
  const drawLabel = (text: string, ly: number, c: string, outlined: boolean) => {
    const w = measureTextWidth(ctx, text) + padX * 2;
    ctx.fillStyle = outlined ? theme.background : c;
    ctx.fillRect(labelX, ly - labelH / 2, w, labelH);
    if (outlined) {
      ctx.strokeStyle = c;
      ctx.lineWidth = 1;
      ctx.strokeRect(labelX + 0.5, ly - labelH / 2 + 0.5, w - 1, labelH - 1);
    }
    ctx.fillStyle = outlined ? c : "#fff";
    ctx.fillText(text, labelX + padX, ly);
  };
  drawLabel(autoFormatPrice(price), labelY, color, false);
  if (haBar && haY !== undefined) {
    drawLabel(
      autoFormatPrice(haBar.close),
      haY,
      haBar.close >= haBar.open ? theme.upColor : theme.downColor,
      true,
    );
  }
}

/** Height of the current-price label: the font size plus 3 px above and below. */
export function currentPriceLabelHeight(fontSize: number): number {
  return fontSize + 6;
}

/**
 * Centre of the current-price label for a price at `y`: `y` itself, clamped
 * so the whole label stays inside `pane`.
 */
export function currentPriceLabelY(
  y: number,
  pane: Pick<PaneRect, "y" | "height">,
  fontSize: number,
): number {
  const half = currentPriceLabelHeight(fontSize) / 2;
  return Math.min(pane.y + pane.height - half, Math.max(pane.y + half, y));
}

/**
 * Centres of the current-price label for `candle.close` and, when `ha` is
 * given, of the Heikin-Ashi close label. The second label moves to the side
 * of the first that its price is on (the other side at a pane edge), so the
 * two never overlap.
 */
export function currentPriceLabelYs(
  ps: PriceScale,
  pane: Pick<PaneRect, "y" | "height">,
  fontSize: number,
  candle: CandleData,
  ha?: CandleData,
): [number, number | undefined] {
  const y = ps.priceToY(candle.close) + pane.y;
  const labelY = currentPriceLabelY(y, pane, fontSize);
  if (!ha || !Number.isFinite(ha.close)) return [labelY, undefined];
  const h = currentPriceLabelHeight(fontSize);
  const haRaw = ps.priceToY(ha.close) + pane.y;
  let haY = currentPriceLabelY(haRaw, pane, fontSize);
  if (Math.abs(haY - labelY) < h) {
    const side = haRaw < y ? -h : h;
    haY = labelY + side;
    if (haY - h / 2 < pane.y || haY + h / 2 > pane.y + pane.height) haY = labelY - side;
  }
  return [labelY, haY];
}

/**
 * End (exclusive) of the period of `candles[k]`: the next candle's time, or
 * for the last candle its time plus the previous period's length. A lone
 * candle has no length to go by and runs to the end of the chart.
 */
function periodEnd(candles: readonly CandleData[], k: number): number {
  if (k + 1 < candles.length) return candles[k + 1].time;
  if (k > 0) return candles[k].time + (candles[k].time - candles[k - 1].time);
  return Number.POSITIVE_INFINITY;
}

/**
 * Render multi-timeframe candles as semi-transparent overlays.
 *
 * Each higher-timeframe candle spans the chart bars of its period: from the
 * first bar at or after its time to the bar before the next candle's first
 * bar. The last candle's period is taken to be as long as the one before it
 * (a lone candle runs to the last bar), so it covers the bars of its period
 * that exist and no more, even when the overlay ends before the chart does. Positions come from the time scale, so the overlay
 * pans and zooms with the bars it summarizes.
 */
export function renderTimeframeOverlays(
  ctx: CanvasRenderingContext2D,
  overlays: readonly TimeframeOverlay[],
  paneRects: readonly PaneRect[],
  priceScales: Map<string, PriceScale>,
  dataLayer: DataLayer,
  theme: ThemeColors,
  timeScale: TimeScale,
): void {
  if (overlays.length === 0) return;

  const mainPane = paneRects.find((p) => p.id === "main");
  if (!mainPane) return;

  const ps = priceScales.get("main");
  if (!ps) return;

  const count = dataLayer.candleCount;
  if (count === 0) return;
  const visStart = timeScale.startIndex;
  const visEnd = timeScale.endIndex;
  const half = timeScale.barSpacing / 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(mainPane.x, mainPane.y, mainPane.width, mainPane.height);
  ctx.clip();

  for (const overlay of overlays) {
    const opacity = overlay.opacity ?? 0.15;
    ctx.globalAlpha = opacity;
    const htf = overlay.candles;

    for (let k = 0; k < htf.length; k++) {
      const candle = htf[k];
      // Skip candles with non-finite OHLC. Same rationale as the primary
      // candlestick renderer: canvas silently swallows draw calls with NaN
      // coords, leaving an invisible bar with no error.
      if (!isFiniteOHLC(candle)) continue;

      const startIdx = dataLayer.indexAtTime(candle.time);
      const endIdx = dataLayer.indexAtTime(periodEnd(htf, k)) - 1;
      // No chart bar falls in this period, or the period is out of view.
      if (endIdx < startIdx || endIdx < visStart || startIdx >= visEnd) continue;

      const x1 = mainPane.x + timeScale.indexToX(startIdx) - half;
      const x2 = mainPane.x + timeScale.indexToX(endIdx) + half;
      if (x2 - x1 < 1) continue;

      const isUp = candle.close >= candle.open;
      const openY = ps.priceToY(candle.open) + mainPane.y;
      const closeY = ps.priceToY(candle.close) + mainPane.y;
      const highY = ps.priceToY(candle.high) + mainPane.y;
      const lowY = ps.priceToY(candle.low) + mainPane.y;

      const color = overlay.color ?? (isUp ? theme.upColor : theme.downColor);
      const bodyTop = Math.min(openY, closeY);
      const bodyHeight = Math.max(1, Math.abs(closeY - openY));
      const midX = (x1 + x2) / 2;

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(midX, highY);
      ctx.lineTo(midX, lowY);
      ctx.stroke();

      // Body
      ctx.fillStyle = color;
      ctx.fillRect(x1, bodyTop, x2 - x1, bodyHeight);
    }

    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

/** Opacity of the background behind a pane's title and values */
export const TITLE_BACKDROP_OPACITY = 0.75;

/** Opacity of the title of a pane whose series are all hidden */
export const HIDDEN_TITLE_OPACITY = 0.5;

/**
 * Render pane titles (label text in top-left of each subchart pane).
 */
export function renderPaneTitles(
  ctx: CanvasRenderingContext2D,
  paneRects: readonly PaneRect[],
  dataLayer: DataLayer,
  theme: ThemeColors,
  fontSize: number,
  locale?: import("../core/i18n").ChartLocale,
  fontFamily: string = DEFAULT_FONT_FAMILY,
): void {
  ctx.font = canvasFont(fontSize, fontFamily);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  // Gap between adjacent labels, matching the DOM InfoOverlay which joins
  // entries with two non-breaking spaces.
  const GAP = 8;

  for (const pane of paneRects) {
    if (pane.id === "main") continue;
    const y = pane.y + 6;

    const parts: [text: string, color: string][] = [];
    // The volume title comes first, then the labels of any series drawn
    // over the bars (Volume MA).
    if (pane.id === "volume") {
      const title = locale?.volumePaneTitle ?? "Volume";
      parts.push([title, theme.textSecondary]);
    }

    // Render each series label in its own color, matching the DOM InfoOverlay.
    // With all of them hidden, the pane keeps its title dimmed.
    const hidden = dataLayer.getHiddenPaneSeries(pane.id);
    for (const s of hidden.length > 0 ? hidden : dataLayer.getSeriesForPane(pane.id)) {
      const label = s.config.label;
      if (label) parts.push([label, seriesColor(s.config, theme, s._rule)]);
    }
    if (parts.length === 0) continue;

    let x = 4;
    const at = parts.map(([text]) => {
      const left = x;
      x += ctx.measureText(text).width + GAP;
      return left;
    });
    ctx.globalAlpha = TITLE_BACKDROP_OPACITY;
    ctx.fillStyle = theme.background;
    ctx.fillRect(1, y - 2, Math.min(x - GAP + 3, pane.width) - 1, fontSize + 4);
    ctx.globalAlpha = hidden.length > 0 ? HIDDEN_TITLE_OPACITY : 1;
    parts.forEach(([text, color], i) => {
      ctx.fillStyle = color;
      ctx.fillText(text, at[i], y);
    });
    ctx.globalAlpha = 1;
  }
}

/**
 * A pre-laid-out last-value badge ready to be drawn. Returned by
 * {@link computeSeriesBadges} so the caller can hand the occupied Y ranges
 * to {@link renderPriceAxis} (via `excludeYRanges`) before the badge is
 * actually painted — that way tick labels under a badge are suppressed.
 */
export type ComputedBadge = {
  /** Canvas-space center Y of the badge. */
  y: number;
  /** Half the badge height (fontSize/2 + padY). */
  half: number;
  /** Canvas-space x where the badge starts (right axis origin). */
  x: number;
  /** Badge width in pixels. */
  w: number;
  /** Fill color (pill background) and text color (derived as white / black if needed). */
  color: string;
  /** Rendered label text (already formatted). */
  label: string;
};

/**
 * Compute last-value badges for a pane. Does not paint — returns the list so
 * the caller can pass the occupied Y ranges into {@link renderPriceAxis} as
 * `excludeYRanges` and then call {@link drawSeriesBadges}.
 *
 * Collision strategy: see {@link layoutBadges} — badges move up or down by
 * the least total squared distance that clears each other, `preoccupied`
 * and the pane edges.
 */
export function computeSeriesBadges(
  ctx: CanvasRenderingContext2D,
  pane: PaneRect,
  priceScale: PriceScale,
  seriesOnPane: readonly InternalSeries[],
  theme: ThemeColors,
  fontSize: number,
  valueFormatter: (value: number) => string,
  preoccupied: readonly AxisExcludeRange[] = [],
  /**
   * Inclusive upper-bound index for the "latest value" search. `undefined`
   * means "search from end of data" (absolute-last mode). Pass the visible
   * endIndex − 1 for visible-range mode.
   */
  searchUpTo?: number,
  /** Optional extra badges (e.g. synthetic volume pill) to fold into layout. */
  extras: readonly { value: number; color: string }[] = [],
  fontFamily: string = DEFAULT_FONT_FAMILY,
): ComputedBadge[] {
  const padX = 6;
  const padY = 3;
  const half = fontSize / 2 + padY;

  ctx.font = canvasFont(fontSize, fontFamily);

  type Candidate = { y: number; color: string; label: string; w: number };
  const candidates: Candidate[] = [];

  for (const s of seriesOnPane) {
    if (!s.config.label) continue; // Only labeled series get a badge
    const rule = s._rule ?? defaultRegistry.detect(s.data);
    if (!rule) continue;

    if (rule.name === "number") {
      const val = latestNumber(s.data as DataPoint<number | null>[], searchUpTo);
      if (val === null) continue;
      candidates.push({
        y: priceScale.priceToY(val) + pane.y,
        color: s.config.color ? resolveThemeColor(s.config.color, theme) : theme.text,
        label: valueFormatter(val),
        w: 0,
      });
      continue;
    }

    // Multi-channel: one badge per channel with a defined latest value.
    const channels = getCachedChannels(s, rule);
    const { channelColors, color: ownColor } = resolveSeriesColors(s.config, theme);
    // Channels can run past the last bar (Ichimoku's cloud ahead): the
    // badge shows the value at the last bar, as the visible mode does.
    const channelUpTo = searchUpTo ?? s.data.length - 1;
    for (const [channelName, values] of channels) {
      const val = latestInArray(values, channelUpTo);
      if (val === null) continue;
      const color =
        s._lineColors?.get(channelName) ?? channelColors?.[channelName] ?? ownColor ?? theme.text;
      candidates.push({
        y: priceScale.priceToY(val) + pane.y,
        color,
        label: valueFormatter(val),
        w: 0,
      });
    }
  }

  // Extras (e.g. synthetic volume pill at the right edge).
  for (const ex of extras) {
    candidates.push({
      y: priceScale.priceToY(ex.value) + pane.y,
      color: ex.color,
      label: valueFormatter(ex.value),
      w: 0,
    });
  }

  // Measure and drop candidates whose center is outside the pane.
  for (const c of candidates) {
    c.w = measureTextWidth(ctx, c.label) + padX * 2;
  }
  const inside = candidates.filter((c) => c.y >= pane.y && c.y <= pane.y + pane.height);

  const ys = layoutBadges(
    inside.map((c) => c.y),
    half,
    pane.y,
    pane.y + pane.height,
    preoccupied,
  );
  const placed: ComputedBadge[] = [];
  inside.forEach((c, i) => {
    const y = ys[i];
    if (y === null) return;
    placed.push({ y, half, x: pane.x + pane.width, w: c.w, color: c.color, label: c.label });
  });

  // Descending Y, for a consistent draw order.
  placed.sort((a, b) => b.y - a.y);
  return placed;
}

/**
 * Centres for badges of half-height `half` aimed at `targets`, inside
 * [top, bottom] and clear of each other and of `blocked`, with the least
 * total squared shift Σ(y − t)². Null marks a badge that does not fit.
 *
 * The pane minus the blocked ranges leaves free gaps, and each badge goes
 * to the gap nearest its target (the upper one on a tie). Within a gap the
 * badges keep their order, so with z_k = y_k − 2·half·k the spacing rule
 * becomes "z never decreases": an isotonic regression, which
 * pool-adjacent-violators solves exactly in one pass. Clamping the result
 * to the gap keeps it optimal, since the bounds bind every z alike. A gap
 * too short for its badges drops the latest-added ones.
 *
 * Shifting each badge upward past its neighbours instead let the offsets
 * pile up in one direction, and dropped badges pushed off the top even
 * with room below.
 */
export function layoutBadges(
  targets: readonly number[],
  half: number,
  top: number,
  bottom: number,
  blocked: readonly AxisExcludeRange[] = [],
): (number | null)[] {
  const gaps: [number, number][] = [];
  let from = top;
  for (const r of [...blocked].sort((a, b) => a.y - b.y)) {
    const to = Math.min(bottom, r.y - r.half);
    if (to > from) gaps.push([from, to]);
    from = Math.max(from, r.y + r.half);
  }
  if (bottom > from) gaps.push([from, bottom]);

  const groups: number[][] = gaps.map(() => []);
  targets.forEach((t, i) => {
    let best = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    gaps.forEach(([a, b], g) => {
      const dist = t < a ? a - t : t > b ? t - b : 0;
      if (dist < bestDist) {
        bestDist = dist;
        best = g;
      }
    });
    if (best >= 0) groups[best].push(i);
  });

  const out: (number | null)[] = targets.map(() => null);
  const step = 2 * half;
  groups.forEach((group, g) => {
    const [a, b] = gaps[g];
    const fit = group.slice(0, Math.floor((b - a) / step)).sort((i, j) => targets[i] - targets[j]);
    // Pool adjacent violators over z_k = t_k − step·k; a block is [sum, count].
    const blocks: [number, number][] = [];
    fit.forEach((i, k) => {
      blocks.push([targets[i] - step * k, 1]);
      while (blocks.length > 1) {
        const [s2, n2] = blocks[blocks.length - 1];
        const [s1, n1] = blocks[blocks.length - 2];
        if (s1 / n1 <= s2 / n2) break;
        blocks.splice(-2, 2, [s1 + s2, n1 + n2]);
      }
    });
    const lo = a + half;
    const hi = b - half - step * (fit.length - 1);
    let k = 0;
    for (const [sum, n] of blocks) {
      const z = Math.min(hi, Math.max(lo, sum / n));
      for (let m = 0; m < n; m++, k++) out[fit[k]] = z + step * k;
    }
  });
  return out;
}

/** Paint the badges produced by {@link computeSeriesBadges}. */
export function drawSeriesBadges(
  ctx: CanvasRenderingContext2D,
  badges: readonly ComputedBadge[],
  fontSize: number,
  fontFamily: string = DEFAULT_FONT_FAMILY,
): void {
  if (badges.length === 0) return;
  const padX = 6;
  ctx.font = canvasFont(fontSize, fontFamily);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const b of badges) {
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x, b.y - b.half, b.w, b.half * 2);
    ctx.fillStyle = "#fff";
    ctx.fillText(b.label, b.x + padX, b.y);
  }
}

// `latestNumber` / `latestInArray` skip non-finite values too: a NaN
// would otherwise be passed to `valueFormatter` and rendered as the
// literal string "NaN" inside last-value badges. Treat NaN / Infinity
// as if they were null so badges fall back to the nearest valid bar.
function latestNumber(data: readonly DataPoint<number | null>[], upTo?: number): number | null {
  const start = upTo !== undefined ? Math.min(upTo, data.length - 1) : data.length - 1;
  for (let i = start; i >= 0; i--) {
    const v = data[i]?.value;
    if (v !== null && v !== undefined && Number.isFinite(v)) return v;
  }
  return null;
}

function latestInArray(values: readonly (number | null)[], upTo?: number): number | null {
  const start = upTo !== undefined ? Math.min(upTo, values.length - 1) : values.length - 1;
  for (let i = start; i >= 0; i--) {
    const v = values[i];
    if (v !== null && v !== undefined && Number.isFinite(v)) return v;
  }
  return null;
}
