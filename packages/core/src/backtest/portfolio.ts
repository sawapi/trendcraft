/**
 * Portfolio / Multi-Asset Backtest
 *
 * Phase 1: batchBacktest() - Run independent per-symbol backtests and merge results
 * Phase 2: portfolioBacktest() - Weighted allocation with a per-symbol exposure
 *          cap, fixed for the whole run; nothing rebalances. With
 *          `maxPositions`, one shared account instead (see shared-account.ts).
 */

import {
  periodsPerYearFromSpan,
  reportedProfitFactor,
  sharpeFromReturns,
} from "../analysis/return-metrics";
import type { IndicatorCache } from "../core/indicator-cache";
import type {
  BatchBacktestOptions,
  BatchBacktestResult,
  Condition,
  EquityPoint,
  PortfolioBacktestOptions,
  PortfolioBacktestResult,
  PortfolioMetrics,
  SymbolBacktestResult,
  SymbolData,
  Trade,
} from "../types";
import { assertOneOf, keywords } from "../utils/validate-keyword";
import type { ExtendedCondition } from "./conditions";
import { sumCosts } from "./costs";
import { maxDrawdownPercent } from "./drawdown-tracker";
import type { MtfBacktestOptions } from "./engine";
import { runBacktest } from "./engine";
import { fillsIntrabar } from "./engine-utils";
import { runSharedAccount } from "./shared-account";

const ALLOCATIONS = keywords<NonNullable<BatchBacktestOptions["allocation"]>>()([
  "equal",
  "custom",
]);

// ============================================
// Phase 1: Batch Backtest (Independent)
// ============================================

/**
 * Run independent backtests for multiple symbols and merge results into portfolio metrics.
 *
 * Each symbol runs its own backtest with its allocated capital.
 * Results are aggregated with a merged equity curve and portfolio-level statistics.
 *
 * With a `taxRate`, tax is netted per symbol, not across the portfolio: a
 * gain on one symbol is not offset by a loss on another in the same year.
 *
 * @param datasets - Array of symbol data (symbol + candles)
 * @param entryCondition - Entry condition (shared across all symbols)
 * @param exitCondition - Exit condition (shared across all symbols)
 * @param options - Batch backtest options (capital, allocation, SL/TP, etc.)
 * @param cache - Optional shared indicator cache
 * @returns Batch backtest result with per-symbol and portfolio metrics
 *
 * @example
 * ```ts
 * import { batchBacktest, goldenCrossCondition, deadCrossCondition } from "trendcraft";
 *
 * const datasets = [
 *   { symbol: "AAPL", candles: aaplCandles },
 *   { symbol: "MSFT", candles: msftCandles },
 *   { symbol: "GOOG", candles: googCandles },
 * ];
 *
 * const result = batchBacktest(
 *   datasets,
 *   goldenCrossCondition(5, 25),
 *   deadCrossCondition(5, 25),
 *   { capital: 3_000_000, stopLoss: 5, takeProfit: 15 },
 * );
 *
 * console.log(`Portfolio Return: ${result.portfolio.totalReturnPercent}%`);
 * console.log(`Max Drawdown: ${result.portfolio.maxDrawdown}%`);
 * for (const s of result.symbols) {
 *   console.log(`  ${s.symbol}: ${s.result.totalReturnPercent}%`);
 * }
 * ```
 */
