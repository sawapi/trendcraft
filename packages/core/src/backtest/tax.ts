/**
 * Tax on realized P&L, netted within a tax year.
 *
 * One ledger per run (or per streaming position tracker; the test windows of
 * a walk-forward analysis share one) settles the tax of every close, so
 * `runBacktest`, `runBacktestScaled` and the streaming position tracker
 * compute identical numbers for the same trades.
 */

import type { TaxOptions, TaxState, TaxYearStart } from "../types";

/** Stateful tax ledger. Not part of the public API; see {@link TaxOptions}. */
export type TaxLedger = {
  /**
   * Record a close's realized P&L (after every cost except tax) at `time`
   * and return the tax it settles: positive is paid, negative is refunded.
   */
  settle(time: number, realizedPnl: number): number;
  /** Serializable copy of the state */
  getState(): TaxState;
};

const DEFAULT_YEAR_START: TaxYearStart = { month: 1, day: 1 };
// Days per month in a leap year, so a February 29 start is accepted.
const MAX_DAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Validate the tax options; throws on a value the ledger cannot use. */
function assertValidTaxOptions(options: TaxOptions): void {
  const { taxRate, taxYearStart, taxTimezoneOffsetMs, lossCarryforwardYears } = options;
  if (taxRate !== undefined && !(Number.isFinite(taxRate) && taxRate >= 0)) {
    throw new Error(`taxRate must be a non-negative number, got ${taxRate}`);
  }
  if (taxYearStart !== undefined) {
    const { month, day } = taxYearStart;
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new Error(`taxYearStart.month must be an integer from 1 to 12, got ${month}`);
    }
    if (!Number.isInteger(day) || day < 1 || day > MAX_DAY[month - 1]) {
      throw new Error(
        `taxYearStart.day must be an integer from 1 to ${MAX_DAY[month - 1]} for month ${month}, got ${day}`,
      );
    }
  }
  if (taxTimezoneOffsetMs !== undefined && !Number.isFinite(taxTimezoneOffsetMs)) {
    throw new Error(`taxTimezoneOffsetMs must be a finite number, got ${taxTimezoneOffsetMs}`);
  }
  if (
    lossCarryforwardYears !== undefined &&
    !(
      lossCarryforwardYears === Number.POSITIVE_INFINITY ||
      (Number.isInteger(lossCarryforwardYears) && lossCarryforwardYears >= 0)
    )
  ) {
    throw new Error(
      `lossCarryforwardYears must be a non-negative integer or Infinity, got ${lossCarryforwardYears}`,
    );
  }
}

/**
 * The tax year of `time`, labelled by the calendar year it starts in: with a
 * 6 April start, 2025-01-10 belongs to tax year 2024.
 */
export function taxYearOf(time: number, start: TaxYearStart, offsetMs: number): number {
  const d = new Date(time + offsetMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const beforeStart = month < start.month || (month === start.month && day < start.day);
  return beforeStart ? year - 1 : year;
}

/**
 * Create a tax ledger, or `undefined` when no tax applies (`taxRate` 0 or
 * absent), in which case callers settle no tax at all.
 *
 * At each close the ledger adds the close's realized P&L to the year's net,
 * offsets it with losses carried from earlier years (oldest first, only as
 * much as needed), and charges `taxRate` on what is left. The difference
 * from the tax already paid in the year is the close's tax, so a loss after
 * a gain refunds tax within the same year. When the first close of a new
 * tax year arrives, the previous year is closed: the carried losses it used
 * are consumed, a net loss is carried forward, and losses older than
 * `lossCarryforwardYears` expire.
 *
 * @param options - The run's tax options
 * @param fromState - Saved state to continue from
 *
 * @example
 * ```ts
 * const ledger = createTaxLedger({ taxRate: 20 });
 * ledger?.settle(Date.UTC(2024, 2, 1), 1000); // 200 paid
 * ledger?.settle(Date.UTC(2024, 5, 1), -600); // -120 refunded (year net 400)
 * ```
 */
export function createTaxLedger(options: TaxOptions, fromState?: TaxState): TaxLedger | undefined {
  assertValidTaxOptions(options);
  const rate = (options.taxRate ?? 0) / 100;
  if (rate <= 0) return undefined;
  const start = options.taxYearStart ?? DEFAULT_YEAR_START;
  const offsetMs = options.taxTimezoneOffsetMs ?? 0;
  const carryYears = options.lossCarryforwardYears ?? Number.POSITIVE_INFINITY;

  let year: number | null = fromState?.year ?? null;
  let yearNet = fromState?.yearNet ?? 0;
  let yearTaxPaid = fromState?.yearTaxPaid ?? 0;
  let carryforward = (fromState?.carryforward ?? []).map((c) => ({ ...c }));

  /** Carried losses usable in `y`, oldest first */
  function usable(y: number): { year: number; amount: number }[] {
    return carryforward.filter((c) => c.year < y && y - c.year <= carryYears);
  }

  /** Close the current year and move to `next` */
  function rollTo(next: number): void {
    if (year !== null) {
      // Consume the carried losses the closing year used, oldest first.
      let toUse = Math.max(0, yearNet);
      for (const c of usable(year)) {
        if (toUse <= 0) break;
        const used = Math.min(c.amount, toUse);
        c.amount -= used;
        toUse -= used;
      }
      if (yearNet < 0) carryforward.push({ year, amount: -yearNet });
    }
    carryforward = carryforward.filter((c) => c.amount > 0 && next - c.year <= carryYears);
    year = next;
    yearNet = 0;
    yearTaxPaid = 0;
  }

  return {
    settle(time: number, realizedPnl: number): number {
      const y = taxYearOf(time, start, offsetMs);
      // A close dated before the current year (out-of-order input) is
      // settled in the current year rather than reopening a closed one.
      if (year === null || y > year) rollTo(y);
      yearNet += realizedPnl;
      const available = usable(year as number).reduce((sum, c) => sum + c.amount, 0);
      const taxable = Math.max(0, yearNet - available);
      const due = rate * taxable;
      const tax = due - yearTaxPaid;
      yearTaxPaid = due;
      return tax;
    },
    getState(): TaxState {
      return {
        year,
        yearNet,
        yearTaxPaid,
        carryforward: carryforward.map((c) => ({ ...c })),
      };
    },
  };
}

/**
 * The tax options a run was given beyond `taxRate`, for its settings
 * snapshot. Only the ones set are recorded, so a run without them keeps the
 * same snapshot as before. `lossCarryforwardYears: Infinity` is the default
 * and is left out, since JSON would write it as null.
 */
export function taxSettings(
  options: TaxOptions,
): Pick<TaxOptions, "taxYearStart" | "taxTimezoneOffsetMs" | "lossCarryforwardYears"> {
  return {
    ...(options.taxYearStart !== undefined ? { taxYearStart: { ...options.taxYearStart } } : {}),
    ...(options.taxTimezoneOffsetMs !== undefined
      ? { taxTimezoneOffsetMs: options.taxTimezoneOffsetMs }
      : {}),
    ...(options.lossCarryforwardYears !== undefined &&
    options.lossCarryforwardYears !== Number.POSITIVE_INFINITY
      ? { lossCarryforwardYears: options.lossCarryforwardYears }
      : {}),
  };
}
