/**
 * Scale system — Maps data coordinates to pixel coordinates.
 *
 * TimeScale: time/index → x pixel
 * PriceScale: price → y pixel
 */

import { dayKey } from "./time-zone";
import type { ScaleMode } from "./types";

// ============================================
// TimeScale
// ============================================

/**
 * Time-proportional config for {@link TimeScale.setTimeProportional}.
 */
export type TimeProportionalOptions = {
  /** Typical bar interval in ms. Default: auto (median of consecutive deltas). */
  medianMs?: number;
  /** Deltas exceeding this compress to `sessionGapBars` instead of proportional. Default: 4h. */
  sessionThresholdMs?: number;
  /** Width (in bar-units) of a compressed session gap. Default: 1.5. */
  sessionGapBars?: number;
};

/** Smallest bar spacing, in pixels: the render pipeline's floor. */
const MIN_SPACING = 0.1;

/**
 * Maps candle indices (and optionally wall-clock time) to x-pixel positions.
 *
 * - **Index mode** (default): bars are laid out at uniform `barSpacing`;
 *   `indexToX(i) = (i - startIndex + 0.5) * barSpacing`. Fast and cheap.
 * - **Virtual mode**: each bar has an explicit virtual position in `_virt`,
 *   enabling:
 *     - {@link setGapsBefore} — fixed extra space before specific indices
 *       (legacy day-boundary gap API).
 *     - {@link setTimeProportional} — spacing within a session proportional
 *       to the bar's wall-clock delta, with long session breaks compressed
 *       to a fixed visual gap. Enables {@link timeToX}, {@link getTimeTicks},
 *       {@link getDateTicks} for a time axis that follows the clock.
 */
export class TimeScale {
  /** First visible candle index */
  private _startIndex = 0;
  /** Number of visible candles */
  private _visibleCount = 100;
  /** Available width in pixels for data area */
  private _width = 0;
  /**
   * IANA zone the time labels and day boundaries read the wall clock in
   * (the chart's `timeZone` option); undefined = UTC.
   */
  timeZone: string | undefined;
  /** Total number of candles */
  private _totalCount = 0;
  /** Bar spacing in pixels */
  private _barSpacing = 8;
  /** Minimum bar spacing */
  private readonly _minBarSpacing = 2;
  /** Maximum bar spacing */
  private readonly _maxBarSpacing = 50;
  /** Bar-slots of empty space kept after the last bar (fractional allowed) */
  private _rightOffset = 0;

  /**
   * Virtual position of each bar (length = totalCount when populated).
   * `_virt[i]` is the virtual x-coordinate (in bar-units) of real bar i.
   * Empty = index mode (fast path: virtual = real index).
   */
  private _virt: Float64Array = new Float64Array(0);
  /**
   * Wall-clock timestamps of each bar — populated by setTimeProportional only.
   * Used by timeToX / getTimeTicks / getDateTicks. Empty in other modes.
   */
  private _candleTimes: Float64Array = new Float64Array(0);

  get startIndex(): number {
    return Math.floor(this._startIndex);
  }

  /** Raw (non-floored) startIndex for smooth animation/bounce calculations */
  get rawStartIndex(): number {
    return this._startIndex;
  }

  get endIndex(): number {
    return Math.min(this.slotEndIndex, this._totalCount);
  }

  /**
   * One past the last bar slot in view, counting the empty slots after the
   * last bar ({@link endIndex} stops at the last bar). Values plotted ahead
   * of the data, such as the Ichimoku cloud, are drawn up to here.
   */
  get slotEndIndex(): number {
    if (this._virt.length === 0) return Math.floor(this._startIndex) + this._visibleCount;
    const startV = this.virtAt(this._startIndex);
    return Math.ceil(this.realAtVirt(startV + this._visibleCount));
  }

  get visibleCount(): number {
    return this._visibleCount;
  }

  /** The window's true fractional width in bar slots (`width / barSpacing`);
   *  {@link visibleCount} is this ceiled to whole bars, for iteration. */
  private get windowSpan(): number {
    return this._width > 0 ? this._width / this._barSpacing : this._visibleCount;
  }

  get totalCount(): number {
    return this._totalCount;
  }

  get barSpacing(): number {
    return this._barSpacing;
  }

  get width(): number {
    return this._width;
  }

  /** Configured right offset in bar-slots (see {@link setRightOffset}) */
  get rightOffset(): number {
    return this._rightOffset;
  }

  /**
   * Total content span in virtual bar-slots (= totalCount in index mode).
   * `_virt[last]` is the last bar's virtual position; `+1` converts that
   * position into a slot count — the last bar occupies the slot
   * `[virt[last], virt[last] + 1)` — it is NOT extra padding.
   */
  get virtualTotal(): number {
    return this._virt.length > 0 ? this._virt[this._virt.length - 1] + 1 : this._totalCount;
  }

  /**
   * Reserve empty space (in bar-slots, fractional allowed) after the last
   * bar. Applied by {@link scrollToEnd}, {@link fitContent} and the clamp
   * boundary. Negative and non-finite values coerce to 0 (this is the
   * headless-layer fallback; the DOM chart layer validates first and warns).
   * On the scrolling paths, values that would leave fewer than
   * 2 bars visible are capped at
   * application time (re-evaluated on zoom, since visibleCount changes);
   * fitContent uses the raw value — every bar is on screen there.
   */
  setRightOffset(offset: number): void {
    this._rightOffset = Number.isFinite(offset) ? Math.max(0, offset) : 0;
    this.clamp();
  }

