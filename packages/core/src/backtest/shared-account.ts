/**
 * Several symbols traded from one account: one pool of cash, a limit on open
 * positions, one tax ledger.
 */

import { ensureInTimeOrder } from "../core/normalize";
import type {
  Condition,
  EntryRankFn,
  EquityPoint,
  PortfolioBacktestOptions,
  SkippedEntry,
  SymbolBacktestResult,
  SymbolData,
  Trade,
} from "../types";
import type { ExtendedCondition } from "./conditions";
import { depthPercent } from "./drawdown-tracker";
import { type BarStages, createSymbolRun, type EntryFunds, type SymbolRun } from "./engine";
import { createTaxLedger } from "./tax";

/**
 * An entry is skipped when the cash left covers less than this share of the
 * amount it should get, so that the remainder of an almost empty account is
 * not spread over positions too small to matter.
 */
const MIN_FUNDED_SHARE = 0.01;
/** Relative tolerance for rounding in sums of money */
const EPSILON = 1e-9;

/** One symbol of the account, and how far it has been run */
type Member = {
  symbol: string;
  candles: SymbolData["candles"];
  run: SymbolRun;
  /** Index of the next bar to run */
  next: number;
  /** Equity of the run after its latest bar */
  equity: number;
  /** Time and rank of the signal behind the entry that is waiting */
  signalTime: number;
  rank: number;
};

/** A member that can trade, on the bar being run */
type ActiveMember = Member & { stages: BarStages };

export type SharedAccountOptions = {
  capital: number;
  maxPositions: number;
  /** Share of the account's equity (0-1) an entry in `symbol` gets */
  shareOf: (symbol: string) => number;
  rank?: EntryRankFn;
  /** No entries while equity is this many percent or more below its peak */
  maxDrawdown?: number;
  tradeOptions: NonNullable<PortfolioBacktestOptions["tradeOptions"]>;
};

export type SharedAccountResult = {
  symbols: SymbolBacktestResult[];
  equityCurve: EquityPoint[];
  finalCapital: number;
  peakConcurrentPositions: number;
  skippedEntries: SkippedEntry[];
  resizedEntryCount: number;
  haltedSince?: number;
};

/**
 * Run every symbol bar by bar in step, all from one account.
 *
 * On each timestamp the symbols that have a bar go through it together, one
 * stage at a time: exits at the open, entries at the open, position
 * management, entries at the close. So an exit pays for an entry of the same
 * stage or a later one, never for an earlier one. A symbol without a bar at
 * that time keeps its position at its last close.
 *
 * Not part of the public API; `portfolioBacktest` calls it.
 */
