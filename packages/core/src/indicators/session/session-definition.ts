/**
 * Session Definition and Detection
 *
 * Defines trading sessions (ICT standard or custom) and detects
 * which session each candle belongs to.
 *
 * Each definition is read in its own `timezone` (UTC when unset). The ICT
 * sessions are in New York time, daylight saving included.
 */

import { ensureNormalized } from "../../core/normalize";
import type { Candle, NormalizedCandle, Series } from "../../types";
import { getTzDateTime, type TzDateTime } from "./tz-utils";

/**
 * An intra-session break (e.g. lunch break on JPX/HKEX).
 * Start/end times are interpreted in the same timezone as the parent session.
 */
export type SessionBreak = {
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
};

/**
 * Definition of a trading session, with start/end times in `timezone`
 */
export type SessionDefinition = {
  name: string;
  /** Start hour (0-23) */
  startHour: number;
  /** Start minute (0-59) */
  startMinute: number;
  /** End hour (0-23) */
  endHour: number;
  /** End minute (0-59) */
  endMinute: number;
  /**
   * Optional intra-session breaks (e.g. JPX lunch 11:30-12:30).
   * Bars falling inside a break are considered out-of-session:
   * `inSession=false`, `barIndex` does not advance, and session O/H/L are preserved.
   */
  breaks?: SessionBreak[];
  /**
   * Optional IANA timezone for interpreting startHour/startMinute/endHour/endMinute
   * and any breaks (e.g. "America/New_York", "Asia/Tokyo"). Defaults to "UTC".
   * When set, DST is handled automatically by the runtime's tzdata.
   */
  timezone?: string;
};

/**
 * Information about which session a bar belongs to
 */
export type SessionInfo = {
  /** Which session this bar belongs to (null if outside all sessions) */
  session: string | null;
  /** Whether this bar is within any defined session */
  inSession: boolean;
  /** Index of the bar within the current session (0-based) */
  barIndex: number;
  /** Session open price (first bar's open) */
  sessionOpen: number | null;
  /** Session high so far */
  sessionHigh: number | null;
  /** Session low so far */
  sessionLow: number | null;
};

/**
 * Returns the standard ICT sessions, in New York time.
 *
 * - Asia: 19:00-00:00
 * - London: 02:00-05:00
 * - NY AM: 08:30-11:00
 * - NY PM: 13:30-16:00
 *
 * The windows are defined on the New York clock (`timezone:
 * "America/New_York"`), so they move by an hour in UTC with daylight saving
 * time: NY AM is 13:30-16:00 UTC in winter and 12:30-15:00 UTC in summer.
 *
 * @returns Array of ICT session definitions
 *
 * @example
 * ```ts
 * const sessions = getIctSessions();
 * // [{ name: "Asia", startHour: 19, ..., timezone: "America/New_York" }, ...]
 * ```
 */
export function getIctSessions(): SessionDefinition[] {
  const timezone = "America/New_York";
  return [
    { name: "Asia", startHour: 19, startMinute: 0, endHour: 0, endMinute: 0, timezone },
    { name: "London", startHour: 2, startMinute: 0, endHour: 5, endMinute: 0, timezone },
    { name: "NY AM", startHour: 8, startMinute: 30, endHour: 11, endMinute: 0, timezone },
    { name: "NY PM", startHour: 13, startMinute: 30, endHour: 16, endMinute: 0, timezone },
  ];
}

/**
 * Returns the JPX (Tokyo Stock Exchange) session in UTC with a lunch break.
 *
 * JPX regular hours (effective 2024-11-05): 09:00–11:30 / 12:30–15:30 JST
 * (UTC+9, no DST). In UTC: 00:00–06:30 with a break at 02:30–03:30.
 *
 * Note: Real JPX market data has no bars during the lunch break; the `breaks`
 * field is for 24×7 data sources (crypto / FX) or synthetic bars that cross
 * the lunch hour and need to be excluded from session statistics.
 *
 * @example
 * ```ts
 * const sessions = getJpxSessions();
 * const info = detectSessions(candles, sessions);
 * ```
 */
export function getJpxSessions(): SessionDefinition[] {
  return [
    {
      name: "JPX",
      startHour: 0,
      startMinute: 0,
      endHour: 6,
      endMinute: 30,
      breaks: [{ startHour: 2, startMinute: 30, endHour: 3, endMinute: 30 }],
    },
  ];
}

/**
 * Returns the HKEX (Hong Kong) session in UTC with a lunch break.
 *
 * HKEX regular hours: 09:30-12:00 / 13:00-16:00 HKT (UTC+8, no DST).
 * In UTC: 01:30-08:00 with a break at 04:00-05:00.
 */