  /** The offset actually applied: capped so at least 2 bars stay visible
   *  and the viewport can't go blank (self-locking at the live edge). */
  private effectiveRightOffset(): number {
    if (this._rightOffset <= 0) return 0;
    return Math.min(this._rightOffset, Math.max(0, this._visibleCount - 2));
  }

  setTotalCount(count: number): void {
    this._totalCount = count;
    // Reset virtual/time mode — caller must re-apply if needed.
    if (this._virt.length !== 0 && this._virt.length !== count) {
      this._virt = new Float64Array(0);
      this._candleTimes = new Float64Array(0);
    }
    this.clamp();
  }

  /**
   * Install visual gaps at specific real indices. Each entry reserves `size`
   * bar-widths of empty space strictly before that real index. Pass an empty
   * array to clear all gaps. Legacy API — prefer {@link setTimeProportional}
   * for wall-clock-aware spacing.
   *
   * @example
   * ```ts
   * // Insert a half-bar gap before indices 390 (Mon open) and 780 (Tue open)
   * timeScale.setGapsBefore([
   *   { index: 390, size: 0.5 },
   *   { index: 780, size: 0.5 },
   * ]);
   * ```
   */
  setGapsBefore(gaps: ReadonlyArray<{ index: number; size: number }>): void {
    const n = this._totalCount;
    if (n === 0 || gaps.length === 0) {
      this._virt = new Float64Array(0);
      this._candleTimes = new Float64Array(0);
      this.clamp();
      return;
    }
    const gapMap = new Map<number, number>();
    for (const g of gaps) {
      if (g.size <= 0) continue;
      gapMap.set(g.index, (gapMap.get(g.index) ?? 0) + g.size);
    }
    const virt = new Float64Array(n);
    virt[0] = gapMap.get(0) ?? 0;
    for (let i = 1; i < n; i++) {
      virt[i] = virt[i - 1] + 1 + (gapMap.get(i) ?? 0);
    }
    this._virt = virt;
    this._candleTimes = new Float64Array(0);
    this.clamp();
  }

  /**
   * Configure the axis to lay bars out proportionally to their wall-clock
   * time deltas, compressing long session breaks to a fixed gap.
   *
   * @param candleTimes - Per-bar epoch-ms timestamps (length must equal totalCount).
   * @param options     - see {@link TimeProportionalOptions}.
   */
  setTimeProportional(candleTimes: ArrayLike<number>, options: TimeProportionalOptions = {}): void {
    const n = candleTimes.length;
    if (n !== this._totalCount || n === 0) {
      this._virt = new Float64Array(0);
      this._candleTimes = new Float64Array(0);
      this.clamp();
      return;
    }
    const median = options.medianMs ?? TimeScale.computeMedianInterval(candleTimes);
    const sessionThreshold = options.sessionThresholdMs ?? 4 * 60 * 60 * 1000;
    const sessionGapBars = options.sessionGapBars ?? 1.5;

    const times = new Float64Array(n);
    for (let i = 0; i < n; i++) times[i] = candleTimes[i];

    const virt = new Float64Array(n);
    virt[0] = 0;
    for (let i = 1; i < n; i++) {
      const delta = times[i] - times[i - 1];
      let gap: number;
      if (delta > sessionThreshold) {
        gap = sessionGapBars;
      } else if (median > 0 && delta > 0) {
        gap = Math.max(0.001, delta / median);
      } else {
        gap = 1;
      }
      virt[i] = virt[i - 1] + gap;
    }
    this._virt = virt;
    this._candleTimes = times;
    this._cachedMedian = median;
    this.clamp();
  }

  clearGaps(): void {
    if (this._virt.length === 0) return;
    this._virt = new Float64Array(0);
    this._candleTimes = new Float64Array(0);
    this._cachedMedian = 0;
    this.clamp();
  }

  get hasGaps(): boolean {
    return this._virt.length > 0;
  }

  /** True when setTimeProportional has been applied and time-based APIs work. */
  get hasTimeData(): boolean {
    return this._candleTimes.length > 0;
  }

  private static computeMedianInterval(times: ArrayLike<number>): number {
    const n = times.length;
    if (n < 2) return 60_000;
    const deltas: number[] = [];
    const stride = Math.max(1, Math.floor(n / 64));
    for (let i = stride; i < n; i += stride) {
      const d = (times[i] - times[i - stride]) / stride;
      if (d > 0) deltas.push(d);
    }
    if (deltas.length === 0) return 60_000;
    deltas.sort((a, b) => a - b);
    return deltas[Math.floor(deltas.length / 2)];
  }

  /** Virtual position of a (possibly fractional) real index. */
  private virtAt(i: number): number {
    const virt = this._virt;
    if (virt.length === 0) return i;
    const n = virt.length;
    if (i <= 0) return virt[0] + i;
    if (i >= n - 1) return virt[n - 1] + (i - (n - 1));
    const lo = Math.floor(i);
    const frac = i - lo;
    return virt[lo] + (virt[lo + 1] - virt[lo]) * frac;
  }

