/**
 * Market Profile (TPO) Plugin — Renders one horizontal time-at-price
 * histogram per session, starting at that session's first bar, plus
 * POC / VAH / VAL lines across the session.
 *
 * Takes a `Series<MarketProfileValue>` (the output of core's
 * `marketProfile()`), whose profile grows bar by bar through a session and
 * starts again at the next one. Each session's profile is its last bar's,
 * drawn over that session's own bars only, so every session in view keeps
 * its place on the time axis. The rows draw under the candles; the POC /
 * VAH / VAL lines and labels draw over them.
 *
 * @example
 * ```typescript
 * import { createChart, connectMarketProfile } from '@trendcraft/chart';
 * import { marketProfile } from 'trendcraft';
 *
 * const chart = createChart(el);
 * chart.setCandles(candles);
 * const handle = connectMarketProfile(chart, marketProfile(candles));
 * ```
 */

import { barIndexOnChart } from "../core/align-to-candles";
import type { DataLayer } from "../core/data-layer";
import { crispLineWidth, snapLine, withPaneClip } from "../core/draw-helper";
import { canvasFont } from "../core/font";
import type { PrimitivePlugin, PrimitiveRenderContext } from "../core/plugin-types";
import { definePrimitive } from "../core/plugin-types";
import type { ChartInstance } from "../core/types";

// ---- Types (duck-typed to avoid a core dependency) ----

/** Matches core's `MarketProfileValue`. */
export type MarketProfileValue = {
  poc: number | null;
  valueAreaHigh: number | null;
  valueAreaLow: number | null;
  profile: Map<number, number> | null;
};

export type MarketProfileSeries = ReadonlyArray<{ time: number; value: MarketProfileValue }>;

export type MarketProfileOptions = {
  /**
   * Width of the longest row (the POC) as a fraction of the session's width
   * (0-1), or absolute px (>1) capped at the session's width. Default 0.7.
   */
  widthFraction?: number;
  /** Fill color for rows outside the value area. */
  barColor?: string;
  /** Fill color for rows inside the value area. */
  valueAreaColor?: string;
  /** Fill color for the POC row, and the POC line and label color. */
  pocColor?: string;
  /** VAH / VAL line and label color. */
  vaEdgeColor?: string;
};

/** A session as the first and last index of its bars in the series. */
type Session = [start: number, end: number];

type MarketProfileState = {
  data: MarketProfileSeries;
  options: Required<MarketProfileOptions>;
  /**
   * Whether each bar starts a session, read from its rows against the
   * previous bar's (see `startsSession`); `undefined` where either bar has
   * no profile. Kept between frames so bars added to `data` only add theirs.
   */
  starts: (boolean | null | undefined)[];
  /** `data.length` and the last bar's value when `starts` was last updated. */
  seenLength: number;
  seenLast: MarketProfileValue | undefined;
  sessions: Session[];
};

// ---- Defaults ----

const DEFAULTS: Required<MarketProfileOptions> = {
  widthFraction: 0.7,
  barColor: "rgba(33,150,243,0.16)",
  valueAreaColor: "rgba(33,150,243,0.32)",
  pocColor: "rgba(255,152,0,0.85)",
  vaEdgeColor: "rgba(255,152,0,0.7)",
};

/** Narrowest session, in px, that gets POC / VAH / VAL labels. */
const MIN_LABEL_WIDTH = 80;

/** Closest two labels of one session may be, in px, before the later one is skipped. */
const LABEL_GAP = 11;

// ---- Sessions ----

const DAY = 86_400_000;

/**
 * Whether a bar whose profile is `cur` starts a session after a bar whose
 * profile is `prev`. A bar adds one TPO to every row its range touches, so
 * within a session `cur` is `prev` with some rows one higher and maybe new
 * rows at one; a new session's first bar has only rows at one. `true` or
 * `false` where the rows decide it; `null` where they fit both: every row is
 * at one and holds all of `prev`'s rows, as after a bar that gaps away from
 * the last or a doji on a new row (same session), or an outside bar (new
 * session).
 */
function startsSession(
  prev: Map<number, number> | null | undefined,
  cur: Map<number, number> | null | undefined,
): boolean | null | undefined {
  if (!prev?.size || !cur?.size) return undefined;
  let grew = false;
  let stacked = false;
  for (const [price, count] of cur) {
    const before = prev.get(price) ?? 0;
    if (count < before || count > before + 1) return true;
    if (count > before) grew = true;
    if (count > 1) stacked = true;
  }
  for (const price of prev.keys()) if (!cur.has(price)) return true;
  if (!grew) return true;
  return stacked ? false : null;
}

const newDay = (data: MarketProfileSeries, i: number) =>
  Math.floor(data[i].time / DAY) !== Math.floor(data[i - 1].time / DAY);

