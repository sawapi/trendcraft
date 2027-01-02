/**
 * Drawing Renderer — Renders user-drawn elements (hline, trendline, fib).
 */

import type { DataLayer } from "../core/data-layer";
import { crispLineWidth, snapLine } from "../core/draw-helper";
import { DEFAULT_FIB_EXTENSION_LEVELS } from "../core/fib-levels";
import { canvasFont, DEFAULT_FONT_FAMILY } from "../core/font";
import { autoFormatPrice, measureTextWidth } from "../core/format";
import type { PriceScale, TimeScale } from "../core/scale";
import type {
  ArrowDrawing,
  ChannelDrawing,
  Drawing,
  FibExtensionDrawing,
  FibRetracementDrawing,
  HLineDrawing,
  HRayDrawing,
  PaneRect,
  RayDrawing,
  RectangleDrawing,
  TextLabelDrawing,
  ThemeColors,
  TrendLineDrawing,
  VLineDrawing,
} from "../core/types";

const DEFAULT_FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
/** Grey for the 0 and 1 anchors of both Fibonacci drawings. */
const FIB_GREY = "#787b86";
/** One hue per Fibonacci ratio, in the order of `FIB_EXT_RATIOS`. */
const FIB_HUES = [
  "#f44336", // 0.236
  "#ff9800", // 0.382
  "#4caf50", // 0.5
  "#2196f3", // 0.618
  "#9c27b0", // 0.786
  "#e91e63", // 1.272
  "#00bcd4", // 1.618
  "#ff5722", // 2
  "#3f51b5", // 2.618
];
/** Retracement colors, by level index: 0, 0.236 … 0.786, 1. */
const FIB_COLORS = [FIB_GREY, ...FIB_HUES.slice(0, 5), FIB_GREY];

interface DrawCtx {
  pane: PaneRect;
  ps: PriceScale;
  timeScale: TimeScale;
  dataLayer: DataLayer;
  theme: ThemeColors;
}

function toScreenXY(time: number, price: number, c: DrawCtx): { x: number; y: number } {
  return {
    x: c.timeScale.indexToX(c.dataLayer.indexAtTime(time)),
    y: c.ps.priceToY(price) + c.pane.y,
  };
}

function toScreenX(time: number, c: DrawCtx): number {
  return c.timeScale.indexToX(c.dataLayer.indexAtTime(time));
}

function toScreenY(price: number, c: DrawCtx): number {
  return c.ps.priceToY(price) + c.pane.y;
}

/**
 * Render all drawings on the main pane.
 */
export function renderDrawings(
  ctx: CanvasRenderingContext2D,
  drawings: readonly Drawing[],
  paneRects: readonly PaneRect[],
  priceScales: Map<string, PriceScale>,
  timeScale: TimeScale,
  dataLayer: DataLayer,
  theme: ThemeColors,
  fontSize: number,
  fontFamily: string = DEFAULT_FONT_FAMILY,
): void {
  if (drawings.length === 0) return;

  const mainPane = paneRects.find((p) => p.id === "main");
  if (!mainPane) return;

  const ps = priceScales.get("main");
  if (!ps) return;

  const c: DrawCtx = { pane: mainPane, ps, timeScale, dataLayer, theme };

  ctx.save();
  ctx.beginPath();
  ctx.rect(mainPane.x, mainPane.y, mainPane.width + 60, mainPane.height);
  ctx.clip();

  for (const drawing of drawings) {
    switch (drawing.type) {
      case "hline":
        renderHLine(ctx, drawing, c, fontSize, fontFamily);
        break;
      case "trendline":
        renderTrendLine(ctx, drawing, c);
        break;
      case "fibRetracement":
        renderFibRetracement(ctx, drawing, c, fontSize, fontFamily);
        break;
      case "ray":
        renderRay(ctx, drawing, c);
        break;
      case "hray":
        renderHRay(ctx, drawing, c);
        break;
      case "vline":
        renderVLine(ctx, drawing, c);
        break;
      case "rectangle":
        renderRectangle(ctx, drawing, c);
        break;
      case "channel":
        renderChannel(ctx, drawing, c);
        break;
      case "fibExtension":
        renderFibExtension(ctx, drawing, c, fontSize, fontFamily);
        break;
      case "textLabel":
        renderTextLabel(ctx, drawing, c, fontSize, fontFamily);
        break;
      case "arrow":
        renderArrow(ctx, drawing, c);
        break;
    }
  }

  ctx.restore();
}