  /** Inverse of virtAt: map virtual coord back to (possibly fractional) real index. */
  private realAtVirt(v: number): number {
    const virt = this._virt;
    if (virt.length === 0) return v;
    const n = virt.length;
    if (v <= virt[0]) return v - virt[0];
    if (v >= virt[n - 1]) return n - 1 + (v - virt[n - 1]);
    // Binary search for largest i with virt[i] <= v
    let lo = 0;
    let hi = n - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (virt[mid] <= v) lo = mid;
      else hi = mid;
    }
    const span = virt[hi] - virt[lo];
    if (span <= 0) return lo;
    return lo + (v - virt[lo]) / span;
  }

  setWidth(width: number): void {
    const oldWidth = this._width;
    const oldSpan = this.windowSpan;
    this._width = width;
    this.recalcVisibleCount();
    // Keep the right edge, at the same zoom: the newest bars are what a
    // viewer follows, so a narrower window gives up bars on the left rather
    // than pushing the latest ones off screen. An explicit logical-range
    // viewport keeps its own start; a zero-width window has no edge to keep.
    if (oldWidth > 0 && width > 0 && this._granted === null && this._totalCount > 0) {
      const shift = oldSpan - this.windowSpan;
      if (this._virt.length === 0) {
        this._startIndex += shift;
      } else {
        this._startIndex = this.realAtVirt(this.virtAt(this._startIndex) + shift);
      }
      this.clamp();
    }
  }

  /** Index to center-x pixel position within data area */
  indexToX(index: number): number {
    if (this._virt.length === 0) {
      return (index - this._startIndex + 0.5) * this._barSpacing;
    }
    const vi = this.virtAt(index);
    const vs = this.virtAt(this._startIndex);
    return (vi - vs + 0.5) * this._barSpacing;
  }

  /** X pixel to candle index at that position */
  xToIndex(x: number): number {
    if (this._virt.length === 0) {
      return Math.floor(x / this._barSpacing + this._startIndex);
    }
    const vs = this.virtAt(this._startIndex);
    const vTarget = vs + x / this._barSpacing;
    return Math.floor(this.realAtVirt(vTarget));
  }

  /**
   * Convert a wall-clock time (epoch ms) to an x pixel position.
   * Returns `null` if the time falls inside a compressed session gap
   * (no bar to position against).
   * Only usable after {@link setTimeProportional} has been called.
   */
  timeToX(time: number): number | null {
    const times = this._candleTimes;
    const n = times.length;
    if (n === 0) return null;
    if (time <= times[0]) return this.indexToX(0) + (time - times[0]) * this.pxPerMsAt(0);
    if (time >= times[n - 1])
      return this.indexToX(n - 1) + (time - times[n - 1]) * this.pxPerMsAt(n - 2);

    // Binary search: largest i with times[i] <= time
    let lo = 0;
    let hi = n - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= time) lo = mid;
      else hi = mid;
    }
    // Exact bar match — always place at the bar's index position,
    // even if the following segment is a compressed session gap.
    if (times[lo] === time) return this.indexToX(lo);
    if (times[lo + 1] === time) return this.indexToX(lo + 1);

    const dt = times[lo + 1] - times[lo];
    if (dt <= 0) return this.indexToX(lo);
    // Detect compressed gap: much larger spacing than virtual spacing suggests.
    const virtSpan = this._virt[lo + 1] - this._virt[lo];
    if (virtSpan < dt / this.medianMsHeuristic() / 2) {
      return null; // inside a compressed session gap
    }
    const frac = (time - times[lo]) / dt;
    const virtI = this._virt[lo] + frac * virtSpan;
    const vs = this.virtAt(this._startIndex);
    return (virtI - vs + 0.5) * this._barSpacing;
  }

  private pxPerMsAt(segmentStart: number): number {
    const times = this._candleTimes;
    const virt = this._virt;
    if (segmentStart < 0 || segmentStart >= times.length - 1) return 0;
    const dt = times[segmentStart + 1] - times[segmentStart];
    if (dt <= 0) return 0;
    const dv = virt[segmentStart + 1] - virt[segmentStart];
    return (dv / dt) * this._barSpacing;
  }

  private _cachedMedian = 0;
  private medianMsHeuristic(): number {
    if (this._cachedMedian > 0) return this._cachedMedian;
    this._cachedMedian = TimeScale.computeMedianInterval(this._candleTimes);
    return this._cachedMedian;
  }

  /** Scroll by delta candles (positive = scroll right) */
  scrollBy(deltaBars: number): void {
    this._startIndex += deltaBars;
    this.clamp();
  }

  /** Scroll to absolute index without changing barSpacing or visibleCount */
  scrollTo(index: number): void {
    this._startIndex = index;
    this.clamp();
  }

  /**
   * Navigate to a start index, keeping the current zoom. For pan gestures
   * (scrollbar drag, Home key): unlike {@link setVisibleRange}, which
   * re-derives spacing from the range and clamps it to [2, 50] px, this never
   * snaps a sub-2px fitted or zoomed-out view back in. Like any explicit
   * navigation it releases a viewport grant.
   */
  panTo(index: number): void {
    this._granted = null;
    this._startIndex = index;
    this.clamp();
  }

  /** Start index {@link scrollToEnd} lands on: last candles pinned to the
   *  right edge plus the configured right offset, resolved through virtual
   *  units so session-gap layouts map correctly. Single owner of the "end"
   *  position for every jump-to-end consumer (End key, live snap, scrollbar
   *  far-right) — never re-derive it as `total - visible`. */
  get scrollToEndTarget(): number {
    const targetVirt = Math.max(
      0,
      this.virtualTotal + this.effectiveRightOffset() - this.windowSpan,
    );
    return Math.max(0, this.realAtVirt(targetVirt));
  }

  /** Scroll to show the last candles plus the configured right offset.
   *  virtualTotal already accounts for the last bar's own slot (see getter);
   *  when everything fits the target is clamped to 0 by the Math.max. */
  scrollToEnd(): void {
    this._granted = null; // explicit navigation releases any viewport grant
    this._startIndex = this.scrollToEndTarget;
  }

  /**
   * Distance (in virtual bar-slots) from the window start to the end of the
   * content. This is the follow invariant: capture it before a data/layout
   * mutation and hand it to {@link followLiveEdge} afterwards.
   */
  get endDistanceVirtual(): number {
    return this.virtualTotal - this.virtAt(this._startIndex);
  }

  /**
   * Follow the live edge: re-establish the viewer's distance from the end
   * of the content as captured before bars were appended. For a pinned
   * viewer this equals the old scrollToEnd snap; for any other viewport it
   * preserves the custom margin / pan position instead of overriding it.
   *
   * Re-establishing the distance (rather than shifting by a delta) also
   * survives the transient index-mode clamp inside setTotalCount (the
   * virtual layout is cleared and only re-applied afterwards) and layout
   * rescales from a drifting median bar interval.
   *
   * Deliberately unclamped: a position that was legal before the append
   * stays legal after it (the boundary moves by the same span), and a
   * deliberately beyond-boundary viewport (setVisibleLogicalRange margin
   * wider than the overscroll pad) must keep its margin — clamping here
   * would erode it on the first tick.
   *
   * @param prevEndDistance - {@link endDistanceVirtual} captured BEFORE the mutation
   */
  followLiveEdge(prevEndDistance: number): void {
    this._startIndex = this.realAtVirt(this.virtualTotal - prevEndDistance);
    // Re-base an active grant onto the new resting position so a granted
    // margin keeps streaming with the market instead of eroding per tick.
    if (this._granted !== null) this._granted = this._startIndex;
  }

  /** Zoom around a pixel position (Google Maps style — anchor stays under cursor) */
  zoom(factor: number, anchorX?: number): void {
    // Event-fed inputs (wheel/pinch anchors are derived from browser
    // coordinates) must not poison the scale: a NaN reaching _startIndex
    // is permanent and unrecoverable from the UI. Ignore a non-finite
    // factor; fall back to the viewport center for a non-finite anchor.
    if (!Number.isFinite(factor)) return;
    // Compute anchor as a fractional index before zoom
    // indexToX: x = (index - startIndex + 0.5) * barSpacing
    // → index = x / barSpacing - 0.5 + startIndex
    const ax = anchorX !== undefined && Number.isFinite(anchorX) ? anchorX : this._width / 2;
    const anchorIndex = ax / this._barSpacing - 0.5 + this._startIndex;

    // Zoom-out minimum: 1px per bar, or less where the whole content needs
    // less, so zooming out always gets back to what fitContent() shows.
    // When the current spacing sits OUTSIDE [1, maxBarSpacing] (reachable via
    // setVisibleLogicalRange's exact-span policy), the bounds fold the current
    // value in so the first gesture moves continuously TOWARD the range —
    // a hard clamp would teleport to the boundary, inverting the gesture
    // direction (e.g. zoom-in at 800px/bar snapping out to 50px/bar).
    const fit = this._width > 0 ? this.fitSpacing : 1;
    const lo = Math.min(1, fit, this._barSpacing);
    const hi = Math.max(this._maxBarSpacing, this._barSpacing);
    const newSpacing = Math.max(lo, Math.min(hi, this._barSpacing * factor));
    // A slow trackpad or pinch sends many tiny steps, and each one counts. Only
    // a rounding error does not: a view animated to the limit may miss it by one.
    if (Math.abs(newSpacing - this._barSpacing) < 1e-6 * this._barSpacing) return;

    this._barSpacing = newSpacing;
    this.recalcVisibleCount();

    // After zoom, place startIndex so anchorIndex maps back to the same pixel ax
    // ax = (anchorIndex - newStart + 0.5) * newSpacing
    // → newStart = anchorIndex + 0.5 - ax / newSpacing
    this._startIndex = anchorIndex + 0.5 - ax / newSpacing;
    // The whole content just fits: show it from its first bar. At the 0.1px
    // floor it may not fit, and the anchor stays.
    if (newSpacing === fit && fit < 1 && fit > MIN_SPACING) this._startIndex = 0;
    this.clamp();
  }

  /** Set visible range by start/end index */
  setVisibleRange(start: number, end: number): void {
    const count = end - start;
    // No width to fit the range into: ignore it, as setVisibleLogicalRange
    // and fitContent do, rather than collapse the window (see recalcVisibleCount).
    if (count <= 0 || this._width <= 0) return;
    this._granted = null; // ordinary (data-bounded) range: release any grant
    this._barSpacing = Math.max(
      this._minBarSpacing,
      Math.min(this._maxBarSpacing, this._width / count),
    );
    this._visibleCount = Math.ceil(this._width / this._barSpacing);
    this._startIndex = start;
    this.clamp();
  }

  /** Bar spacing at which the whole content, with the right offset, just fits. */
  private get fitSpacing(): number {
    // virtualTotal, not totalCount: in a gap-expanded layout the content
    // spans more slots than there are bars, and each slot costs width.
    const slots = this.virtualTotal + this._rightOffset;
    return Math.max(MIN_SPACING, Math.min(this._maxBarSpacing, this._width / slots));
  }

  /** Fit all candles (plus the configured right offset) in view.
   *  barSpacing may go below 1px; the render pipeline remaps decimated
   *  candles to fill the canvas correctly in that case. */
  fitContent(): void {
    if (this._totalCount <= 0 || this._width <= 0) return;
    this._granted = null; // fitting to content releases any viewport grant
    this._barSpacing = this.fitSpacing;
    this.recalcVisibleCount();
    this._startIndex = 0;
  }

  /** Show from `startIndex` through the live edge, including the right offset. */
  setVisibleRangeToEnd(startIndex: number): void {
    if (this._totalCount - startIndex <= 0) return;
    // Count in virtual units: gaps between `startIndex` and the live edge
    // consume window slots too, or scrollToEnd would push the start bar
    // out of view by exactly the gap span. Use the raw offset: the
    // effective cap depends on visibleCount, which this call is about to
    // change — the destination window contains the full requested span,
    // so the blank-viewport cap cannot bind there.
    const count = this.virtualTotal + this._rightOffset - this.virtAt(startIndex);
    this.setVisibleRange(startIndex, startIndex + count);
    // setVisibleRange derives spacing from the count; scrollToEnd then
    // aligns the window exactly (and handles virtual-mode layouts).
    this.scrollToEnd();
  }

  /**
   * Visible range in logical (bar-index) units: `from` is the fractional
   * bar index at the left window edge, `to` the one at the right edge.
   * Unlike the time-based range, the values are NOT clamped to the data —
   * `to` past the last bar measures the empty space after it (a right
   * margin), and fractional parts measure partial bar visibility. The span
   * is the window's true fractional width (`width / barSpacing`), not the
   * integer-ceiled `visibleCount`, so a range set through
   * {@link setVisibleLogicalRange} reads back exactly.
   */
  getVisibleLogicalRange(): { from: number; to: number } {
    const from = this._startIndex;
    return { from, to: this.realAtVirt(this.virtAt(from) + this.windowSpan) };
  }

  /**
   * Set the visible range in logical (bar-index) units. Fractional values
   * and values beyond the data range are allowed — this is the one way to
   * express empty space past the last bar (or before the first) that the
   * time-based `setVisibleRange` cannot reach. The position is applied
   * without clamping; the next user scroll/zoom clamps as usual.
   *
   * The exact span wins over the interactive zoom limits: bar spacing is
   * derived directly from `width / span`, bounded only by the render
   * pipeline's 0.1px floor (the same floor `fitContent` uses — spans
   * wider than `width / 0.1` slots are capped there).
   *
   * Logical indices address the CURRENT candle array: they are shifted by
   * `maxCandles` trimming and invalidated by `setCandles`. Read-modify-set
   * synchronously; never persist them.
   */
  setVisibleLogicalRange(from: number, to: number): void {
    const span = this.virtAt(to) - this.virtAt(from);
    if (!(span > 0) || this._width <= 0) return;
    // A denormal-small span passes the > 0 check but overflows the
    // division to Infinity — refuse rather than poison the spacing.
    const spacing = Math.max(MIN_SPACING, this._width / span);
    if (!Number.isFinite(spacing)) return;
    this._barSpacing = spacing;
    this.recalcVisibleCount();
    this._startIndex = from;
    // Grant the requested resting position UNCONDITIONALLY — the grant is
    // the owner of "an explicit logical viewport is active", not merely
    // "the position is beyond ordinary bounds". A wide range starting at 0
    // or a viewport inside the overscroll pad must still block auto-refit
    // and rightOffset repositioning (D2/D3); within ordinary bounds the
    // envelope arithmetic is unchanged, and the FIRST gesture settle
    // dissolves an in-bounds grant via ratifySettledPosition().
    this._granted = from;
  }

  /** Set startIndex and barSpacing directly (used by animation frames).
   *  Deliberately unclamped: animations interpolate between positions their
   *  callers already validated, and range targets may sit intentionally
   *  beyond the scroll boundary (setVisibleLogicalRange) — clamping here
   *  would silently pull them back. Clamping is the entry points' job. */
  setImmediate(startIndex: number, barSpacing: number): void {
    this._barSpacing = Math.max(MIN_SPACING, barSpacing);
    this.recalcVisibleCount();
    this._startIndex = startIndex;
  }

  /** Set startIndex without clamping (used for rubber-band overscroll) */
  setStartIndexUnclamped(startIndex: number): void {
    this._startIndex = startIndex;
  }

  /** Candle body width (fraction of bar spacing) */
  get candleWidth(): number {
    return Math.max(1, this._barSpacing * 0.6);
  }

  private recalcVisibleCount(): void {
    // A zero-width data area (a container narrower than the price axis, or
    // resize(0, h)) has no window to measure: keep the last one, so the
    // logical range and the live-edge follow keep describing where the
    // viewer is, instead of collapsing to an empty window that no longer
    // counts as at the end.
    if (this._width > 0) this._visibleCount = Math.ceil(this._width / this._barSpacing);
  }

  /** Returns how far past the edge the viewport is (0 = within bounds).
   *  Negative = past left edge, positive = past right edge.
   *  Measured against the clamp envelope, so a granted logical-range
   *  position reads as 0 — the rubber band resists only movement BEYOND
   *  what the viewer legitimately holds. */
  get overscroll(): number {
    if (this._startIndex < this.allowedMin) return this._startIndex - this.allowedMin;
    if (this._startIndex > this.allowedMax) return this._startIndex - this.allowedMax;
    return 0;
  }

  /** Scroll without clamping (allows overscroll for bounce effect) */
  scrollByUnclamped(deltaBars: number): void {
    this._startIndex += deltaBars;
    // Soft clamp: allow overscroll beyond the envelope, with resistance
    const min = this.allowedMin;
    const max = this.allowedMax;
    if (this._startIndex < min) {
      this._startIndex = min + (this._startIndex - min) * 0.4; // Rubber-band resistance
    } else if (this._startIndex > max) {
      this._startIndex = max + (this._startIndex - max) * 0.4;
    }
  }

  /** Snap back to the nearest envelope edge (bounce-back after overscroll) */
  get clampedStartIndex(): number {
    return Math.max(this.allowedMin, Math.min(this.allowedMax, this._startIndex));
  }

  /**
   * Maximum ordinary startIndex. Total (never null): when all content
   * (plus margin) fits the viewport this is 0 — the left-aligned layout.
   */
  private get normalMaxStart(): number {
    if (this._totalCount <= 0) return 0;
    const virtTotal = this.virtualTotal;
    const offset = this.effectiveRightOffset();
    const span = this.windowSpan;
    if (span >= virtTotal + offset) return 0;
    // The scrollable empty space on the right is whichever is larger: the
    // 20% overscroll pad or the configured right offset — so the pinned
    // (scrollToEnd) position is always reachable without fighting clamp.
    // Both use the fractional span, as scrollToEndTarget does.
    const rightPad = Math.max(Math.ceil(this._visibleCount * 0.2), offset);
    const maxStartVirt = Math.max(0, virtTotal + rightPad - span);
    if (this._virt.length === 0) return maxStartVirt;
    return this.realAtVirt(maxStartVirt);
  }

  // ---- Clamp envelope --------------------------------------------------
  //
  // The ordinary scroll bounds are [0, normalMaxStart]. A position set
  // through setVisibleLogicalRange may legitimately sit OUTSIDE them (a
  // margin wider than the overscroll pad, or space before the first bar);
  // `_granted` records that resting position, and the effective bounds
  // become [min(0, granted), max(normalMaxStart, granted)]. The grant is
  // a ratification of where the viewer rests, not a persistent region:
  // it shrinks to the new resting position when a user gesture settles
  // (margins are consumable by interaction, re-creatable only via the
  // API — a one-way ratchet), is released entirely by fitContent /
  // scrollToEnd / setVisibleRange / setCandles, and is re-based by the
  // live-edge follow so streaming keeps a granted margin.

  /** Resting position granted by setVisibleLogicalRange (null = none).
   *  Non-null also for in-bounds positions: it doubles as the marker that
   *  an explicit logical viewport is active (D2/D3 protection). */
  private _granted: number | null = null;

  private get allowedMin(): number {
    return this._granted !== null ? Math.min(0, this._granted) : 0;
  }

  private get allowedMax(): number {
    const normal = this.normalMaxStart;
    return this._granted !== null ? Math.max(normal, this._granted) : normal;
  }

  /** True while an explicit logical-range viewport grant is active
   *  (in-bounds included — the grant marks "an explicit viewport is set",
   *  not "the position is beyond ordinary bounds"). */
  get hasViewportGrant(): boolean {
    return this._granted !== null;
  }

  /**
   * Ratify the current resting position as the clamp envelope: called
   * when a user gesture fully settles (pointer up without bounce, bounce
   * / inertia termination, each discrete keyboard step, wheel-session
   * expiry). Inside the ordinary bounds the grant dissolves; outside, it
   * shrinks to exactly where the viewer now rests.
   */
  ratifySettledPosition(): void {
    const s = this._startIndex;
    this._granted = s < 0 || s > this.normalMaxStart ? s : null;
  }

  /**
   * Get visible time range [t0, t1] if time data is available.
   */
  getVisibleTimeRange(): readonly [number, number] | null {
    if (this._candleTimes.length === 0) return null;
    const n = this._candleTimes.length;
    const start = Math.max(0, Math.min(n - 1, this.startIndex));
    const end = Math.max(0, Math.min(n - 1, this.endIndex - 1));
    if (end < start) return null;
    return [this._candleTimes[start], this._candleTimes[end]];
  }

  /**
   * Generate time ticks at wall-clock regular intervals. Requires prior
   * {@link setTimeProportional}. Tick times falling inside compressed session
   * gaps are skipped. Returns empty array when no time data is available.
   */
  getTimeTicks(stepMs: number): Array<{ time: number; x: number }> {
    if (this._candleTimes.length === 0 || stepMs <= 0) return [];
    const range = this.getVisibleTimeRange();
    if (!range) return [];
    const [t0, t1] = range;
    const out: Array<{ time: number; x: number }> = [];
    const first = Math.ceil(t0 / stepMs) * stepMs;
    for (let t = first; t <= t1; t += stepMs) {
      const x = this.timeToX(t);
      if (x !== null && x >= 0 && x <= this._width) {
        out.push({ time: t, x });
      }
    }
    return out;
  }

  /**
   * Generate date ticks at calendar-day boundaries in {@link timeZone} within the
   * visible range. Requires prior {@link setTimeProportional}.
   */
  getDateTicks(): Array<{ time: number; x: number }> {
    if (this._candleTimes.length === 0) return [];
    const times = this._candleTimes;
    const start = Math.max(0, this.startIndex);
    const end = Math.min(times.length - 1, this.endIndex - 1);
    if (end < start) return [];
    const out: Array<{ time: number; x: number }> = [];
    let prevKey = start > 0 ? dayKey(times[start - 1], this.timeZone) : -1;
    for (let i = start; i <= end; i++) {
      const key = dayKey(times[i], this.timeZone);
      if (key !== prevKey) {
        out.push({ time: times[i], x: this.indexToX(i) });
        prevKey = key;
      }
    }
    return out;
  }

  /** Median bar interval in ms (0 if time data not available). */
  get medianBarIntervalMs(): number {
    if (this._candleTimes.length === 0) return 0;
    return this.medianMsHeuristic();
  }

  private clamp(): void {
    if (this._totalCount <= 0) {
      this._startIndex = 0;
      return;
    }
    // Clamp into the envelope, not the ordinary bounds: a granted
    // logical-range position (including one preserved across the
    // transient relayout inside setTotalCount) must survive clamping.
    // normalMaxStart compares in virtual units, so gap-expanded layouts
    // clamp consistently, and the all-fits regime yields [min(0,g), max(0,g)]
    // — a granted both-sides margin moves bar-by-bar instead of snapping.
    this._startIndex = Math.max(this.allowedMin, Math.min(this.allowedMax, this._startIndex));
  }
}

