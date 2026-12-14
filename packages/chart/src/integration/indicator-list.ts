/**
 * Indicator lists for the React and Vue wrappers. Entries are matched by
 * identity: an entry still in the list keeps its series; entries that left
 * are removed and new ones added at the end. A new entry in the place of
 * one that left is a recomputed indicator: it takes over that entry's
 * place, in the series order and, when both have a pane of their own, the
 * pane's position and height. Nothing else moves.
 *
 * Only the wrappers use this, so it reaches into the chart rather than
 * adding to the chart's own code.
 *
 * @internal
 */

import type { DataLayer, InternalSeries } from "../core/data-layer";
import type { LayoutEngine } from "../core/layout";
import type { SeriesHandle } from "../core/types";

/** The parts of a chart this module moves things in */
type ChartInternals = {
  _data?: DataLayer;
  _layout?: LayoutEngine;
  _needsRender?: boolean;
  _legendOverlay?: { update(series: InternalSeries[]): void } | null;
  _legendSeries?: () => InternalSeries[];
};

/**
 * Bring `handles` (entry → series) from the list `prev` to `list`, adding
 * a series with `add`.
 */
export function applyIndicatorList<E>(
  chart: object,
  prev: readonly E[],
  list: readonly E[],
  handles: Map<E, SeriesHandle>,
  add: (entry: E) => SeriesHandle,
): void {
  const next = new Set(list);
  // A new entry at the index of an entry that left replaces it
  const replaced = new Map<E, E>();
  list.forEach((entry, i) => {
    const old = prev[i];
    if (handles.has(entry) || replaced.has(entry)) return;
    if (old !== undefined && !next.has(old) && handles.has(old)) replaced.set(entry, old);
  });
  const replacing = new Set(replaced.values());
  for (const [entry, h] of handles) {
    if (!next.has(entry) && !replacing.has(entry)) {
      h.remove();
      handles.delete(entry);
    }
  }
  for (const entry of next) {
    if (handles.has(entry)) continue;
    const old = replaced.get(entry);
    const oldHandle = old === undefined ? undefined : handles.get(old);
    if (old === undefined || !oldHandle) {
      handles.set(entry, add(entry));
      continue;
    }
    handles.delete(old);
    handles.set(
      entry,
      replaceSeries(chart, oldHandle, () => add(entry)),
    );
  }
}

/** Remove `old`, add a series with `add`, and put it in `old`'s place. */
function replaceSeries(chart: object, old: SeriesHandle, add: () => SeriesHandle): SeriesHandle {
  const c = chart as ChartInternals;
  const data = c._data as unknown as { _series?: Map<string, InternalSeries> } | undefined;
  const series = data?._series;
  const panes = c._layout?.config.panes;
  if (!series || !panes) {
    old.remove();
    return add();
  }
  const slot = [...series.keys()].indexOf(old.id);
  const oldPaneId = series.get(old.id)?.paneId;
  const paneSlot = panes.findIndex((p) => p.id === oldPaneId);
  const oldFlex = panes[paneSlot]?.flex;
  const panesBefore = new Set(panes.map((p) => p.id));

  old.remove();
  const handle = add();
  const s = series.get(handle.id);
  if (!s || slot < 0) return handle;

  const entries = [...series.values()].filter((x) => x !== s);
  entries.splice(slot, 0, s);
  data._series = new Map(entries.map((x) => [x.id, x]));

  // A pane created for the new series takes the place and height of the
  // pane that went with the old one
  const layoutPanes = c._layout?.config.panes ?? [];
  const at = layoutPanes.findIndex((p) => p.id === s.paneId);
  if (
    paneSlot > 0 &&
    at >= 0 &&
    !panesBefore.has(s.paneId) &&
    !layoutPanes.some((p) => p.id === oldPaneId)
  ) {
    const [pane] = layoutPanes.splice(at, 1);
    if (oldFlex !== undefined) pane.flex = oldFlex;
    layoutPanes.splice(Math.min(paneSlot, layoutPanes.length), 0, pane);
    (c._layout as unknown as { recompute(): void }).recompute();
  }
  (data as unknown as { markDirty(): void }).markDirty();
  c._needsRender = true;
  if (c._legendSeries) c._legendOverlay?.update(c._legendSeries());
  return handle;
}
