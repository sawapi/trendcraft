/**
 * ICT Kill Zones
 *
 * Identifies whether a candle falls within a standard ICT Kill Zone,
 * providing zone name and characteristic behavior description.
 *
 * Kill Zones are specific time windows where institutional activity
 * is expected to be highest, leading to predictable price behavior.
 *
 * Each zone is read in its own `timezone` (UTC when unset). The ICT zones are
 * in New York time, daylight saving included.
 */

import { ensureNormalized } from "../../core/normalize";
import type { Candle, NormalizedCandle, Series } from "../../types";
import { isInSession } from "./session-definition";
import { getTzHourMinute } from "./tz-utils";

/**
 * Definition of a kill zone with expected behavior
 */
export type KillZoneDefinition = {
  /** Kill zone name */
  name: string;
  /** Start hour (0-23) */
  startHour: number;
  /** Start minute (0-59) */
  startMinute: number;
  /** End hour (0-23) */
  endHour: number;
  /** End minute (0-59) */
  endMinute: number;
  /** Expected behavior in this zone */
  characteristic: string;
  /** Optional IANA timezone (default: "UTC") */
  timezone?: string;
};

/**
 * Kill zone status for a single bar
 */
export type KillZoneValue = {
  /** Kill zone name (null if not in a kill zone) */
  zone: string | null;
  /** Whether currently in a kill zone */
  inKillZone: boolean;
  /** Characteristic of the current zone */
  characteristic: string | null;
};

/**
 * Returns the standard ICT Kill Zones, in New York time.
 *
 * - Asian KZ: 20:00-00:00 — Range formation, accumulation
 * - London Open KZ: 02:00-05:00 — Fakeouts, stop hunts, initial move
 * - NY Open KZ: 07:00-10:00 — Maximum liquidity, strongest moves
 * - London Close KZ: 10:00-12:00 — Reversals, profit taking
 *
 * The windows are defined on the New York clock (`timezone:
 * "America/New_York"`), so they move by an hour in UTC with daylight saving
 * time: NY Open is 12:00-15:00 UTC in winter and 11:00-14:00 UTC in summer.
 *
 * There is no single official set of hours: sources differ by an hour or so,
 * most of all on where the Asian zone starts and the NY Open zone ends. Pass
 * your own definitions to {@link killZones} to use other hours.
 *
 * @returns Array of ICT kill zone definitions
 *
 * @example
 * ```ts
 * const zones = getIctKillZones();
 * // [{ name: "Asian KZ", startHour: 20, ..., timezone: "America/New_York" }, ...]
 * ```
 */
export function getIctKillZones(): KillZoneDefinition[] {
  const timezone = "America/New_York";
  return [
    {
      name: "Asian KZ",
      startHour: 20,
      startMinute: 0,
      endHour: 0,
      endMinute: 0,
      characteristic: "Range formation, accumulation",
      timezone,
    },
    {
      name: "London Open KZ",
      startHour: 2,
      startMinute: 0,
      endHour: 5,
      endMinute: 0,
      characteristic: "Fakeouts, stop hunts, initial move",
      timezone,
    },
    {
      name: "NY Open KZ",
      startHour: 7,
      startMinute: 0,
      endHour: 10,
      endMinute: 0,
      characteristic: "Maximum liquidity, strongest moves",
      timezone,
    },
    {
      name: "London Close KZ",
      startHour: 10,
      startMinute: 0,
      endHour: 12,
      endMinute: 0,
      characteristic: "Reversals, profit taking",
      timezone,
    },
  ];
}

/**
 * Detect whether each candle falls within an ICT Kill Zone.
 *
 * For each candle, checks its time against all defined kill zones, each in its
 * own timezone.
 * Returns the first matching zone (zones should not overlap in standard ICT definitions).
 *
 * @param candles - Array of candles (raw or normalized)
 * @param zones - Kill zone definitions (default: ICT kill zones)
 * @returns Series of KillZoneValue
 *
 * @example
 * ```ts
 * import { killZones, getIctKillZones } from "trendcraft";
 *
 * const kzSeries = killZones(candles);
 * kzSeries.forEach(({ value }) => {
 *   if (value.inKillZone) {
 *     console.log(`In ${value.zone}: ${value.characteristic}`);
 *   }
 * });
 * ```
 */
export function killZones(
  candles: Candle[] | NormalizedCandle[],
  zones?: KillZoneDefinition[],
): Series<KillZoneValue> {
  if (candles.length === 0) return [];

  const normalized = ensureNormalized(candles);

  const zoneDefs = zones ?? getIctKillZones();
  const result: Series<KillZoneValue> = [];

  for (const candle of normalized) {
    let matched: KillZoneDefinition | null = null;
    for (const zone of zoneDefs) {
      const { hour, minute } = getTzHourMinute(candle.time, zone.timezone);
      if (isInSession(hour, minute, zone)) {
        matched = zone;
        break;
      }
    }

    result.push({
      time: candle.time,
      value: {
        zone: matched?.name ?? null,
        inKillZone: matched !== null,
        characteristic: matched?.characteristic ?? null,
      },
    });
  }

  return result;
}
