/**
 * Session Kill Zone Plugin — Visualizes ICT kill zones as time-based
 * background shading on the chart.
 *
 * Colors:
 * - Asian KZ → purple
 * - London Open KZ → blue
 * - NY Open KZ → green
 * - London Close KZ → orange
 *
 * The shading draws under the candles and the zone labels over them.
 *
 * @example
 * ```typescript
 * import { createChart, connectSessionZones } from '@trendcraft/chart';
 * import { killZones } from 'trendcraft';
 *
 * const chart = createChart(el);
 * chart.setCandles(candles);
 * const handle = connectSessionZones(chart, killZones(candles));
 * ```
 */

import { alignToCandles } from "../core/align-to-candles";
import { barFillSpans, withPaneClip } from "../core/draw-helper";
import { canvasFont } from "../core/font";
import type { PrimitivePlugin, PrimitiveRenderContext } from "../core/plugin-types";
import { definePrimitive } from "../core/plugin-types";
import type { ChartInstance, DataPoint } from "../core/types";

// ---- Types (duck-typed) ----

type KillZoneDataPoint = DataPoint<{
  zone: string | null;
  inKillZone: boolean;
  characteristic?: string | null;
}>;

type SessionZonesState = {
  data: readonly KillZoneDataPoint[];
};

// ---- Colors ----

const ZONE_COLORS: Record<string, string> = {
  "Asian KZ": "156,39,176",
  "London Open KZ": "33,150,243",
  "NY Open KZ": "38,166,154",
  "London Close KZ": "255,152,0",
  // Fallbacks for session names without "KZ"
  Asia: "156,39,176",
  London: "33,150,243",
  "NY AM": "38,166,154",
  "NY PM": "255,152,0",
};

/** Shortened display forms — keeps intraday timelines readable when every
 * day repeats the same four zones. */
const ZONE_SHORT_LABELS: Record<string, string> = {
  "Asian KZ": "Asia",
  "London Open KZ": "LON",
  "NY Open KZ": "NY",
  "London Close KZ": "Close",
};

/** Horizontal padding between consecutive labels before the next one is skipped. */
const LABEL_GAP_PX = 6;

function zoneToRgb(zone: string): string {
  return ZONE_COLORS[zone] ?? "120,123,134";
}

function zoneToShortLabel(zone: string): string {
  return ZONE_SHORT_LABELS[zone] ?? zone;
}

// ---- Render ----

/** Shading under the candles: one tinted column per kill-zone bar. */
function renderSessionZones(
  { ctx, pane, timeScale, dataLayer }: PrimitiveRenderContext,
  state: SessionZonesState,
): void {
  if (state.data.length === 0) return;
  const data = alignToCandles(state.data, dataLayer);

  const end = timeScale.endIndex;
  const span = barFillSpans(timeScale.barSpacing);

  withPaneClip(ctx, pane, () => {
    for (let i = timeScale.startIndex; i < end && i < data.length; i++) {
      const value = data[i]?.value;
      if (!value?.inKillZone || !value.zone) continue;
      const s = span(timeScale.indexToX(i));
      if (!s) continue;
      ctx.fillStyle = `rgba(${zoneToRgb(value.zone)},0.18)`;
      ctx.fillRect(s[0], pane.y, s[1], pane.height);
    }
  });
}

type ZoneSpan = { zone: string; startIndex: number; endIndex: number };

/**
 * Zone labels over the candles, which would otherwise hide them where a bar
 * reaches the top of the pane.
 */