export function getHkexSessions(): SessionDefinition[] {
  return [
    {
      name: "HKEX",
      startHour: 1,
      startMinute: 30,
      endHour: 8,
      endMinute: 0,
      breaks: [{ startHour: 4, startMinute: 0, endHour: 5, endMinute: 0 }],
    },
  ];
}

/**
 * Factory function to create a custom session definition.
 *
 * @param name - Session name
 * @param startHour - Start hour in UTC (0-23)
 * @param startMinute - Start minute (0-59)
 * @param endHour - End hour in UTC (0-23)
 * @param endMinute - End minute (0-59)
 * @returns A SessionDefinition object
 *
 * @example
 * ```ts
 * const custom = defineSession("Pre-Market", 8, 0, 9, 30);
 * ```
 */
export function defineSession(
  name: string,
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number,
): SessionDefinition {
  return { name, startHour, startMinute, endHour, endMinute };
}

/**
 * Check if a time (hour + minute, in the session's timezone) is within a session.
 * Handles both normal sessions (start < end) and midnight-crossing sessions.
 */
export function isInSession(hour: number, minute: number, session: SessionDefinition): boolean {
  if (
    !isInTimeWindow(
      hour,
      minute,
      session.startHour,
      session.startMinute,
      session.endHour,
      session.endMinute,
    )
  ) {
    return false;
  }
  if (session.breaks && isInAnyBreak(hour, minute, session.breaks)) {
    return false;
  }
  return true;
}

/**
 * Check if (hour, minute) matches the session's start/end window, ignoring breaks.
 * Used to keep the "anchor" session state through breaks.
 */
export function isInSessionWindow(
  hour: number,
  minute: number,
  session: SessionDefinition,
): boolean {
  return isInTimeWindow(
    hour,
    minute,
    session.startHour,
    session.startMinute,
    session.endHour,
    session.endMinute,
  );
}

/**
 * Identifies which occurrence of a session a bar belongs to: the local
 * calendar day the session opened on, as epoch milliseconds at UTC midnight so
 * that occurrences compare as plain numbers.
 *
 * Used to tell one occurrence from the next. Watching bars leave the window
 * only works when the data contains out-of-session bars; a series holding
 * regular-hours bars only never leaves, so every day would merge into a single
 * unbroken session.
 *
 * Two properties make this the day the session *started* rather than the day
 * printed on the bar:
 *
 * - A window that crosses midnight stays one session. For `22:00`-`06:00`, the
 *   bars from midnight to 06:00 are attributed back to the previous day, so the
 *   session does not split at `00:00`.
 * - A DST fall-back does not split a session. The local clock repeats an hour
 *   — New York runs 01:30 EDT then 01:00 EST — so elapsed local time can move
 *   backwards inside one session, but the calendar day it started on does not.
 *
 * @param dt - Local date and time of the bar, in the session's timezone
 * @param session - The session the bar falls inside
 */