export function batchBacktest(
  datasets: SymbolData[],
  entryCondition: Condition | ExtendedCondition,
  exitCondition: Condition | ExtendedCondition,
  options:
    | BatchBacktestOptions
    | (BatchBacktestOptions & Omit<MtfBacktestOptions, "capital" | "warmupBars">),
  cache?: IndicatorCache,
): BatchBacktestResult {
  if (datasets.length === 0) {
    throw new Error("At least one symbol dataset is required");
  }
  assertUniqueSymbols(datasets);
  assertNoWarmup(options);
  // An unknown allocation used equal weights.
  if (options.allocation !== undefined) {
    assertOneOf("batchBacktest allocation", options.allocation, ALLOCATIONS);
  }

  // Calculate per-symbol capital allocation
  const allocations = calculateAllocations(datasets, options);

  // Run independent backtests per symbol
  const symbolResults: SymbolBacktestResult[] = datasets.map((dataset) => {
    const symbolCapital = allocations[dataset.symbol];
    const backtestOptions = {
      ...options,
      capital: symbolCapital,
    };

    const result = runBacktest(
      dataset.candles,
      entryCondition,
      exitCondition,
      backtestOptions,
      cache,
    );

    return {
      symbol: dataset.symbol,
      result,
    };
  });

  // Merge all trades with symbol tags
  const allTrades = mergeAndSortTrades(symbolResults);

  // Build merged equity curve
  const equityCurve = buildMergedEquityCurve(symbolResults, datasets, allocations);

  // Calculate portfolio metrics
  const portfolio = calculatePortfolioMetrics(
    symbolResults,
    equityCurve,
    options.capital,
    sumFinalCapital(symbolResults),
  );

  return {
    symbols: symbolResults,
    portfolio,
    equityCurve,
    allTrades,
  };
}

// ============================================
// Phase 2: Portfolio Backtest
// ============================================

/**
 * Reject the options and combinations that are not supported, and the removed
 * `rebalance`. A run that ignored them would report the figures of a different
 * strategy from the one asked for.
 */
function assertSupportedPortfolioOptions(options: PortfolioBacktestOptions): void {
  // Every option set is reported at once, so fixing one does not just reveal the next.
  const problems: string[] = [];
  if (options.maxPositions !== undefined) {
    const orderType = options.tradeOptions?.orderType;
    if (orderType !== undefined && orderType.type !== "market") {
      problems.push(
        "`tradeOptions.orderType` with `maxPositions`: only market orders — a limit or stop order fills during the bar, and candles do not tell which symbol's came first.",
      );
    }
    if (options.tradeOptions?.margin !== undefined) {
      problems.push(
        "`tradeOptions.margin` with `maxPositions`: not supported — a shared account trades on its own cash only.",
      );
    }
  } else {
    if (options.rank !== undefined) {
      problems.push(
        "`rank` without `maxPositions`: each symbol trades its own capital, so entries never compete; set `maxPositions` as well.",
      );
    }
    if (options.maxPortfolioDrawdown !== undefined) {
      problems.push(
        "`maxPortfolioDrawdown` without `maxPositions`: each symbol trades its own capital, so there is no account whose drawdown could halt it; set `maxPositions` as well.",
      );
    }
  }
  // `rebalance` was removed from the type. A caller without types (or with
  // old ones) would otherwise have it silently ignored again.
  if ((options as { rebalance?: unknown }).rebalance !== undefined) {
    problems.push(
      "`rebalance`: removed — the allocation is fixed for the whole run; to rebalance, run a new backtest per period with the weights you want.",
    );
  }
  if (problems.length > 0) {
    throw new Error(`portfolioBacktest: unsupported options —\n${problems.join("\n")}`);
  }
}

