/**
 * The indicators that are on, without any DOM: which rows are on, their
 * parameters, and the copies. The sidebar draws this state and the callbacks
 * put it on the chart.
 *
 * - Primary instance: the row itself. Its snapshotName is the preset id, or
 *   that of the copy the row took over (see `setPrimary`).
 * - Extra instances: created via the "+" button next to each row (while the
 *   row is off, "+" turns it on instead, unless a copy has its params). Each extra
 *   gets an auto-generated snapshotName (`${presetId}#${n}`) so the chart can
 *   hold SMA(5) and SMA(25) simultaneously. Extras are removed via their own
 *   pill in the active bar (independent lifecycle from the primary).
 */

import type { IndicatorCategory, ParamSchema } from "trendcraft";
import { copyParams, isValidParam } from "./param-input";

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
   * instances already on. Without it `copyParams` picks them.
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
  /** Toggle the primary instance for this preset. */
  onToggle: (
    id: string,
    active: boolean,
    params: Record<string, unknown>,
    snapshotName: string,
  ) => boolean;
  /** Change params for the primary instance (only fires if active). */
  onParamChange: (id: string, params: Record<string, unknown>, snapshotName: string) => boolean;
  /**
   * Add an extra instance with an explicit snapshotName. "+" tries several
   * params until one is accepted, so a rejection is not reported here.
   */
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
  /**
   * snapshotNames of the primary instances that were copies before. Kept while
   * the row is off, as a signal may be drawing on the pane of that name.
   */
  const adoptedNames = new Map<string, string>();
  const primaryName = (id: string) => adoptedNames.get(id) ?? id;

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

  const equalParams = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    JSON.stringify(a) === JSON.stringify(b);

  /**
   * Turn the primary instance on or off; it stays off if its params are
   * rejected. If a copy has the same params the row takes that copy over as
   * it is, so that the line is not drawn twice.
   */
  function setPrimary(id: string, active: boolean): void {
    if (!active) {
      activeIds.delete(id);
      callbacks.onToggle(id, false, getParams(id), primaryName(id));
      return;
    }
    const copy = [...extraInstances.values()].find(
      (ex) => ex.presetId === id && equalParams(ex.params, getParams(id)),
    );
    if (copy) {
      extraInstances.delete(copy.snapshotName);
      adoptedNames.set(id, copy.snapshotName);
      activeIds.add(id);
    } else if (callbacks.onToggle(id, true, getParams(id), primaryName(id))) {
      activeIds.add(id);
    }
  }

  /**
   * The "+" button. While the row is off it turns the row on, unless a copy
   * has the row's params. Otherwise it adds a copy with params of its own.
   */
  function addInstance(entry: SidebarEntry): void {
    const params = getParams(entry.id);
    const existing = [...extraInstances.values()]
      .filter((ex) => ex.presetId === entry.id)
      .map((ex) => ex.params);
    const same = entry.sameParams ?? equalParams;
    if (!activeIds.has(entry.id) && !existing.some((p) => same(p, params))) {
      setPrimary(entry.id, true);
      return;
    }
    if (activeIds.has(entry.id)) existing.push(params);
    const used = new Set(existing.map((p) => JSON.stringify(p)));
    const candidates = entry.extraParams
      ? [entry.extraParams(params, existing)]
      : copyParams(entry.params, params, (p) => used.has(JSON.stringify(p)));
    for (const candidate of candidates)
      if (addCopy({ presetId: entry.id, params: candidate })) return;
    console.warn(`${entry.id}: found no params to add another copy with`);
  }

  /** Add a copy; its snapshotName, or null if its params are rejected. */
  function addCopy(copy: Omit<ExtraInstance, "snapshotName">): string | null {
    const snapshotName = nextExtraKey(copy.presetId);
    const extra: ExtraInstance = { ...copy, snapshotName };
    if (!callbacks.onAddExtra(extra)) return null;
    extraInstances.set(snapshotName, extra);
    return snapshotName;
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
    if (callbacks.onParamChange(entry.id, getParams(entry.id), primaryName(entry.id))) return true;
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
    return addCopy({ presetId, params, paletteColor: true });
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
