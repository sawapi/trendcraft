/**
 * SMC Adapter — Converts trendcraft core SMC indicator output into SmcState.
 *
 * All functions are duck-typed (no core dependency).
 * They accept DataPoint<unknown>[] and extract the relevant fields.
 */

import { barIndexOnChart } from "../core/align-to-candles";
import type { DataLayer } from "../core/data-layer";
import type { DataPoint } from "../core/types";
import type { SmcLevel, SmcMarker, SmcState, SmcZone } from "./smc-layer";

// ---- Helpers ----

function has<K extends string>(obj: unknown, key: K): obj is Record<K, unknown> {
  return typeof obj === "object" && obj !== null && key in obj;
}

function asArray(val: unknown): unknown[] {
  return Array.isArray(val) ? val : [];
}

/** `obj[key]` when it is a number: the time of a bar, which places it on the chart. */
function timeOf(obj: unknown, key: string): number | undefined {
  const val = has(obj, key) ? obj[key] : undefined;
  return typeof val === "number" ? val : undefined;
}

// ---- Order Blocks ----

/**
 * Extract SmcZone[] from orderBlock() output.
 * Uses the last bar's activeOrderBlocks + all bars' mitigatedThisBar.
 */
export function extractOrderBlocks(data: readonly DataPoint<unknown>[]): SmcZone[] {
  const zones: SmcZone[] = [];
  const seen = new Set<string>();

  // Collect mitigated blocks from all bars
  for (const point of data) {
    const val = point.value;
    if (!has(val, "mitigatedThisBar")) continue;
    for (const ob of asArray(val.mitigatedThisBar)) {
      if (!has(ob, "high") || !has(ob, "low") || !has(ob, "startIndex") || !has(ob, "type"))
        continue;
      const key = `${ob.type}-${ob.startIndex}-${ob.high}-${ob.low}`;
      if (seen.has(key)) continue;
      seen.add(key);
      zones.push({
        type: ob.type as "bullish" | "bearish",
        high: ob.high as number,
        low: ob.low as number,
        startIndex: ob.startIndex as number,
        endIndex: has(ob, "mitigatedIndex") ? (ob.mitigatedIndex as number) : null,
        startTime: timeOf(ob, "startTime"),
        endTime: timeOf(ob, "mitigatedTime"),
        strength: has(ob, "strength") ? (ob.strength as number) : 50,
        mitigated: true,
      });
    }
  }

  // Active blocks from last bar
  const lastVal = data.length > 0 ? data[data.length - 1].value : null;
  if (has(lastVal, "activeOrderBlocks")) {
    for (const ob of asArray(lastVal.activeOrderBlocks)) {
      if (!has(ob, "high") || !has(ob, "low") || !has(ob, "startIndex") || !has(ob, "type"))
        continue;
      const key = `${ob.type}-${ob.startIndex}-${ob.high}-${ob.low}`;
      if (seen.has(key)) continue;
      seen.add(key);
      zones.push({
        type: ob.type as "bullish" | "bearish",
        high: ob.high as number,
        low: ob.low as number,
        startIndex: ob.startIndex as number,
        endIndex: null,
        startTime: timeOf(ob, "startTime"),
        strength: has(ob, "strength") ? (ob.strength as number) : 50,
        mitigated: false,
      });
    }
  }

  return zones;
}

// ---- Fair Value Gaps ----

/**
 * Extract SmcZone[] from fairValueGap() output.
 * Uses the last bar's active FVGs + all bars' filledFvgs.
 */