// ============================================
// PriceScale
// ============================================

/**
 * Maps price values to y-pixel positions within a pane.
 * Supports linear and logarithmic scaling. ("percent" is accepted by the
 * ScaleMode type but is not yet implemented and currently renders as linear.)
 */
export class PriceScale {
  private _mode: ScaleMode = "linear";
  private _min = 0;
  private _max = 100;
  private _ticksCacheKey = "";
  private _ticksCache: number[] = [];
  private _height = 0;
  /** Cached log values — recomputed only when _min/_max change */
  private _logMin = 0;
  private _logMax = 0;
  /** Padding fraction for auto-range (e.g., 0.05 = 5% padding) */
  private _padding = 0.05;
  /** Fixed range override */
  private _fixedRange: [number, number] | null = null;

  get mode(): ScaleMode {
    return this._mode;
  }

  get min(): number {
    return this._min;
  }

  get max(): number {
    return this._max;
  }

  get height(): number {
    return this._height;
  }

  setMode(mode: ScaleMode): void {
    this._mode = mode;
    this._updateLogCache();
  }

  setHeight(height: number): void {
    this._height = height;
  }

  setFixedRange(range: [number, number] | null): void {
    this._fixedRange = range;
  }

  /**
   * Update data range from visible candles/series.
   *
   * @param topInset - Pixels to keep free above `max`, for text drawn there
   *   (at most half the pane). A fixed range is used as it is.
   */
  setDataRange(min: number, max: number, topInset = 0): void {
    if (this._fixedRange) {
      this._min = this._fixedRange[0];
      this._max = this._fixedRange[1];
      this._updateLogCache();
      return;
    }

    // A non-finite bound (a bad value that slipped past the range
    // reducers) would map every price to NaN and blank the pane. Keeping only
    // the finite bound is no better: it collapses the range to a sliver
    // around that bound and draws everything off-scale. Keep the current
    // range instead.
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    let lo = min;
    let hi = max;
    if (lo > hi) [lo, hi] = [hi, lo];
    if (lo === hi) {
      // Avoid a zero-height range. Widen additively around the value: a
      // multiplicative widening does nothing at 0 and inverts the axis for a
      // negative value.
      const eps = Math.abs(lo) * 0.01 || 1;
      lo -= eps;
      hi += eps;
    }

    const inset = this._height > 0 ? Math.min(topInset / this._height, 0.5) : 0;
    if (this._mode === "log" && lo > 0) {
      // Pad by a share of the log range: a linear pad of a range spanning
      // decades drives the bottom below zero, which the log floor turns
      // into ten-odd empty decades under the data.
      const pad = (hi / lo) ** this._padding;
      this._min = lo / pad;
      this._max = Math.max(hi * pad, this._min * (hi / this._min) ** (1 / (1 - inset)));
    } else {
      const pad = (hi - lo) * this._padding;
      this._min = lo - pad;
      this._max = Math.max(hi + pad, this._min + (hi - this._min) / (1 - inset));
    }
    this._updateLogCache();
  }