/**
 * Run a portfolio backtest with weight-based capital allocation and exposure constraints.
 *
 * Unlike `batchBacktest()`, this applies portfolio-level allocation and exposure
 * constraints. Allocation is static: total capital is split across symbols by the
 * weights from the `allocation` strategy, and `maxSymbolExposure` caps each
 * symbol's share of total capital. Capital the cap keeps out of the market is
 * held as portfolio cash and stays in the equity curve and in `finalCapital`.
 * Symbols are backtested independently against their allocated capital, and
 * tax (`tradeOptions.taxRate`) is netted per symbol. The allocation is fixed
 * for the whole run; nothing rebalances.
 *
 * With `maxPositions` the portfolio is one account instead:
 * - All symbols trade from the same cash, at most `maxPositions` at a time. An
 *   entry gets its share of the account's current equity, or the cash that is
 *   left if that is less.
 * - When more entries signal than fit, `rank` decides, or else the order of
 *   `datasets`. That order can change the result a lot, so set `rank`, or run
 *   the datasets in a few orders to see how much. The entries left out are in
 *   `skippedEntries`.
 * - At one timestamp, exits at the open come first, then entries at the open,
 *   exits during the bar and at the close, entries at the close, and last the
 *   close of positions whose data ends. Cash and slots an exit frees serve the
 *   entries after it.
 * - Tax is netted across all symbols.
 *
 * `maxPortfolioDrawdown` then halts new entries while the account is that far
 * below its peak. It sells nothing, so the drawdown can grow past the limit,
 * and a halt with nothing left open lasts to the end (`haltedSince`).
 *
 * @throws If `maxPositions` is not a positive integer, or is combined with
 *   `tradeOptions.margin` or a limit or stop `tradeOptions.orderType`; if
 *   `rank` or `maxPortfolioDrawdown` is set without it; if
 *   `maxPortfolioDrawdown` is not above 0; if the removed `rebalance` is set
 *
 * @param datasets - Array of symbol data
 * @param entryCondition - Entry condition
 * @param exitCondition - Exit condition
 * @param options - Portfolio backtest options
 * @returns Portfolio backtest result
 *
 * @example
 * ```ts
 * import { portfolioBacktest, goldenCrossCondition, deadCrossCondition } from "trendcraft";
 *
 * const result = portfolioBacktest(
 *   datasets,
 *   goldenCrossCondition(5, 25),
 *   deadCrossCondition(5, 25),
 *   {
 *     capital: 3_000_000,
 *     allocation: { type: "equal" },
 *     maxSymbolExposure: 25,
 *     tradeOptions: { stopLoss: 5, takeProfit: 15 },
 *   },
 * );
 *
 * console.log(`Return: ${result.portfolio.totalReturnPercent}%`);
 * console.log(`Peak Positions: ${result.peakConcurrentPositions}`);
 *
 * // One account, at most 5 positions, the strongest 20-bar gain first
 * const shared = portfolioBacktest(
 *   datasets,
 *   goldenCrossCondition(5, 25),
 *   deadCrossCondition(5, 25),
 *   {
 *     capital: 3_000_000,
 *     allocation: { type: "equal" },
 *     maxPositions: 5,
 *     rank: (_indicators, candle, index, candles) =>
 *       index >= 20 ? candle.close / candles[index - 20].close : null,
 *   },
 * );
 * console.log(`Skipped entries: ${shared.skippedEntries?.length}`);
 * ```
 */
