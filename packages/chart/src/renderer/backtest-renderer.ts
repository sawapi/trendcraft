/**
 * Backtest Renderer — Visualizes BacktestResult with equity curve,
 * drawdown periods, and exit-reason-colored trade markers.
 */

import type { DataLayer } from "../core/data-layer";
import { canvasFont, DEFAULT_FONT_FAMILY } from "../core/font";
import { measureTextWidth } from "../core/format";
import type { ChartLocale } from "../core/i18n";
import type { PriceScale, TimeScale } from "../core/scale";
import type { BacktestResultData, PaneRect, ThemeColors } from "../core/types";
import { type EquityView, maxDrawdownPercent, type PartialRun } from "./equity-view";
import { tradeSpan } from "./trade-span";

/** Simplified backtest result shape (compatible with trendcraft BacktestResult) */
export type { BacktestResultData } from "../core/types";

// Stop losses and take profits have the theme's candle colours, and trailing
// stops its second accent. Time exits,
// the end of data and any reason not listed are grey: the fallback where the
// colour is looked up.
const EXIT_REASON_COLORS: Record<string, string> = {
  // Magenta, apart from the entry marker's blue
  signal: "#e040fb",
  breakeven: "#9c27b0",
  partialTakeProfit: "#4caf50",
};

/**
 * Render trade markers on main pane, colored by exit reason.
 */