  private _updateLogCache(): void {
    if (this._mode === "log") {
      this._logMin = Math.log(Math.max(this._min, 1e-10));
      this._logMax = Math.log(Math.max(this._max, 1e-10));
    }
  }

  /** Price to y pixel (0 = top of pane) */
  priceToY(price: number): number {
    if (this._height <= 0) return 0;
    // `Math.max(NaN, x)` is `NaN`, so the existing 1e-10 floor doesn't
    // protect against a non-finite input price — the resulting NaN
    // would propagate through every downstream pixel coordinate.
    // Return NaN explicitly so callers that already guard finite
    // results keep their existing semantics; non-guarded callers
    // would have produced NaN here regardless.
    if (!Number.isFinite(price)) return Number.NaN;

    let normalized: number;
    if (this._mode === "log") {
      const logPrice = Math.log(Math.max(price, 1e-10));
      normalized = (logPrice - this._logMin) / (this._logMax - this._logMin || 1);
    } else {
      normalized = (price - this._min) / (this._max - this._min || 1);
    }

    // Invert: higher price = lower y
    return this._height * (1 - normalized);
  }

  /** Y pixel to price */
  yToPrice(y: number): number {
    if (this._height <= 0) return this._min;

    const normalized = 1 - y / this._height;

    if (this._mode === "log") {
      return Math.exp(this._logMin + normalized * (this._logMax - this._logMin));
    }

    return this._min + normalized * (this._max - this._min);
  }

