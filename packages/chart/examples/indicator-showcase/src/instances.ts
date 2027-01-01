/**
 * The indicators that are on, without any DOM: which rows are on, their
 * parameters, and the copies. The sidebar draws this state and the callbacks
 * put it on the chart.
 *
 * - Primary instance: the row itself. Its snapshotName matches the preset's
 *   own default (e.g. `"sma20"`).
 * - Extra instances: created via the "+" button next to each row (while the
 *   row is off, "+" turns it on instead, unless a copy has its params). Each extra
 *   gets an auto-generated snapshotName (`${presetId}#${n}`) so the chart can
 *   hold SMA(5) and SMA(25) simultaneously. Extras are removed via their own
 *   pill in the active bar (independent lifecycle from the primary).
 */

import type { IndicatorCategory, ParamSchema } from "trendcraft";
import { bumpUntilUnique, isValidParam } from "./param-input";

/** Sidebar entry derived from IndicatorPreset */
export type SidebarEntry = {
  id: string;
  shortName: string;
  name: string;
  description: string;
  category: IndicatorCategory;
  overlay: boolean;
  params: ParamSchema[];
  /**
   * Small tag on the row (for example "intraday" for items that need
   * intraday data), with a tooltip that says why.
   */
  tag?: { text: string; title: string };
  /** Line shown under the parameter fields, from the current params. */
  hint?: (params: Record<string, unknown>) => string;
  /**
   * Params for a new "+" copy, from the form's params and those of the
   * instances already on. Without it the first number is bumped until the
   * params differ from every instance's.
   */
  extraParams?: (
    params: Record<string, unknown>,
    existing: readonly Record<string, unknown>[],
  ) => Record<string, unknown>;
  /** Whether two sets of params draw the same thing. Without it they must be equal. */
  sameParams?: (a: Record<string, unknown>, b: Record<string, unknown>) => boolean;
};

/** A copy of an indicator, next to the instance its row stands for. */
export type ExtraInstance = {
  presetId: string;
  snapshotName: string;
  params: Record<string, unknown>;
  /**
   * Take the next colour of the chart's palette, like a primary instance,
   * instead of a "+" copy colour (set for copies added through `addExtra`).
   */
  paletteColor?: boolean;
};

/**
 * Callbacks that add or change an indicator return whether it was applied.
 * `false` means the indicator rejected the params (for example a fast period
 * not below the slow one), and the sidebar puts its own state back.
 */
export type SidebarCallbacks = {
  /** Toggle the primary (default-snapshotName) instance for this preset. */
  onToggle: (id: string, active: boolean, params: Record<string, unknown>) => boolean;
  /** Change params for the primary instance (only fires if active). */
  onParamChange: (id: string, params: Record<string, unknown>) => boolean;
  /** Add an extra instance with an explicit snapshotName. */
  onAddExtra: (extra: ExtraInstance) => boolean;
  /** Remove an extra instance by its snapshotName. */
  onRemoveExtra: (snapshotName: string) => void;
  /** Change params of an extra instance by its snapshotName. */
  onChangeExtraParams: (extra: ExtraInstance) => boolean;
};

export type Instances = ReturnType<typeof createInstances>;