export function renderBacktestTrades(
  ctx: CanvasRenderingContext2D,
  result: BacktestResultData,
  paneRects: readonly PaneRect[],
  priceScales: Map<string, PriceScale>,
  timeScale: TimeScale,
  dataLayer: DataLayer,
  theme: ThemeColors,
): void {
  const mainPane = paneRects.find((p) => p.id === "main");
  if (!mainPane) return;

  const ps = priceScales.get("main");
  if (!ps) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(mainPane.x, mainPane.y, mainPane.width, mainPane.height);
  ctx.clip();

  for (const trade of result.trades) {
    // Trades outside the loaded candles (a replay that has not reached them)
    // are skipped; one crossing an edge is clipped there, without the marker
    // on the far side.
    const span = tradeSpan(dataLayer, trade.entryTime, trade.exitTime);
    if (!span) continue;
    const isWin = trade.returnPercent >= 0;
    const reason = trade.exitReason ?? "signal";
    const exitColor =
      reason === "takeProfit"
        ? theme.upColor
        : reason === "stopLoss"
          ? theme.downColor
          : reason === "trailing"
            ? (theme.semantic?.accentAlt ?? "#FF9800")
            : (EXIT_REASON_COLORS[reason] ?? "#787b86");

    const x1 = timeScale.indexToX(span.entryIdx);
    const x2 = timeScale.indexToX(span.exitIdx);

    // Holding period shading
    ctx.fillStyle = isWin ? theme.upColor : theme.downColor;
    ctx.globalAlpha = 0.06;
    ctx.fillRect(x1, mainPane.y, x2 - x1, mainPane.height);
    ctx.globalAlpha = 1;

    // Entry marker (a circle, blue in the built-in themes)
    const entryY = ps.priceToY(trade.entryPrice) + mainPane.y;
    if (span.entryInRange) {
      ctx.fillStyle = theme.semantic?.accent ?? "#2196F3";
      ctx.beginPath();
      ctx.arc(x1, entryY, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Exit marker: a diamond colored by exit reason, so it differs from the
    // entry in shape as well as in colour, and from the candle bodies
    const exitY = ps.priceToY(trade.exitPrice) + mainPane.y;
    if (span.exitInRange) {
      ctx.fillStyle = exitColor;
      ctx.beginPath();
      ctx.moveTo(x2, exitY - 5);
      ctx.lineTo(x2 + 5, exitY);
      ctx.lineTo(x2, exitY + 5);
      ctx.lineTo(x2 - 5, exitY);
      ctx.fill();
    }
    if (!span.entryInRange || !span.exitInRange) continue;

    // Connection line
    ctx.strokeStyle = exitColor;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(x1, entryY);
    ctx.lineTo(x2, exitY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

/**
 * Render the engine's equity curve in a subchart pane, with drawdown shading.
 * Draws nothing when the curve could not be placed on the candles
 * (see {@link equityView}).
 */
export function renderEquityCurve(
  ctx: CanvasRenderingContext2D,
  view: EquityView,
  paneRect: PaneRect,
  priceScale: PriceScale,
  timeScale: TimeScale,
  theme: ThemeColors,
): void {
  if (!view.ok || view.points.length === 0) return;
  const points = view.points;

  ctx.save();
  ctx.beginPath();
  ctx.rect(paneRect.x, paneRect.y, paneRect.width, paneRect.height);
  ctx.clip();

  // Drawdown periods, shaded in the down colour: from the bar that set a peak
  // until the curve is back at it, or to the last drawn bar
  ctx.fillStyle = theme.downColor;
  ctx.globalAlpha = 0.15;
  const shade = (fromIdx: number, toIdx: number) => {
    const x1 = timeScale.indexToX(fromIdx);
    ctx.fillRect(x1, paneRect.y, timeScale.indexToX(toIdx) - x1, paneRect.height);
  };
  let peak = points[0].equity;
  let peakIdx = points[0].idx;
  let drawdownFrom: number | null = null;
  for (const point of points) {
    if (point.equity < peak) {
      drawdownFrom ??= peakIdx;
      continue;
    }
    if (drawdownFrom !== null) {
      shade(drawdownFrom, point.idx);
      drawdownFrom = null;
    }
    if (point.equity > peak) {
      peak = point.equity;
      peakIdx = point.idx;
    }
  }
  if (drawdownFrom !== null) shade(drawdownFrom, points[points.length - 1].idx);
  ctx.globalAlpha = 1;

  // Equity line (use absolute y = paneRect.y + priceScale.priceToY)
  ctx.strokeStyle = theme.upColor;
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const x = timeScale.indexToX(points[i].idx);
    const y = paneRect.y + priceScale.priceToY(points[i].equity);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Fill under equity line
  const lastPoint = points[points.length - 1];
  ctx.lineTo(timeScale.indexToX(lastPoint.idx), paneRect.y + paneRect.height);
  ctx.lineTo(timeScale.indexToX(points[0].idx), paneRect.y + paneRect.height);
  ctx.closePath();
  ctx.fillStyle = `${theme.upColor}15`;
  ctx.fill();

  ctx.restore();
}

/**
 * Profit factor as summary text. TrendCraft reports a run with no losing
 * trade as `Infinity`, which `JSON.stringify` writes as `null`; both read
 * as "∞" rather than toFixed's "Infinity" (or a throw on `null`).
 */
function formatProfitFactor(pf: number | null): string {
  if (pf === null || pf === Number.POSITIVE_INFINITY) return "∞";
  return Number.isFinite(pf) ? pf.toFixed(2) : "—";
}

type SummaryPart = { label: string; value: string; color: string };

/**
 * The figures of the summary.
 *
 * While the loaded candles stop before the end of the run (a replay), the
 * figures are as of the last loaded candle: return and max drawdown from the
 * equity curve reached so far, trades and win rate from the trades closed by
 * then. Sharpe and profit factor describe the whole run and are left out
 * until it is loaded; so are return and max drawdown when there is no curve.
 */
function summaryParts(
  result: BacktestResultData,
  theme: ThemeColors,
  locale?: ChartLocale,
  partial?: PartialRun,
): SummaryPart[] {
  let returnPercent: number | null = result.totalReturnPercent;
  let maxDrawdown: number | null = result.maxDrawdown;
  let winRate = result.winRate;
  let tradeCount = result.tradeCount;
  if (partial) {
    const reached = partial.view.ok ? partial.view.reached : [];
    const equity = reached.length > 0 ? reached[reached.length - 1] : null;
    returnPercent =
      equity !== null && result.initialCapital > 0
        ? (equity / result.initialCapital - 1) * 100
        : null;
    maxDrawdown = reached.length > 0 ? maxDrawdownPercent(reached) : null;
    const closed = result.trades.filter((t) => t.exitTime <= partial.lastTime);
    tradeCount = closed.length;
    winRate =
      closed.length > 0
        ? (closed.filter((t) => t.returnPercent > 0).length / closed.length) * 100
        : 0;
  }

  const parts: SummaryPart[] = [];
  if (returnPercent !== null) {
    const isPositive = returnPercent >= 0;
    parts.push({
      label: locale?.return_ ?? "Return",
      value: `${isPositive ? "+" : ""}${returnPercent.toFixed(1)}%`,
      color: isPositive ? theme.upColor : theme.downColor,
    });
  }
  parts.push({ label: locale?.win ?? "Win", value: `${winRate.toFixed(0)}%`, color: theme.text });
  if (!partial) {
    parts.push({
      label: locale?.sharpe ?? "Sharpe",
      // Not checked by addBacktest: JSON turns a NaN ratio into null
      value: Number.isFinite(result.sharpeRatio) ? result.sharpeRatio.toFixed(2) : "—",
      color: theme.text,
    });
  }
  if (maxDrawdown !== null) {
    parts.push({
      label: locale?.maxDD ?? "MaxDD",
      value: `${maxDrawdown.toFixed(1)}%`,
      color: theme.downColor,
    });
  }
  if (!partial) {
    parts.push({
      label: locale?.pf ?? "PF",
      value: formatProfitFactor(result.profitFactor),
      color: theme.text,
    });
  }
  parts.push({ label: locale?.trades ?? "Trades", value: `${tradeCount}`, color: theme.text });
  return parts;
}

/**
 * Place the summary in a box `maxWidth` wide, calling `draw` for each text,
 * and return its height. Whole items wrap onto further lines rather than
 * running past the pane into the price axis on a narrow chart.
 */
function layoutSummary(
  ctx: CanvasRenderingContext2D,
  parts: readonly SummaryPart[],
  fontSize: number,
  fontFamily: string,
  maxWidth: number,
  draw?: (part: SummaryPart, labelText: string, x: number, valueX: number, y: number) => void,
): number {
  ctx.font = canvasFont(fontSize, fontFamily);
  const left = 4;
  const right = maxWidth - 4;
  let x = left;
  let y = 4;
  for (const part of parts) {
    const labelText = `${part.label}: `;
    const labelW = measureTextWidth(ctx, labelText);
    const valueW = measureTextWidth(ctx, part.value);
    if (x > left && x + labelW + valueW > right) {
      x = left;
      y += fontSize + 4;
    }
    draw?.(part, labelText, x, x + labelW, y);
    x += labelW + valueW + 12;
  }
  return y + fontSize + 4;
}

/** Height of the summary that {@link renderBacktestSummary} draws. */
export function backtestSummaryHeight(
  ctx: CanvasRenderingContext2D,
  result: BacktestResultData,
  theme: ThemeColors,
  fontSize: number,
  locale: ChartLocale | undefined,
  fontFamily: string,
  partial: PartialRun | undefined,
  maxWidth: number,
): number {
  const parts = summaryParts(result, theme, locale, partial);
  return layoutSummary(ctx, parts, fontSize, fontFamily, maxWidth);
}

/** Render the backtest summary bar at the top of the equity pane. */
export function renderBacktestSummary(
  ctx: CanvasRenderingContext2D,
  result: BacktestResultData,
  x: number,
  y: number,
  theme: ThemeColors,
  fontSize: number,
  locale?: ChartLocale,
  fontFamily: string = DEFAULT_FONT_FAMILY,
  partial?: PartialRun,
  /** Width available from `x`; items that do not fit move to the next line. */
  maxWidth: number = Number.POSITIVE_INFINITY,
): void {
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const parts = summaryParts(result, theme, locale, partial);
  layoutSummary(ctx, parts, fontSize, fontFamily, maxWidth, (part, text, labelX, valueX, top) => {
    ctx.fillStyle = theme.textSecondary;
    ctx.fillText(text, x + labelX, y + top);
    ctx.fillStyle = part.color;
    ctx.fillText(part.value, x + valueX, y + top);
  });
}