function renderSessionLabels(
  { ctx, pane, timeScale, dataLayer, fontFamily }: PrimitiveRenderContext,
  state: SessionZonesState,
): void {
  if (state.data.length === 0) return;
  const data = alignToCandles(state.data, dataLayer);

  const start = timeScale.startIndex;
  const end = timeScale.endIndex;

  // Collect spans first, then render labels with collision avoidance so
  // dense intraday ranges don't produce an unreadable wall of text.
  const spans: ZoneSpan[] = [];
  let spanStart = -1;
  let spanZone = "";

  for (let i = start; i < end && i < data.length; i++) {
    const point = data[i];
    if (!point?.value) continue;

    const { zone, inKillZone } = point.value;

    if (inKillZone && zone) {
      if (zone !== spanZone) {
        if (spanStart >= 0 && spanZone) {
          spans.push({ zone: spanZone, startIndex: spanStart, endIndex: i - 1 });
        }
        spanStart = i;
        spanZone = zone;
      }
    } else if (spanStart >= 0 && spanZone) {
      spans.push({ zone: spanZone, startIndex: spanStart, endIndex: i - 1 });
      spanStart = -1;
      spanZone = "";
    }
  }
  if (spanStart >= 0 && spanZone) {
    const lastIdx = Math.min(end - 1, data.length - 1);
    spans.push({ zone: spanZone, startIndex: spanStart, endIndex: lastIdx });
  }

  withPaneClip(ctx, pane, () => renderZoneLabels(ctx, spans, timeScale, pane.y, fontFamily));
}

function renderZoneLabels(
  ctx: CanvasRenderingContext2D,
  spans: readonly ZoneSpan[],
  timeScale: { indexToX: (i: number) => number },
  paneY: number,
  fontFamily: string,
): void {
  if (spans.length === 0) return;

  ctx.font = canvasFont(9, fontFamily);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  let lastLabelRight = Number.NEGATIVE_INFINITY;

  for (const span of spans) {
    const startX = timeScale.indexToX(span.startIndex);
    const endX = timeScale.indexToX(span.endIndex);
    const midX = (startX + endX) / 2;
    const text = zoneToShortLabel(span.zone);
    const width = ctx.measureText(text).width;
    const leftEdge = midX - width / 2;
    const rightEdge = midX + width / 2;

    // Skip if this label would overlap the previously drawn one.
    if (leftEdge < lastLabelRight + LABEL_GAP_PX) continue;

    const rgb = zoneToRgb(span.zone);
    ctx.fillStyle = `rgba(${rgb},0.4)`;
    ctx.fillText(text, midX, paneY + 3);
    lastLabelRight = rightEdge;
  }
}

// ---- Factory ----

/**
 * Create the primitive that shades the ICT kill zones.
 * Register the result with `chart.registerPrimitive()`, or use
 * {@link connectSessionZones}, which does it for you.
 *
 * @param data - Output of `killZones()`
 */
export function createSessionZones(
  data: readonly KillZoneDataPoint[],
): PrimitivePlugin<SessionZonesState> {
  return definePrimitive<SessionZonesState>({
    name: "sessionZones",
    pane: "main",
    zOrder: "below",
    defaultState: { data },
    render: renderSessionZones,
    renderAbove: renderSessionLabels,
  });
}

// ---- Convenience connector ----

type SessionZonesHandle = {
  update(data: readonly KillZoneDataPoint[]): void;
  remove(): void;
};

/**
 * Shade the ICT kill zones (Asian, London Open, NY Open and London Close) behind
 * a chart's candles, with a short label for each.
 *
 * @param chart - Chart to draw on
 * @param data - Output of `killZones()`
 * @returns Handle with `update()` to replace the data and `remove()` to take the shading off the chart
 *
 * @example
 * ```typescript
 * import { killZones } from 'trendcraft';
 *
 * const handle = connectSessionZones(chart, killZones(candles));
 * ```
 */
export function connectSessionZones(
  chart: ChartInstance,
  data: readonly KillZoneDataPoint[],
): SessionZonesHandle {
  chart.registerPrimitive(createSessionZones(data));

  return {
    update(newData) {
      chart.registerPrimitive(createSessionZones(newData));
    },
    remove() {
      chart.removePrimitive("sessionZones");
    },
  };
}
