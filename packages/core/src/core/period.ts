/**
 * Where a higher-timeframe period starts, shared by `resample()` and the
 * streaming resampler so that both cut the data at the same times.
 */

import {
  resolveSessionMembership,
  type SessionDefinition,
} from "../indicators/session/session-definition";

const MINUTE = 60_000;
export const DAY = 1440 * MINUTE;
const WEEK = 7 * DAY;
/** 1970-01-05T00:00Z, a Monday */
const MONDAY = 4 * DAY;

/**
 * Start of the period of `step` ms that contains `time`: counted from each UTC
 * midnight below a day, from a Monday for whole weeks, else from 1970-01-01.
 */
export function utcPeriodStart(time: number, step: number): number {
  const base = step < DAY ? Math.floor(time / DAY) * DAY : step % WEEK ? 0 : MONDAY;
  return base + Math.floor((time - base) / step) * step;
}

/**
 * End of the period of `step` ms that starts at `start`: `step` later, or the
 * next UTC midnight if that comes first, where periods below a day start again.
 */
export function utcPeriodEnd(start: number, step: number): number {
  const end = start + step;
  return step < DAY ? Math.min(end, utcPeriodStart(start, DAY) + DAY) : end;
}

/** The period of a session a time falls in. `key` tells periods apart. */
export type SessionPeriod = { key: number; start: number };

/**
 * The period of `step` ms that contains `time`, or null outside the session and
 * in its breaks. Below a day, periods count from the session's open, and again
 * from the end of each break. From a day up, `groupDay` groups whole trading
 * days; a session that crosses midnight belongs to the day it ends on.
 */
export function sessionPeriod(
  time: number,
  step: number,
  session: SessionDefinition,
  groupDay = (day: number) => utcPeriodStart(day, step),
): SessionPeriod | null {
  const { active, occurrenceKey, elapsedMinutes } = resolveSessionMembership(time, session);
  if (!active) return null;
  const open = session.startHour * 60 + session.startMinute;
  const elapsed = elapsedMinutes * MINUTE + (time % MINUTE);
  if (step >= DAY) {
    const end = session.endHour * 60 + session.endMinute;
    // One that ends at 00:00 has no bar on the next day.
    const overnight = end > 0 && open > end;
    return { key: groupDay(occurrenceKey + (overnight ? DAY : 0)), start: time - elapsed };
  }
  let from = 0;
  for (const { endHour, endMinute } of session.breaks ?? []) {
    const end = ((endHour * 60 + endMinute - open + 1440) % 1440) * MINUTE;
    if (end <= elapsed) from = Math.max(from, end);
  }
  const into = (elapsed - from) % step;
  return { key: occurrenceKey + elapsed - into, start: time - into };
}