/**
 * Split the series into sessions; bars without a profile belong to none.
 * `marketProfile()` starts a session at each UTC day (its default) or every
 * N bars (a numeric `sessionResetPeriod`), and the series does not say which.
 * Where the rows decide a bar, they are followed. Where they do not, the
 * bar starts a session on a new UTC day, unless a bar the rows decide
 * contradicts the daily reset. Then N is the fewest bars between two
 * starts the rows decide, and the bar starts a session where it is a whole
 * number of N bars from the last such start (or from the first one, for
 * bars before it, so a series that begins mid-session keeps its phase).
 * With fewer than two such starts N is unknown and the bar starts none.
 */
function toSessions(data: MarketProfileSeries, starts: MarketProfileState["starts"]): Session[] {
  let daily = true;
  let period = 0;
  let ref = -1;
  for (let i = 1; i < data.length; i++) {
    if (starts[i] != null && starts[i] !== newDay(data, i)) daily = false;
    if (starts[i] !== true) continue;
    if (ref >= 0 && (!period || i - ref < period)) period = i - ref;
    ref = i;
  }
  ref = starts.indexOf(true);
  const sessions: Session[] = [];
  let open = false;
  for (let i = 0; i < data.length; i++) {
    if (!data[i].value?.profile?.size) {
      open = false;
      continue;
    }
    if (starts[i] === true) ref = i;
    const start =
      !open || (starts[i] ?? (daily ? newDay(data, i) : period > 0 && (i - ref) % period === 0));
    if (start) sessions.push([i, i]);
    else sessions[sessions.length - 1][1] = i;
    open = true;
  }
  return sessions;
}

/**
 * Bring the sessions up to date with `data`, which may have grown or had its
 * last bar replaced in place since the last frame. Bars before the last one
 * seen keep their verdicts; the rest are read again.
 */
function refreshSessions(state: MarketProfileState): MarketProfileState {
  const { data } = state;
  const n = data.length;
  const last = data[n - 1]?.value;
  if (n === state.seenLength && last === state.seenLast) return state;
  const from = Math.max(0, Math.min(n, state.seenLength) - 1);
  const starts = state.starts.slice(0, from);
  for (let i = from; i < n; i++) {
    starts.push(
      i > 0 ? startsSession(data[i - 1].value?.profile, data[i].value?.profile) : undefined,
    );
  }
  return { ...state, starts, seenLength: n, seenLast: last, sessions: toSessions(data, starts) };
}

// ---- Render ----

type SessionBox = {
  left: number;
  right: number;
  value: MarketProfileValue;
  /** Highest TPO count of the session's rows. */
  maxCount: number;
  /**
   * Every row has the same count, as in a one-bar session on a daily chart:
   * no row stands out, so the POC and value area are not marked.
   */
  flat: boolean;
};

/**
 * Chart index of the first bar from `from` to `to` (going by `step`) that
 * has a candle on the chart, or -1 when none has.
 */
function firstOnChart(
  data: MarketProfileSeries,
  from: number,
  to: number,
  step: 1 | -1,
  dataLayer: DataLayer,
): number {
  for (let i = from; (to - i) * step >= 0; i += step) {
    const idx = barIndexOnChart(i, data[i].time, dataLayer);
    if (idx >= 0) return idx;
  }
  return -1;
}

/**
 * The sessions with a bar in view, with their left and right edges in px.
 * A session spans the chart's candles with its bars' times, so a series
 * computed on a longer history than the chart's still lines up.
 */
function visibleSessions(
  { timeScale, dataLayer }: PrimitiveRenderContext,
  { data, sessions }: MarketProfileState,
): SessionBox[] {
  const half = timeScale.barSpacing / 2;
  const boxes: SessionBox[] = [];
  const candles = dataLayer.candles;
  const firstTime = candles[0]?.time ?? Number.NEGATIVE_INFINITY;
  const lastTime = candles[candles.length - 1]?.time ?? Number.POSITIVE_INFINITY;
  for (const [first, last] of sessions) {
    if (data[last].time < firstTime || data[first].time > lastTime) continue;
    const start = firstOnChart(data, first, last, 1, dataLayer);
    if (start < 0) continue;
    const end = firstOnChart(data, last, first, -1, dataLayer);
    if (end < timeScale.startIndex || start >= timeScale.endIndex) continue;
    const value = data[last].value;
    let maxCount = 0;
    let minCount = Number.POSITIVE_INFINITY;
    for (const count of (value.profile as Map<number, number>).values()) {
      maxCount = Math.max(maxCount, count);
      minCount = Math.min(minCount, count);
    }
    boxes.push({
      left: timeScale.indexToX(start) - half,
      right: timeScale.indexToX(end) + half,
      value,
      maxCount,
      flat: minCount === maxCount,
    });
  }
  return boxes;
}