function renderHLine(
  ctx: CanvasRenderingContext2D,
  drawing: HLineDrawing,
  c: DrawCtx,
  fontSize: number,
  fontFamily: string,
): void {
  const { pane } = c;
  const y = toScreenY(drawing.price, c);
  const color = drawing.color ?? "#FF9800";

  ctx.strokeStyle = color;
  ctx.lineWidth = crispLineWidth(drawing.lineWidth);
  ctx.setLineDash([6, 3]);
  ctx.beginPath();
  ctx.moveTo(pane.x, snapLine(y));
  ctx.lineTo(pane.x + pane.width, snapLine(y));
  ctx.stroke();
  ctx.setLineDash([]);

  // Price label
  const label = autoFormatPrice(drawing.price);
  ctx.font = canvasFont(fontSize, fontFamily);
  const padX = 4;
  const padY = 2;
  const labelW = measureTextWidth(ctx, label) + padX * 2;
  const labelH = fontSize + padY * 2;

  ctx.fillStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(pane.x + pane.width, y - labelH / 2, labelW, labelH);
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, pane.x + pane.width + padX, y);
}

function renderTrendLine(
  ctx: CanvasRenderingContext2D,
  drawing: TrendLineDrawing,
  c: DrawCtx,
): void {
  const { x: x1, y: y1 } = toScreenXY(drawing.startTime, drawing.startPrice, c);
  const { x: x2, y: y2 } = toScreenXY(drawing.endTime, drawing.endPrice, c);

  const color = drawing.color ?? "#2196F3";
  ctx.strokeStyle = color;
  ctx.lineWidth = drawing.lineWidth ?? 1.5;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Endpoints
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x1, y1, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x2, y2, 3, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Shared renderer for Fibonacci retracement and extension drawings. Both draw
 * the same idiom — a horizontal line per level, light shading between adjacent
 * levels, and a `pct% (price)` label — and differ in how a level maps to a
 * price (`priceAt`), in the colors, and in where the lines start (`fromX`):
 * the retracement spans the pane, the extension starts at its point C. Solid
 * line for the 0 and 1 anchors, dashed for the rest.
 */
function renderFibLevels(
  ctx: CanvasRenderingContext2D,
  c: DrawCtx,
  fontSize: number,
  levels: readonly number[],
  colors: readonly string[],
  priceAt: (level: number) => number,
  fontFamily: string,
  fromX: number,
): void {
  const { pane } = c;
  const right = pane.x + pane.width;
  const x0 = Math.max(pane.x, fromX);
  if (x0 >= right) return;

  ctx.font = canvasFont(fontSize, fontFamily);
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";

  for (let i = 0; i < levels.length; i++) {
    const level = levels[i];
    const price = priceAt(level);
    const y = toScreenY(price, c);
    const color = colors[i % colors.length];

    // Horizontal line
    ctx.strokeStyle = color;
    ctx.lineWidth = crispLineWidth();
    ctx.setLineDash(level === 0 || level === 1 ? [] : [4, 3]);
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(x0, snapLine(y));
    ctx.lineTo(right, snapLine(y));
    ctx.stroke();

    // Fill between levels
    if (i < levels.length - 1) {
      const nextY = toScreenY(priceAt(levels[i + 1]), c);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.04;
      ctx.fillRect(x0, Math.min(y, nextY), right - x0, Math.abs(nextY - y));
    }

    ctx.globalAlpha = 1;
    ctx.setLineDash([]);

    // Label
    const pct = (level * 100).toFixed(1);
    const label = `${pct}% (${autoFormatPrice(price)})`;
    ctx.fillStyle = color;
    // On its line, so the line does not run through the text; under it at the
    // top of the pane.
    const labelY = y >= pane.y && y - fontSize - 2 < pane.y ? y + fontSize + 3 : y - 2;
    // Starts at the lines' left end, but never runs past the pane into the
    // price axis (an extension's C is often the latest swing, near the edge).
    ctx.fillText(label, Math.min(x0 + 4, right - measureTextWidth(ctx, label) - 4), labelY);
  }
}

function renderFibRetracement(
  ctx: CanvasRenderingContext2D,
  drawing: FibRetracementDrawing,
  c: DrawCtx,
  fontSize: number,
  fontFamily: string,
): void {
  const priceRange = drawing.endPrice - drawing.startPrice;
  renderFibLevels(
    ctx,
    c,
    fontSize,
    drawing.levels ?? DEFAULT_FIB_LEVELS,
    FIB_COLORS,
    (level) => drawing.endPrice - priceRange * level,
    fontFamily,
    c.pane.x,
  );
}

function renderRay(ctx: CanvasRenderingContext2D, drawing: RayDrawing, c: DrawCtx): void {
  const { pane } = c;
  const { x: x1, y: y1 } = toScreenXY(drawing.startTime, drawing.startPrice, c);
  const { x: x2, y: y2 } = toScreenXY(drawing.endTime, drawing.endPrice, c);

  const color = drawing.color ?? "#2196F3";
  ctx.strokeStyle = color;
  ctx.lineWidth = drawing.lineWidth ?? 1.5;
  ctx.setLineDash([]);

  // Compute far point by extending the ray to the pane boundary
  const dx = x2 - x1;
  const dy = y2 - y1;
  let farX: number;
  let farY: number;

  if (Math.abs(dx) < 0.001) {
    // Near-vertical ray
    farX = x2;
    farY = dy >= 0 ? pane.y + pane.height : pane.y;
  } else {
    // Extend toward right or left pane edge
    const targetX = dx > 0 ? pane.x + pane.width : pane.x;
    const t = (targetX - x1) / dx;
    farY = y1 + t * dy;
    farX = targetX;

    // Clamp to pane vertical bounds if needed
    if (farY < pane.y) {
      const tTop = (pane.y - y1) / dy;
      farX = x1 + tTop * dx;
      farY = pane.y;
    } else if (farY > pane.y + pane.height) {
      const tBot = (pane.y + pane.height - y1) / dy;
      farX = x1 + tBot * dx;
      farY = pane.y + pane.height;
    }
  }

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(farX, farY);
  ctx.stroke();

  // Start point dot
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x1, y1, 3, 0, Math.PI * 2);
  ctx.fill();
}