export function portfolioBacktest(
  datasets: SymbolData[],
  entryCondition: Condition | ExtendedCondition,
  exitCondition: Condition | ExtendedCondition,
  options: PortfolioBacktestOptions,
): PortfolioBacktestResult {
  if (datasets.length === 0) {
    throw new Error("At least one symbol dataset is required");
  }
  assertUniqueSymbols(datasets);
  assertNoWarmup(options.tradeOptions ?? {});
  assertSupportedPortfolioOptions(options);

  const {
    capital,
    allocation,
    maxPositions,
    maxSymbolExposure = 100,
    maxPortfolioDrawdown,
    rank,
    tradeOptions = {},
  } = options;

  // Calculate target weights
  const weights = calculateWeights(datasets, allocation);

  if (maxPositions !== undefined) {
    if (!Number.isInteger(maxPositions) || maxPositions < 1) {
      throw new Error(
        `portfolioBacktest: maxPositions must be a positive integer, got ${maxPositions}`,
      );
    }
    if (!(maxSymbolExposure >= 0)) {
      throw new Error(
        `portfolioBacktest: maxSymbolExposure must be a non-negative number, got ${maxSymbolExposure}`,
      );
    }
    if (maxPortfolioDrawdown !== undefined && !(maxPortfolioDrawdown > 0)) {
      throw new Error(
        `portfolioBacktest: maxPortfolioDrawdown must be a positive number, got ${maxPortfolioDrawdown}`,
      );
    }
    const { symbols, finalCapital, equityCurve, ...rest } = runSharedAccount(
      datasets,
      entryCondition,
      exitCondition,
      {
        capital,
        maxPositions,
        shareOf: (symbol) =>
          Math.min(
            allocation.type === "fixed" ? weights[symbol] : 1 / maxPositions,
            maxSymbolExposure / 100,
          ),
        rank,
        maxDrawdown: maxPortfolioDrawdown,
        tradeOptions,
      },
    );
    return {
      symbols,
      portfolio: calculatePortfolioMetrics(symbols, equityCurve, capital, finalCapital),
      equityCurve,
      allTrades: mergeAndSortTrades(symbols),
      ...rest,
    };
  }

  // Allocate capital per symbol based on weights
  const symbolCapitals: Record<string, number> = {};
  for (const d of datasets) {
    symbolCapitals[d.symbol] = capital * weights[d.symbol];
  }

  // Run independent backtests per symbol with allocated capital
  // (Phase 2 simplified: independent runs with weight-based allocation + exposure cap)
  const symbolResults: SymbolBacktestResult[] = [];

  // Capital each symbol is actually started with, after the exposure cap. It
  // is what the merged equity curve must fill in before a symbol's first bar,
  // and what the undeployed remainder is measured against.
  const effectiveCapitals: Record<string, number> = {};

  for (const dataset of datasets) {
    const symbolCap = symbolCapitals[dataset.symbol];

    // Enforce max symbol exposure
    const maxExposureCapital = (capital * maxSymbolExposure) / 100;
    const effectiveCapital = Math.min(symbolCap, maxExposureCapital);
    effectiveCapitals[dataset.symbol] = effectiveCapital;

    const result = runBacktest(dataset.candles, entryCondition, exitCondition, {
      ...tradeOptions,
      capital: effectiveCapital,
    });

    symbolResults.push({ symbol: dataset.symbol, result });
  }

  // Whatever `maxSymbolExposure` kept out of the market stays on the books as
  // portfolio cash. Dropping it would report a portfolio that placed no trades
  // at all as having lost exactly the capital the cap withheld.
  const deployed = Object.values(effectiveCapitals).reduce((s, c) => s + c, 0);
  const idleCash = capital - deployed;

  const allTradesWithSymbol = mergeAndSortTrades(symbolResults);
  const peakConcurrentPositions = countPeakConcurrentPositions(allTradesWithSymbol, tradeOptions);

  // Build equity curve and portfolio metrics
  const equityCurve = buildMergedEquityCurve(symbolResults, datasets, effectiveCapitals, idleCash);

  // Both sides of the return have to stand on the same capital: `capital` is
  // the whole portfolio, so the cash a constraint held back belongs here too.
  const portfolio = calculatePortfolioMetrics(
    symbolResults,
    equityCurve,
    capital,
    sumFinalCapital(symbolResults) + idleCash,
  );

  return {
    symbols: symbolResults,
    portfolio,
    equityCurve,
    allTrades: allTradesWithSymbol,
    peakConcurrentPositions,
  };
}

// ============================================
// Internal Helpers
// ============================================

/**
 * Reject `warmupBars`. A warm run's equity curve covers only the bars after
 * the warm-up, so it no longer lines up with the symbol's candles and the
 * merged portfolio curve would silently fall back to trade-stepping.
 */
function assertNoWarmup(options: object): void {
  if ((options as { warmupBars?: unknown }).warmupBars !== undefined) {
    throw new Error(
      "warmupBars is not supported by batchBacktest / portfolioBacktest: per-symbol equity " +
        "curves must cover every candle to be merged.",
    );
  }
}

/**
 * Reject a dataset list that names the same symbol twice.
 *
 * Capital, allocation weights and the merged equity curve are all keyed by
 * symbol, so a repeated name silently collapses several datasets into one on
 * those paths while every sleeve still runs and still counts toward the
 * result — capital stops being conserved. Two datasets for one instrument have
 * no defined meaning here anyway, so this is a caller error, not a mode to
 * support.
 */
function assertUniqueSymbols(datasets: SymbolData[]): void {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const dataset of datasets) {
    if (seen.has(dataset.symbol)) duplicates.add(dataset.symbol);
    seen.add(dataset.symbol);
  }
  if (duplicates.size > 0) {
    throw new Error(
      `Duplicate symbol(s) in datasets: ${[...duplicates].sort().join(", ")}. ` +
        "Each symbol must appear at most once — capital allocation and the merged " +
        "equity curve are keyed by symbol.",
    );
  }
}

/**
 * Calculate per-symbol capital allocations
 */