export function extractFvgZones(data: readonly DataPoint<unknown>[]): SmcZone[] {
  const zones: SmcZone[] = [];
  const seen = new Set<string>();

  // Collect filled FVGs from all bars
  for (const point of data) {
    const val = point.value;
    if (!has(val, "filledFvgs")) continue;
    for (const fvg of asArray(val.filledFvgs)) {
      if (!has(fvg, "high") || !has(fvg, "low") || !has(fvg, "startIndex") || !has(fvg, "type"))
        continue;
      const key = `fvg-${fvg.type}-${fvg.startIndex}-${fvg.high}-${fvg.low}`;
      if (seen.has(key)) continue;
      seen.add(key);
      zones.push({
        type: fvg.type as "bullish" | "bearish",
        high: fvg.high as number,
        low: fvg.low as number,
        startIndex: fvg.startIndex as number,
        endIndex: has(fvg, "filledIndex") ? (fvg.filledIndex as number) : null,
        startTime: timeOf(fvg, "startTime"),
        endTime: timeOf(fvg, "filledTime"),
        strength: 30,
        mitigated: true, // filled = mitigated
      });
    }
  }

  // Active FVGs from last bar
  const lastVal = data.length > 0 ? data[data.length - 1].value : null;
  if (lastVal) {
    const activeFvgs = [
      ...asArray(has(lastVal, "activeBullishFvgs") ? lastVal.activeBullishFvgs : []),
      ...asArray(has(lastVal, "activeBearishFvgs") ? lastVal.activeBearishFvgs : []),
    ];
    for (const fvg of activeFvgs) {
      if (!has(fvg, "high") || !has(fvg, "low") || !has(fvg, "startIndex") || !has(fvg, "type"))
        continue;
      const key = `fvg-${fvg.type}-${fvg.startIndex}-${fvg.high}-${fvg.low}`;
      if (seen.has(key)) continue;
      seen.add(key);
      zones.push({
        type: fvg.type as "bullish" | "bearish",
        high: fvg.high as number,
        low: fvg.low as number,
        startIndex: fvg.startIndex as number,
        endIndex: null,
        startTime: timeOf(fvg, "startTime"),
        strength: 60,
        mitigated: false,
      });
    }
  }

  return zones;
}

// ---- Liquidity Sweeps ----

/**
 * Extract SmcMarker[] from liquiditySweep() output.
 * Creates markers for bars where isSweep === true.
 */
export function extractSweepMarkers(data: readonly DataPoint<unknown>[]): SmcMarker[] {
  const markers: SmcMarker[] = [];

  for (let i = 0; i < data.length; i++) {
    const val = data[i].value;
    if (!has(val, "isSweep") || val.isSweep !== true) continue;
    if (!has(val, "sweep") || !val.sweep) continue;

    const sweep = val.sweep;
    if (!has(sweep, "type") || !has(sweep, "sweepExtreme")) continue;

    markers.push({
      type: sweep.type as "bullish" | "bearish",
      index: has(sweep, "sweepIndex") ? (sweep.sweepIndex as number) : i,
      time: has(sweep, "sweepIndex") ? timeOf(sweep, "sweepTime") : data[i].time,
      price: sweep.sweepExtreme as number,
      label: "Sweep",
      level: has(sweep, "sweptLevel") ? (sweep.sweptLevel as number) : undefined,
      levelIndex: has(sweep, "sweptLevelIndex") ? (sweep.sweptLevelIndex as number) : undefined,
      levelTime: timeOf(sweep, "sweptLevelTime"),
    });
  }

  return markers;
}

// ---- Break of Structure ----

/**
 * Extract SmcLevel[] from breakOfStructure() or changeOfCharacter() output.
 * Creates levels at bars where bullishBos or bearishBos is true. Both indicators
 * return the same `BosValue` shape — `changeOfCharacter` only emits on trend-
 * reversing breaks, so the caller chooses which feed to pass in.
 */
export function extractBosLevels(
  data: readonly DataPoint<unknown>[],
  label: "BOS" | "CHoCH" = "BOS",
): SmcLevel[] {
  const levels: SmcLevel[] = [];

  for (let i = 0; i < data.length; i++) {
    const val = data[i].value;
    if (typeof val !== "object" || val === null) continue;
    const rec = val as Record<string, unknown>;

    const isBullish = rec.bullishBos === true;
    const isBearish = rec.bearishBos === true;
    if (!isBullish && !isBearish) continue;

    if (rec.brokenLevel === null || rec.brokenLevel === undefined) continue;

    levels.push({
      type: isBullish ? "bullish" : "bearish",
      price: rec.brokenLevel as number,
      startIndex: i,
      endIndex: null,
      startTime: data[i].time,
      label,
    });
  }

  return levels;
}