  /** Generate nice tick values for the y-axis (memoized per min/max/maxTicks) */
  getTicks(maxTicks = 6): number[] {
    const key = `${this._mode}:${this._min}:${this._max}:${maxTicks}`;
    // Return a copy on a cache hit as well: the array is public (PriceScale is
    // exported from the headless entry), and a caller mutating the cached one
    // would corrupt every later frame's ticks.
    if (key === this._ticksCacheKey) return [...this._ticksCache];

    const range = this._max - this._min;
    if (range <= 0) {
      this._ticksCacheKey = key;
      this._ticksCache = [];
      return [];
    }

    const logTicks = this._mode === "log" ? logScaleTicks(this._min, this._max, maxTicks) : [];
    if (logTicks.length >= 2) {
      this._ticksCacheKey = key;
      this._ticksCache = logTicks;
      return [...logTicks];
    }

    const rawStep = range / maxTicks;
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const normalized = rawStep / magnitude;

    let niceStep: number;
    if (normalized <= 1.5) niceStep = 1;
    else if (normalized <= 3.5) niceStep = 2;
    else if (normalized <= 7.5) niceStep = 5;
    else niceStep = 10;
    niceStep *= magnitude;

    const ticks: number[] = [];
    // Compute ticks as integer multiples of `niceStep` rather than
    // accumulating `v += niceStep` in a loop. Accumulating drifts
    // after several iterations — what should be exactly 0 lands at
    // ~1e-16, which then formats as "0.00000000" because
    // `autoFormatPrice` enters its smallest-magnitude branch.
    //
    // The ceil/floor handle the lower / upper boundary respectively.
    // A small upward tolerance is applied only on the upper bound
    // because `max - n*niceStep` can land at `n - ε` even when the
    // mathematical answer is `n` exactly, and a naive `Math.floor`
    // would then drop the visible top tick. The lower bound is NOT
    // tolerated downward — that would generate ticks below `min`
    // for ranges whose endpoints are only near a step boundary.
    const startMul = Math.ceil(this._min / niceStep);
    const maxMul = Math.floor(this._max / niceStep + 1e-9);
    for (let m = startMul; m <= maxMul; m++) {
      const v = m * niceStep;
      // Defensive bounds: floating-point multiplication may push the
      // computed value just outside the actual [min, max] range.
      if (v < this._min - 1e-12 || v > this._max + 1e-12) continue;
      ticks.push(v);
    }

    this._ticksCacheKey = key;
    this._ticksCache = ticks;
    return [...ticks];
  }
}

