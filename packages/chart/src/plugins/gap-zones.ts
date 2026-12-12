/**
 * Gap zones — draws the gaps found by a Gap Analysis series on the price
 * chart, so each gap can be seen against the candles it opened between.
 *
 * A gap's zone spans the price range left open between the close before the
 * gap and the open of the gap bar. It starts at the bar before the gap and
 * runs right until the gap is filled, using the same rule as `gapAnalysis`
 * (a gap up is filled when a low reaches that close again, a gap down when
 * a high does). A gap that is still open runs to the right edge of the
 * chart. Gaps up take the up-candle colour, gaps down the down-candle
 * colour, and filled gaps are fainter than open ones. When a Gap Analysis
 * series has no gap at all, its pane says so instead of showing a flat line
 * with nothing to explain it.
 *
 * Only the latest 20 open gaps are drawn, so that on data where nearly every
 * bar gaps they do not pile up at the right edge, and only gaps that cross
 * the visible bars are drawn at all.
 *
 * The zones follow live updates and the series' visibility. They are found
 * in one forward pass over the candles, kept between updates, so a live
 * tick only takes in the bars that are new. The primitive is
 * registered by `registerTrendCraftPresets`, which is what lets the chart
 * recognise a Gap Analysis series in the first place.
 */

import { withAlpha } from "../core/color-utils";
import type { DataLayer } from "../core/data-layer";
import { withPaneClip } from "../core/draw-helper";
import { canvasFont } from "../core/font";
import type { PrimitivePlugin, PrimitiveRenderContext } from "../core/plugin-types";
import { definePrimitive } from "../core/plugin-types";
import type { CandleData, DataPoint } from "../core/types";

/** One gap on the price chart, by candle index. */
export type GapZone = {
  side: "up" | "down";
  /** The bar before the gap. */
  startIndex: number;
  /** The bar that filled the gap, or the last bar while it is open. */
  endIndex: number;
  top: number;
  bottom: number;
  filled: boolean;
};

/** Rule name the chart detects a Gap Analysis series by. */
const GAP_RULE = "gapAnalysis";

/**
 * Most open gaps drawn per series, the latest ones. On data where nearly
 * every bar gaps, hundreds of gaps can stay open at once, and drawing them
 * all would stack them into one block at the right edge.
 */
const MAX_OPEN_DRAWN = 20;

/** Gap the sweep still waits to see filled. */
type OpenGap = { level: number; zone: GapZone };

/**
 * Binary heap of open gaps, ordered so the one the next bar would fill
 * first is on top: the highest level for gaps up (filled by a low at or
 * under it), the lowest for gaps down (filled by a high at or over it).
 */
class GapHeap {
  readonly items: OpenGap[] = [];
  constructor(private readonly before: (a: number, b: number) => boolean) {}

  push(gap: OpenGap): void {
    const a = this.items;
    a.push(gap);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.before(a[i].level, a[p].level)) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }

  pop(): OpenGap | undefined {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0 && last) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.before(a[l].level, a[m].level)) m = l;
        if (r < a.length && this.before(a[r].level, a[m].level)) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }

  /** Every gap for which `hit` holds, without removing it (the heap order prunes the search). */
  collect(hit: (level: number) => boolean, out: Set<GapZone>, i = 0): void {
    const g = this.items[i];
    if (!g || !hit(g.level)) return;
    out.add(g.zone);
    this.collect(hit, out, 2 * i + 1);
    this.collect(hit, out, 2 * i + 2);
  }
}

/**
 * One forward pass over the candles: gaps open as their bars are reached
 * and close on the first bar that fills them, so each gap is looked at
 * once when it opens and once when it fills.
 */
type GapSweep = {
  /** Every gap opened so far, by start bar. Open ones have `endIndex` -1. */
  zones: GapZone[];
  up: GapHeap;
  down: GapHeap;
  /** Next candle index to take in. */
  next: number;
  /** Next data point to take in. */
  dataPos: number;
};

function newSweep(): GapSweep {
  return {
    zones: [],
    up: new GapHeap((a, b) => a > b),
    down: new GapHeap((a, b) => a < b),
    next: 0,
    dataPos: 0,
  };
}

/** The gap a data point opens at candle `i`, if it is one. */
function gapAt(
  candles: readonly CandleData[],
  point: DataPoint<unknown>,
  i: number,
): GapZone | null {
  const side = (point.value as { type?: unknown } | null)?.type;
  if ((side !== "up" && side !== "down") || i < 1) return null;
  const level = candles[i - 1].close;
  const open = candles[i].open;
  return {
    side,
    startIndex: i - 1,
    endIndex: -1,
    top: Math.max(level, open),
    bottom: Math.min(level, open),
    filled: false,
  };
}