export function createInstances(catalog: readonly SidebarEntry[], callbacks: SidebarCallbacks) {
  const activeIds = new Set<string>();
  const currentParams = new Map<string, Record<string, unknown>>();
  const extraInstances = new Map<string, ExtraInstance>();
  const extraCounters = new Map<string, number>();

  // Initialize default params
  for (const entry of catalog) {
    const defaults: Record<string, unknown> = {};
    for (const p of entry.params) {
      defaults[p.key] = p.default;
    }
    currentParams.set(entry.id, defaults);
  }

  function getParams(id: string): Record<string, unknown> {
    return { ...(currentParams.get(id) ?? {}) };
  }

  function nextExtraKey(presetId: string): string {
    const n = (extraCounters.get(presetId) ?? 1) + 1;
    extraCounters.set(presetId, n);
    return `${presetId}#${n}`;
  }

  /** Turn the primary instance on or off; it stays off if its params are rejected. */
  function setPrimary(id: string, active: boolean): void {
    if (active) activeIds.add(id);
    else activeIds.delete(id);
    if (!callbacks.onToggle(id, active, getParams(id))) activeIds.delete(id);
  }

  /**
   * The "+" button. While the row is off it turns the row on: a copy with the
   * row's own params would look the same as the row once that is on too.
   */
  function addInstance(entry: SidebarEntry): void {
    const own = getParams(entry.id);
    const same = entry.sameParams ?? ((a, b) => JSON.stringify(a) === JSON.stringify(b));
    const taken = [...extraInstances.values()].some(
      (ex) => ex.presetId === entry.id && same(ex.params, own),
    );
    if (!activeIds.has(entry.id) && !taken) {
      setPrimary(entry.id, true);
      return;
    }
    const params = differentiateParams(entry, getParams(entry.id));
    const snapshotName = nextExtraKey(entry.id);
    const extra: ExtraInstance = { presetId: entry.id, snapshotName, params };
    extraInstances.set(snapshotName, extra);
    if (!callbacks.onAddExtra(extra)) extraInstances.delete(snapshotName);
  }

  /** Params for a new "+" instance that differ from every existing one. */
  function differentiateParams(
    entry: SidebarEntry,
    params: Record<string, unknown>,
  ): Record<string, unknown> {
    const existing: Record<string, unknown>[] = [];
    if (activeIds.has(entry.id)) existing.push(getParams(entry.id));
    for (const ex of extraInstances.values()) {
      if (ex.presetId === entry.id) existing.push(ex.params);
    }
    if (entry.extraParams) return entry.extraParams(params, existing);
    return bumpUntilUnique(
      entry.params,
      params,
      existing.map((p) => JSON.stringify(p)),
    );
  }

  /**
   * Set one parameter of a primary instance. An out-of-range value, or one
   * the indicator rejects, leaves the previous value in place (false).
   */
  function applyParam(entry: SidebarEntry, p: ParamSchema, val: number): boolean {
    const paramMap = currentParams.get(entry.id);
    if (!paramMap || !isValidParam(p, val)) return false;
    const previous = paramMap[p.key];
    paramMap[p.key] = val;
    if (!activeIds.has(entry.id)) return true;
    if (callbacks.onParamChange(entry.id, getParams(entry.id))) return true;
    // Rejected by the indicator: keep the values it still runs with
    paramMap[p.key] = previous;
    return false;
  }

  /** Set one parameter of a copy; an invalid or rejected value leaves it as it was. */
  function applyExtraParam(extra: ExtraInstance, p: ParamSchema, val: number): void {
    if (!isValidParam(p, val)) return;
    const previous = extra.params;
    extra.params = { ...extra.params, [p.key]: val };
    if (!callbacks.onChangeExtraParams(extra)) extra.params = previous;
  }

  /** Add a copy with exactly these params; its snapshotName, or null if rejected. */
  function addExtra(presetId: string, params: Record<string, unknown>): string | null {
    const snapshotName = nextExtraKey(presetId);
    const extra: ExtraInstance = { presetId, snapshotName, params, paletteColor: true };
    extraInstances.set(snapshotName, extra);
    if (callbacks.onAddExtra(extra)) return snapshotName;
    extraInstances.delete(snapshotName);
    return null;
  }

  function removeExtra(snapshotName: string): void {
    if (extraInstances.delete(snapshotName)) callbacks.onRemoveExtra(snapshotName);
  }

  return {
    isActive: (id: string): boolean => activeIds.has(id),
    /** Ids of the rows that are on, in the order they were turned on. */
    activeIds: activeIds as ReadonlySet<string>,
    extras: (): Iterable<ExtraInstance> => extraInstances.values(),
    getParams,
    setPrimary,
    addInstance,
    applyParam,
    applyExtraParam,
    addExtra,
    removeExtra,
    /** Mark these rows as on without adding or removing anything. */
    setActiveIds(ids: Iterable<string>): void {
      activeIds.clear();
      for (const id of ids) activeIds.add(id);
    },
  };
}