function renderHRay(ctx: CanvasRenderingContext2D, drawing: HRayDrawing, c: DrawCtx): void {
  const { pane } = c;
  const { x, y } = toScreenXY(drawing.time, drawing.price, c);
  const color = drawing.color ?? "#FF9800";

  ctx.strokeStyle = color;
  ctx.lineWidth = crispLineWidth(drawing.lineWidth);
  ctx.setLineDash([6, 3]);
  ctx.beginPath();
  ctx.moveTo(x, snapLine(y));
  ctx.lineTo(pane.x + pane.width, snapLine(y));
  ctx.stroke();
  ctx.setLineDash([]);

  // Anchor dot
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 3, 0, Math.PI * 2);
  ctx.fill();
}

function renderVLine(ctx: CanvasRenderingContext2D, drawing: VLineDrawing, c: DrawCtx): void {
  const { pane } = c;
  const x = toScreenX(drawing.time, c);
  const color = drawing.color ?? "#9C27B0";

  ctx.strokeStyle = color;
  ctx.lineWidth = crispLineWidth(drawing.lineWidth);
  ctx.setLineDash([6, 3]);
  ctx.beginPath();
  ctx.moveTo(snapLine(x), pane.y);
  ctx.lineTo(snapLine(x), pane.y + pane.height);
  ctx.stroke();
  ctx.setLineDash([]);
}

function renderRectangle(
  ctx: CanvasRenderingContext2D,
  drawing: RectangleDrawing,
  c: DrawCtx,
): void {
  const { x: x1, y: y1 } = toScreenXY(drawing.startTime, drawing.startPrice, c);
  const { x: x2, y: y2 } = toScreenXY(drawing.endTime, drawing.endPrice, c);

  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);

  const color = drawing.color ?? "#2196F3";

  // Fill
  ctx.fillStyle = drawing.fillColor ?? color;
  ctx.globalAlpha = 0.15;
  ctx.fillRect(left, top, w, h);
  ctx.globalAlpha = 1;

  // Border
  ctx.strokeStyle = color;
  ctx.lineWidth = drawing.lineWidth ?? 1;
  ctx.setLineDash([]);
  ctx.strokeRect(left, top, w, h);
}

function renderChannel(ctx: CanvasRenderingContext2D, drawing: ChannelDrawing, c: DrawCtx): void {
  const { x: x1, y: y1 } = toScreenXY(drawing.startTime, drawing.startPrice, c);
  const { x: x2, y: y2 } = toScreenXY(drawing.endTime, drawing.endPrice, c);

  // Offset line (parallel)
  const y1o = toScreenY(drawing.startPrice + drawing.channelWidth, c);
  const y2o = toScreenY(drawing.endPrice + drawing.channelWidth, c);

  const color = drawing.color ?? "#26a69a";

  // Fill between the two lines
  ctx.fillStyle = drawing.fillColor ?? color;
  ctx.globalAlpha = 0.1;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2, y2o);
  ctx.lineTo(x1, y1o);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Main line
  ctx.strokeStyle = color;
  ctx.lineWidth = drawing.lineWidth ?? 1.5;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Offset line
  ctx.beginPath();
  ctx.moveTo(x1, y1o);
  ctx.lineTo(x2, y2o);
  ctx.stroke();
}

