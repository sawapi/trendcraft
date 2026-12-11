/**
 * Line names a series carries in `__meta.lineLabels` (trendcraft's
 * `SeriesMeta`), turned into the chart's `channelLabels`. Read when a series
 * is added to a chart, not by `introspect()`, so the headless entry, which
 * ships `introspect()`, does not carry it.
 */

import type { IntrospectionRule } from "../core/series-registry";
import type { DataPoint } from "../core/types";

/**
 * Line names from `__meta.lineLabels`, keyed by the channels the rule splits
 * a value into, in order (EMA Ribbon's `ema1`, `ema2`, … get `EMA 8`,
 * `EMA 13`, …). Only when the names and the channels are as many, so a name
 * never lands on another line.
 */
export function metaChannelLabels(
  data: DataPoint<unknown>[],
  rule: IntrospectionRule | null,
): Record<string, string> | undefined {
  const names = (data as { __meta?: { lineLabels?: string[] } }).__meta?.lineLabels;
  const point = names && rule && data.find((p) => p.value && typeof p.value === "object");
  if (!point || !names || !rule) return undefined;
  const keys = Object.keys(rule.decompose(point.value));
  return keys.length === names.length
    ? Object.fromEntries(keys.map((k, i) => [k, names[i]]))
    : undefined;
}
