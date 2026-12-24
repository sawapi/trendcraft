/**
 * The ICT windows are fixed on the New York clock, so in UTC they start an hour
 * earlier during daylight saving time.
 */

import { describe, expect, it } from "vitest";
import type { NormalizedCandle } from "../../../types";
import { killZones } from "../kill-zones";
import { detectSessions } from "../session-definition";

const MINUTE = 60_000;

/** 30-minute bars covering [from, to). */
function bars(from: number, to: number): NormalizedCandle[] {
  const out: NormalizedCandle[] = [];
  for (let time = from; time < to; time += 30 * MINUTE) {
    out.push({ time, open: 100, high: 101, low: 99, close: 100, volume: 1 });
  }
  return out;
}

/** UTC day -> "name HH:MM-HH:MM" for each run of bars inside a window. */
function windows(points: { time: number; name: string | null }[]): string[] {
  const hhmm = (t: number) => new Date(t).toISOString().slice(11, 16);
  const out: string[] = [];
  points.forEach((p, i) => {
    if (p.name === null || points[i - 1]?.name === p.name) return;
    let end = i;
    while (points[end + 1]?.name === p.name) end++;
    out.push(`${p.name} ${hhmm(p.time)}-${hhmm(points[end].time + 30 * MINUTE)}`);
  });
  return out;
}

const sessions = (candles: NormalizedCandle[]) =>
  windows(detectSessions(candles).map((p) => ({ time: p.time, name: p.value.session })));
const zones = (candles: NormalizedCandle[]) =>
  windows(killZones(candles).map((p) => ({ time: p.time, name: p.value.zone })));

// From 22:00 UTC the evening before, so that Asia is covered from its start.
const JANUARY = bars(Date.UTC(2024, 0, 16, 22), Date.UTC(2024, 0, 17, 22));
const JULY = bars(Date.UTC(2024, 6, 16, 22), Date.UTC(2024, 6, 17, 22));

describe("ICT windows in UTC", () => {
  it("sessions, standard time", () => {
    expect(sessions(JANUARY)).toEqual([
      "Asia 01:00-05:00",
      "London 07:00-10:00",
      "NY AM 13:30-16:00",
      "NY PM 18:30-21:00",
    ]);
  });

  it("sessions, daylight saving time", () => {
    expect(sessions(JULY)).toEqual([
      "Asia 00:00-04:00",
      "London 06:00-09:00",
      "NY AM 12:30-15:00",
      "NY PM 17:30-20:00",
    ]);
  });

  it("kill zones, standard time", () => {
    expect(zones(JANUARY)).toEqual([
      "Asian KZ 01:00-05:00",
      "London Open KZ 07:00-10:00",
      "NY Open KZ 12:00-15:00",
      "London Close KZ 15:00-17:00",
    ]);
  });

  it("kill zones, daylight saving time", () => {
    expect(zones(JULY)).toEqual([
      "Asian KZ 00:00-04:00",
      "London Open KZ 06:00-09:00",
      "NY Open KZ 11:00-14:00",
      "London Close KZ 14:00-16:00",
    ]);
  });

  it("the US stock market opens in the NY Open kill zone", () => {
    const zoneAt = (time: number) => killZones(bars(time, time + 1))[0].value.zone;
    // 09:30 in New York
    expect(zoneAt(Date.UTC(2024, 0, 17, 14, 30))).toBe("NY Open KZ");
    expect(zoneAt(Date.UTC(2024, 6, 17, 13, 30))).toBe("NY Open KZ");
  });

  it("switch on the day New York changes its clock", () => {
    // 2024-03-10 02:00 EST -> 03:00 EDT; 2024-11-03 02:00 EDT -> 01:00 EST
    const nyAm = (y: number, m: number, d: number) =>
      sessions(bars(Date.UTC(y, m, d, 10), Date.UTC(y, m, d, 17)))[0];
    expect(nyAm(2024, 2, 8)).toBe("NY AM 13:30-16:00");
    expect(nyAm(2024, 2, 11)).toBe("NY AM 12:30-15:00");
    expect(nyAm(2024, 10, 1)).toBe("NY AM 12:30-15:00");
    expect(nyAm(2024, 10, 4)).toBe("NY AM 13:30-16:00");
  });

  it("the Asia session is one occurrence up to New York midnight", () => {
    const asia = detectSessions(JULY).filter((p) => p.value.session === "Asia");
    expect(asia.map((p) => p.value.barIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(asia[0].time).toBe(Date.UTC(2024, 6, 17, 0));
  });
});