export function sessionOccurrenceKey(dt: TzDateTime, session: SessionDefinition): number {
  const localDay = Date.UTC(dt.year, dt.month - 1, dt.day);
  const startMinutes = session.startHour * 60 + session.startMinute;
  const endMinutes = session.endHour * 60 + session.endMinute;
  const crossesMidnight = startMinutes > endMinutes;

  if (crossesMidnight && dt.hour * 60 + dt.minute < startMinutes) {
    return localDay - MS_PER_DAY;
  }
  return localDay;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MINUTES_PER_DAY = 24 * 60;

/**
 * Where a bar sits relative to one session.
 *
 * Single owner of the four questions every session-aware indicator asks: which
 * timezone the bar reads in, whether it is inside the window, whether it is in
 * a break, and which occurrence of the session it belongs to. Answering them
 * separately in each indicator is how they drifted apart in the first place.
 */
export type SessionMembership = {
  /**
   * Identifies the occurrence (see `sessionOccurrenceKey`), or `-1` when the
   * bar is outside the window.
   */
  occurrenceKey: number;
  /**
   * Minutes since the session opened, or `-1` when the bar is outside the
   * window.
   *
   * Read from the local clock, so it rewinds during a DST fall-back — never
   * use it to tell one occurrence from another. `occurrenceKey` is the field
   * for that. Its purpose is measuring position *within* an occurrence, such
   * as an opening range.
   */
  elapsedMinutes: number;
  /** Inside the session's outer window, breaks included. */
  inWindow: boolean;
  /** Inside one of the session's breaks. */
  inBreak: boolean;
  /** Inside the session and trading — `inWindow && !inBreak`. */
  active: boolean;
};

const OUTSIDE_SESSION: SessionMembership = {
  occurrenceKey: -1,
  elapsedMinutes: -1,
  inWindow: false,
  inBreak: false,
  active: false,
};

/**
 * Resolve where a bar sits relative to a session, in that session's own
 * timezone.
 *
 * @param epochMs - Bar time in UTC epoch milliseconds
 * @param session - The session to test the bar against
 *
 * @example
 * ```ts
 * const nyOpen: SessionDefinition = {
 *   ...defineSession("NY", 9, 30, 16, 0),
 *   timezone: "America/New_York",
 * };
 * // 15:00 UTC = 10:00 in New York, half an hour after the open
 * const m = resolveSessionMembership(Date.UTC(2024, 0, 2, 15, 0), nyOpen);
 * // => { elapsedMinutes: 30, inWindow: true, inBreak: false, active: true, occurrenceKey: ... }
 * ```
 */
export function resolveSessionMembership(
  epochMs: number,
  session: SessionDefinition,
): SessionMembership {
  assertValidSessionDefinition(session);
  const local = getTzDateTime(epochMs, session.timezone);

  if (!isInSessionWindow(local.hour, local.minute, session)) {
    return OUTSIDE_SESSION;
  }

  const inBreak =
    session.breaks !== undefined && isInAnyBreak(local.hour, local.minute, session.breaks);
  const startMinutes = session.startHour * 60 + session.startMinute;
  const elapsedMinutes =
    (local.hour * 60 + local.minute - startMinutes + MINUTES_PER_DAY) % MINUTES_PER_DAY;

  return {
    occurrenceKey: sessionOccurrenceKey(local, session),
    elapsedMinutes,
    inWindow: true,
    inBreak,
    active: !inBreak,
  };
}

function assertClockField(where: string, field: string, value: unknown, max: number): void {
  if (!(typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max)) {
    throw new Error(
      `${where}.${field} must be an integer from 0 to ${max}, got ${JSON.stringify(value)}`,
    );
  }
}

function assertClockWindow(where: string, w: Record<string, unknown>): void {
  assertClockField(where, "startHour", w.startHour, 23);
  assertClockField(where, "startMinute", w.startMinute, 59);
  assertClockField(where, "endHour", w.endHour, 23);
  assertClockField(where, "endMinute", w.endMinute, 59);
}

/**
 * Reject a session definition whose clock fields cannot describe a window.
 *
 * A missing, non-integer or out-of-range hour or minute made every bar fall
 * outside the session, so a session-anchored indicator returned all `null`
 * with no error. Called by {@link resolveSessionMembership} on every bar,
 * which every session-aware indicator goes through. The check is a handful of
 * comparisons, cheap next to the timezone conversion beside it, and needs no
 * cache, so a definition mutated between calls is checked again.
 *
 * @param session - The session definition to check
 * @throws Error naming the first invalid field
 *
 * @example
 * ```ts
 * assertValidSessionDefinition({ name: "NY", startHour: 14, startMinute: 30, endHour: 21, endMinute: 0 });
 * ```
 */
export function assertValidSessionDefinition(session: SessionDefinition): void {
  if (typeof session !== "object" || session === null) {
    throw new Error(`session must be an object, got ${JSON.stringify(session)}`);
  }
  assertClockWindow("session", session as unknown as Record<string, unknown>);
  if (session.breaks !== undefined) {
    if (!Array.isArray(session.breaks)) {
      throw new Error("session.breaks must be an array");
    }
    session.breaks.forEach((br, i) => {
      if (typeof br !== "object" || br === null) {
        throw new Error(`session.breaks[${i}] must be an object`);
      }
      assertClockWindow(`session.breaks[${i}]`, br as unknown as Record<string, unknown>);
    });
  }
  if (session.timezone !== undefined && typeof session.timezone !== "string") {
    throw new Error(`session.timezone must be a string, got ${JSON.stringify(session.timezone)}`);
  }
}

/**
 * Reject a reset option that contradicts an explicit `session`.
 *
 * An indicator given a `session` takes its boundaries from that session, so a
 * rolling window or a fixed bar count has nothing left to mean. Accepting both
 * and silently honoring one would report a figure the caller did not ask for —
 * the same failure as ignoring an option outright.
 *
 * Indicators name this option differently (`resetPeriod`, `sessionResetPeriod`)
 * and default it differently (`"session"`, `"day"`), hence the parameters.
 *
 * @param indicator - Indicator name, for the error message
 * @param optionName - The reset option's key in that indicator's options
 * @param value - The reset option's effective value
 * @param sessionDefault - The value meaning "one session per day", which is the
 *   only value compatible with an explicit session
 */
export function assertSessionResetCompatible(
  indicator: string,
  optionName: string,
  value: string | number,
  sessionDefault: string,
): void {
  if (value === sessionDefault) return;

  const kept = typeof value === "number" ? `resetting every ${value} bars` : `the "${value}" reset`;
  throw new Error(
    `${indicator}: \`${optionName}: ${JSON.stringify(value)}\` cannot be combined with \`session\` — ` +
      `a session defines its own reset boundaries. Drop \`${optionName}\` to use the session, ` +
      `or drop \`session\` to keep ${kept}.`,
  );
}

/**
 * Check if (hour, minute) falls inside any of the given breaks.
 */
export function isInAnyBreak(hour: number, minute: number, breaks: SessionBreak[]): boolean {
  for (const br of breaks) {
    if (isInTimeWindow(hour, minute, br.startHour, br.startMinute, br.endHour, br.endMinute)) {
      return true;
    }
  }
  return false;
}

function isInTimeWindow(
  hour: number,
  minute: number,
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number,
): boolean {
  const timeMinutes = hour * 60 + minute;
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;

  if (startMinutes <= endMinutes) {
    return timeMinutes >= startMinutes && timeMinutes < endMinutes;
  }
  // Window crosses midnight (e.g., 22:00 - 05:00)
  return timeMinutes >= startMinutes || timeMinutes < endMinutes;
}

/**
 * Detect which session each candle belongs to.
 *
 * For each candle, determines the matching session in that session's timezone.
 * Tracks session open/high/low, resetting when session changes.
 * If a candle falls outside all sessions, session fields are null.
 *
 * @param candles - Array of candles (raw or normalized)
 * @param sessions - Session definitions (default: ICT sessions)
 * @returns Series of SessionInfo values
 *
 * @example
 * ```ts
 * import { detectSessions, getIctSessions } from "trendcraft";
 *
 * const result = detectSessions(candles);
 * result.forEach(({ value }) => {
 *   if (value.inSession) {
 *     console.log(`${value.session}: O=${value.sessionOpen} H=${value.sessionHigh} L=${value.sessionLow}`);
 *   }
 * });
 * ```
 */
export function detectSessions(
  candles: Candle[] | NormalizedCandle[],
  sessions?: SessionDefinition[],
): Series<SessionInfo> {
  if (candles.length === 0) return [];

  const normalized = ensureNormalized(candles);

  const sessionDefs = sessions ?? getIctSessions();
  const result: Series<SessionInfo> = [];

  let currentSessionName: string | null = null;
  let barIndex = 0;
  let sessionOpen: number | null = null;
  let sessionHigh: number | null = null;
  let sessionLow: number | null = null;
  let currentOccurrence = -1;

  for (const candle of normalized) {
    // Find the session whose outer window contains this candle (break-agnostic),
    // evaluating each session in its own configured timezone.
    let anchorSession: SessionDefinition | null = null;
    let anchorMembership: SessionMembership = OUTSIDE_SESSION;
    for (const session of sessionDefs) {
      const membership = resolveSessionMembership(candle.time, session);
      if (membership.inWindow) {
        anchorSession = session;
        anchorMembership = membership;
        break;
      }
    }
    const inBreak = anchorMembership.inBreak;
    const anchorName = anchorSession?.name ?? null;
    const occurrence = anchorMembership.occurrenceKey;

    // A new occurrence of the same session — the day it opened on changed.
    // Without this, a series carrying only in-session bars never leaves the
    // window and every day runs together as one session.
    const rolledOver =
      anchorName !== null && anchorName === currentSessionName && occurrence !== currentOccurrence;
    currentOccurrence = occurrence;

    // Session anchor changed (new session entered, or fell outside everything)
    if (anchorName !== currentSessionName || rolledOver) {
      currentSessionName = anchorName;
      barIndex = 0;
      if (anchorName !== null && !inBreak) {
        sessionOpen = candle.open;
        sessionHigh = candle.high;
        sessionLow = candle.low;
      } else if (anchorName !== null && inBreak) {
        // Entered a session for the first time during its own break (unusual but handle gracefully).
        // Treat as session started, but this bar does not advance the session.
        sessionOpen = candle.open;
        sessionHigh = candle.high;
        sessionLow = candle.low;
      } else {
        sessionOpen = null;
        sessionHigh = null;
        sessionLow = null;
      }
    } else if (anchorName !== null && !inBreak) {
      barIndex++;
      sessionHigh = Math.max(sessionHigh ?? candle.high, candle.high);
      sessionLow = Math.min(sessionLow ?? candle.low, candle.low);
    }
    // if anchorName !== null && inBreak: preserve everything, don't advance barIndex.

    result.push({
      time: candle.time,
      value: {
        session: anchorName,
        inSession: anchorName !== null && !inBreak,
        barIndex,
        sessionOpen,
        sessionHigh,
        sessionLow,
      },
    });
  }

  return result;
}