function calculateAllocations(
  datasets: SymbolData[],
  options: BatchBacktestOptions,
): Record<string, number> {
  const allocations: Record<string, number> = {};

  if (options.allocation === "custom" && options.allocations) {
    // Validate weights sum to ~1.0
    const totalWeight = Object.values(options.allocations).reduce((s, w) => s + w, 0);
    if (Math.abs(totalWeight - 1.0) > 0.01) {
      throw new Error(`Allocation weights must sum to 1.0 (got ${totalWeight.toFixed(4)})`);
    }

    for (const dataset of datasets) {
      const weight = options.allocations[dataset.symbol];
      if (weight === undefined) {
        throw new Error(`Missing allocation weight for symbol "${dataset.symbol}"`);
      }
      allocations[dataset.symbol] = options.capital * weight;
    }
  } else {
    // Equal allocation
    const perSymbol = options.capital / datasets.length;
    for (const dataset of datasets) {
      allocations[dataset.symbol] = perSymbol;
    }
  }

  return allocations;
}

/**
 * Calculate target weights from allocation strategy
 */
function calculateWeights(
  datasets: SymbolData[],
  allocation: PortfolioBacktestOptions["allocation"],
): Record<string, number> {
  const weights: Record<string, number> = {};

  switch (allocation.type) {
    case "equal": {
      const w = 1 / datasets.length;
      for (const d of datasets) weights[d.symbol] = w;
      break;
    }
    case "fixed": {
      const totalWeight = Object.values(allocation.weights).reduce((s, w) => s + w, 0);
      if (Math.abs(totalWeight - 1.0) > 0.01) {
        throw new Error(`Fixed weights must sum to 1.0 (got ${totalWeight.toFixed(4)})`);
      }
      for (const d of datasets) {
        const w = allocation.weights[d.symbol];
        if (w === undefined) {
          throw new Error(`Missing weight for symbol "${d.symbol}"`);
        }
        weights[d.symbol] = w;
      }
      break;
    }
    case "riskParity": {
      // Simplified risk parity: use equal weights as baseline
      // (Full risk parity requires covariance matrix which is out of scope)
      const w = 1 / datasets.length;
      for (const d of datasets) weights[d.symbol] = w;
      break;
    }
    default:
      throw new Error("Unknown allocation type");
  }

  return weights;
}

/** When within a bar a fill happens: at the open, during the bar, or at the close. */
enum BarPhase {
  Open = 0,
  Intrabar = 1,
  Close = 2,
  AfterClose = 3,
}

/**
 * The most positions held at once across all symbols.
 *
 * Trades carry only a bar timestamp, so fills on the same bar are ordered by
 * when within the bar the engine makes them:
 * - Entries: a market order fills at the next bar's open (`next-bar-open`)
 *   or at the signal bar's close (`same-bar-close`); a limit or stop order
 *   fills during the bar, except with `timeInForce: "opg"` (at the open) or
 *   `"cls"` (at the close).
 * - Exits: a partial take profit or scale-out that closes the position fills
 *   during the bar with `slTpMode: "intraday"`, else at the close, whatever
 *   the fill mode; `endOfData` fills at the last close. A stop, take profit,
 *   trailing or breakeven exit also fills during the bar with `"intraday"`.
 *   Every other exit fills at the next bar's open under `next-bar-open` and
 *   at the close under `same-bar-close`.
 *
 * Within one phase an exit is counted before an entry, except during the
 * bar, where OHLC cannot tell which came first: there the entry counts first,
 * so the peak errs high rather than low. A position entered at the close and
 * closed on that bar counts its exit after its entry. A partial exit leaves
 * the position open, so each position counts once, from its entry to its
 * final (non-partial) exit.
 */