/** Level a gap is filled at: the close before it. */
const levelOf = (z: GapZone) => (z.side === "up" ? z.bottom : z.top);

/** Take candles up to (not including) `to` into the sweep. */
function advance(
  sweep: GapSweep,
  candles: readonly CandleData[],
  data: readonly DataPoint<unknown>[],
  to: number,
): void {
  for (let j = sweep.next; j < to; j++) {
    const c = candles[j];
    // Points at times no candle has (or before the first candle) are skipped.
    while (sweep.dataPos < data.length && data[sweep.dataPos].time <= c.time) {
      const point = data[sweep.dataPos++];
      if (point.time !== c.time) continue;
      const zone = gapAt(candles, point, j);
      if (!zone) continue;
      sweep.zones.push(zone);
      (zone.side === "up" ? sweep.up : sweep.down).push({ level: levelOf(zone), zone });
    }
    while (sweep.up.items.length > 0 && c.low <= sweep.up.items[0].level) {
      const g = sweep.up.pop() as OpenGap;
      g.zone.endIndex = j;
      g.zone.filled = true;
    }
    while (sweep.down.items.length > 0 && c.high >= sweep.down.items[0].level) {
      const g = sweep.down.pop() as OpenGap;
      g.zone.endIndex = j;
      g.zone.filled = true;
    }
  }
  sweep.next = Math.max(sweep.next, to);
}

/**
 * The zones as of the last candle, which the sweep has not taken in: it is
 * read without changing the sweep, since a live bar is redrawn on every tick.
 */
function zonesWithLastBar(
  sweep: GapSweep,
  candles: readonly CandleData[],
  data: readonly DataPoint<unknown>[],
): GapZone[] {
  const last = candles.length - 1;
  if (last < 0) return [];
  const c = candles[last];
  let own: GapZone | null = null;
  for (let k = sweep.dataPos; k < data.length && data[k].time <= c.time; k++) {
    if (data[k].time === c.time) own = gapAt(candles, data[k], last) ?? own;
  }
  const fillsNow = new Set<GapZone>();
  sweep.up.collect((level) => c.low <= level, fillsNow);
  sweep.down.collect((level) => c.high >= level, fillsNow);
  const zones = sweep.zones.map((z) =>
    z.filled ? z : { ...z, endIndex: last, filled: fillsNow.has(z) },
  );
  if (own) {
    const level = levelOf(own);
    zones.push({
      ...own,
      endIndex: last,
      filled: own.side === "up" ? c.low <= level : c.high >= level,
    });
  }
  return zones;
}

/**
 * The zones of the gaps in a Gap Analysis series, read against `candles`
 * (each gap's bar is the candle at its point's time).
 */
export function gapZones(
  candles: readonly CandleData[],
  data: readonly DataPoint<unknown>[],
): GapZone[] {
  const sweep = newSweep();
  advance(sweep, candles, data, candles.length - 1);
  return zonesWithLastBar(sweep, candles, data);
}

/** A series' sweep, with what it was taken from. */
type SeriesSweep = {
  candles: readonly CandleData[];
  firstTime: number | undefined;
  data: readonly DataPoint<unknown>[];
  /** The last data point taken in, to see it replaced. */
  lastTaken: DataPoint<unknown> | undefined;
  sweep: GapSweep;
};

type GapZonesState = {
  /** `DataLayer.version` the cached zones were built at. */
  version: number;
  zones: Map<string, GapZone[]>;
  sweeps: Map<string, SeriesSweep>;
};

/**
 * Whether a series' sweep still holds for the data: the same candle array
 * and series data, extended or with only its last bar changed, which is how
 * live updates arrive. New data, trimmed candles or a changed past start a
 * new sweep.
 */
function sweepHolds(
  entry: SeriesSweep | undefined,
  candles: readonly CandleData[],
  data: readonly DataPoint<unknown>[],
): entry is SeriesSweep {
  if (!entry || entry.candles !== candles || entry.data !== data) return false;
  const { next, dataPos } = entry.sweep;
  return (
    candles[0]?.time === entry.firstTime &&
    next < candles.length &&
    dataPos <= data.length &&
    (dataPos === 0 || data[dataPos - 1] === entry.lastTaken)
  );
}

