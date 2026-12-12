/**
 * Volume delta building blocks shared by the batch `cvd()` and the
 * incremental `createCvd()`: which side a bar's volume goes to, and which
 * anchor period a bar belongs to. Both entry points use these so their values
 * cannot drift apart.
 */

import { getPeriodStart } from "../../core/resample";
import { assertOneOf, keywords } from "../../utils/validate-keyword";
import {
  assertSessionResetCompatible,
  assertValidSessionDefinition,
  resolveSessionMembership,
  type SessionDefinition,
} from "../session/session-definition";

/**
 * When the running total of a Cumulative Volume Delta starts again from zero.
 *
 * - `"none"`: never; one running total over the whole series
 * - `"session"`: at the first bar of each occurrence of the `session` option
 * - `"day"`, `"week"`, `"month"`, `"year"`: at the first bar of each UTC
 *   calendar period (weeks start on Monday)
 */
export type CvdAnchor = "none" | "session" | "day" | "week" | "month" | "year";

/** Every value `CvdAnchor` allows. */
export const CVD_ANCHORS = keywords<CvdAnchor>()([
  "none",
  "session",
  "day",
  "week",
  "month",
  "year",
]);

/**
 * Whether a bar's volume counts as buying (up) volume.
 *
 * - close above open: up; close below open: down
 * - close equal to open: compared with the previous bar's close (higher: up,
 *   lower: down)
 * - close equal to the previous close as well: the previous bar's side
 *
 * The first bar has no previous bar; when its close equals its open it counts
 * as up (`lastUp` starts as `true`). Every bar's whole volume goes to one side,
 * so up volume plus down volume always equals total volume.
 *
 * @param open - The bar's open
 * @param close - The bar's close
 * @param prevClose - The previous bar's close, or `null` for the first bar
 * @param lastUp - The previous bar's side (`true` before the first bar)
 */
export function isUpVolume(
  open: number,
  close: number,
  prevClose: number | null,
  lastUp: boolean,
): boolean {
  if (close > open) return true;
  if (close < open) return false;
  if (prevClose !== null) {
    if (close > prevClose) return true;
    if (close < prevClose) return false;
  }
  return lastUp;
}

/**
 * Apply the default and check the anchor options.
 *
 * Without `anchor`, a `session` anchors to that session and no `session`
 * means no reset at all.
 *
 * @throws If `anchor` is not a `CvdAnchor`, `"session"` is given without a
 *   `session`, or a `session` is combined with another anchor
 */
export function resolveCvdAnchor(
  anchor: CvdAnchor | undefined,
  session: SessionDefinition | undefined,
): CvdAnchor {
  const effective = anchor ?? (session ? "session" : "none");
  assertOneOf("CVD anchor", effective, CVD_ANCHORS);
  if (session) {
    assertValidSessionDefinition(session);
    assertSessionResetCompatible("cvd", "anchor", effective, "session");
  } else if (effective === "session") {
    throw new Error(
      'cvd: `anchor: "session"` needs a `session` definition to know when a session starts',
    );
  }
  return effective;
}

const DAY = { value: 1, unit: "day" } as const;
const WEEK = { value: 1, unit: "week" } as const;
const MONTH = { value: 1, unit: "month" } as const;

/**
 * Identify the anchor period a bar belongs to. A bar whose key differs from
 * the previous key starts a new running total.
 *
 * Returns `null` for a bar outside every period: with the `"session"` anchor,
 * a bar outside the session window. Such a bar keeps adding to the current
 * total, so volume traded before the open or after the close is still counted
 * and the total starts again at the next session's first bar.
 *
 * @param time - Bar time in epoch milliseconds
 * @param anchor - A value returned by {@link resolveCvdAnchor}
 * @param session - The session, required when `anchor` is `"session"`
 */
export function cvdPeriodKey(
  time: number,
  anchor: CvdAnchor,
  session: SessionDefinition | undefined,
): number | null {
  switch (anchor) {
    case "none":
      return 0;
    case "session": {
      const membership = resolveSessionMembership(time, session as SessionDefinition);
      // A break (e.g. a lunch break) is still part of the same session.
      return membership.inWindow ? membership.occurrenceKey : null;
    }
    case "day":
      return getPeriodStart(time, DAY);
    case "week":
      return getPeriodStart(time, WEEK);
    case "month":
      return getPeriodStart(time, MONTH);
    case "year":
      return Date.UTC(new Date(time).getUTCFullYear(), 0, 1);
  }
}
