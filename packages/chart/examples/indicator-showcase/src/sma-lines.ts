/**
 * SMA lines for signals that are read from moving averages (MA Cross).
 *
 * The lines are ordinary SMA indicators on the indicator connection, so the
 * sidebar lists them and an SMA the user already has on is reused rather than
 * drawn a second time. Only the lines this provider added are removed again,
 * and a line the user edits or removes in the sidebar is theirs from then on.
 */
import type { IndicatorConnection } from "@trendcraft/chart";
import type { SmaLineProvider } from "./signals-panel";

export type SmaLineHost = {
  /** The current indicator connection (it is replaced on a timeframe or mode switch). */
  conn: () => IndicatorConnection;
  /** Add an SMA of this period; its snapshotName, or null if it was not added. */
  add: (period: number) => string | null;
  /** Remove an SMA that `add` returned. */
  remove: (snapshotName: string) => void;
};

export type SmaLineHandle = SmaLineProvider & {
  /** Hand a line back to the user: `release` no longer removes it. */
  forget(snapshotName: string): void;
};

export function createSmaLineProvider(host: SmaLineHost): SmaLineHandle {
  /** Lines this provider added, kept across a rebuild of the signals panel. */
  const added = new Set<string>();

  /** A mounted SMA of this period on closing prices, if any. */
  const findSma = (period: number) =>
    host
      .conn()
      .listByPreset("sma")
      .find((h) => h.params.period === period && (h.params.source ?? "close") === "close");

  return {
    acquire(periods) {
      for (const period of periods) {
        if (findSma(period)) continue;
        const name = host.add(period);
        if (name) added.add(name);
      }
    },
    release() {
      for (const name of added) host.remove(name);
      added.clear();
    },
    forget(snapshotName) {
      added.delete(snapshotName);
    },
  };
}