/**
 * Zones of every Gap Analysis series, updated when the data changes. All
 * bars but the last are swept once and kept, so a live tick only takes in
 * what is new.
 */
function zonesBySeries(dataLayer: DataLayer, state: GapZonesState): Map<string, GapZone[]> {
  if (state.version === dataLayer.version) return state.zones;
  const candles = dataLayer.candles;
  const zones = new Map<string, GapZone[]>();
  const sweeps = new Map<string, SeriesSweep>();
  for (const s of dataLayer.getAllSeries()) {
    if (s._rule?.name !== GAP_RULE) continue;
    const old = state.sweeps.get(s.id);
    const entry: SeriesSweep = sweepHolds(old, candles, s.data)
      ? old
      : {
          candles,
          firstTime: candles[0]?.time,
          data: s.data,
          lastTaken: undefined,
          sweep: newSweep(),
        };
    advance(entry.sweep, candles, s.data, candles.length - 1);
    entry.lastTaken = s.data[entry.sweep.dataPos - 1];
    sweeps.set(s.id, entry);
    zones.set(s.id, zonesWithLastBar(entry.sweep, candles, s.data));
  }
  state.version = dataLayer.version;
  state.zones = zones;
  state.sweeps = sweeps;
  return zones;
}

/** First index in `zones` (by start bar) starting at or after `index`. */
function firstStartingAt(zones: readonly GapZone[], index: number): number {
  let lo = 0;
  let hi = zones.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (zones[mid].startIndex < index) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Zone fills, under the candles of the price pane: the filled gaps that
 * cross the visible bars, and the latest open gaps that start before the
 * right side of the view.
 */
function renderGapZones(
  { ctx, pane, timeScale, priceScale, dataLayer, theme }: PrimitiveRenderContext,
  state: GapZonesState,
): void {
  if (pane.id !== "main") return;
  const all = zonesBySeries(dataLayer, state);
  if (all.size === 0) return;
  const right = pane.x + pane.width;
  const fill = (z: GapZone) => {
    const x1 = timeScale.indexToX(z.startIndex);
    const x2 = z.filled ? timeScale.indexToX(z.endIndex) : right;
    const y1 = priceScale.priceToY(z.top);
    const y2 = priceScale.priceToY(z.bottom);
    const color = z.side === "up" ? theme.upColor : theme.downColor;
    ctx.fillStyle = withAlpha(color, z.filled ? 0.12 : 0.24);
    ctx.fillRect(x1, y1, x2 - x1, Math.max(1, y2 - y1));
  };
  withPaneClip(ctx, pane, () => {
    for (const s of dataLayer.getVisibleSeries()) {
      const zones = all.get(s.id);
      if (!zones) continue;
      const end = firstStartingAt(zones, timeScale.endIndex);
      const drawn: GapZone[] = [];
      let open = 0;
      // Latest first, so the open gaps kept are the most recent ones.
      for (let k = end - 1; k >= 0; k--) {
        const z = zones[k];
        if (z.filled ? z.endIndex >= timeScale.startIndex : open++ < MAX_OPEN_DRAWN) drawn.push(z);
      }
      // Drawn oldest first, as the gaps opened.
      for (let k = drawn.length - 1; k >= 0; k--) fill(drawn[k]);
    }
  });
}

/** "No gaps" in the pane of a Gap Analysis series that has none, over its line. */
function renderNoGapsNote(
  { ctx, pane, dataLayer, theme, fontFamily }: PrimitiveRenderContext,
  state: GapZonesState,
): void {
  const all = zonesBySeries(dataLayer, state);
  for (const s of dataLayer.getVisibleSeries()) {
    if (s.paneId !== pane.id || all.get(s.id)?.length !== 0 || s.data.length === 0) continue;
    ctx.font = canvasFont(12, fontFamily);
    ctx.fillStyle = theme.textSecondary;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Above the middle, clear of the zero line the flat series sits on.
    ctx.fillText("No gaps found", pane.x + pane.width / 2, pane.y + pane.height * 0.3);
    return;
  }
}

/** The gap zones primitive (one per chart; state is per chart). */
export function createGapZones(): PrimitivePlugin<GapZonesState> {
  return definePrimitive<GapZonesState>({
    name: "gapAnalysisZones",
    pane: "all",
    zOrder: "below",
    defaultState: { version: -1, zones: new Map(), sweeps: new Map() },
    render: renderGapZones,
    renderAbove: renderNoGapsNote,
  });
}
