/**
 * OHLC Bar Renderer — Traditional OHLC bars (vertical line + left/right ticks).
 */

import { crispLineWidth, oddPixelWidth, snapLine } from "../core/draw-helper";
import type { PriceScale, TimeScale } from "../core/scale";
import type { CandleData, ThemeColors } from "../core/types";

export function renderOhlcBars(
  ctx: CanvasRenderingContext2D,
  candles: readonly CandleData[],
  timeScale: TimeScale,
  priceScale: PriceScale,
  theme: ThemeColors,
  originalIndices?: readonly number[] | Int32Array,
): void {
  const start = originalIndices ? 0 : timeScale.startIndex;
  const end = originalIndices ? candles.length : timeScale.endIndex;
  const tickWidth = Math.max(2, timeScale.candleWidth * 0.4);

  for (let i = start; i < end && i < candles.length; i++) {
    const candle = candles[i];
    if (!candle) continue;

    const x = timeScale.indexToX(originalIndices ? originalIndices[i] : i);
    const sx = snapLine(x); // snap to pixel grid
    const isUp = candle.close >= candle.open;
    const color = isUp ? theme.upColor : theme.downColor;

    const highY = priceScale.priceToY(candle.high);
    const lowY = priceScale.priceToY(candle.low);
    const openY = snapLine(priceScale.priceToY(candle.open));
    const closeY = snapLine(priceScale.priceToY(candle.close));

    ctx.strokeStyle = color;
    // Odd whole-pixel width, centred on round(x) + 0.5 like the crosshair
    ctx.lineWidth = Math.max(crispLineWidth(), oddPixelWidth(timeScale.candleWidth * 0.15));

    // Vertical line (high to low)
    ctx.beginPath();
    ctx.moveTo(sx, highY);
    ctx.lineTo(sx, lowY);
    ctx.stroke();

    // Left tick (open)
    ctx.beginPath();
    ctx.moveTo(sx - tickWidth, openY);
    ctx.lineTo(sx, openY);
    ctx.stroke();

    // Right tick (close)
    ctx.beginPath();
    ctx.moveTo(sx, closeY);
    ctx.lineTo(sx + tickWidth, closeY);
    ctx.stroke();
  }
}