/**
 * Ticks for a log axis: the 1–9 multiples of each power of ten, then 1/2/5,
 * then powers of ten alone, the first set with at most `maxTicks`. Every
 * tick is labelled, so the ticks themselves are thinned rather than their
 * labels. Over more decades than that, every k-th power on multiples of k
 * (1, 100, 10K …), so the marks stay put as the range moves, or from the
 * first power when that leaves fewer than two.
 * Empty for a range that is not positive; a range inside one decade can
 * yield fewer than two, and the caller falls back to linear ticks.
 */
function logScaleTicks(min: number, max: number, maxTicks: number): number[] {
  if (!(min > 0)) return [];
  const lo = Math.floor(Math.log10(min));
  const hi = Math.floor(Math.log10(max));
  const pick = (mults: number[], from: number, every: number) => {
    const ticks: number[] = [];
    for (let e = from; e <= hi; e += every) {
      for (const m of mults) {
        // `m / 10 ** -e` keeps 0.03 exact where `m * 10 ** -2` drifts.
        const v = e < 0 ? m / 10 ** -e : m * 10 ** e;
        if (v >= min && v <= max) ticks.push(v);
      }
    }
    return ticks;
  };
  for (const mults of [
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 2, 5],
  ]) {
    const ticks = pick(mults, lo, 1);
    if (ticks.length <= maxTicks) return ticks;
  }
  // Ends: once `every` passes the decade count, at most one tick is left.
  for (let every = 1; ; every++) {
    const ticks = pick([1], Math.ceil(lo / every) * every, every);
    if (ticks.length <= maxTicks) {
      return ticks.length > 1 ? ticks : pick([1], Math.ceil(Math.log10(min) - 1e-9), every);
    }
  }
}