// ---- Composite builder ----

/**
 * Build SmcState from multiple indicator outputs.
 * `bos` and `choch` levels are merged in the output; they share a render
 * path but are labeled differently ("BOS" vs "CHoCH") for visual clarity.
 */
export function buildSmcState(sources: {
  orderBlocks?: readonly DataPoint<unknown>[];
  fvgs?: readonly DataPoint<unknown>[];
  sweeps?: readonly DataPoint<unknown>[];
  bos?: readonly DataPoint<unknown>[];
  choch?: readonly DataPoint<unknown>[];
}): SmcState {
  const bosLevels = sources.bos ? extractBosLevels(sources.bos, "BOS") : [];
  const chochLevels = sources.choch ? extractBosLevels(sources.choch, "CHoCH") : [];
  return {
    orderBlocks: sources.orderBlocks ? extractOrderBlocks(sources.orderBlocks) : [],
    fvgZones: sources.fvgs ? extractFvgZones(sources.fvgs) : [],
    sweepMarkers: sources.sweeps ? extractSweepMarkers(sources.sweeps) : [],
    bosLevels: [...bosLevels, ...chochLevels],
  };
}

// ---- Placement on the chart ----

const placed = new WeakMap<SmcState, { layer: DataLayer; version: number; state: SmcState }>();

/**
 * `state` with its bar indices on the chart's candles: an item with a time
 * goes to the candle with that time, and is left out when no candle has it.
 * Items without a time keep their indices. A BOS on the same line as a CHoCH
 * is left out. Cached until the chart's data
 * changes.
 */
export function placeSmcState(state: SmcState, dataLayer: DataLayer): SmcState {
  const hit = placed.get(state);
  if (hit && hit.layer === dataLayer && hit.version === dataLayer.version) return hit.state;
  const at = (index: number, time: number | null | undefined) =>
    barIndexOnChart(index, time, dataLayer);
  const span = <T extends SmcZone | SmcLevel>(item: T): T[] => {
    const startIndex = at(item.startIndex, item.startTime);
    const endIndex = item.endIndex === null ? null : at(item.endIndex, item.endTime);
    return startIndex < 0 || (endIndex !== null && endIndex < 0)
      ? []
      : [{ ...item, startIndex, endIndex }];
  };
  const lineOf = (l: SmcLevel) => `${l.type}|${l.price}|${l.startIndex}|${l.endIndex}`;
  const levels = state.bosLevels.flatMap(span);
  const choch = new Set(levels.filter((l) => l.label === "CHoCH").map(lineOf));
  const out: SmcState = {
    orderBlocks: state.orderBlocks.flatMap(span),
    fvgZones: state.fvgZones.flatMap(span),
    // Every CHoCH is also a BOS: with both given, one line would carry two
    // labels on top of each other. The more specific one stays.
    bosLevels: levels.filter((l) => l.label !== "BOS" || !choch.has(lineOf(l))),
    sweepMarkers: state.sweepMarkers.flatMap((m) => {
      const index = at(m.index, m.time);
      if (index < 0) return [];
      // A level with an index but no time sits as far before the sweep as
      // in the data it came from.
      const levelIndex =
        m.levelIndex === undefined
          ? undefined
          : m.levelTime !== undefined || m.time === undefined
            ? at(m.levelIndex, m.levelTime)
            : index - (m.index - m.levelIndex);
      return [
        {
          ...m,
          index,
          levelIndex: levelIndex !== undefined && levelIndex < 0 ? undefined : levelIndex,
        },
      ];
    }),
  };
  placed.set(state, { layer: dataLayer, version: dataLayer.version, state: out });
  return out;
}