/** Extension ratios with a fixed hue, in the order of `FIB_HUES`. */
const FIB_EXT_RATIOS = [0.236, 0.382, 0.5, 0.618, 0.786, 1.272, 1.618, 2, 2.618];

/**
 * Extension colors, by level index. A listed ratio keeps its own color
 * whatever else is drawn; any other ratio takes a hue that no listed ratio in
 * the drawing uses, so two levels share a color only once the hues run out.
 */
function fibExtColors(levels: readonly number[]): string[] {
  const fixed: (string | undefined)[] = levels.map((l) =>
    l === 0 || l === 1 ? FIB_GREY : FIB_HUES[FIB_EXT_RATIOS.indexOf(l)],
  );
  const free = FIB_HUES.filter((h) => !fixed.includes(h));
  const pool = free.length ? free : FIB_HUES;
  let k = 0;
  return fixed.map((color) => color ?? pool[k++ % pool.length]);
}

/**
 * Fibonacci extension: A (start) → B (end) is the impulse and C (`pointC`,
 * A when not given) the end of the pullback. Each level sits at
 * `C + ratio × (B − A)` and runs from C to the right edge, so the targets are
 * read off where price can still reach them. A thin dashed A → B → C path
 * shows which points the levels come from.
 */
function renderFibExtension(
  ctx: CanvasRenderingContext2D,
  drawing: FibExtensionDrawing,
  c: DrawCtx,
  fontSize: number,
  fontFamily: string,
): void {
  const { pointCTime, pointCPrice } = drawing;
  const hasC = pointCTime != null && pointCPrice != null;
  const cTime = hasC ? pointCTime : drawing.startTime;
  const cPrice = hasC ? pointCPrice : drawing.startPrice;
  const move = drawing.endPrice - drawing.startPrice;
  const levels = drawing.levels ?? DEFAULT_FIB_EXTENSION_LEVELS;

  // Anchor path A → B (→ C).
  const a = toScreenXY(drawing.startTime, drawing.startPrice, c);
  const b = toScreenXY(drawing.endTime, drawing.endPrice, c);
  ctx.strokeStyle = drawing.color ?? c.theme.textSecondary;
  ctx.lineWidth = drawing.lineWidth ?? 1;
  ctx.setLineDash([4, 4]);
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  if (hasC) {
    const p = toScreenXY(cTime, cPrice, c);
    ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);

  renderFibLevels(
    ctx,
    c,
    fontSize,
    levels,
    fibExtColors(levels),
    (level) => cPrice + move * level,
    fontFamily,
    toScreenX(cTime, c),
  );
}

function renderTextLabel(
  ctx: CanvasRenderingContext2D,
  drawing: TextLabelDrawing,
  c: DrawCtx,
  defaultFontSize: number,
  fontFamily: string,
): void {
  const { x, y } = toScreenXY(drawing.time, drawing.price, c);
  const size = Math.min(Math.max(drawing.fontSize ?? defaultFontSize, 8), 200);
  const color = drawing.color ?? c.theme.text;

  ctx.font = canvasFont(size, fontFamily);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  const padX = 4;
  const padY = 2;
  const labelW = measureTextWidth(ctx, drawing.text) + padX * 2;
  const labelH = size + padY * 2;

  // Background
  if (drawing.backgroundColor) {
    ctx.fillStyle = drawing.backgroundColor;
    ctx.fillRect(x - padX, y - labelH / 2, labelW, labelH);
  }

  // Text
  ctx.fillStyle = color;
  ctx.fillText(drawing.text, x, y);
}

function renderArrow(ctx: CanvasRenderingContext2D, drawing: ArrowDrawing, c: DrawCtx): void {
  const { x: x1, y: y1 } = toScreenXY(drawing.startTime, drawing.startPrice, c);
  const { x: x2, y: y2 } = toScreenXY(drawing.endTime, drawing.endPrice, c);

  const color = drawing.color ?? "#2196F3";
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = drawing.lineWidth ?? 1.5;
  ctx.setLineDash([]);

  // Line
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Arrowhead at end point
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = 10;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle - Math.PI / 6),
    y2 - headLen * Math.sin(angle - Math.PI / 6),
  );
  ctx.lineTo(
    x2 - headLen * Math.cos(angle + Math.PI / 6),
    y2 - headLen * Math.sin(angle + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fill();
}
