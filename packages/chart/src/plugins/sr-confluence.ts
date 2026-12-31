/**
 * S/R Zone Confluence Plugin — Visualizes multi-source support/resistance zones
 * as strength-colored horizontal bands.
 *
 * Zone opacity scales with strength score (0-100); the band height comes
 * from the zone's low/high prices. The bands draw under the candles and
 * their strength labels over them.
 * Sources are labeled: swing, pivot, VWAP, round, volumeProfile, custom.
 *
 * @example
 * ```typescript
 * import { createChart, connectSrConfluence } from '@trendcraft/chart';
 * import { srZones } from 'trendcraft';
 *
 * const chart = createChart(el);
 * chart.setCandles(candles);
 * const result = srZones(candles);
 * const handle = connectSrConfluence(chart, result.zones);
 * ```
 */

import { withPaneClip } from "../core/draw-helper";
import { canvasFont } from "../core/font";
import type { PrimitivePlugin, PrimitiveRenderContext } from "../core/plugin-types";
import { definePrimitive } from "../core/plugin-types";
import type { ChartInstance } from "../core/types";

// ---- Types (duck-typed) ----

type SrZoneData = {
  price: number;
  low: number;
  high: number;
  strength: number;
  touchCount?: number;
  sourceDiversity?: number;
  sources?: string[];
};

type SrConfluenceState = {
  zones: readonly SrZoneData[];
};

// ---- Colors ----

// Strength gradient: low=blue, mid=yellow, high=red
function strengthToRgb(strength: number): string {
  if (strength <= 50) {
    const t = strength / 50;
    const r = Math.round(33 + (255 - 33) * t);
    const g = Math.round(150 + (193 - 150) * t);
    const b = Math.round(243 * (1 - t) + 7 * t);
    return `${r},${g},${b}`;
  }
  const t = (strength - 50) / 50;
  const r = Math.round(255 * (1 - t * 0.06));
  const g = Math.round(193 * (1 - t * 0.56));
  const b = Math.round(7 + 73 * t);
  return `${r},${g},${b}`;
}

// ---- Render ----

// Bands fill the entire pane horizontally and labels pin to the right edge
// of the pane — both are independent of the visible index range so they
// don't flicker as the user pans/zooms.

/** Bands and their edges: drawn under the candles, as a background. */
function renderSrConfluence(
  { ctx, pane, priceScale }: PrimitiveRenderContext,
  state: SrConfluenceState,
): void {
  const { zones } = state;
  if (zones.length === 0) return;

  const left = pane.x;
  const right = pane.x + pane.width;
  const width = pane.width;

  withPaneClip(ctx, pane, () => {
    for (const zone of zones) {
      const topY = priceScale.priceToY(zone.high);
      const bottomY = priceScale.priceToY(zone.low);
      const h = bottomY - topY;
      if (h <= 0) continue;

      const rgb = strengthToRgb(zone.strength);
      const alpha = 0.06 + (zone.strength / 100) * 0.12;

      ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
      ctx.fillRect(left, topY, width, h);

      ctx.strokeStyle = `rgba(${rgb},${(alpha * 2.5).toFixed(3)})`;
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(left, topY);
      ctx.lineTo(right, topY);
      ctx.moveTo(left, bottomY);
      ctx.lineTo(right, bottomY);
      ctx.stroke();
    }
  });
}

/**
 * Strength labels at the right edge: drawn over the candles, where the
 * latest bars would otherwise hide the levels nearest the current price.
 */
function renderSrLabels(
  { ctx, pane, priceScale, fontFamily }: PrimitiveRenderContext,
  state: SrConfluenceState,
): void {
  const { zones } = state;
  if (zones.length === 0) return;

  withPaneClip(ctx, pane, () => {
    ctx.font = canvasFont(9, fontFamily);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const zone of zones) {
      const topY = priceScale.priceToY(zone.high);
      const bottomY = priceScale.priceToY(zone.low);
      if (bottomY - topY <= 0) continue;

      ctx.fillStyle = `rgba(${strengthToRgb(zone.strength)},0.7)`;
      // Strength score + touch count (when available): "how many tests has
      // this level survived" reads more directly than the score alone.
      const label =
        zone.touchCount != null && zone.touchCount > 0
          ? `S${zone.strength.toFixed(0)} · ×${zone.touchCount}`
          : `S${zone.strength.toFixed(0)}`;
      ctx.fillText(label, pane.x + pane.width - 4, (topY + bottomY) / 2);
    }
  });
}

// ---- Factory ----

/**
 * Create the primitive that draws support / resistance zones.
 * Register the result with `chart.registerPrimitive()`, or use
 * {@link connectSrConfluence}, which does it for you.
 *
 * @param zones - The `zones` of `srZones()`
 */
export function createSrConfluence(
  zones: readonly SrZoneData[],
): PrimitivePlugin<SrConfluenceState> {
  return definePrimitive<SrConfluenceState>({
    name: "srConfluence",
    pane: "main",
    zOrder: "below",
    defaultState: { zones },
    render: renderSrConfluence,
    renderAbove: renderSrLabels,
  });
}

// ---- Convenience connector ----

type SrConfluenceHandle = {
  update(zones: readonly SrZoneData[]): void;
  remove(): void;
};

/**
 * Draw support / resistance zones on a chart as horizontal bands, more opaque
 * the stronger they are, each with its strength.
 *
 * @param chart - Chart to draw on
 * @param zones - The `zones` of `srZones()`
 * @returns Handle with `update()` to replace the zones and `remove()` to take the bands off the chart
 *
 * @example
 * ```typescript
 * import { srZones } from 'trendcraft';
 *
 * const handle = connectSrConfluence(chart, srZones(candles).zones);
 * ```
 */
export function connectSrConfluence(
  chart: ChartInstance,
  zones: readonly SrZoneData[],
): SrConfluenceHandle {
  chart.registerPrimitive(createSrConfluence(zones));

  return {
    update(newZones) {
      chart.registerPrimitive(createSrConfluence(newZones));
    },
    remove() {
      chart.removePrimitive("srConfluence");
    },
  };
}
