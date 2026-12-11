/**
 * Anchor control for the Anchored VWAP preset.
 *
 * The preset takes the anchor as a timestamp (`anchorTime`), which is not a
 * value anyone types. The showcase keeps the anchor as a bar number instead
 * (`anchorBar`, counted from the first bar of the loaded data), so the
 * sidebar's number field and the active-bar pill work for it like for any
 * other parameter, and turns it into `anchorTime` just before the indicator
 * is added. The "+" button picks a bar no other instance is anchored on
 * (`extraAnchorParams`). Clicking a bar on the chart while the Anchored VWAP
 * settings are open sets the anchor to that bar (see main.ts).
 *
 * A bar number, unlike a date, still points at a bar after a switch between
 * the daily and the 1H data, and keeps its bar while live mode appends new
 * ones at the end.
 */
import type { NormalizedCandle, ParamSchema } from "trendcraft";

export const ANCHORED_VWAP_ID = "anchoredVwap";

/** Bar the anchor starts on, counted from the first bar (0). */
export const ANCHOR_BAR_PARAM: ParamSchema = {
  key: "anchorBar",
  label: "Anchor bar",
  type: "number",
  // Far enough in to show the line starting part-way through the data,
  // on both the daily (1000 bars) and the 1H (336 bars) sample.
  default: 100,
  min: 0,
  step: 1,
};

/** The bar the anchor lands on: `anchorBar` kept inside the data. */
export function anchorIndex(params: Record<string, unknown>, length: number): number {
  const raw = Number(params[ANCHOR_BAR_PARAM.key] ?? ANCHOR_BAR_PARAM.default);
  const bar = Number.isFinite(raw) ? Math.floor(raw) : ANCHOR_BAR_PARAM.default;
  return Math.min(Math.max(bar, 0), length - 1);
}

/**
 * Params for a "+" copy: the form's anchor, or if another instance already
 * sits on that bar, the anchor moved on by a tenth of the data (wrapping
 * round to the start) until it lands on a bar no instance uses. Growing the
 * bar number by half each time, as other parameters are bumped, soon passes
 * the last bar of the 1H data, and every copy after that would sit on it.
 */
export function extraAnchorParams(
  params: Record<string, unknown>,
  existing: readonly Record<string, unknown>[],
  length: number,
): Record<string, unknown> {
  if (length === 0) return params;
  const taken = new Set(existing.map((p) => anchorIndex(p, length)));
  const withBar = (bar: number) => ({ ...params, [ANCHOR_BAR_PARAM.key]: bar });
  const stride = Math.max(1, Math.round(length / 10));
  let bar = anchorIndex(params, length);
  for (let i = 0; i < length; i++) {
    if (!taken.has(bar)) return withBar(bar);
    bar = (bar + stride) % length;
  }
  // The strides came back round without a free bar: take the first free one
  for (let b = 0; b < length; b++) if (!taken.has(b)) return withBar(b);
  return params;
}

/** Params for the preset: `anchorTime` taken from the anchor bar. */
export function resolveAnchoredVwapParams(
  params: Record<string, unknown>,
  candles: readonly NormalizedCandle[],
): Record<string, unknown> {
  if (candles.length === 0) return params;
  return { ...params, anchorTime: candles[anchorIndex(params, candles.length)].time };
}

/** Line under the Anchored VWAP settings: where the anchor is and how to move it. */
export function anchorHint(
  params: Record<string, unknown>,
  candles: readonly NormalizedCandle[],
): string {
  const howTo = "Click a bar on the chart to anchor there.";
  if (candles.length === 0) return howTo;
  const time = candles[anchorIndex(params, candles.length)].time;
  return `Anchored at ${formatBarTime(time, candles)}. ${howTo}`;
}

/** Date for daily bars, date and UTC time for intraday ones. */
function formatBarTime(time: number, candles: readonly NormalizedCandle[]): string {
  const iso = new Date(time).toISOString();
  const step = candles.length > 1 ? candles[1].time - candles[0].time : 0;
  return step > 0 && step < 86_400_000
    ? `${iso.slice(0, 16).replace("T", " ")} UTC`
    : iso.slice(0, 10);
}