function countPeakConcurrentPositions(
  trades: Trade[],
  tradeOptions: PortfolioBacktestOptions["tradeOptions"] = {},
): number {
  const fillMode = tradeOptions.fillMode ?? "next-bar-open";
  const slTpMode = tradeOptions.slTpMode ?? "close-only";
  const orderType = tradeOptions.orderType;
  const tif = tradeOptions.timeInForce;

  const entryPhase =
    orderType !== undefined && orderType.type !== "market"
      ? tif === "opg"
        ? BarPhase.Open
        : tif === "cls"
          ? BarPhase.Close
          : BarPhase.Intrabar
      : fillMode === "same-bar-close"
        ? BarPhase.Close
        : BarPhase.Open;

  const exitPhase = (reason: Trade["exitReason"]): BarPhase => {
    if (reason === "partialTakeProfit" || reason === "scaleOut") {
      return slTpMode === "intraday" ? BarPhase.Intrabar : BarPhase.Close;
    }
    if (reason === "endOfData") return BarPhase.Close;
    if (fillsIntrabar(reason, slTpMode)) return BarPhase.Intrabar;
    return fillMode === "next-bar-open" ? BarPhase.Open : BarPhase.Close;
  };

  const events: { time: number; phase: BarPhase; delta: number }[] = [];
  for (const trade of trades) {
    if (trade.isPartial) continue;
    events.push({ time: trade.entryTime, phase: entryPhase, delta: 1 });
    const phase =
      trade.exitTime === trade.entryTime && entryPhase === BarPhase.Close
        ? BarPhase.AfterClose
        : exitPhase(trade.exitReason);
    events.push({ time: trade.exitTime, phase, delta: -1 });
  }
  events.sort(
    (a, b) =>
      a.time - b.time ||
      a.phase - b.phase ||
      (a.phase === BarPhase.Intrabar ? b.delta - a.delta : a.delta - b.delta),
  );

  let concurrent = 0;
  let peak = 0;
  for (const ev of events) {
    concurrent += ev.delta;
    if (concurrent > peak) peak = concurrent;
  }
  return peak;
}

/**
 * Merge trades from all symbols, tagged with symbol name, sorted by entry time
 */
function mergeAndSortTrades(symbolResults: SymbolBacktestResult[]): (Trade & { symbol: string })[] {
  const allTrades: (Trade & { symbol: string })[] = [];
  for (const sr of symbolResults) {
    for (const trade of sr.result.trades) {
      allTrades.push({ ...trade, symbol: sr.symbol });
    }
  }
  allTrades.sort((a, b) => a.entryTime - b.entryTime);
  return allTrades;
}

/**
 * Merge the per-symbol equity curves into one portfolio curve.
 *
 * Each symbol's backtest emits mark-to-market equity at every candle close, so
 * merging those — rather than stepping the portfolio only when a trade closes —
 * is what makes the curve reflect what the portfolio was actually worth on any
 * given bar. A realized-P&L step curve hides every price move made while a
 * position is open: a strategy that buys near the start and sells at the end
 * produces one step regardless of how violent the ride was, which leaves
 * nothing for a risk metric to measure.
 *
 * Symbols need not share a calendar. The curve carries every timestamp any
 * dataset has, and a symbol that has no bar at that timestamp holds its last
 * known equity (the capital it was started with, before its first bar).
 *
 * `allocations` must be the capital each symbol was actually started with, not
 * the target weights: those two differ once `maxSymbolExposure` binds, and a
 * filler larger than the sleeve's real starting capital shows up as a step
 * down on the symbol's first bar that no trade caused.
 *
 * `idleCash` is portfolio capital that was never deployed to any symbol. It
 * sits at every point of the curve, so a constraint that leaves cash on the
 * sidelines dilutes the portfolio's return rather than vanishing from it.
 */