export function runSharedAccount(
  datasets: SymbolData[],
  entryCondition: Condition | ExtendedCondition,
  exitCondition: Condition | ExtendedCondition,
  options: SharedAccountOptions,
): SharedAccountResult {
  const { capital, maxPositions, shareOf, rank, maxDrawdown, tradeOptions } = options;
  const { commission = 0, commissionRate = 0 } = tradeOptions;
  const taxLedger = createTaxLedger(tradeOptions);

  const members: Member[] = datasets.map((dataset) => {
    const candles = ensureInTimeOrder(dataset.candles);
    const run = createSymbolRun(
      candles,
      entryCondition,
      exitCondition,
      { ...tradeOptions, capital },
      undefined,
      undefined,
      taxLedger,
    );
    return {
      symbol: dataset.symbol,
      candles,
      run,
      next: 0,
      equity: capital,
      signalTime: 0,
      rank: 0,
    };
  });

  const closedTrades: Trade[] = [];
  const skippedEntries: SkippedEntry[] = [];
  const equityCurve: EquityPoint[] = [];
  let cash = capital;
  let openPositions = 0;
  let peakConcurrentPositions = 0;
  let resizedEntryCount = 0;
  let peakEquity = capital;
  let haltedSince: number | undefined;

  /** Run one stage of a member and book what it did to the account. */
  function book(member: ActiveMember, stage: () => void): void {
    const { stages } = member;
    const cashBefore = stages.cash();
    const wasOpen = stages.isOpen();
    const tradesBefore = stages.trades.length;
    stage();
    cash += stages.cash() - cashBefore;
    if (stages.isOpen() !== wasOpen) openPositions += wasOpen ? -1 : 1;
    for (let k = tradesBefore; k < stages.trades.length; k++) closedTrades.push(stages.trades[k]);
  }

  // Every run counts from the account's capital, so its P&L is what it adds.
  function accountEquity(): number {
    return members.reduce((sum, m) => sum + (m.equity - capital), capital);
  }

  /** Halt entries at the drawdown limit; resume when it is below again. */
  function checkDrawdown(equity: number, time: number): void {
    if (maxDrawdown === undefined) return;
    const halted = depthPercent(peakEquity, equity) >= maxDrawdown;
    haltedSince = halted ? (haltedSince ?? time) : undefined;
  }

  /** Fill the waiting entries, best rank first, while slots and cash last. */
  function fillEntries(
    waiting: ActiveMember[],
    equity: number,
    fill: (member: ActiveMember, funds: EntryFunds) => void,
  ): void {
    // The sort is stable: equal ranks keep the order of `datasets`.
    if (rank) waiting.sort((a, b) => (a.rank === b.rank ? 0 : b.rank > a.rank ? 1 : -1));
    for (const member of waiting) {
      const { stages, symbol, signalTime } = member;
      const skip = (reason: SkippedEntry["reason"]) => {
        stages.dropQueuedEntry();
        const { time } = member.candles[member.next];
        skippedEntries.push({ symbol, time, signalTime, reason });
      };
      const share = shareOf(symbol);
      // Nothing is allocated to this symbol, so the account did not miss it.
      if (share <= 0) {
        stages.dropQueuedEntry();
        continue;
      }
      if (haltedSince !== undefined) {
        skip("drawdown");
        continue;
      }
      if (openPositions >= maxPositions) {
        skip("noSlot");
        continue;
      }
      const wanted = equity * share;
      const amount = Math.min(wanted, cash);
      const fees = commission + amount * (commissionRate / 100);
      if (amount <= fees || amount < wanted * MIN_FUNDED_SHARE) {
        skip("insufficientCash");
        continue;
      }
      const cashBefore = cash;
      book(member, () => fill(member, { amount, equity, closedTrades }));
      // `sizing` or the volume limit can ask for less, or for nothing: only an
      // entry that used up all it was given was cut by the cash.
      const short = amount < wanted * (1 - EPSILON);
      if (short && cashBefore - cash >= amount * (1 - EPSILON)) resizedEntryCount++;
    }
    peakConcurrentPositions = Math.max(peakConcurrentPositions, openPositions);
  }

  for (;;) {
    let time = Number.POSITIVE_INFINITY;
    for (const m of members) {
      if (m.next < m.candles.length) time = Math.min(time, m.candles[m.next].time);
    }
    if (time === Number.POSITIVE_INFINITY) break;

    const present = members.filter((m) => m.candles[m.next]?.time === time);
    const active: ActiveMember[] = [];
    for (const m of present) {
      const { stages } = m.run;
      if (stages && m.next >= stages.firstBar) active.push(Object.assign(m, { stages }));
    }

    for (const m of active) {
      book(m, () => {
        m.stages.beginBar(m.next);
        m.stages.fillOpenExit(m.next);
      });
      if (!m.stages.isOpen()) m.equity = m.stages.cash();
    }
    // Known at the open: what the exits there brought in, and the last close of
    // every position still held.
    const equityAtOpen = accountEquity();
    checkDrawdown(equityAtOpen, time);
    fillEntries(
      active.filter((m) => m.stages.hasQueuedEntry()),
      equityAtOpen,
      (m, funds) => m.stages.fillOpenEntry(m.next, funds),
    );
    const mark = (m: ActiveMember) => {
      m.stages.markToMarket(m.next);
      m.equity = m.stages.equityAt(m.next);
    };
    for (const m of active) {
      book(m, () => m.stages.manage(m.next));
      mark(m);
      if (m.stages.hasQueuedEntry()) {
        const candle = m.candles[m.next];
        m.signalTime = candle.time;
        // Ranked on the signal's own bar, also when the entry fills on the next.
        const value = rank?.(m.stages.indicators, candle, m.next, m.candles);
        m.rank = value == null || Number.isNaN(value) ? Number.NEGATIVE_INFINITY : value;
      }
    }
    if (tradeOptions.fillMode === "same-bar-close") {
      const waiting = active.filter((m) => m.stages.hasQueuedEntry());
      const equityAtClose = accountEquity();
      checkDrawdown(equityAtClose, time);
      fillEntries([...waiting], equityAtClose, (m, funds) =>
        m.stages.fillCloseEntry(m.next, funds),
      );
      waiting.forEach(mark);
    }
    for (const m of active) {
      if (m.next !== m.candles.length - 1) continue;
      book(m, () => m.stages.closeAtEnd());
      m.equity = m.stages.equityAt(m.next);
    }

    const equityAfter = accountEquity();
    peakEquity = Math.max(peakEquity, equityAfter);
    checkDrawdown(equityAfter, time);
    const equity = Math.round(equityAfter * 100) / 100;
    const last = equityCurve[equityCurve.length - 1];
    // Candles may share a time; the curve has one point for it.
    if (last?.time === time) last.equity = equity;
    else equityCurve.push({ time, equity });
    for (const m of present) m.next++;
  }

  return {
    symbols: members.map((m) => ({ symbol: m.symbol, result: m.run.finish() })),
    equityCurve,
    finalCapital: accountEquity(),
    peakConcurrentPositions,
    skippedEntries,
    resizedEntryCount,
    ...(haltedSince !== undefined && { haltedSince }),
  };
}
