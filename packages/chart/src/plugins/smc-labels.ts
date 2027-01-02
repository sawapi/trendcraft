/**
 * Labels of the SMC layer: what each zone, level and marker is called, where
 * its label may go, and which labels win when there is no room for all.
 */

import { canvasFont } from "../core/font";
import { measureTextWidth } from "../core/format";
import { type Box, type PlaceableLabel, placeLabels } from "../core/label-placement";
import type { PrimitiveRenderContext } from "../core/plugin-types";
import {
  levelSpan,
  type SmcLayerOptions,
  type SmcState,
  type SmcZone,
  SWEEP_SIZE,
  smcRgb,
  sweptLine,
} from "./smc-layer";

type SmcLabel = PlaceableLabel & {
  text: string;
  color: string;
  /** Order of importance: by tier, then by strength, then the latest first. */
  tier: number;
  strength: number;
  index: number;
};

type Spot = readonly [x: number, y: number];

/** Font size, and the height a label takes up. */
const HEIGHT = 9;

/**
 * Draw the labels of `state`. Returns the spots chosen, to pass as `previous`
 * on the next frame.
 */
export function drawSmcLabels(
  context: PrimitiveRenderContext,
  state: SmcState,
  options: SmcLayerOptions,
  previous: ReadonlyMap<string, number>,
): Map<string, number> {
  const { ctx, pane } = context;
  ctx.font = canvasFont(HEIGHT, context.fontFamily);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  const auto = options.labels !== "all";
  const labels = collectLabels(context, state, auto);
  let spots = new Map<string, number>();
  if (auto) {
    labels.sort((a, b) => b.tier - a.tier || b.strength - a.strength || b.index - a.index);
    spots = placeLabels(labels, collectObstacles(context, state, options), pane, previous);
  }
  for (const label of labels) {
    const spot = label.spots[auto ? (spots.get(label.key) ?? -1) : 0];
    if (!spot) continue;
    ctx.fillStyle = label.color;
    ctx.fillText(label.text, spot[0], spot[1]);
  }
  return spots;
}