function buildMergedEquityCurve(
  symbolResults: SymbolBacktestResult[],
  datasets: SymbolData[],
  allocations: Record<string, number>,
  idleCash = 0,
): EquityPoint[] {
  const curveBySymbol = new Map<string, { times: number[]; equity: number[] }>();
  for (const dataset of datasets) {
    const result = symbolResults.find((sr) => sr.symbol === dataset.symbol)?.result;
    const times = dataset.candles.map((c) => c.time);
    const equity = result?.equityCurve;
    if (equity && equity.length === times.length) {
      curveBySymbol.set(dataset.symbol, { times, equity });
      continue;
    }
    // No per-bar curve (a hand-built result): fall back to stepping the
    // symbol's equity at each trade exit, which is all the information there is.
    const stepTimes: number[] = [];
    const stepEquity: number[] = [];
    let running = allocations[dataset.symbol] ?? 0;
    for (const trade of result?.trades ?? []) {
      running += trade.return;
      stepTimes.push(trade.exitTime);
      stepEquity.push(running);
    }
    curveBySymbol.set(dataset.symbol, { times: stepTimes, equity: stepEquity });
  }

  const allTimes = [...new Set(datasets.flatMap((d) => d.candles.map((c) => c.time)))].sort(
    (a, b) => a - b,
  );
  if (allTimes.length === 0) return [];

  // One cursor per symbol, advanced in step with the merged timeline.
  const cursors = new Map<string, number>();
  for (const symbol of curveBySymbol.keys()) cursors.set(symbol, -1);

  const curve: EquityPoint[] = [];
  for (const time of allTimes) {
    let total = idleCash;
    for (const [symbol, series] of curveBySymbol) {
      let cursor = cursors.get(symbol) as number;
      while (cursor + 1 < series.times.length && series.times[cursor + 1] <= time) cursor++;
      cursors.set(symbol, cursor);
      total += cursor < 0 ? (allocations[symbol] ?? 0) : series.equity[cursor];
    }
    curve.push({ time, equity: Math.round(total * 100) / 100 });
  }

  return curve;
}

function sumFinalCapital(symbolResults: SymbolBacktestResult[]): number {
  return symbolResults.reduce((s, sr) => s + sr.result.finalCapital, 0);
}

/**
 * Calculate aggregated portfolio metrics from per-symbol results and merged equity curve
 */
function calculatePortfolioMetrics(
  symbolResults: SymbolBacktestResult[],
  equityCurve: EquityPoint[],
  totalCapital: number,
  finalCapital: number,
): PortfolioMetrics {
  const totalReturn = finalCapital - totalCapital;
  const totalReturnPercent = (totalReturn / totalCapital) * 100;

  // Aggregate trades
  const allTrades: Trade[] = [];
  for (const sr of symbolResults) {
    allTrades.push(...sr.result.trades);
  }

  const tradeCount = allTrades.length;
  const winningTrades = allTrades.filter((t) => t.return > 0);
  const losingTrades = allTrades.filter((t) => t.return <= 0);
  const winRate = tradeCount > 0 ? (winningTrades.length / tradeCount) * 100 : 0;

  const totalProfit = winningTrades.reduce((s, t) => s + t.return, 0);
  const totalLoss = Math.abs(losingTrades.reduce((s, t) => s + t.return, 0));
  const profitFactor = reportedProfitFactor(totalProfit, totalLoss);

  const avgHoldingDays =
    tradeCount > 0 ? allTrades.reduce((s, t) => s + t.holdingDays, 0) / tradeCount : 0;

  const maxDrawdown = maxDrawdownPercent(
    equityCurve.map((point) => point.equity),
    totalCapital,
  );

  // Portfolio Sharpe from the merged mark-to-market equity curve. Pooling
  // per-trade returns across symbols measured cross-sectional trade dispersion
  // rather than portfolio risk, and — being unanchored in time — reported the
  // same number whether those trades spanned three months or eight years.
  const portfolioReturns: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1].equity;
    portfolioReturns.push(prev !== 0 ? (equityCurve[i].equity - prev) / prev : 0);
  }
  const periodsPerYear = periodsPerYearFromSpan(
    portfolioReturns.length,
    equityCurve[0]?.time,
    equityCurve[equityCurve.length - 1]?.time,
  );
  const sharpe = sharpeFromReturns(portfolioReturns, { periodsPerYear });
  const sharpeRatio = Number.isFinite(sharpe) ? sharpe : 0;

  return {
    initialCapital: totalCapital,
    finalCapital: Math.round(finalCapital * 100) / 100,
    totalReturn: Math.round(totalReturn * 100) / 100,
    totalReturnPercent: Math.round(totalReturnPercent * 100) / 100,
    tradeCount,
    winRate: Math.round(winRate * 100) / 100,
    maxDrawdown: Math.round(maxDrawdown * 100) / 100,
    sharpeRatio: Math.round(sharpeRatio * 100) / 100,
    profitFactor,
    avgHoldingDays: Math.round(avgHoldingDays * 10) / 10,
    costs: sumCosts(allTrades),
  };
}