/** Rows under the candles, so the POC row never hides a candle body. */
function renderProfiles(context: PrimitiveRenderContext, state: MarketProfileState): void {
  const { ctx, pane, priceScale } = context;
  const { options } = state;
  const boxes = visibleSessions(context, state);
  if (boxes.length === 0) return;

  withPaneClip(ctx, pane, () => {
    for (const { left, right, value, maxCount, flat } of boxes) {
      const { poc, valueAreaHigh, valueAreaLow } = value;
      const profile = value.profile as Map<number, number>;
      const width = right - left;
      const maxWidth =
        options.widthFraction > 1
          ? Math.min(options.widthFraction, width)
          : width * options.widthFraction;
      if (maxWidth <= 0) continue;

      const prices = [...profile.keys()].sort((a, b) => a - b);
      const tickSize = prices.length > 1 ? prices[1] - prices[0] : 1;
      const rowH = Math.max(
        2,
        Math.abs(priceScale.priceToY(0) - priceScale.priceToY(tickSize)) - 1,
      );

      for (const [price, count] of profile) {
        const inVA =
          !flat &&
          valueAreaLow != null &&
          valueAreaHigh != null &&
          price >= valueAreaLow &&
          price <= valueAreaHigh;
        const isPoc = !flat && price === poc;
        ctx.fillStyle = isPoc ? options.pocColor : inVA ? options.valueAreaColor : options.barColor;
        ctx.fillRect(
          left,
          priceScale.priceToY(price) - rowH / 2,
          (count / maxCount) * maxWidth,
          rowH,
        );
      }
    }
  });
}

/** POC / VAH / VAL lines across each session, and their labels, over the candles. */
function renderLevels(context: PrimitiveRenderContext, state: MarketProfileState): void {
  const { ctx, pane, priceScale, fontFamily } = context;
  const { options } = state;
  const boxes = visibleSessions(context, state);
  if (boxes.length === 0) return;

  withPaneClip(ctx, pane, () => {
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    for (const { left, right, value, flat } of boxes) {
      if (flat) continue;
      const showLabels = right - left >= MIN_LABEL_WIDTH;
      // POC first, so its label wins where the value area is too thin for three
      const levels = [
        ["POC", value.poc, options.pocColor],
        ["VAH", value.valueAreaHigh, options.vaEdgeColor],
        ["VAL", value.valueAreaLow, options.vaEdgeColor],
      ] as const;
      const labelYs: number[] = [];
      for (const [label, price, color] of levels) {
        if (price == null) continue;
        const isPoc = label === "POC";
        const y = snapLine(priceScale.priceToY(price));
        ctx.strokeStyle = color;
        ctx.lineWidth = crispLineWidth(isPoc ? 1.5 : 1);
        ctx.setLineDash(isPoc ? [] : [4, 3]);
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
        ctx.stroke();
        if (!showLabels || labelYs.some((ly) => Math.abs(ly - y) < LABEL_GAP)) continue;
        labelYs.push(y);
        ctx.fillStyle = color;
        ctx.font = canvasFont(10, fontFamily, isPoc ? "bold" : undefined);
        ctx.fillText(label, right - 2, y - 2);
      }
    }
    ctx.setLineDash([]);
  });
}

// ---- Factory ----

function resolveOptions(options: MarketProfileOptions = {}): Required<MarketProfileOptions> {
  return { ...DEFAULTS, ...options };
}

/**
 * Create the primitive that draws a Market Profile (TPO) per session.
 * Register the result with `chart.registerPrimitive()`, or use
 * {@link connectMarketProfile}, which does it for you.
 *
 * @param data - Output of `marketProfile()`
 * @param options - Display options
 */
export function createMarketProfile(
  data: MarketProfileSeries,
  options: MarketProfileOptions = {},
): PrimitivePlugin<MarketProfileState> {
  return definePrimitive<MarketProfileState>({
    name: "marketProfile",
    pane: "main",
    zOrder: "below",
    defaultState: refreshSessions({
      data,
      options: resolveOptions(options),
      starts: [],
      seenLength: 0,
      seenLast: undefined,
      sessions: [],
    }),
    update: refreshSessions,
    render: renderProfiles,
    renderAbove: renderLevels,
  });
}

// ---- Convenience connector ----

type MarketProfileHandle = {
  update(data: MarketProfileSeries, options?: MarketProfileOptions): void;
  remove(): void;
};

/**
 * Draw a Market Profile (TPO) per session on a chart: a time-at-price histogram
 * over the session's own bars, with its POC, VAH and VAL lines.
 *
 * @param chart - Chart to draw on
 * @param data - Output of `marketProfile()`
 * @param options - Display options; also used by an `update()` that passes none
 * @returns Handle with `update()` to replace the data and `remove()` to take the profiles off the chart
 *
 * @example
 * ```typescript
 * import { marketProfile } from 'trendcraft';
 *
 * const handle = connectMarketProfile(chart, marketProfile(candles));
 * ```
 */
export function connectMarketProfile(
  chart: ChartInstance,
  data: MarketProfileSeries,
  options: MarketProfileOptions = {},
): MarketProfileHandle {
  chart.registerPrimitive(createMarketProfile(data, options));

  return {
    update(newData, newOptions) {
      chart.registerPrimitive(createMarketProfile(newData, newOptions ?? options));
    },
    remove() {
      chart.removePrimitive("marketProfile");
    },
  };
}