function collectLabels(
  context: PrimitiveRenderContext,
  state: SmcState,
  inView: boolean,
): SmcLabel[] {
  const { ctx, pane, timeScale, priceScale, theme } = context;
  const labels: SmcLabel[] = [];

  const add = (
    text: string,
    color: string,
    tier: number,
    strength: number,
    index: number,
    id: string,
    spotsFor: (width: number) => Spot[],
  ) => {
    const width = measureTextWidth(ctx, text);
    labels.push({
      key: `${text}|${id}`,
      text,
      color: `rgba(${color})`,
      width,
      height: HEIGHT,
      spots: spotsFor(width),
      tier,
      strength,
      index,
    });
  };

  // Spots along a horizontal span, the ends first: on the part in view, or on
  // the whole span to put labels at their usual place. None when the span is
  // out of view, or too little of it is left at the left edge to name it.
  const along = (startX: number, endX: number, width: number, ys: number[], fromEnd = false) => {
    let left = startX;
    let right = endX - width;
    if (inView) {
      const edge = pane.x + pane.width;
      if (startX >= edge || (startX < pane.x && right < pane.x)) return [];
      left = Math.max(left, pane.x);
      right = Math.min(right, edge - width);
    }
    return [fromEnd ? 1 : 0, fromEnd ? 0 : 1, 0.5, 0.25, 0.75].flatMap((f) =>
      ys.map((y): Spot => [left + 3 + (right - left - 6) * f, y]),
    );
  };

  const addZone = (zone: SmcZone, name: string, gap: boolean, tier: number) => {
    const startX = timeScale.indexToX(zone.startIndex);
    const endX = timeScale.indexToX(zone.endIndex ?? timeScale.endIndex);
    const top = priceScale.priceToY(zone.high);
    const bottom = priceScale.priceToY(zone.low);
    if (endX <= startX || bottom <= top) return;
    add(
      // The tag tells used zones apart without relying on color.
      zone.mitigated ? `${name} ✕` : name,
      `${smcRgb(theme, zone.type, gap)},${zone.mitigated ? 0.45 : 0.85}`,
      tier,
      zone.strength,
      zone.startIndex,
      `${zone.startTime ?? zone.startIndex}|${zone.high}|${zone.low}`,
      // Order blocks start at the left and gaps at the right, so the two stay
      // apart where they overlap.
      (width) => along(startX, endX, width, [top + 2, bottom - HEIGHT - 2], gap),
    );
  };

  for (const zone of state.orderBlocks) {
    // Spelled out so the direction reads without relying on color ("BB" alone
    // is easily read as a breaker block).
    addZone(zone, zone.type === "bullish" ? "Bull OB" : "Bear OB", false, zone.mitigated ? 1 : 5);
  }
  for (const zone of state.fvgZones) addZone(zone, "FVG", true, zone.mitigated ? 0 : 2);

  for (const level of state.bosLevels) {
    const y = priceScale.priceToY(level.price);
    add(
      level.label,
      `${smcRgb(theme, level.type)},0.8`,
      4,
      0,
      level.startIndex,
      `${level.startTime ?? level.startIndex}|${level.price}`,
      (width) => along(...levelSpan(level, timeScale), width, [y - HEIGHT - 3, y + 3]),
    );
  }

  for (const marker of state.sweepMarkers) {
    const x = timeScale.indexToX(marker.index);
    const y = priceScale.priceToY(marker.price);
    // An up triangle marks a bar that swept *sell-side* liquidity (stops below
    // recent lows) and reversed up; a down triangle, *buy-side* liquidity.
    const up = marker.type === "bullish";
    add(
      up ? "SSL" : "BSL",
      `${smcRgb(theme, marker.type)},0.95`,
      3,
      0,
      marker.index,
      `${marker.time ?? marker.index}|${marker.price}`,
      (width) => [
        [x - width / 2, up ? y + SWEEP_SIZE + 2 : y - SWEEP_SIZE - 2 - HEIGHT],
        [x + SWEEP_SIZE + 3, y - HEIGHT / 2],
        [x - SWEEP_SIZE - 3 - width, y - HEIGHT / 2],
      ],
    );
  }
  return labels;
}

/** What a label must not cover: the bars in view, the lines and the markers. */
function collectObstacles(
  context: PrimitiveRenderContext,
  state: SmcState,
  options: SmcLayerOptions,
): Box[] {
  const { timeScale, priceScale, dataLayer } = context;
  const boxes: Box[] = [];
  const half = timeScale.candleWidth / 2;
  const wick = Math.max(0.5, half * 0.1);
  const { candles } = dataLayer;

  const last = Math.min(candles.length - 1, timeScale.endIndex);
  for (let i = Math.max(0, timeScale.startIndex); i <= last; i++) {
    const { open, high, low, close } = candles[i];
    const x = timeScale.indexToX(i);
    const openY = priceScale.priceToY(open);
    const closeY = priceScale.priceToY(close);
    boxes.push(
      [x - half, Math.min(openY, closeY), x + half, Math.max(openY, closeY)],
      [x - wick, priceScale.priceToY(high), x + wick, priceScale.priceToY(low)],
    );
  }
  const addLine = (startX: number, endX: number, price: number) => {
    const y = priceScale.priceToY(price);
    boxes.push([startX, y - 0.5, endX, y + 0.5]);
  };
  for (const level of state.bosLevels) addLine(...levelSpan(level, timeScale), level.price);
  for (const marker of state.sweepMarkers) {
    const x = timeScale.indexToX(marker.index);
    const y = priceScale.priceToY(marker.price);
    boxes.push([x - SWEEP_SIZE, y - SWEEP_SIZE, x + SWEEP_SIZE, y + SWEEP_SIZE]);
    const line = options.showSweepLevels !== false && sweptLine(marker);
    if (line) addLine(timeScale.indexToX(line[0]), x, line[1]);
  }
  return boxes;
}
