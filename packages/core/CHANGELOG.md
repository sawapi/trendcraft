# Changelog

## [Unreleased]

### Added — backtests mark, and let you choose, which exit fills on a bar that reached both

With `slTpMode: "intraday"`, a bar that reaches both the stop and the target
does not say which came first, and the backtest takes the stop. Nothing in the
result showed how often that happened, and with narrow levels it can make a
strategy look much worse than it was.

- Such a trade now has `intrabarOrderAssumed: true`. Count these to see how much
  of a result is an assumption.
- The new `intrabarOrder` option chooses the exit: `"stop-first"` (default, as
  before), `"target-first"`, or `"bar-direction"`, which takes the low as first
  on a bar that closed above its open and the high on one that closed below.
- `"bar-direction"` can flatter a result, above all with a very narrow stop.
  `"stop-first"` never picks the better exit.
- Works in `runBacktest`, `runBacktestScaled`, `batchBacktest` and
  `portfolioBacktest`. The `trendcraft-backtest` command takes it as
  `--intrabar-order`, or as `intrabarOrder` in a `--strategy` file. The type is
  exported as `IntrabarOrder`.
- No existing figure changes. A snapshot of a whole result or trade can gain the
  mark, and `settings.intrabarOrder` in `"intraday"` runs.

See [When One Bar Reaches Both](https://github.com/sawapi/trendcraft/blob/main/packages/core/docs/API.md#when-one-bar-reaches-both).

## [0.11.0] - 2026-12-31

Backtests now report what trading cost, and the experimental CandleFormer
predictor is removed. Results are the same as in 0.10.0, except the `tax` of
trades scaled by `applyEquityCurveFilter`.

**Most likely to affect you**

| What | Was | Now |
| --- | --- | --- |
| `trainCandleFormer`, `candleFormer` and the rest of CandleFormer | Exported as experimental | Removed, without a replacement for the predictions |
| Snapshots of a whole backtest result or trade | No `costs` field | Have `costs` |

### Breaking — CandleFormer is removed

The experimental next-candle predictor is gone. It could not work as built: it
was trained to tell whether the next close moves by more than 0.1%, but it read
each candle as one of 17 shapes and four volume levels, without its size, so a
0.1% candle and a 3% candle of the same shape looked the same. The optional
pattern input did not add the size either. It also reported an accuracy with
nothing to compare it to.

- Removed functions: `trainCandleFormer`, `candleFormer`,
  `candleFormerBullish`, `candleFormerBearish`, `quantizeCandle`,
  `tokenizeCandles` and `tokenizePatterns`.
- Removed constants: `CANDLE_FORMER_DEFAULT_CONFIG`, `NUM_CLASSES`,
  `NUM_PATTERNS`, `NUM_SHAPES`, `NUM_VOLUME_BINS`, `PAD_TOKEN`,
  `PATTERN_NAMES`, `PATTERN_NONE`, `PATTERN_VOCAB_SIZE` and `VOCAB_SIZE`.
- Removed types: `CandleFormerConfig`, `CandleFormerOptions`,
  `CandleFormerTrainOptions`, `CandleFormerTrainResult`, `CandleFormerValue`,
  `CandleFormerWeights`, `CandleToken` and `PredictionDirection`.

`classifyShape` and `SHAPE_NAMES` stay and work as before.

**Migration:** there is no replacement for the predictions; to keep using them,
stay on 0.10.0. For `tokenizePatterns`, use
`candlestickPatterns(candles, { requireTrend: false })`. It names every pattern
on a bar, single-candle ones included, where `tokenizePatterns` kept only the
multi-candle one with the highest confidence. For `NUM_SHAPES`, use
`SHAPE_NAMES.length`.

### Added — backtests report what trading cost

Every trade and every result now has `costs`, which splits the costs into
`commission`, `slippage`, `marginInterest` and `tax`, with their `total`. They
were already deducted from the P&L, but only the tax could be read back, so a
losing result did not say whether the strategy or its costs lost the money.
`totalReturn + costs.total` is the P&L before costs.

- Set by `runBacktest`, `runBacktestScaled`, `batchBacktest` and
  `portfolioBacktest` (as `portfolio.costs`), and on the trades of the streaming
  position tracker.
- No existing figure changes. A snapshot of a whole result or trade gains the
  new field, and a saved `ManagedPosition` gains `entrySlippage`.
- The type is exported as `CostBreakdown`.

### Fixed — a trade shrunk by the equity-curve filter kept its full tax

With a `filteredSizeFactor` between 0 and 1, `applyEquityCurveFilter` scaled a
trade's `return` but not its `tax`.

## [0.10.0] - 2026-12-30

This release stops walk-forward analysis from testing, and recommending,
parameters that the training data did not select. Everything else gives the same
results as in 0.9.0.

**Most likely to affect you**

| What | Was | Now |
| --- | --- | --- |
| `walkForwardAnalysis` when no combination passes the `constraints` in a training window | Tested the lowest value of every range | Skips the period and lists it in `skippedPeriods`; throws when every period is skipped |
| Recommendations of `walkForwardAnalysis` and `anchoredWalkForwardAnalysis` with many skipped periods | Judged only by the periods that were tested | None when fewer than half of all periods traded |

### Breaking — walk-forward no longer tests parameters it did not select

When no parameter combination passed the `constraints` in a training window,
`walkForwardAnalysis` tested the lowest value of every range instead (or the
first combination the `paramFilter` accepts), and reported the result as
optimized. It could recommend those values even when no window had selected
anything.

- Such a period is now left out of `periods` and `aggregateMetrics`, and listed
  in the new `skippedPeriods` with the reason. `walkForwardAnalysisFromJSON`
  does the same. `summarizeWalkForward` has a new `skippedPeriodCount`.
- When no period selects anything, `walkForwardAnalysis` throws. The `Safe`
  variants return `OPTIMIZATION_FAILED`.
- Skipped periods count as periods without a trade: when fewer than half of all
  periods traded, nothing is recommended. This also applies to
  `anchoredWalkForwardAnalysis`, which already skipped such periods but judged
  only by the rest, to the `confidence` of `computeRecommendedParams`, and to
  the walk-forward score of `calculateRobustnessScore`.

Results are the same as before when every training window selects something.
Without `constraints` that is usually so. The exceptions are windows without a
drawdown when optimizing `calmar`, `mar` or `recoveryFactor`, windows without a
trade when optimizing `maxDrawdown`, and strategies that throw.

**Migration:** do not assume one entry in `periods` per window; add
`skippedPeriods.length` for the number of windows. Handle the new error, or use
`walkForwardAnalysisSafe`. If periods are skipped, relax the constraints, widen
the parameter ranges, or use a longer `windowSize`. Code that builds a
`WalkForwardResult` itself needs `skippedPeriods: []` to type-check.

## [0.9.0] - 2026-12-30

This release lets `portfolioBacktest` trade all symbols from one account, and
stops walk-forward analysis from turning down a strategy because it trades
rarely. Indicators, signals and single-symbol backtests give the same results
as in 0.8.1.

### Added — `portfolioBacktest` can trade all symbols from one account

`maxPositions` now works (it threw before). It limits how many positions are
open at once and makes the portfolio one account: every entry gets a share of
the account's current equity, a closed position's cash is free for any symbol,
and tax is netted across symbols. Without it, results are the same as before.

- `rank` chooses which signals to fill when there are more than free slots.
  Without it the order of the datasets decides, which can change the result a
  lot.
- `skippedEntries` lists the signals left without a slot or cash, and
  `resizedEntryCount` counts the entries made smaller because cash was short.
- `tradeOptions.margin` and limit or stop orders throw together with
  `maxPositions`.
- `maxPortfolioDrawdown` now works too, together with `maxPositions`: no new
  entries while the account is that many percent or more below its peak. It
  sells nothing, so the drawdown can still grow past the limit. Signals during
  a halt are in `skippedEntries` as `"drawdown"`, and `haltedSince` tells when
  a halt began that lasted to the end of the run.

See [One Account for All Symbols](https://github.com/sawapi/trendcraft/blob/main/packages/core/docs/API.md#one-account-for-all-symbols-maxpositions)
for the rules.

### Changed — walk-forward recommendations no longer count idle periods as losses

`walkForwardAnalysis` and `anchoredWalkForwardAnalysis` recommend by the share
of profitable test periods. A period without a trade counted against that
share, so a strategy that trades rarely was turned down as "overfitting" even
when every period it traded in was profitable.

- The share now counts only the periods that traded. `useOptimizedParams` and
  `useOptimized` can change from `false` to `true`.
- When fewer than half of the periods traded, nothing is recommended and
  `reason` says that there are not enough trades to judge.
- `reason` names the criterion that failed: "Low stability" no longer appears
  when the stability was fine and too few periods were profitable.
- `computeRecommendedParams`, `calculateRobustnessScore` and `formatAWFResult`
  count the same way, so the `confidence` of the first and the walk-forward
  score of the second can change too. The robustness score takes that dimension
  as neutral (50) when fewer than half of the periods traded.

Where every test period traded, the verdict is the same as before; the wording
of `reason` can differ. The metrics themselves are unchanged.

## [0.8.1] - 2026-12-28

This release fixes three edge cases in live trading: the candle before UTC
midnight when the interval does not divide a day, and `maxHistory: 0` in
`createLiveCandle()`. Backtests and indicators give the same results as in
0.8.0.

### Fixed

- **Live sessions with an interval that does not divide a day** (5 or 7 hours,
  for example): the last candle before UTC midnight is shorter than the
  interval, but two places took it as a full one.
  - After `updateStopLoss()` or `updateTakeProfit()` during that candle, the
    first trade of the next one could count toward it. A stop that the next
    candle gapped through then filled at the stop price, not at that candle's
    open.
  - `close()` judged that candle by the time and risk guards later than its
    end, so an entry could be blocked, or let through, by mistake.
- **`createLiveCandle({ maxHistory: 0 })` counted a resent candle twice.** It
  is ignored now, as with any other `maxHistory`. `getState()` has a new
  optional field, `lastCompletedTime`.
- **`addIndicator()` with `maxHistory: 0` warmed up across a gap.** After
  candles had completed, a new indicator still started from the old `history`,
  without the candles in between, and gave wrong values. It now starts from the
  new candles, as documented: an indicator with a window gives `null` until
  enough of them arrive. This also applies after you restore a state saved by
  0.8.0 with completed candles, even with an up-to-date `history`, because that
  state has no `lastCompletedTime`.

## [0.8.0] - 2026-12-26

This release makes backtests and live sessions fill orders at prices the
market traded, without using data from later bars. Stops and targets, tax,
position sizing, the risk guard, pairs and alpha-decay statistics and the ICT
kill zones all give different, more realistic results, mostly with no change to
your code. The package is now ESM only and needs Node.js 22.12 or later.
Backtests with the default options keep their fills, unless an indicator they
use changed.

**Most likely to affect you**

| What | Was | Now |
| --- | --- | --- |
| Stops and targets with `slTpMode: "intraday"` | Filled at the next bar's open by default; a stop the bar gapped through could fill at a price that never traded | Fill on the bar that reaches them, at their price, or at the open for a gapped stop ([details](#breaking--sltpmode-intraday-stops-and-targets-fill-on-the-bar-that-reaches-them)) |
| `taxRate` | Taxed each winning trade, ignored losses | Taxes the net gain of a tax year and carries losses forward ([details](#breaking--taxrate-nets-gains-and-losses-within-a-tax-year)) |
| `atr-based` and `custom` sizing, `volatility` and `composite` slippage | Read the bar the order fills on | Read the bar before it ([sizing](#breaking--atr-based-and-custom-sizing-read-the-fill-bars-range), [slippage](#breaking--volatility-and-composite-slippage-read-the-bar-before-the-fill)) |
| Optimizing on `maxDrawdown` | Returned the deepest drawdown | Returns the shallowest ([details](#breaking--optimizing-on-maxdrawdown-picked-the-deepest-drawdown)) |
| `killZones()`, `detectSessions()` and the other ICT defaults | Fixed UTC windows | New York time with daylight saving time, some with new hours ([time zone](#breaking--ict-sessions-and-kill-zones-follow-new-york-daylight-saving-time), [hours](#breaking--ict-kill-zones-and-the-asia-session-use-the-more-common-hours)) |
| `applyIndicator()`, `through()` | Read a warm-up `null` as a price of 0 | Skip bars without a value ([details](#breaking--applyindicator-and-through-skip-bars-without-a-value)) |
| `bollingerSqueeze()` | A signal every 5 bars of a squeeze | One signal per squeeze ([details](#breaking--bollingersqueeze-signals-once-per-squeeze)) |
| Live exits of `createManagedSession()` and `createPositionTracker()` | Their own fill rules | The rules of an `"intraday"` backtest ([details](#breaking--the-streaming-position-tracker-fills-exits-by-the-backtests-rules)) |
| `riskGuard` in a managed session | `maxPositionPercent` ignored; daily limits had no effect on daily candles | Both apply, and can block entries ([details](#breaking--the-risk-guards-daily-limits-work-on-daily-candles-and-maxpositionpercent-is-applied)) |
| `analyzePair().signals` | Built from the whole sample | Empty unless you pass `hedgeRatioWindow` ([details](#breaking--analyzepair-gives-signals-only-with-hedgeratiowindow)) |
| `require("trendcraft")` from Jest, or from TypeScript with `module: node16` | Loaded the CommonJS build | Needs a change to the Jest or TypeScript config ([details](#breaking--esm-only-and-nodejs-2212-or-later)) |

There are 25 Breaking entries in all. The
[migration guide](https://github.com/sawapi/trendcraft/blob/main/packages/core/docs/migration-0.7-to-0.8.md)
sorts them by what you have to do.

### Breaking — ESM only, and Node.js 22.12 or later

The CommonJS build (the `.cjs` files and their `.d.cts` types) is gone, as
announced, and `engines.node` is now `>=22.12.0` (was `>=22.0.0`). The package
takes over 40% less space once installed.

`import` works as before. So does `require("trendcraft")` in Node.js: from
22.12 it loads ES modules without a flag. What it returns is now read-only,
so a test that replaces an export on it (`t.sma = fake`) no longer can. Two
setups need a change:

- **TypeScript with `module: node16` or `node18`, in a CommonJS project:** the
  import is an error (TS1479). Set `module` to `nodenext` (TypeScript 5.8 or
  later), or make the project ESM. `moduleResolution: bundler` is not affected.
- **Jest with CommonJS tests:** "Must use import to load ES Module". Let Babel
  compile the package (needs `@babel/core` and
  `@babel/plugin-transform-modules-commonjs`). If your config has a `transform`
  for TypeScript, keep it next to this one:

  ```js
  // jest.config.js
  module.exports = {
    transform: {
      "\\.js$": ["babel-jest", { plugins: ["@babel/plugin-transform-modules-commonjs"] }],
    },
    transformIgnorePatterns: ["/node_modules/(?!(.*/)?(trendcraft|@trendcraft)/)"],
  };
  ```

  With Jest 30.4 and Node.js 24.9, or later, you can instead run
  `node --experimental-vm-modules node_modules/jest/bin/jest.js`. The earlier
  notice left out that flag.

### Added — higher timeframes can be cut by a trading session

`resample()` cut intraday periods in UTC, so the 4-hour bars of US stocks
started at 9:30, 11:00 and 15:00 in New York in winter and at 9:30 and 12:00 in
summer. It now takes a `session`:

```ts
const nyse = { ...defineSession("NYSE", 9, 30, 16, 0), timezone: "America/New_York" };
resample(candles, "4h", { session: nyse }); // 9:30 and 13:30, all year
```

Periods under a day count from the session's open, and again after each break.
Longer ones group trading days. Bars outside the session are left
out. `TrendCraft.resample()`, `createMtfContext()`, `createCandleResampler()`
and the timeframes of `createStreamingMtf()` take the same option, and backtests
take it as `mtfSession`. Results without it change only as described below.

### Breaking — streaming weeks start on Monday, and uneven intraday periods keep their length

- **Streaming weeks.** `createCandleResampler()`, `createStreamingMtf()`,
  `createCandleAggregator()` and `createLiveCandle()` started 7-day periods on
  Thursday, the weekday of 1970-01-01. Whole weeks now start on Monday, as the
  `week` unit of `resample()` does. `{ value: 7, unit: "day" }` and its
  multiples change the same way in `resample()`.
- **Minutes.** `resample()` restarted minute periods every hour, so
  `{ value: 90, unit: "minute" }` gave 60-minute candles and 45 minutes gave 45
  and 15 in turn. They now count from UTC midnight.
- **Hours.** `resample()` gave daily candles for periods over 24 hours. They now
  have their length and, like multi-day periods, count from 1970-01-01.
- **Streaming intraday periods** that do not divide a day, such as 5 hours, now
  restart at each UTC midnight, as in `resample()`.

- **`createStreamingMtf()`** throws when two timeframes have the same
  `intervalMs`: one replaced the other in the snapshot.

`getPeriodStart()` changes with `resample()`. The periods of every timeframe
shorthand stay the same.

Migration: rebuild saved streaming state for the periods above. Otherwise the
candle that was half built when saved keeps its old start and ends at the next
new boundary, so it is shorter than usual, and the candle after it can miss what
came before the save.

### Breaking — ICT kill zones and the Asia session use the more common hours

In New York time:

| Window | Before | Now |
|---|---|---|
| Asian KZ, Asia session | 19:00-00:00 | 20:00-00:00 |
| London Open KZ | 02:00-04:00 | 02:00-05:00 |
| NY Open KZ | 07:00-09:00 | 07:00-10:00 |

London Close KZ and the other sessions are unchanged. No kill zone covered
09:00-10:00, which includes the open of the US stock market at 09:30. London
Open ended an hour before most descriptions of it, and the Asian window is most
often given as 20:00 to midnight.

This changes the defaults of `killZones()`, `detectSessions()`,
`sessionStats()` and `sessionBreakout()`. Sources differ on these hours, so the
API docs now show how to pass your own.

Migration: to keep the old hours, change the presets and pass them in:

```ts
const zones = getIctKillZones().map((z) => {
  if (z.name === "Asian KZ") return { ...z, startHour: 19 };
  if (z.name === "London Open KZ") return { ...z, endHour: 4 };
  if (z.name === "NY Open KZ") return { ...z, endHour: 9 };
  return z;
});
killZones(candles, zones);

const sessions = getIctSessions().map((s) =>
  s.name === "Asia" ? { ...s, startHour: 19 } : s,
);
detectSessions(candles, sessions);
```

### Breaking — `volatility` and `composite` slippage read the bar before the fill

`runBacktest()` set the `volatility` and `composite` slippage of a fill from the
ATR and close of the bar it filled on. An order that fills at the open cannot know
that bar's range or close, and a wide fill bar raised its own cost. On flat bars
at 100 with an ATR(14) of 2, widening only the fill bar to 70-130 raised the slippage
with `atrMultiplier: 0.1` from 0.2% to 0.61%.

Both now come from the bar before the fill, for every kind of fill. The first bar
with an ATR has none before it, so the volatility part is 0 there. The volume part
still uses the volume of the fill bar.

Migration: nothing to change in code. Backtests with these two models have different
costs; re-run them if you compare against stored results. `fixed` and `volume`
slippage are unchanged. `calculateDynamicSlippage()` changes only for a candle whose
close is 0 or less: the volatility part is now 0, not infinite or negative.

### Added — Wyckoff: the test after a UTAD

`wyckoffPhases()` reported the test that follows a spring, but not the one that
follows a UTAD in a distribution range. Once price has declined off the UTAD (a
close below the UTAD bar's low), a later bar that comes back toward the range
high, stays below the UTAD high and trades less volume than the UTAD is now
reported as `test`. It is reported once, before the `SOW`.

`event` and `eventsDetected` can now hold `test` in a distribution. `phase`,
`subPhase`, `confidence` and the other events stay the same.

### Fixed — a signal manager's saved state no longer changes afterwards

The state returned by `createSignalManager().getState()` shared its signals with
the manager. As the manager ran on, a saved signal could turn from `ACTIVE` to
`EXPIRED`, and running a manager restored from a state changed that state too.
Signals are now copied on save and on restore. A state written to JSON right
away was not affected.

### Breaking — a stop or target moved while a bar forms applies from then on

`updateStopLoss()` and `updateTakeProfit()` of `createManagedSession()` replaced
the level for the whole forming bar, also for the part traded before the call.
That went wrong both ways:

- A new level filled at a price from before it was set. A long from 100 that
  dipped to 98 and was back at 101 when its stop was raised from 95 to 99 was
  stopped out at 99.
- An exit already reached was forgotten. A long whose stop at 95 had been passed
  at 94 stayed open when the stop was then lowered to 90.

The bar so far is now tested against the old levels when you change one, and the
rest of the bar against the new ones.

Migration: both methods now return events, as `closePosition()` does, instead of
nothing. Handle them: an exit the bar had already reached, partial or full, comes
from this call and not from `onTrade()`. If it closed the position, the new level
is dropped. The bar before the change counts as an earlier bar, so a
`trailingStop` hangs from its high (for a short, its low) and a `breakevenStop`
it armed is active for the rest of the bar. The equity is marked at the latest
price when you change a level, which can raise the peak that
`maxDrawdownPercent` is measured from. A call from an entry or exit condition
waits for the end of the running `onTrade()`; it used to apply to the completed
bar at once. A session on which you never call the two methods gives the same
results as before. One that calls them on each `candle` event does not always: a
bar completes with the first trade of the next one, so the change splits that
next bar after its first trade.

The state of a session saved in such a bar has a new optional field, `levelBar`.
States saved before load as they did.

### Breaking — the risk guard's cooldown starts with the loss that reaches the limit

`cooldownMs` ran from the first `check()` after `maxConsecutiveLosses` was
reached, in a session the next entry signal. That signal was always blocked,
even when it came long after the losses, and the cooldown began only then. It
now runs from the loss itself: with `cooldownMs` of 30 minutes, a signal an hour
after the last loss is allowed. When a completed candle closed the position in
a managed session, that is the time of the trade that completed the candle.

`RiskGuard.reportTrade()` takes the candle's start time as an optional third
argument, as `check()` takes it as its second, so that a trade counts toward the
candle's day while the cooldown runs from the time you report. The reason during
a cooldown is now "Cooldown active until … (3 consecutive losses)", from the
first blocked entry on, and also when that loss reached a daily limit as well.

Migration: if you call `reportTrade()` or a managed session's `closePosition()`
yourself, pass the time the trade closed or you learned of it, not the start of
its candle. The cooldown runs from that time, so from the start of the candle a
cooldown no longer than the candle is over before it blocks anything. A time
ahead of your data, such as `Date.now()` in a replay, blocks until the data
reaches the end of that cooldown. A `cooldownMs` of 0 no longer blocks an entry.

### Fixed — a managed session with no equity left blocks entries instead of throwing

A loss can exceed the equity, for example when a short gaps through its stop.
The next entry signal of `createManagedSession()` then threw "accountSize must
be positive" out of `onTrade()` with `fixed-fractional`, `atr-based` and, given
a `stopLoss`, `risk-based` sizing. Otherwise it emitted an `entry` that opened
nothing. `onTrade()` now emits `blocked` for every sizing method, also without a
risk guard.

### Fixed — a restored session or position tracker no longer changes the saved state

`createManagedSession()` and `createPositionTracker()` kept working on the
`position` and `account` objects of the state passed to them. Running the
restored session changed that state, so restoring from it a second time started
from a different position and equity. Both are now copied. A state that went
through JSON was not affected.

### Breaking — the risk guard's daily limits work on daily candles, and `maxPositionPercent` is applied

- **Daily limits.** A guarded or managed session judged an entry by the day of
  the trade that completed its candle, while a managed session counts the trades
  the candle closed toward the day the candle started. On daily candles the two
  never matched, so `maxDailyLoss` and `maxDailyTrades` blocked nothing. An entry
  is now judged by the day its candle started, too. On shorter candles this
  changes only an entry on the last candle of the day.
  `RiskGuard.check()` takes that time as an optional second argument.
- **Losing streak.** With `cooldownMs` set, a new day no longer ends a losing
  streak or a running cooldown; a winning trade or the end of the cooldown does.
  A cooldown that began late in the day used to end at the reset. Without
  `cooldownMs` the streak still ends with the day, so on daily candles a
  `maxConsecutiveLosses` above 1 needs a `cooldownMs`; before, no value of it
  blocked anything there.
- **`maxPositionPercent`.** `createManagedSession()` ignored it. It now blocks an
  entry above the limit, with a `blocked` event that gives the size.

Migration: check your `riskGuard` options, since limits that did nothing can now
apply. Report trades with the time of your data: the guard does not go back to a
day before the latest one it has seen for an entry signal, so a replay of old
candles that reports `Date.now()` stays on today's limits. The default `sizing` uses 100% of the equity, so a lower
`maxPositionPercent` blocks every entry until you choose a smaller `sizing`.

### Fixed — an entry on the candle of a stop-out is held to the risk limits

`createManagedSession()` asked the risk guard about all events of a candle
before it reported the trades that candle closed. With `maxDailyLoss: -3000`, a
candle that stopped out a position for a loss of 5,000 and also gave an entry
signal opened a new position. The guard now judges the entry after the exits
are reported, for `maxDailyLoss`, `maxDailyTrades`, `maxConsecutiveLosses` and
`maxDrawdownPercent` alike, and the session emits `blocked` instead of `entry`.
A win likewise counts for an entry on its candle, for example one that ends a
losing streak.

The guard also knows the candle's equity by then, so an `entry` signal that
comes while a position is held can now be reported as `blocked` for
`maxDrawdownPercent`, or the reverse. Neither opens a position.

`createGuardedSession()` does not know your trades until you report them, so it
still judges the entry first; the API docs say how to handle that.

Two fixes in `RiskGuard.reportTrade()`, in every session:

- A trade of a day before the latest one the guard has seen no longer counts
  toward the daily limits. It used to clear the current day's counters. With
  `cooldownMs` set it still counts toward the losing streak, and a win ends it.
  Pass times in order: if you then check an earlier time again, that trade is
  missing from the daily limits.
- A loss reported after a cooldown ran out starts a new losing streak. Without a
  check in between, it used to be cleared together with the old one at the next.

### Breaking — a forced exit no longer skips the stops its candle reached

When a time guard's force-close zone or a blackout closed a position,
`createManagedSession()` closed it at the candle's close without testing that
candle against the stops and targets. With a 5% stop on a long from 100, a
candle that fell to 90 and closed at 104 was recorded as a 4% profit; it is now
stopped out at 95. Stops, targets and partial take profits the candle reached
fill first, and what is left closes at the close. This holds for a candle that
completes in the zone and for one still forming when the zone begins.

The `force-close` event now comes after the `candle` event of the candle that
completed with it, in `createGuardedSession()` too; it used to come before. A
managed session therefore also emits that candle's `position-update` before a
forced exit, and the exit's `mfe` and `mae` include the candle. So do the peak
equity and drawdown of the account and the risk guard: the position is marked
at the candle's close before the exit pays its costs and tax, as it already was
for an exit signal. With a high `taxRate`, `maxDrawdownPercent` can block
entries it used to allow.

Migration: nothing to change in code, unless it relies on `force-close` coming
before `candle`. Forced exits can differ from those of 0.7.0.

### Breaking — the streaming position tracker fills exits by the backtest's rules

`createPositionTracker()`, and with it `createManagedSession()`, had its own
rules for the price and order of exits, so a strategy exited differently live
than in a backtest with `slTpMode: "intraday"`. A bar passed to `updatePrice()`
now fills by the same rules. For a long from 100:

- A stop the bar gapped through fills at the open. With a 5% stop, a bar that
  opened at 80 was recorded as sold at 95, a price it never traded at, which
  understated the loss; it is now 80.
- A trailing stop is tested against the peak of the earlier bars, and a
  breakeven stop from the bar after the one that armed it. Both used to assume
  that a bar's high came before its low.
- Of several stops, the nearest to the price fills. The fixed stop loss used to
  win over a trailing or breakeven stop the price had to pass first, and a
  target won over both of those.
- A partial take profit on the way to the full target fills first. The whole
  position used to go at the target.
- A target or partial level that the open already reached fills ahead of a stop
  reached later in the bar.
- `mfe` and `mae` count the closing bar only from its open to the exit.

Migration: pass `updatePrice()` each completed bar once. If you call it with a
bar that is still forming, change that: the bar would be tested against its own
earlier high and low. `createManagedSession()` already does this, so nothing
changes in its code. Exits can differ from those of 0.7.0.

### Fixed — managed session events when a partial take profit's bar also closes the position

- `createManagedSession()` emitted no `position-partial-close` event when the
  rest of the position closed on the same bar; it now emits it before
  `position-closed`. `PartialFillResult` has a new `remainingPosition` field,
  the position that fill left open. The event's `remainingPosition` is that
  one too: its peak, trough, `maxProfitPercent` and `maxLossPercent` no longer
  include the rest of the bar. Use `getPosition()` or `getState()` for those.
- A partial take profit with `sellPercent: 100` was reported to the risk guard
  twice, counting its profit and the trade double in the daily limits.

### Breaking — `slTpMode: "intraday"` fills partial exits and queued tranches in price order

Three cases where a bar's fills came in an order the price cannot take:

- A bar that reached the full target closed the whole position there, although
  the price had passed a partial take profit or scale-out level on the way.
  With `takeProfit: 10` and half to be sold at +5%, a long from 100 on a bar up
  to 111 sold everything at 110; it now sells half at 105 and half at 110.
  Partial take profit and scale-out levels reached on one bar fill nearest
  first, whatever order they are listed in. The old order made results look
  better than they were.
- A target or partial level that the open already reached lost to a stop the bar
  reached later. With a 5% stop and a 10% target on a long from 100, a bar that
  opened at 112 and fell to 94 filled the stop at 95; it now fills the target at
  110, because the open comes first. When only the high reaches the target, the
  stop still fills.
- `runBacktestScaled()` with `fillMode: "next-bar-open"` bought a queued tranche
  at the open before it tested the stops. With a 5% stop on a long from 100 and
  an open of 94, it bought at 94, which lowered the average entry price and the
  stop with it, so the position was held. A stop or target that the open
  already reaches now fills first: a full exit cancels the tranche, and a
  partial take profit sells before the tranche is bought.

`"close-only"` mode is unchanged.

Migration: nothing to change in code. Backtests with `slTpMode: "intraday"` and
targets, partial exits or scaled entries can give different exits; re-run them
if you compare against stored results.

### Breaking — `slTpMode: "intraday"` stops and targets fill on the bar that reaches them

With `fillMode: "next-bar-open"` (the default) and `slTpMode: "intraday"`, a
bar whose high or low reached a stop or target queued the exit for the next
bar's open. A 5% stop on a long from 100, on a bar that fell to 95 and closed
at 103, filled at the next open of 103: a `stopLoss` exit with a 3% profit.
Partial take profits and scale-outs already filled at their price on the bar
that reached it.

A stop loss, take profit, trailing or breakeven exit, ATR versions included,
is an order at a price set before the bar trades. In `"intraday"` mode it now
fills on the bar that reaches that price, at that price, or at the open for a
stop the bar gapped through, in both fill modes. That includes the bar an
entry filled on at the open. The example above now exits at 95 (−5%).
`runBacktest()`, `runBacktestScaled()` and everything built on them (portfolio,
batch, walk-forward, optimization) follow this.

Three rules for bars that reach more than one level changed with it, in both
fill modes with `slTpMode: "intraday"`:

- A bar that reaches both a stop and a target fills the stop, unless its open
  already reached the target (see the entry above). This already held
  for the stop loss, but a trailing or breakeven stop lost to the target, even
  on a bar that opened beyond the stop. Of several stops, the nearest to the
  price fills, and so does the nearer of `takeProfit` and the ATR target; the
  fixed stop loss used to win over a trailing stop the price had to pass first.
- A margin call is judged at the close, on what the bar left open. It used to
  come first and replace a trailing, ATR or breakeven stop, or a target, that
  the bar had already reached.
- `mfe` and `mae` count the exit bar only from its open to the exit price. They
  included the whole bar: a trade stopped at −5% could report an `mae` of 40.

`next-bar-open` still delays what is decided at a close: entries, signal
exits, time exits, margin calls, and every exit in `slTpMode: "close-only"`
(the default), which is unchanged.

`portfolioBacktest()` now counts a position entered at a bar's close and closed
on that same bar in `peakConcurrentPositions`, in every mode; it was left out.

Migration: nothing to change in code. Backtests that set `slTpMode:
"intraday"` give different exits; re-run them if you compare against stored
results.

### Breaking — `applyIndicator()` and `through()` skip bars without a value

`applyIndicator()` and `through()` passed a `null` in the input, usually the
previous indicator's warm-up, to the next indicator as a price of 0. EMA(9) of
RSI(14) read 0 while the RSI had no value, then climbed from 0 for dozens of
bars: with the RSI at 73.4 on its first bar, the EMA read 14.7, and a rule
such as "below 30" fired where nothing was oversold.

Bars without a value are now left out of the calculation. The next indicator
starts at the first value and its own warm-up counts from there, so EMA(9) of
RSI(14) has its first value on bar 22. Those bars stay in the output, at the
same time, with no value: `null`, or for an indicator with several fields an
object whose fields are `null` and whose lists are empty. A gap in the middle
of the input is treated the same way. Input without `null` gives the same
result as before.

`seriesToCandles()` still turns `null` into 0.

Migration: results of a chained indicator change. For most the difference fades
after the first bars; some, such as `mcginleyDynamic()`, change over the whole
series. They can be `null` where the indicator's own type has no `null` (such as
`obv`). Positions in the output that count bars now count only the bars with a
value: for `startIndex` of `fairValueGap()` use `startTime` instead, and for
`swingHighIndex` and `swingLowIndex` of `swingPoints()`, which say how many bars
ago, count back over the bars with a value. An indicator that returns fewer entries
than bars leaves the skipped bars out. Indicators that read only the time, such
as `killZones()`, have no value on skipped bars either; run them on the candles.
To keep the old results, call the indicator on `seriesToCandles(series)`.

### Breaking — ICT sessions and kill zones follow New York daylight saving time

`getIctSessions()` and `getIctKillZones()` returned the windows in UTC,
converted from New York time with a fixed 5-hour offset. During daylight
saving time, about 65% of the year, every window was one hour late on the New
York clock: in July, NY AM ran 09:30-12:00 instead of 08:30-11:00.

Both now return the windows in New York time with `timezone:
"America/New_York"`, so they keep their New York hours all year. This changes
the defaults of `detectSessions()`, `killZones()`, `sessionStats()` and
`sessionBreakout()` for bars in daylight saving time; bars in standard time
give the same result as before.

Migration: code that reads `startHour` or `endHour` from these presets gets
New York hours instead of UTC. To keep the old windows, pass your own
definitions with the UTC hours and no `timezone`.

### Fixed — `mfi()` and `cci()` read floating-point rounding as a price move

Two bars can have the same typical price while the computed values differ in
the last digit, e.g. 66.06 and 66.05999999999999. `mfi()` counted that as a
move and added the whole bar to the positive or negative flow; one such bar
can shift MFI(14) by several points. Such bars now add to neither flow.

`cci()` returned 0 for a flat window only when the average came out exactly
equal to the price. Otherwise it divided the rounding error by itself: 20
bars at a typical price of 66.06 read 66.67. A window whose prices are all
equal, rounding aside, now reads 0.

`createMfi()` and `createCci()` follow the same rules. Prices count as equal
when they differ by at most 1e-14 of their sum, so a 0.01 move still counts at
a price of 1e11. Series whose high and low have opposite signs, such as
spreads, can still exceed that when the prices nearly cancel out.

### Fixed — `klinger()` and `weisWave()` read floating-point rounding as a price move

Two bars can have the same high + low + close, or the same midpoint, and still
compute to values one rounding step apart. `klinger()`, which counts an unchanged
bar as down, could count such a bar as up. `weisWave()` with `method: "highlow"`
could start a new wave on it. Both now treat the prices as equal, and so do
`createKlinger()` and `createWeisWave()`. The tolerance and its limits are those of
`mfi()` above. The default `method: "close"` compares input prices and is unchanged.

### Fixed — `awesomeOscillator()` and the `weisWave()` threshold read rounding as a price move

`awesomeOscillator()` and `createAwesomeOscillator()` now read exactly 0 when the two
averages differ only by rounding. On identical bars they could return a value such as
1.4e-14, which counts as above zero. The streaming version keeps a running sum, so
after a fall from a much higher price a tiny remainder can stay.

`weisWave()` and `createWeisWave()` no longer start a new wave on a move of exactly
`threshold`, whose computed size can come out slightly larger. This affects both
methods. With `method: "close"` and `threshold: 0`, the defaults, results change only
when the closes you pass in are themselves computed, such as adjusted prices, and
differ by rounding alone.

The tolerance and its limits are those of `mfi()` above.

### Breaking — `taxRate` nets gains and losses within a tax year

`taxRate` charged tax on each winning trade's profit before commissions and
never set losses against it. A trade from 100 to 110 followed by one from
110 back to 100, which leaves an untaxed full-capital run at 100,000, ended at 98,153 with
`taxRate: 20.315`: 1,847 of tax on a year that made nothing. A trade that
rose 1% but lost money after a 0.6% commission each way was taxed as well.

Tax is now charged on realized P&L after commissions, slippage and margin
interest, netted within a tax year. At every close, partial exits and
scale-outs included, the year's net P&L so far, less losses carried from
earlier years, is taxed at `taxRate`, and the difference from the tax
already paid that year is paid, or refunded when negative, at that close.
Over a year the tax paid is `taxRate` × the year's net gain. A year that
ends with a net loss carries it forward; older losses are used first, and
only as much as needed. In the example above, the first trade pays 2,031.50
and the second refunds all but 37.52: the tax withheld on the first trade
made the second position smaller, so the year nets +184.70. With two
equal-size trades the year nets 0 and no tax remains.

New options, in `runBacktest()`, `runBacktestScaled()`,
`createPositionTracker()` and `createManagedSession()`:

- `taxYearStart` (default `{ month: 1, day: 1 }`): first day of the tax
  year, e.g. `{ month: 4, day: 6 }` for the UK.
- `taxTimezoneOffsetMs` (default `0`): the UTC offset of the clock that
  decides a close's tax year, which is the year of its exit time.
- `lossCarryforwardYears` (default `Infinity`): how many later years a net
  loss can offset; `3` for Japan, `0` for none.

Each close records the tax it settled as `Trade.tax`, negative for a
refund. Backtests and the streaming tracker settle tax with the same code
and give the same numbers for the same trades. The tracker's state (and so
a `ManagedSession`'s) keeps the tax year in `taxState`; a state saved by an
earlier version still loads and starts a fresh tax year at its next close.
A close dated before the current tax year (out-of-order input) is settled
in the current year, and a February 29 `taxYearStart` begins on March 1 in
a non-leap year. `BacktestSettings` records `lossCarryforwardYears` only
when it is finite (JSON would write `Infinity` as null).
Invalid tax options now throw (a negative or non-finite `taxRate`, a
`taxYearStart` day that does not exist, a negative or fractional
`lossCarryforwardYears`).

`batchBacktest()` and `portfolioBacktest()` run each symbol as a separate
backtest and net each symbol on its own, so a gain on one symbol is not
offset by a loss on another in the same year. The test windows of
`walkForwardAnalysis()` and `anchoredWalkForwardAnalysis()` settle tax
through one ledger in time order, as consecutive periods of one strategy:
with 20% and test windows closing +10,000 and then −10,000 in the same
year, the second window refunds the 2,000 the first paid, and a net loss in
one year is carried into later windows. Overlapping test windows
(`stepSize` or `expansionStep` below `testSize`) trade the same bars twice
and net each window on its own, as training windows do. The tax options
(`taxRate`, `taxYearStart`, `taxTimezoneOffsetMs`, `lossCarryforwardYears`)
are expected to be the same in every window; in `walkForwardAnalysis()` they
come from `createStrategy(bestParams).options`, so if they vary with the
parameters, each window's values apply to that window's closes, and a window
with `taxRate` 0 settles nothing and passes the ledger on unchanged. Because
`calculateRobustnessScore()` scores walk-forward through
`walkForwardAnalysis()`, its walk-forward dimension also changes when a
`taxRate` is set.

Not modelled: different rates by holding period, offsetting trading losses
against other income, annual tax-free allowances, wash-sale rules, and tax
on open positions. With `taxRate` 0 or unset, results are unchanged and
`Trade.tax` is not set.

Migration: no code change is needed, but every run with a `taxRate` now
reports different results: re-run any you stored. Set `taxTimezoneOffsetMs`
(for example `9 * 3_600_000` for Japan) if trades close near midnight UTC
on New Year's Eve, and `lossCarryforwardYears` if your tax rules limit the
carryforward. Code that recomputed tax from `Trade.return` can read
`Trade.tax` instead; note it can be negative.

### Fixed — published files referred to missing source maps; `SwingLevel` is exported

The published JavaScript and declaration files ended in
`//# sourceMappingURL=*.map` comments (1,116 of the 1,145 files in the
packed package), but no `.map` file is published, so tools that follow
them found nothing. The build no longer emits source maps or declaration maps, so the
comments are gone; the published file list is unchanged.

`LiquiditySweepState` referred to a `SwingLevel` type that was not
exported, so the type of the state's `recentSwingHigh` / `recentSwingLow`
could not be imported by name; it was reachable only indirectly, as
`LiquiditySweepState["recentSwingHigh"]`. `SwingLevel` is now exported from `trendcraft/incremental` (and
`incremental.SwingLevel`).

### Fixed — docs: streaming examples discarded the state restored from `fromState`

The `createPipeline`, `createStreamingMtf`, `createTradingSession`,
`createGuardedSession` and `createManagedSession` examples wrote indicator
factories as `create: () => createSma({ period: 20 })`. On resume from
`fromState` these factories receive each indicator's saved state, and that
form drops it: a restored pipeline's SMA(5) read `null` on the next candle
instead of continuing, and `createStreamingMtf().peek()` at a period change
left out the period just completed.

The examples in the API docs, cookbook, `llms.txt`, `llms-full.txt`, the
quick-start example and the JSDoc now use
`create: (s) => createSma({ period: 20 }, restoreState(s))`, and
`PipelineIndicatorConfig.create` documents that it receives the saved state
and must have no side effects. The `createSignalEmitter` example, which has
no `fromState`, uses the same form for consistency. A test now fails if a
documented example drops the state again. The code is unchanged.

### Fixed — docs: `hmmRegimes()` values at past bars use later bars

The manifest recommended `hmmRegimes()` for strategy gating and described
`probabilities` as the full posterior. Neither matched the code: the model
is fitted on the whole input and `regime` / `label` come from Viterbi
decoding of the whole input, so the value at a past bar depends on the bars
after it, and `probabilities` are forward (filtered) probabilities under
those whole-input parameters. On a 600-bar series, the label of 26 of 40
sampled bars changed between a fit on the candles up to that bar and a fit
on all 600.

The manifest, JSDoc and API docs now say so, and show how to gate trades
without look-ahead: refit on the candles up to each decision bar and read
the last element. The computation is unchanged.

### Changed — an engulfing body may share one end with the previous body

`candlestickPatterns()` reported an engulfing only when both ends of the
body lay strictly outside the previous body. On markets that trade around
the clock, each bar opens at the previous close, so the pattern almost never
appeared: a 5,000-bar random walk built that way gave none, with or without
`requireTrend`.

One end may now equal the previous body's end, as long as the other lies
strictly outside. Such a pattern has confidence 70; both ends strictly
outside keeps 80. The same random walk gives 1,256 engulfings (766 with
`requireTrend`). `detectCoachingSignals()` now uses the same rule: it used
to accept a body of exactly the previous size, which no longer counts, and
it now accepts a doji (open equal to close) as the previous candle.

A doji counts as a bullish candle (close at or above open), so a doji
followed by a down bar that covers it is a bearish engulfing, while a doji
followed by an up bar is not a bullish one; TA-Lib's `CDLENGULFING` treats
it the same way. `tokenizeCandles()` reads these patterns,
so it now emits more engulfing tokens.

### Fixed — `detectTriangle()`, `detectWedge()` and `detectChannel()` looked only at the end of the data

Each detector fitted trendlines to only the last 10 windows of swing points
(per window size and swing scale), so patterns earlier in the series were
never found, and a pattern found on a shorter series disappeared once more
bars were added. On a 2,000-bar random walk, the first triangle was at bar
1857 and the first wedge and channel at bar 1810 (34 triangles, 11 wedges,
3 channels); conditions built on them, such as `triangleDetected`, could
fire only near the end of a backtest.

Every window of swing highs is now examined, from the first. The lows of a
window are the swing lows within the bar span of its highs; they used to be
taken by the same position in the list of lows, so the two lines could
describe different stretches of the chart. Of several overlapping patterns
of the same type (sharing more than half of the shorter span), only the one
that can be detected first is reported. On the same data: 17 triangles, 30 wedges and
36 channels, the first at bars 278, 84 and 84. Detection on 20,000 bars
takes about 0.1–0.2 s per detector.

A pattern is reported from its `detectableTime`, the bar at which its last
pivot is confirmed. From then on it is still reported, with the same type
and span, when bars are added; its `time`, `confirmed`, breakout fields and
target can change until `maxBreakoutBars` bars have passed. The result of
each detector is now ordered by `detectableTime`, then by start, not by
`time`.

### Fixed — `processSignalsBatch()` counted signals as bars

`processSignalsBatch()` passed only the bars that had a signal to the
signal manager, so `cooldown.bars` and `debounce.bars` counted signal
occurrences, not bars. With signals on bars 0, 20, 40 and
60, `cooldown: { bars: 3 }` kept only bars 0 and 60, and
`debounce: { bars: 2 }` activated a signal seen on bars 0 and 50.

It now takes the candles as an optional third argument, `bars`, and steps
through every one of them, so the result matches calling `onBar()` on every
bar: all four signals are kept and the debounced one never activates. A
signal whose time is not a bar time is counted at the last bar at or
before it (before the first bar, at the first bar; after the last bar, at
the last bar), and a bar passes on at most one signal per signal key, so
two signals on the same bar count once toward `debounce.bars`. Without `bars` the old
timeline (signal times only) is kept; the docs now say so. The `ms`
settings were not affected. `expiry` never changes the batch result, since
a signal is returned on the bar it activates; the docs now say so too.

### Added — `detectGaps` and `validateCandles` read a trading calendar

`GapDetectionOptions` takes a `calendar`: any object with
`isTradingDay(date)`. Gaps are then measured in trading time. The closed
days between two bars are taken off the elapsed time, and so is the usual
break between sessions (the lower quartile over consecutive sessions in
the data).
What remains is judged by `maxGapMultiplier`, as it is within one day. So
overnight, weekend and holiday breaks are not reported. A hole that runs
into or across them, or a missing trading day, is reported once it is long
enough. A year of US 5-minute bars, with no bar missing, gave 204 warnings
without a calendar and 4 with one: the three early closes and the night
the clocks went back, each longer than the usual break.

Without a calendar, intraday bars got a warning every night, and the docs
suggested attaching `isTradingDay` for holiday-aware gap detection although
nothing read it.

`isTradingDay` receives 00:00 UTC of each date. The calendar has no session
hours, so a lunch break is still a gap, and for a market whose sessions
run across 00:00 UTC (FX, Sydney) weekends and holidays are reported: the
calendar is for markets whose sessions sit within a UTC date. When a calendar is given, `skipWeekends` is not used. A calendar
without `isTradingDay`, such as a `TradingCalendar` preset, throws a
`TypeError`.

### Changed — the average ATR% is named `avgAtrPercent`

Screening's `atrPercent` was the average ATR% over the last 252 bars,
while the `atrPercentAbove` / `atrPercentBelow` conditions read the current
bar's ATR%, and the docs used the same 2.3 threshold for both. In one
measured case a symbol whose latest bar's ATR% was 5.37% averaged 1.34%
over 252 bars, so `minAtrPercent: 2.3` left it out while
`atrPercentAbove(2.3)` fired on it. The average is now named
for what it is:

| Old name | New name |
|---|---|
| `calculateAtrPercent()` | `calculateAvgAtrPercent()` |
| `calculateAtrPercentDetail()` | `calculateAvgAtrPercentDetail()` |
| `atrPercent` in `ScreeningResult`, `AtrFilterResult`, `AtrPercentDetail` and `filterStocksByAtr()` output | `avgAtrPercent` |
| `runScreening({ minAtrPercent })` | `runScreening({ minAvgAtrPercent })` |

The old names still work and give the same values, marked deprecated, and
will be removed in a future release. Results carry both fields, and the
formatters and `firstUncomputableField` read a result saved by an earlier
release (JSON output with only `atrPercent`). What changes outright: the
screening CSV column `atr_percent` is now `avg_atr_percent`, the table
column `ATR%` is `AvgATR%`, and a hand-built `ScreeningResult` or
`AtrFilterResult` needs the new field in TypeScript.

The streaming `atrPercentAbove` / `atrPercentBelow` conditions now include
the threshold (`>=` / `<=`), as the backtest conditions always have: an
ATR% exactly at the threshold gave opposite answers in a backtest and a
live session.

### Breaking — `bollingerSqueeze()` signals once per squeeze

`bollingerSqueeze()` now gives one signal per squeeze, on the bar it starts:
the first bar whose bandwidth ranks at or below `threshold` after a bar
that did not (a squeeze that lifts for even one bar and then resumes is
signalled again). It used to signal again every 5 bars for as long as the
squeeze lasted, although its comment said it signalled only on the first
detection; a 5-bar repeat is neither a per-bar squeeze state nor the
moment a squeeze starts. Code that counted the repeats, or treated them as
"still in a squeeze", gets fewer signals: for the state on every bar,
compare the bands yourself (Bollinger Bands inside the Keltner Channel, as
in the `connectSqueezeDots` example of `@trendcraft/chart`).

The first signals of a data set also no longer depend on how much data
follows them. The function returned nothing unless it had
`period + lookback` candles, although each bar is ranked against the
`lookback` bars before it once half of them have a bandwidth: with
`lookback: 60`, a squeeze on bar 69 was reported with the full data but not
for the first 70. Each bar is now judged on the candles up to it alone.

### Breaking — `analyzePair()` judges cointegration with Engle-Granger critical values

`analyzePair()` compared the ADF statistic of its regression residuals with
the one-variable ADF critical values (−3.43 / −2.86 / −2.57) and took the
p-value from the same table. Residuals from an estimated hedge ratio look
more stationary than the series behind them, so the test rejected far too
often: on 2,000 pairs of independent random walks of 500 bars, 15.0% were
reported as cointegrated at `significanceLevel: 0.05`, and 23.9% at 0.10
(11.5–15.0% at 0.05 for 100 to 1,000 bars).

The statistic is now compared with the two-variable Engle-Granger critical
values for the sample size (MacKinnon's response surface: −3.94 / −3.36 /
−3.06 at 1% / 5% / 10% for 250 bars, tending to −3.90 / −3.34 / −3.04), and
`cointegration.criticalValues` and `cointegration.pValue` report those. On
the same random walks 4.0% are now flagged at 0.05 and 9.0% at 0.10
(3.6–4.5% at 0.05 across the sample sizes). Pairs near the old boundary are no longer reported as
cointegrated, and `assessment.isViable` and `confidenceFactor` follow.
`adfTest()` itself is unchanged: its values are right for a single observed
series.

### Breaking — optimizing on `maxDrawdown` picked the deepest drawdown

`gridSearch()`, `combinationSearch()` and the walk-forward analyses ranked
`metric: "maxDrawdown"` like every other metric, larger first, so they
returned the parameters with the deepest drawdown. With a 20% dip that
holding 2 bars avoids and holding 8 or 14 bars rides through, the search
returned a 20% drawdown as best instead of 0%. Walk-forward stability was
inverted the same way (10% in sample and 20% out of sample scored 1, fully
stable), and the "out-of-sample positive" test of the walk-forward
recommendation always passed, since a drawdown is never negative.

`maxDrawdown` is now minimized. A grid-search run without trades has no
drawdown and would win every time, so with `maxDrawdown` it never becomes
`bestParams`, is not counted in `validCombinations`, is dropped from
`results` (sorted after every run that traded when `keepAllResults` is
set), and is ignored by `extractSensitivityData()` and
`computeRecommendedParams()`. `combinationSearch()` already skipped runs
without trades. Walk-forward stability for `maxDrawdown` is in-sample
drawdown ÷ out-of-sample drawdown, each floored at 1 percentage point and
capped at 1 (0.5 in the example above; 0% against 0.1% scores 1, not 0),
and the recommendation checks for a positive average out-of-sample return
instead. Other metrics are unchanged.

Migration: nothing to change in code. Runs optimized on `maxDrawdown` now
return the shallowest drawdown; re-run them if you stored their results.

### Breaking — `atr-based` and `custom` sizing read the fill bar's range

With `fillMode: "next-bar-open"` or an `orderType`, `runBacktest()` sized
an entry with the ATR and candle of the bar it filled on. That bar's high,
low and close, and an ATR that includes them, are not known when the order
is placed, and a wide fill bar shrank the position after the fact: on flat
bars with ATR 2, widening only the fill bar to 70–130 cut an `atr-based`
entry (1% risk, 2× ATR) from 2,500 shares to about 814.

Sizing now uses the signal bar, the bar the entry was decided on: its ATR
for `atr-based`, and its candle, index and ATR in the `custom` callback's
context (`ctx.index` is the signal bar, one before the fill with
`next-bar-open`). `ctx.entryPrice` is still the fill price. `same-bar-close`
entries are unchanged, since there the signal bar is the fill bar.

Migration: a `custom` callback that reads `candles[ctx.index]`, `ctx.candle`
or `ctx.atr` now sees the signal bar. With `next-bar-open`, the fill bar is
`ctx.index + 1`, and `ctx.entryPrice` is the fill price (that bar's open
with slippage). Reading that bar's high, low or close sizes on prices not
known when the order is placed.

### Breaking — `slTpMode: "intraday"` filled gapped stops at the stop and assumed the high came first

Two fixes to how `runBacktest()` and `runBacktestScaled()` read a bar in
`slTpMode: "intraday"`:

- A stop on a bar that opened beyond it filled at the stop price, a price
  that never traded. With a 5% stop on a long from 100 and a next bar of
  80–82, the exit was 95 (−5%) instead of 80. A stop loss, ATR stop,
  trailing or breakeven stop now fills at the open when the bar gaps
  through it. A take-profit (fixed, ATR, partial
  or scale-out) on a bar that gaps past it still fills at its target price,
  not at the better open: deliberately, as the conservative side.
- Trailing stops (`trailingStop`, `atrTrailingStop`, `atrRisk`
  trailing) raised their peak with a bar's high and then fired on the same
  bar's low, and a breakeven stop armed by a bar's high fired on its low,
  as if the high always came first. Now a trailing stop is checked against
  the peak (trough for a short) of the bars before the current one, and a
  breakeven stop from the bar after the one that armed it. A bar of 119 /
  120 / 104 / 104 after a peak of 115 with a 10% trail used to exit at 108;
  it now holds (stop 103.5) and exits on the next bar.

`"close-only"` mode is unchanged: the close comes after the bar's high and
low, so the current bar's peak still counts there.

Migration: nothing to change in code. Backtests with `slTpMode:
"intraday"` and stops give different exits; re-run them if you compare
against stored results.

### Breaking — `slTpMode: "intraday"` set ATR stops with the tested bar's own ATR

In `slTpMode: "intraday"`, `runBacktest()` and `runBacktestScaled()` placed
the `atrRisk` stop, take-profit and trailing stop, and the `atrTrailingStop`,
with the ATR of the bar whose high and low they were tested against. That
ATR includes the bar's own range, which is not known while the bar trades.
With a 2-bar ATR of 2, a long from 100 with a 2× ATR stop and a next bar of
100 / 101 / 90 / 95: the bar's own ATR of 6.5 moved the stop to 87 and the
position held; the stop is now 96 and the position exits there.

These levels now use the ATR of the bar before the one tested. On a bar
with no ATR before it (the first bar after the ATR warm-up), the ATR
levels are skipped, as on any bar without an ATR. `useEntryAtr` still
uses the signal bar's ATR, except when the signal bar had no ATR yet: its
fallback, the per-bar ATR, is now the previous bar's in `"intraday"` mode.
`"close-only"` mode is unchanged: it tests after the close, when the bar's
ATR is known.

Migration: nothing to change in code. Backtests with `slTpMode:
"intraday"` and ATR stops give different exits; re-run them if you compare
against stored results.

### Breaking — the pairs Hurst exponent reads below 0.5 for a mean-reverting spread

`analyzeMeanReversion()` (and `analyzePair().meanReversion`) ran
rescaled-range analysis on the spread level. R/S expects the increments of
a process, so on a level it reported a mean-reverting spread as trending:
averaged over 500 AR(1) spreads of 500 bars, `hurstExponent` was 0.56 for
white noise, 0.66 for λ = 0.5, 0.86 for λ = 0.9 and 0.98 for a random
walk. `assessment.confidenceFactor`, `(1 − p)(1 − 2H)`, then went negative
for viable pairs: on 500 cointegrated pairs with an AR(1) λ = 0.5 spread,
all 500 were viable and all had a negative factor (mean −0.31).

The Hurst exponent now comes from how the size of the spread's changes
grows with the horizon (root mean square of `x[t+τ] − x[t]` ∝ `τ^H`, for
τ = 2…20): 0.00, 0.04, 0.32 and 0.50 for the same 500 spreads, and those
500 pairs now average a factor of 0.92. `confidenceFactor` is also clamped
to [0, 1]. Shorter samples read slightly low: averaged over the same 500
random walks, H is 0.49 at 250 bars, 0.47 at 100 and 0.455 at 60.

For a negative AR(1) coefficient the half-life is now `-ln(2) / ln|λ|`:
the spread flips sign every bar while its size halves at that rate (about
6.6 bars at λ = −0.9). It used to be `Infinity`, so such a spread was
reported as not mean-reverting. λ = 0 gives 0; λ ≤ −1 is still `Infinity`
and not mean-reverting.

### Breaking — `analyzePair()` signals without look-ahead, and rolling z-scores warm up

`analyzePair()` built its spread, z-scores and signals from one hedge
ratio and one mean and standard deviation fitted on the whole sample, so a
signal on one bar depended on later bars. On a 600-bar pair, the hedge
ratio was 1.65 on the first 400 bars and 1.74 on all 600, and 5 of the 6
signals before bar 400 were different when the later 200 bars were passed.
`rollingWindow` only made the z-score rolling (10 of 31 signals still
changed), and it gave a z-score from the first bar: with `rollingWindow: 2`
the series started 0, ±1, ±1, ….

- New option `hedgeRatioWindow`: the hedge ratio and intercept are
  re-estimated on every bar from that many bars ending at it, and the
  z-score uses `rollingWindow` (or the same window when it is 0). Each
  bar's spread, z-score and signal then use only the data up to it: the
  same 31 signals before bar 400 come out whether or not the later bars
  are passed. `cointegration` and `meanReversion` still use the full-sample
  fit. The default stays one full-sample fit, which describes the sample
  and gives no signals (see the next entry).
- With `rollingWindow`, `zScore`, `mean` and `stdDev` are `null` until the
  window is full (and `spread` until `hedgeRatioWindow` is), and no signal
  is given there. `SpreadPoint`'s fields are now `number | null`: code that
  reads them needs a null check (`point.zScore?.toFixed(2)`). This also
  holds for `calculateSpread()`.
- `rollingWindow` must be a non-negative integer and `hedgeRatioWindow`
  an integer from 3 up to the number of bars; other values throw a
  `RangeError`. A fractional `rollingWindow` used to misplace the window,
  and a `hedgeRatioWindow` of 1 or 2 would fit every bar exactly.

### Breaking — `analyzePair()` gives signals only with `hedgeRatioWindow`

Without `hedgeRatioWindow`, `analyzePair()` still produced `signals` from
the full-sample spread, whose hedge ratio, mean and standard deviation use
every later bar: a signal on a bar could not have been known on that bar,
yet the result looked like a list of trades. `signals` is now an empty
array unless `hedgeRatioWindow` is set; with it, the signals are the
rolling ones described above, and appending later bars does not change
earlier signals. There is no default window. The full-sample Engle-Granger
test, hedge ratio, `spreadSeries` and the mean-reversion diagnostics are
unchanged, and so are the field and its type.

Migration: to keep getting signals, pass `hedgeRatioWindow` (and
optionally `rollingWindow`), for example
`analyzePair(a, b, { hedgeRatioWindow: 60, rollingWindow: 20 })`. The
signals differ from the old full-sample ones, which is the point: they use
only the data up to each bar. `hedgeRatioWindow` throws a `RangeError`
when it is longer than the joined series, so code that adds a fixed window
should handle short inputs (skip the signals, or shorten the window).

### Breaking — alpha decay from trades no longer reports an IC of 0

`createObservationsFromTrades()` set every observation's signal to 1, and a
rank correlation with a constant signal is undefined, but the rolling IC
reported it as 0 (p-value 1). `analyzeAlphaDecay()` then called every
trade list `degraded` (IC below 0.05) or worse: 120 trades with a 90% win
rate were "degraded (IC=0.000)".

- `createObservationsFromTrades()` takes an optional `signal` per trade
  (the entry signal's strength, such as its score), so the IC can be
  measured from trades. Use the score of the bar the entry was decided on:
  with the default next-bar-open fills, the bar before `entryTime`.
  Without signals every trade still gets 1; a mix of trades with and
  without a signal throws, so a missed score lookup is not counted as 1.
- A window whose signals (or returns) are all equal has `ic` and `pValue`
  `null`, and CUSUM skips the blocks without an IC (see the CUSUM entry
  below). When the latest window has none, `assessment.currentIC` is
  `null` and the status rests on the hit rate, which is the win rate here:
  `critical` below 45%, `degraded` below 50% or after a CUSUM degradation
  break in the block before, otherwise `healthy`. The 90%-win-rate trades
  are now `healthy`.
- `RollingICPoint.ic`, `RollingICPoint.pValue` and
  `DecayAssessment.currentIC` are now `number | null`.

### Breaking — alpha decay CUSUM no longer flags stable signals as degraded

`analyzeAlphaDecay()` ran its CUSUM on the rolling IC, one value per
observation, standardized by the mean and standard deviation of the whole
series, with no allowance (k = 0), and called a strategy `degraded` after
two degradation breaks anywhere in its history. Neighbouring rolling ICs
share all but one observation, so the same noise was summed again and
again, and the full-history mean put about half of any series below the
reference. On seeded series whose true IC stays at 0.5 (window 60, 600
series each), the mean number of degradation breaks was 20 at 300
observations, 45 at 600 and 93 at 1,200, and all 600 series were
`degraded` at every length.

The CUSUM now runs on non-overlapping blocks of `window` observations, one
IC per block (the rolling IC at the block's last observation). Blocks end
at the latest observation; a partial block at the start is left out, and
blocks without an IC are skipped. The reference is the mean IC of the
first two blocks, and each block adds (IC − reference) / SE with
SE = 1/√(window − 1), the sampling standard deviation of a rank
correlation. A one-sided lower sum with an allowance of k = 0.5 raises a
degradation break when it falls below `−cusumThreshold` (default 4), an
upper sum raises an improvement break above `cusumThreshold`, and each sum
restarts at 0 after its break. A degradation break in either of the last
two blocks now makes the status `degraded` on its own; older breaks and
improvement breaks are reported but do not affect the status. Two blocks,
not one, because after its first break a lasting drop breaks again only
every block or two. On the same stable series, a false alarm (a break in
the last two blocks) is down to a few percent: measured 1.0%, 1.8%,
2.3% and 4.3% at 300, 600, 1,200 and 2,400 observations, and 3.0–6.7%
when the true IC is 0 (300 to 1,200 observations). A drop of the IC from
0.5 to 0.1 halfway through gives a degradation break after the drop in
79.5% of series at 300 observations, 98.8% at 600 and 99.8% at 1,200,
and the last two blocks hold one in 79.5%, 83.0% and 81.7%; at 1,200
observations the drop ends 60% `degraded`, 24% `critical` (IC below 0 or
hit rate below 45%), 2% `warning` and 14% `healthy`. A dip to 0.1 that
recovered 780 observations before the end leaves a break in the last two
blocks in 3.2% of series, and 3.5% `degraded`.

What changes in the result:

- `cusumSeries` has one point per block (the lower sum, 0 for the two
  reference blocks), timed at the block's last observation, instead of one
  per rolling window.
- `breaks[].index` is the block's index into `cusumSeries`, and
  `breaks[].time` the block's last observation time. `breaks` still lists
  every break in both directions.
- `assessment.breaks` holds only the degradation breaks in the last two
  blocks, the ones behind the status; it used to hold every degradation
  break.
- With fewer than three blocks that have an IC (so always with less than
  `3 × window` observations), there is no CUSUM: `cusumSeries` and `breaks` are empty,
  and the status rests on the IC and hit rate alone.
- When the latest window has no IC, a degradation break in the block
  before it still makes the hit-rate-only status `degraded`, instead of
  two breaks anywhere.

Migration: code that read `cusumSeries` or `breaks[].index` by rolling
window should use `time` instead. Code that counted `assessment.breaks`
over the whole history should count the degradation entries in `breaks`.

### Fixed — docs: the `alignSeries` recipe showed a week's close before it happened

The recipe for putting a weekly indicator on daily bars (the cookbook,
`llms.txt` and the `alignSeries` JSDoc) aligned `resample` output as it
was. A resampled bar is stamped at the start of its period but complete
only at its end, so every day of a week saw that week's close, a value
from its future, and a strategy built on it would look better than it
could trade. The recipe now stamps each weekly value at the start of the
next week first, so a day sees only weeks that have closed, and the
`alignSeries` JSDoc explains why.

### Fixed — `rsiDivergence()` and `macdDivergence()` found pivots in the warm-up

Both filled the indicator's warm-up bars with a neutral value (50 for RSI,
0 for MACD) before looking for pivots, so in the first bars of the data an
indicator pivot could be decided by comparing against values that never
existed. The warm-up bars are now left without a value, and no pivot is
found in a window that contains one; signals after the first windows are
unchanged. `detectDivergence()` treats `NaN` in its `indicator` series the
same way.

### Fixed — a `ManagedSession` risk guard did not count drawdown from the starting capital

`createManagedSession()` never told its `RiskGuard` the starting capital.
The guard's peak equity was first set by the mark of the first open
position, so a first trade that fell straight through its stop was not
counted as a drawdown, and a `maxDrawdownPercent` limit could fail to
trip: in one run the session's account was 18% below its peak while the
guard saw 6.9%, and the limit did not stop new entries. The guard now starts from the starting capital, as the account
does. A restored guard that already knows the equity keeps it; one
restored without it takes the account's peak and current equity.

### Fixed — `calculateRuntimeMetrics()` reported the wrong maximum drawdown percent

`maxDrawdownPercent` was the percentage at the largest fall in money, not
the deepest fall in percent. After an account has grown, a larger dollar
fall can be a smaller percentage: equity going 100k, 70k, 1,000k, 880k
reported 12% where the deepest fall was 30%, the figure `runBacktest`
gives for the same path. The two are now tracked apart, and
`calmarRatio`, which divides by it, changes with it.

### Fixed — `stitchOosEquity()` levered every trade up to the whole account

`stitchOosEquity()` compounded each out-of-sample trade's `returnPercent`
into the account. That is the return on the position's own cost, so with
any sizing below the full account it overstated every gain and loss: with
25% of the account per position, a trade that lost 5.41% on its position
moved the curve by -5.41% instead of -1.35%, and a run that really ended at
94,219 was drawn ending at 77,974. Each trade now moves the curve by its
dollar P&L over its period's account equity before it, so with
non-overlapping windows the curve ends where the period backtests' final
capitals, chained, end. The old curve was also wrong with full-capital
sizing whenever a position was closed in parts: every slice carries the
whole position's return, so each scale-out compounded it again. Only
full-capital sizing with no partial exits and no costs gives the same
curve as before.

### Fixed — the Monte Carlo shuffle verdict compared two different drawdowns

`runMonteCarloSimulation()` measures each resampled drawdown on the equity
at each trade's close, but its `"shuffle"` verdict compared those against
the backtest's own drawdown, which is bar-to-bar with open positions marked
to market and so deeper. A strategy whose positions dipped before closing
in profit read "0% of orderings drew down deeper than the observed 3.7%"
and was judged barely affected by trade order, whatever the orderings did.
The verdict now compares against the original order measured the same
way, given as a new `originalResult.tradeMaxDrawdown` (a required field of
`MonteCarloResult`, so a hand-built result needs it too);
`originalResult.maxDrawdown` is still the backtest's figure. The output of
`formatMonteCarloResult()` shows both, the trade-close one beside the
resampled mean.

### Fixed — an indicator added to a `LiveCandle` late warmed up across a gap

`LiveCandle.addIndicator()` warmed a new indicator up with the `history`
followed by the completed candles. Once `maxHistory` had dropped the oldest
completed candles, the two no longer met, and the indicator was fed the
history, then the kept candles, skipping the ones dropped in between. A
cumulative or long-memory indicator never recovered: an OBV added late
kept a total that no unbroken run of candles gives. It now warms
up with the latest unbroken run: the history and the completed candles
while none has been dropped, the completed candles alone after that; an
indicator whose lookback is longer than what is kept gives `null` until
enough new candles arrive, rather than a value built across the gap.
Indicators passed in `indicators` without a saved state warm up the same
way. `getState()` now records whether candles were dropped
(`historyJoinsCompleted`), so a restored instance keeps knowing, whatever
`maxHistory` it is restored with; a state saved by an older version counts
as trimmed when its completed list is already at `maxHistory`.

### Fixed — candles in epoch milliseconds out of time order gave wrong values

Batch functions sort candles whose times are seconds or date strings when
they parse them, but candles already in epoch milliseconds were used in the
order given. Candles newest first, or with one pair swapped, went through
every calculation as they were: an SMA's last value was the first day's,
and a cross was never found. Such input is now sorted into a copy before
the calculation, as other input is; candles already in time order are used
as they are, and the array passed in is never changed. Candles that share
a time are kept, in their order. This covers the indicators and the
functions that step through candles (`runBacktest`, scoring, screening,
the optimizers and walk-forward, `resample`, the MTF context, event
studies, pattern projections, and `report`, `backtestByRegime` and
`scoreBacktestResult` with their `candles` option), so a backtest's bars
and its indicators' values follow one order; their epoch-millisecond
times are never reinterpreted. For unsorted input, index arguments
(`explainSignal`, `calculateScore`, `traceCondition`, ...) and returned
indices count in time order too, and `backtestByRegime` sorts its
`regimes` labels the same way. The same unsorted array is sorted once and
shared, so an indicator cache keyed by it keeps working. Through `@trendcraft/mcp`, `calc_indicator` and the
signal tools get the same fix.

Since the results follow time order, a result's `i`th value belongs to the
`i`th candle in time order, which for unsorted input is not the `i`th
candle passed in.

`validateCandles()` reports each candle earlier than the one before it as
an `order` error (a new `ValidationFinding` category), on by default and
turned off with `order: false`.

### Fixed — `createStreamingMtf().peek()` put a new period's first candle in the previous period

`peek(candle)` merged the candle into the higher-timeframe bar in progress
even when the candle starts the next period, so the higher-timeframe bar it
previewed carried the new candle's prices under the previous period's time,
and differed from what `next(candle)` then returned. It now completes the
period in progress first, as `next()` does, and previews the new period's
bar from the candle alone, stamped at the period's start. The first candle
peeked before any `next()` is stamped at its period's start too, as `next()`
stamps it.

To give the same values as `next()` across a period boundary, an
indicator's `create` must restore the state it is given (`create: (s) =>
createSma({ period: 20 }, restoreState(s))`):
`peek()` then runs a copy restored from the indicator's state, so the
indicator itself is not changed. A factory that ignores the state, such as
`create: () => createSma({ period: 20 })`, cannot be copied; its indicator
peeks the new period's candle without the period just completed.

### Fixed — `createSignalEmitter` missed signals from stateful conditions

`createSignalEmitter` evaluated the entry and exit conditions twice per
candle, once in its trading session and again in a second pipeline built
from the same options, which shared the conditions. A condition that keeps
state between bars, such as `crossOver` or `crossUnder`, had already seen
the bar when the second pipeline evaluated it, so the cross never fired
there and `onSignal` was never called, while the session's `entry` event
for the same bar was. `onSignal` now gets the signals of the session's own
pipeline, so it is called on the bars of the session's `entry`, `exit` and
`signal` events, with a copy of the snapshot those events hold. The events `onTrade()` and `close()` return do not change.

### Changed — streaming input that goes back in time is ignored

The streaming building blocks took a late or resent input as new. A trade
from a period the candle aggregator had already completed rebuilt that
candle and returned it again: trades at 22:14, 22:15 and then 22:14 gave
the 22:14 candle twice. The resampler merged a resent candle a second
time, counting its volume twice. `createLiveCandle().addCandle()` took a
resent completed candle as one more candle and advanced every indicator
again: closes 10, 12, 11 with the 11 sent twice and then 13.5 gave an
SMA(3) of 11.83 instead of 12.17, and a cumulative indicator (OBV, VWAP)
never recovers from the extra step.

Now:

- `createCandleAggregator().addTrade()` ignores a trade from a period it has
  already completed, by a later trade or by `flush()`. A trade older than the latest
  one of the current period still counts toward the high, low and volume,
  but no longer sets the close.
- `createCandleResampler().addCandle()` ignores a candle whose time is not
  later than the last one it took, or of the period `flush()` returned.
  `createStreamingMtf` resamples through it.
- `createLiveCandle()` ignores a completed or partial candle whose time is
  not later than the last completed one (or the last `history` candle), a
  partial candle earlier than the forming one, and in tick mode a trade of
  such a period. The last `history` candle counts
  as completed: if it is still forming, leave it out of `history`, or its
  later updates are ignored.
- Each of the three counts what it ignored in `getState().ignoredInputs`.
- `createPipeline()` still does not check; its docs now say to feed each
  candle once, in time order. The sessions feed it from the aggregator.

Ignoring rather than throwing keeps a live feed running: late and repeated
messages are routine there, and the candle they belong to has already been
handed on. A resent completed candle is ignored, not used to replace the
first one, since incremental indicators cannot step back a candle. The
aggregator and resampler states gain an optional `lastTradeTime` /
`lastCandleTime`, and all three states an optional `ignoredInputs`; a
state saved without them still loads.

### Changed — the time guard forces the exit even when no candle closes in the zone

A `GuardedSession` (and so a `ManagedSession`) emitted `force-close` only
when a candle completed inside the force-close zone. With candles longer
than the zone none does: with hourly candles, a 00:00–06:00 UTC window, a
5-minute zone and a trade every minute, a position entered when the first
candle closed at 01:00 was still open at 23:59.

`force-close` now also comes on the first trade after a zone begins, with
the forming candle when none completed. In the example above the position
is closed by the 05:55 trade, at the close of the forming 05:00 candle. If
the trades skip the zone entirely (no trade between the zone's start and
the window's end), the first trade after it gets the event, with the
reason `"Trading window ended"`; likewise for a blackout the trades skip
(`"Blackout passed: <reason>"`). A late trade, older than the latest one, is
judged at the latest trade time, so it does not reopen a zone that has
passed. Candles that complete inside the zone
still each bring one, as before. `GuardedSessionState` gains an optional
`lastTradeTime`; a state saved without it still loads.

### Changed — `close()` of a guarded or managed session no longer bypasses the guards

`GuardedSession.close()` returned the events of the flushed candle without
the guards, so an entry the next trade would have had blocked (outside the
trading window, over the risk limits) came through when the candle was
completed by `close()` instead. It now goes through the same guards,
judged at the candle's end (`candle.time + intervalMs`).

`ManagedSession.close()` opened a position on an entry from that last
candle and closed it at once on the same candle, recording a trade made of
fees alone: with a 0.1% commission rate and 100,000 of capital at 105, a
trade from 105 to 105 with a P&L of -199.92, which also counted toward the
risk guard's daily trades. The `entry` event is still returned, but no
position is opened. A position opened before is still closed at the last
candle's close.

## [0.7.0] - 2026-12-13

This release adds pivot levels per day, week or month, the Ichimoku cloud
ahead of the last candle, a Linear Regression band and a straight channel,
and an ATR filter for fair value gaps. CVD now counts each bar's volume by
its direction and can take lower-timeframe candles, so its values change,
as do DeMark pivot values. Incremental Pivot Points and CVD snapshots need
a re-warm. The CommonJS build is still shipped; it is removed in 0.8.0.

**Most likely to affect you**

| What | Was | Now |
| --- | --- | --- |
| `cvd()`, `cvdWithSignal()` and their presets | Volume split by where the close sat in the bar's range, the same as `adl()` | Each bar's whole volume signed by its direction; `adl()` gives the old split ([details](#breaking--cvd-counts-volume-by-bar-direction-takes-lower-timeframe-candles-and-an-anchor)) |
| DeMark pivot values | Previous bar's close compared with the current bar's open | Previous period's close compared with its own open ([details](#fixed--demark-pivots-compared-the-wrong-open)) |
| Incremental `pivotPoints` and `cvd` snapshots | Resumed | Refused with the re-warm error ([details](#breaking--incremental-pivotpoints-snapshots-need-a-re-warm)) |
| The `linearRegression` preset | "Linear Regression Channel", a curved band | "Linear Regression Band" with residual standard deviation bands; the straight channel is `linearRegressionChannel` ([details](#breaking--linear-regression-a-band-and-a-channel)) |
| The `pivotPoints` presets | Levels recomputed every bar, labelled `Pivot` | `period: 'auto'`, one level per day, week or month, labelled e.g. `Pivot(monthly)`; pass `period: 'bar'` for the old levels ([details](#changed--the-pivot-points-presets-use-the-periods)) |
| The `keltner` presets' default `multiplier`, which charts fill in | 1.5 | 2, as `keltnerChannel()`; pass `multiplier: 1.5` to keep the old width ([details](#changed--the-keltner-channel-presets-use-a-multiplier-of-2)) |
| Series labels, among others | `Stoch(14, 3)` (also for Fast and Slow), `CVD` (with signal), `Adaptive MA(10)`, `LinReg(14)`, `EMA Ribbon`, `Ichimoku` | `Stoch(14, 3, 3)`, `Fast Stoch(14, 3)`, `Slow Stoch(14, 3)`, `CVD + EMA(9)`, `KAMA + ER(10)`, `LinReg(14, 2)`, `EMA Ribbon(8, 13, 21, 34, 55)`, `Ichimoku(9, 26, 52)` ([details](#changed--stochastics-variants-cvd-with-a-signal-line-and-adaptive-ma-are-named-for-what-they-are)) |

### Fixed — docs: ten functions showed no documentation in editors

The published type declarations had no JSDoc for `vwap`, `getSwingLows`,
`tagSeries`, `tryFillOrder` and `updateMarginState`. In the source, other
code (a helper, a type or an import) sat between each comment and its
function, so the comment did not attach to the function. The incremental
`createAutoTrendLine`, `createChannelLine`, `createFibonacciExtension`,
`createFibonacciRetracement` and `createLiquiditySweep` had no JSDoc at all.
All ten are now documented in the declarations, and a test checks that every
exported function in the generated declarations has a JSDoc comment.

### Fixed — Volume Anomaly, Volume Trend and Volatility Regime descriptions say what they compute

The `description` of three entries in `indicatorPresets` did not match the
indicator:

- `volumeAnomaly` said it used "z-score analysis". It flags a bar whose
  volume is at least `highThreshold` times its average or `zScoreThreshold`
  standard deviations above it, and its main reading is the ratio. It now
  reads "Flags volume spikes: volume at least twice its average, or two
  standard deviations above it."
- `volumeTrend` now says what its confirmation is: whether volume confirms
  the price trend (rising volume) or diverges from it (falling volume).
- `volatilityRegime` now says the regime comes from the average of the ATR
  and Bollinger bandwidth percentiles.

### Added — a liquidity sweep says which swing bar set the level it took

A sweep reported the level it took (`sweptLevel`) but not where that level
came from, so a chart that wanted to draw the level from its swing bar had to
search the candles for it, and on tick-rounded prices an earlier bar at the
same price matched first. `liquiditySweep()` and `createLiquiditySweep()` now
add `sweptLevelIndex` and `sweptLevelTime`, the index and time of the swing
bar. Both are optional in the `LiquiditySweep` type: sweeps restored from an
incremental snapshot taken before this change lack them, and such snapshots
still resume (a level restored from one gives its sweep an index but no
time).

### Added — `fairValueGap` can skip gaps smaller than a multiple of ATR

`minGapPercent` sizes a gap against the price, so one value that suits a
quiet symbol lets through hairline gaps on a volatile one, and the other way
round. `fairValueGap()` and `createFairValueGap()` now also take
`minGapAtr`: a gap is recorded only if it is at least that many ATRs tall,
measured with the ATR (`atrPeriod`, default 14) on the bar that completes the
gap. While that ATR is still warming up no gap can be sized against it, so
none is recorded. The default, `0`, keeps every gap, as before. The `fvg`
indicator and live presets take the same `minGapAtr` and `atrPeriod`
parameters. The incremental version keeps an inner ATR snapshot in its state
only while the filter is on, so snapshots taken without it resume as before,
also with a different `atrPeriod`.

### Changed — Stochastics variants, CVD with a signal line and Adaptive MA are named for what they are

Series labels (`__meta.label`, which a chart shows in its legend and pane
titles) did not tell some variants of one formula apart:

- `stochastics()` named only `kPeriod` and `dPeriod`, so its Fast, Slow and
  any other `slowing` all read `Stoch(14, 3)`. Its label now names all three
  periods, `Stoch(kPeriod, dPeriod, slowing)`: `Stoch(14, 3, 3)` by default.
- `fastStochastics()` and `slowStochastics()` returned that same label. They
  are now `Fast Stoch(14, 3)` and `Slow Stoch(14, 3)`: the name says how %K is
  smoothed, and the periods are the two they take. The rest of their
  `__meta` (`kind: 'stochastics'`, range, reference lines) is unchanged.
- `cvdWithSignal()` read `CVD`, like `cvd()`. It now names its signal line,
  `CVD + EMA(signalPeriod)`: `CVD + EMA(9)` by default. `CVD_SIGNAL_META.label`
  is `CVD + EMA` (was `CVD Signal`). Plain `cvd()` stays `CVD`.
- `adaptiveMa()` read `Adaptive MA(10)`, a name several different adaptive
  averages go by. With its default constants its line is KAMA's, and it also
  returns each bar's efficiency ratio and smoothing constant, so it is now
  `KAMA + ER(10)`; `ADAPTIVE_MA_META.label` is `KAMA + ER`, and the
  `adaptiveMa` entry of `indicatorPresets` and of the manifest is named
  `KAMA + ER`. Plain `kama()` stays `KAMA(10)`.

Preset ids, snapshot names, values and `kind`s are unchanged. Code that
matched the old label strings needs the new ones.

### Changed — EMA Ribbon periods can be set per line and are named

The `emaRibbon` entry of `indicatorPresets` and `livePresets` had no
`paramSchema` and read only a `periods` list, which a parameter form of
number fields cannot hold, so a chart's settings could not change the
periods. The presets now take one period per line, `period1` … `period5`
(defaults 8, 13, 21, 34, 55, the indicator's own), each with a field in
`paramSchema`, and `defaultParams` lists them in place of `periods`. A
`periods` list passed to the preset takes precedence over `period1` …
`period5`, which are then ignored, and may hold any number of periods, so `conn.add('emaRibbon', { periods: [8, 13, 21] })` works as
before. The snapshot name stays `emaRibbon`.

The `__meta.label` of an `emaRibbon()` result names its periods, shortest
first: `EMA Ribbon(8, 13, 21, 34, 55)` instead of `EMA Ribbon`, as other
indicators' labels name their parameters.

### Added — `SeriesMeta.lineLabels` names the lines of a value

A value that is a list of lines, as EMA Ribbon's `values`, says nothing
about which line is which. `SeriesMeta` takes an optional `lineLabels`, the
lines' names in the list's order, and `emaRibbon()` sets it to
`['EMA 8', 'EMA 13', ...]` for its periods, sorted as `values` is.

### Added — the Ichimoku cloud ahead of the last candle

The Senkou spans are plotted `displacement` bars ahead, so the last candles
already fix the cloud for the next 26 bars, the part of the cloud read as
support and resistance to come. `ichimoku()` stopped at the last candle and
left those values out. Its result now has `future`: one `{ senkouA, senkouB }`
per bar after the last candle, `displacement` entries, with no time since
those bars do not exist yet. The rows are unchanged (one per candle, with
the same values), so conditions and backtests read the same data.
`future` is non-enumerable, like `__meta`, and is not kept by copies of the
array or by JSON. The new types are `IchimokuSeries` and
`IchimokuFutureValue`.

The incremental `createIchimoku()` gives the same values from a new
`future()` method (type `IncrementalIchimoku`). `future(candle)` gives the
cloud ahead of a bar still forming, without changing the state, as `peek()`
does, so a live chart can keep the cloud ahead in step with that bar.

### Changed — the Ichimoku label names its periods

The `__meta.label` of an `ichimoku()` result is `Ichimoku(9, 26, 52)`, with
the Tenkan, Kijun and Senkou B periods used, instead of `Ichimoku`, as other
indicators' labels name their parameters. A displacement other than 26 is
named too: `Ichimoku(9, 26, 52, 22)`.

### Added — pivot levels per day, week or month

`pivotPoints()` and `createPivotPoints()` take a `period` option:
`'bar'`, `'day'`, `'week'`, `'month'` or `'auto'`. With `'day'`, `'week'`
or `'month'`, each bar gets the levels of the previous completed period, so
they stay the same for the whole period and change at its boundary, the way
pivot levels are read; the first period has none. The period the data begins
in still sets the second period's levels, unless the data begins clearly
inside it: later into its period than the next period's first bar, by more
than the longest gap between its bars (data from the 15th with `'month'`, or
from mid-session with `'day'`). A holiday at the start, or a session that
opens after 00:00 UTC, does not count against it. The rule cannot tell a
few missing bars from a holiday: data that starts up to about one bar gap
late (a weekend for daily bars, one bar for 24/7 data) counts as a full
period. If the data may start partway into a period, drop the bars before
the first full one.

Boundaries are in UTC, as in `resample()`: a day starts at 00:00 UTC, a
week on Monday 00:00 UTC, a month on the 1st. Bars stamped at local
midnight east of UTC (00:00 JST is 15:00 UTC the day before) fall in the
previous UTC day, so the periods start a bar early or late; such data is
never at a period's start, so its first two periods have no levels.

`'auto'` picks the period from the median gap between bars: a day for bars
up to 15 minutes apart, a week for wider intraday bars, a month for daily
and longer bars. `createPivotPoints()` settles it the same way before any
bar is fed, from the candles in its new `periodFrom` warm-up option (or in
`warmUp`), and its snapshot keeps the period picked. Fed bar by bar with
neither, it falls back to the gap between its first two bars.

`LiveIndicatorFactory` takes an optional second argument, `history`: the
candles the instance is about to be fed. A `LiveCandle` passes its history
when it creates and warms up an indicator, so the `pivotPoints` live preset
settles `'auto'` from it and streams the period the batch function picks.

The default stays `'bar'`, so a call without `period` gives the same values
as before (except DeMark, below), and `srZones()` keeps its pivot levels.
Woodie uses the open of the current period when a period is set. The label
names the period used, e.g. `"Pivot(weekly)"`. `PivotPeriod` is exported.

### Changed — the Pivot Points presets use the periods

The `pivotPoints` entries in `indicatorPresets` and `livePresets` now
default to `period: 'auto'`, so a chart shows daily levels on 5-minute bars
and monthly levels on daily bars instead of levels recomputed every bar.
Pass `period: 'bar'` for the previous behaviour. The preset's
`snapshotName` adds the period when it is not `'auto'` (`pivot_standard_day`).

### Fixed — DeMark pivots compared the wrong open

DeMark picks its formula by whether the previous period closed above or
below its own open. `pivotPoints()` and `createPivotPoints()` compared the
previous bar's close with the current bar's open instead. On data where each
bar opens at the previous close, that always chose the "unchanged" formula.
They now compare the previous period's close with its own open. **DeMark
values change**; the other methods do not.

### Breaking — incremental `pivotPoints` snapshots need a re-warm

The state now keeps the open of the previous period (for DeMark) and the
period in progress, so `PivotPointsState` has a new shape (`prev`,
`current`, `period`, `count`) and the snapshot schema moves to 2. Snapshots
from earlier versions are refused with the usual re-warm error. Resuming
with a different `period` is refused too.

### Breaking — CVD counts volume by bar direction, takes lower-timeframe candles and an anchor

`cvd()` split each bar's volume by where the close sat in the bar's range.
That is the formula of the Accumulation/Distribution Line, so `cvd()` and
`adl()` returned the same series apart from rounding, and CVD added nothing.

**Values change.** Each bar's whole volume now counts as buying when it
closed above its open and as selling when it closed below, so a bar's delta
is `+volume` or `-volume`. A bar whose close equals its open is compared
with the previous close (higher: buying, lower: selling), and takes the
previous bar's side when that is equal too; the first bar counts as buying.
This changes every value of `cvd()`, `cvdWithSignal()`, the `cvd` and
`cvdWithSignal` presets, `incremental.createCvd()`, and the signals of
`cvdDivergence()`. There is no option for the old split: `adl()` gives it.

**New options** on `cvd()` and `cvdWithSignal()`:

- `lowerTimeframeCandles`: lower-timeframe candles over the same period
  (e.g. 1-minute bars for an hourly chart). Each bar's delta is then the
  up volume minus the down volume of the lower-timeframe bars inside it,
  classified by the rule above, a finer estimate than the bar's own
  direction. Both series must be stamped at the open of each bar's period.
  A lower-timeframe candle counts only inside its chart bar's interval,
  which runs until the next bar starts and no longer than the median gap
  between chart bars (the last bar's interval is that gap long; bars four
  weeks or more apart run up to the next bar, and the last of them ends
  where the next period's bar would be when they are clearly calendar
  months, so a monthly bar covers its whole month), so data
  newer than the chart or in a gap between bars (after-hours data under
  regular-hours bars) is ignored. Lower-timeframe candles out of time order
  or sharing a time throw. Bars with no lower-timeframe candle inside them
  use their own direction.
- `anchor`: `"none"` (default), `"session"`, `"day"`, `"week"`, `"month"`
  or `"year"`, when the running total starts again from zero. Calendar
  periods are UTC.
- `session`: the session for the `"session"` anchor; given alone, it sets
  the anchor to `"session"`.

The options type is exported as `CvdOptions`, and the anchor values as
`CvdAnchor`.

`incremental.createCvd()` takes `anchor` and `session`. Its snapshot
version is now 2: a snapshot taken before this release throws
`version mismatch` on resume and needs a re-warm. The `cvd` and
`cvdWithSignal` presets take `anchor` and `session` with the same defaults
as `cvd()` (a `session` given alone anchors to it), and their descriptions
say the values are estimated from each bar's direction.

### Breaking — Linear Regression: a band and a channel

The `linearRegression` entry of `indicatorPresets` was named "Linear
Regression Channel" but drew a curved band: each bar's regression end point,
with bands one standard deviation of the closes about the earlier bars' end
points, which is not the spread of any one fit. The width could not be set.

- **`linearRegression()` and `createLinearRegression()`** take a `stdDev`
  option (default 2) and add three fields to each value: `residualStdDev`,
  the standard deviation of the prices about that bar's line
  (`√(Σ residual² / period)`), and `upper` / `lower`, `stdDev` of those
  either side of `value`. `value`, `slope`, `intercept` and `rSquared` are
  unchanged. The label now includes the multiplier: "LinReg(14, 2)" instead
  of "LinReg(14)". A streaming snapshot saved without `stdDev` resumes at 2,
  and `stdDev` can change on resume.
- **The `linearRegression` preset** is now named "Linear Regression Band". It
  draws the same middle line, with bands at `stdDev` (default 2) residual
  standard deviations of each bar's own fit, so the bands sit at a different
  place from before. Its `paramSchema` gains `stdDev`; its `defaultParams`
  are `{ period: 20, stdDev: 2 }`.
- **A new `linearRegressionChannel` preset**, "Linear Regression Channel",
  fits one straight line over the last `period` bars (default 100) and draws
  it with parallel lines `stdDev` (default 2) residual standard deviations
  above and below, across those bars only. Earlier bars are null, and every
  bar is null when there are fewer than `period` bars. It is recomputed as
  new bars arrive, so the whole channel moves with the last bar.

Code that drew the old preset and wants the same middle line keeps it; to get
the straight channel, add `linearRegressionChannel` instead.

### Changed — reference lines in the series metadata

The reference lines in `__meta.referenceLines`, which charts draw across an
indicator's pane, now include the levels each indicator is read against:

- **MACD:** a zero line (`[0]`). MACD crossing zero is part of how it is
  read, and PPO and Klinger, which share its shape, already had one.
- **CMO:** `[-50, 0, 50]`, adding the zero line to the ±50 overbought and
  oversold levels.
- **Connors RSI:** `[10, 90]` instead of `[30, 70]`. Connors RSI swings
  much wider than a 14-period RSI: on daily stock bars more than half of its
  values fall outside 30–70, so those lines marked most bars, while about one
  in twenty falls outside 10–90.
- **Cumulative returns:** a zero line (`[0]`), where the position breaks
  even.

Code that reads `referenceLines` sees the new values.

### Changed — the Keltner Channel presets use a multiplier of 2

The `keltner` entries in `indicatorPresets` and `livePresets` defaulted to a
multiplier of 1.5, while `keltnerChannel()` and `createKeltnerChannel()`
default to 2. Both presets now default to 2, so a preset draws the same
channel as the function it wraps.

Calling a preset with no `multiplier` already gave 2. The change shows where
the preset's defaults are read: `livePresets.keltner.defaultParams`, the
`multiplier` default in `indicatorPresets.keltner.paramSchema`, and the
chart's `connectIndicators`, which fills its parameters from them. There the
bands now sit wider; pass `multiplier: 1.5` to keep the old width. A
streaming snapshot saved with the old default resumes at 2 unless you pass
`multiplier: 1.5` when you resume it.

### Fixed — Wyckoff: the test after a spring, and ranges that break

`wyckoffPhases()` changes in two ways:

- **Test after the spring:** a `test` event was only found before a spring,
  so the test that follows a spring was never reported. Once price has
  rallied off the spring (a close above the spring bar's high), a later bar
  that comes back toward the range low, holds above the spring low and
  trades less volume than the spring is now reported as `test` (Phase C).
  The bars straight after the spring, before that rally, are not the test.
  The low-volume test inside the range without a spring is still reported.
- **Ranges that break:** a spring comes back into the range quickly; closes
  outside the range for several bars in a row mean the range has broken.
  A new option, `rangeBreakBars` (default 5), sets how many: when price
  closes below an accumulation range for that many bars in a row, the
  accumulation ends and the phase returns to `"unknown"`, with `subPhase`,
  the range bounds and `eventsDetected` cleared. The same applies to a
  distribution range that price closes above for that many bars in a row.
  Before, the phase stayed `accumulation` / `phase_C` however long price
  stayed below the range.

Code that reads `phase`, `event` or `eventsDetected` from `wyckoffPhases()`
can see different values from the bar where a range breaks, and a `test`
after a spring.

### Changed — the volatility presets take bars per year

`ewmaVol`, `hv` and `garmanKlass` in `indicatorPresets` annualize with a
count of bars per year, `annualFactor`, which defaults to 252 for daily bars.
Intraday bars need the count for their interval (252 × bars per day), or the
values come out a fraction of the annual volatility.

- **EWMA Volatility:** the preset now takes `annualFactor`, in both
  `indicatorPresets` and `livePresets`, and has a field for it in its
  `paramSchema`. Before, it always used 252.
- **Historical and Garman-Klass Volatility:** the `annualFactor` field went
  up to 365, below any intraday count. It now goes up to 525,600, one-minute
  bars around the clock, and is labelled "Bars per Year".
- The three descriptions now say the values are annualized percentages and
  how to set the bars per year.
- **Names and labels:** the live `ewmaVol` and `garmanKlass` snapshot names,
  and the `ewmaVolatility()`, `ewmaVolatilityFromCandles()`,
  `garmanKlass()` and `historicalVolatility()` labels, add the bars per year when they are not 252
  (`ewma0.94_1764`, `EWMA Vol(0.94, 1764)`, `gk20_1764`, `GK Vol(20, 1764)`, `HV(20, 1764)`),
  so two copies that differ only in it no longer share a name or a legend.
  With 252 the names and labels do not change.
- **Resuming EWMA Volatility:** `periodsPerYear` on `createEwmaVolatility`
  is now resume-invariant, as `annualFactor` already is on Historical and
  Garman-Klass Volatility. It only scales the variance into an annual figure,
  so a snapshot taken at one count resumes at another and reports in the new
  scale; before, the resume threw.

The default stays 252, so values on daily data do not change.

### Changed — EWMA Volatility preset starts after its seed returns

The `ewmaVol` entry in `indicatorPresets` drew a value from the first return,
seeded from the variance of the first ten returns, so its early values rested
on returns that had not happened yet. Its first nine values are now `null`,
and the series starts where the `livePresets.ewmaVol` series does; from there
on, the values do not change. `ewmaVolatility()` and
`ewmaVolatilityFromCandles()` do not change.

The entry also computed its returns differently from the live preset: it
always used the close, ignoring `source`, and threw on a zero close, where
the live preset counts a bad price as a zero return. It now reads `source`
and treats a bad price as the live preset does, so the two series agree.

### Fixed — the Adaptive RSI preset's first parameter

The first field in `indicatorPresets.adaptiveRsi.paramSchema` was `period`,
but the preset reads `basePeriod`. A chart that filled its parameters from
the schema changed a value the indicator never read, so the field and the
legend disagreed. The field is now `basePeriod`, labelled "Base Period", with
the same default of 14.

### Fixed — the IMI description

The `imi` entry in `indicatorPresets` called the Intraday Momentum Index
volume-weighted. IMI uses each bar's open and close, not volume; the
description now says so.

### Fixed — the cumulative returns description

The `cumulativeReturns` entry in `indicatorPresets` described the growth of
$1, which starts at 1. The values are the return since the first bar's close
as a fraction starting at 0 (0.01 = 1%), and the description and the JSDoc
now say so. The values do not change.

### Fixed — the returns description

The `returns` entry in `indicatorPresets` described its values as
percentages, but `returns()` gives fractions: a 1% rise is `0.01`. The
description, the JSDoc and the API reference now say so and point to
`roc()` for simple returns in percent. The values do not change.

### Fixed — ATR Stops is not a trailing stop by itself

The `atrStops()` documentation suggested using `longStopLevel` as a trailing
stop. Each bar's levels come from that bar's close and ATR, so they move both
ways: `longStopLevel` falls when price falls. The JSDoc, the API reference,
the manifest and `llms-full.txt` now say so: for a trailing stop, keep the
level from moving against the position yourself. They also point to
`chandelierExit()`, which measures the stop from the highest high instead of
the close. The values do not change.

### Fixed — the Anchored VWAP preset says where its anchor comes from

The `anchoredVwap` entry in `indicatorPresets` described a "user-specified
anchor point", but the preset has no field for one: the anchor is the
`anchorTime` param (Unix ms) passed in by the host, and without it the line
starts at the first bar. The description now says that, so a settings panel
built from the presets can tell its users. The values do not change.

## [0.6.2] - 2026-11-02

A patch release: seven indicators that returned an untagged series now carry
a label, and fixed labels include their parameters (e.g. "HiLo(20)" instead
of "HiLo"), so two copies with different settings can be told apart. Code
that matches on label text sees the new strings. It also announces the
removal of the CommonJS build in 0.8.0; the CommonJS build itself is
unchanged in this release.

### Deprecated — the CommonJS build, to be removed in 0.8.0

The package ships an ESM build and a CommonJS build (the `.cjs` files and
their `.d.cts` types). The CommonJS build will be removed in 0.8.0,
leaving ESM only, and that release will require Node.js 22.12 or later.
Nothing changes in this release.

Plain Node.js keeps loading it with `require("trendcraft")`: from 22.12,
`require()` loads ES modules without a flag, and none of this package's
modules uses top-level await, which that path cannot load. Two setups
break and need a change before then:

- **Jest with CommonJS tests:** Jest's module loader supports `require()`
  of an ES module only on Node.js 24.9 or later. On older Node.js, run
  Jest in ESM mode or have its transform cover this package.
- **TypeScript CommonJS projects:** `require()` of an ES module type-checks
  only under `module: nodenext` with TypeScript 5.8 or later; `node16` and
  `node18` report it as an error. Switch to `nodenext`, or to ESM.

If this affects you in a way these don't cover, please
[open an issue](https://github.com/sawapi/trendcraft/issues).

### Fixed — seven indicators had no label, and twelve fixed labels lacked their parameters

`adaptiveRsi`, `adaptiveMa`, `adaptiveBollinger`, `adaptiveStochastics`,
`volatilityRegime` and `heikinAshi` returned an untagged series, and the
`linearRegression` preset dropped the label when it rebuilt the series as a
channel, so a chart fell back to the preset's fixed name. Each now carries
its label, with the parameters like `SMA(20)`: "Adaptive RSI(14, 6, 28)",
"LinReg(20)" and so on.

Fixed labels gain their parameters the same way, so two copies with
different settings can be told apart: `highestLowest` ("HiLo(20)"),
`standardDeviation`, `atrStops`, `volumeTrend`, `fractals`, `swingPoints`,
`orderBlock`, `vsa`, `gapAnalysis` ("Gap(0.5%)"), `openingRange`, and
`returns` ("Returns(1)", or "Returns(1, log)"). `pivotPoints` names a
non-standard method ("Pivot(fibonacci)"). A label lists the parameters its
chart preset exposes. Labels whose inputs are display
settings or a scale constant (`emaRibbon`, `weisWave`, `nvi`,
`anchoredVwap`, `fvg`) are unchanged.

## [0.6.1] - 2026-10-31

### Fixed — types for CommonJS and for node16 / nodenext resolution

The package shipped one set of `.d.ts` declarations for both its ESM and its
CJS build. Under `"type": "module"` TypeScript reads a `.d.ts` as ESM, so a
CommonJS project with `module: node16` got TS1479 on every import, and the
declarations' relative imports had no file extension, which node16 and
nodenext resolution reject. With `skipLibCheck` off that surfaced as
hundreds of TS2834 errors; with it on, most imports silently became `any`.
Projects using `moduleResolution: bundler` were not affected.

Each build now has its own declarations: `.d.mts` for `import` and `.d.cts`
for `require`, nested under each condition in `exports`, with `.mjs` /
`.cjs` on every relative import, as the TypeScript handbook and
arethetypeswrong recommend. The top-level `types` field points at the CJS
declarations to match `main`. The unpacked package is larger, since it
carries both sets of declarations; the JavaScript is unchanged.

### Fixed — twelve indicators had no label, or one without their parameters

`highest`, `lowest`, `volumeMa`, `superSmoother`, `roofingFilter`,
`atrPercentSeries`, `cumulativeReturns`, `medianPrice`, `typicalPrice` and
`weightedClose` returned an untagged series, `zigzag` a fixed "Zigzag"
label, and `ewmaVolatility` the GARCH label. A chart fell back to the
preset's fixed name, so two Highest presets with different periods both read "Highest",
and code reading `__meta.label` got nothing. Each now tags its output, with
the parameters in the label as the other indicators do: `Highest(20)`,
`Vol MA(20)` (`Vol MA(20, EMA)` for the EMA type), `SuperSmoother(10)`,
`Roofing(48, 10)`, `ATR%(14)`, `Zigzag(5%)` or `Zigzag(ATR, 14, 2)`,
`Cum. Returns` or `Cum. Returns(log)`, `EWMA Vol(0.94)`, and the fixed
`Median Price`, `Typical Price` and `Weighted Close`.

`ewmaVolatility` was tagged as GARCH (`kind: "garch"`, label "GARCH"); it
now carries the `ewmaVolatility` metadata its preset already used. The
`zigzag` and `ewmaVol` presets keep the label when they rebuild the series
(interpolating between pivots, or moving it onto candle times).

## [0.6.0] - 2026-10-30

### Fixed — `validateCandles` reports a bad `time` instead of missing or throwing on it

`validateCandles` is the tool for finding the rows the new non-finite check
rejects, but it handled `time` unlike the other fields. A `NaN` or `Infinity`
time was not reported; it only produced "Time gap of NaNd" warnings, and its
row was sorted to an arbitrary place. A time that could not be parsed, such
as a missing field or a malformed date string, made `validateCandles` throw.
Each is now an `"ohlc"` error, `time (NaN) is not a finite number at index N`,
like a bad price or volume. The gap and duplicate checks skip such rows (two
`NaN` times are not duplicates of each other, and `autoClean` keeps both).
For input already in epoch milliseconds, judged from the first row with a
finite time, a finding's `index` is the input position; when times are
parsed, rows are sorted with bad times last. `normalizeAndValidate` with
validation options reports the same rows instead of throwing; the `candles`
it returns still contain them, so check `validation.valid` before using them.

### Fixed — a snapshot's params could replace an object's prototype on resume

Resuming an incremental indicator merges the snapshot's params into the
options. The merge copied every key, so a snapshot parsed from untrusted JSON
with a `__proto__` key replaced the merged object's prototype. The keys
`__proto__`, `constructor` and `prototype` are now skipped. This affected
0.5.0.

### Added — `firstUncomputableField`, `TwapOptions` and `VwapOptions`

- `firstUncomputableField(result)` (from `trendcraft` and
  `trendcraft/screening`) checks a `screenStock` result. It returns the first
  of `currentPrice`, `timestamp` and `atrPercent` that is not a finite number,
  `"atrPercent"` also when `atrSampleCount` is not a positive whole number
  (the ATR was not measured), or `null`. `runScreening` uses it to skip such
  symbols (see the screener entry under Breaking).
- `trendcraft/incremental` now exports the option types `TwapOptions` and
  `VwapOptions` of `createTwap` and `createVwap`.

### Deprecated — nine streaming conditions renamed to say what they test

Nine names were shared by a backtest condition and a streaming condition
that test different things. A strategy JSON leaf with one of these names
meant one rule in a backtest and another when streamed:

| Old streaming name | New name | Backtest rule under the old name |
|---|---|---|
| `perfectOrderBullish` / `perfectOrderBearish` | `emaRibbonBullish` / `emaRibbonBearish` | fires on the bar the order forms |
| `perfectOrderCollapsed` | `emaRibbonContracting` | the order broke (streaming tested a narrowing spread) |
| `obvCrossUp` / `obvCrossDown` | `obvSignalCrossUp` / `obvSignalCrossDown` | two OBV moving averages cross |
| `obvRising` / `obvFalling` | `obvUpTick` / `obvDownTick` | OBV against its value N bars ago |
| `volatilityExpanding` / `volatilityContracting` | `atrRising` / `atrFalling` | ATR percentile against its recent mean |

The streaming side takes the new names, and the shared names keep their
backtest meaning. Each streaming condition keeps its rule. Its `name` string
changes with it, also when created through a deprecated alias:
`obvRising().name` is now `"obvUpTick(obv)"`. Code that matches on condition
names, in logs or in explain and trace output, sees the new names.

- The old streaming factory exports stay as `@deprecated` aliases of the
  same functions.
- `streamingRegistry` keeps the old names loadable through a new
  `ConditionRegistry.alias()`: they resolve to the renamed condition and
  log a one-time deprecation warning. `names()` and `list()` show only the
  new names.

The old names will be removed in a later release. The backtest meanings
match common usage of the (Japanese) term パーフェクトオーダー: the entry is
"the moment it completes" (「完成した瞬間」), the position is held while the
order lasts, a collapse is the alignment breaking (「並びが崩れる」), and SMA
is the usual moving average
([CREX guide](https://crexgroup.com/ja/sec/knowledge-license/stock-perfect-order-guide-2/)).

### Breaking — a candle with a non-finite time, price or volume throws

**Most likely to affect you: candles without a volume now throw.** `volume`
was always typed as required, but OHLC-only data (common for forex and
indices) used to work. It now fails with
`candle 0 has a non-finite volume (undefined)`. Pass `volume: 0`.
Fractional volume is fine.

More generally, `NaN` and `±Infinity` in a candle used to pass through
silently:

- SMA, EMA, ATR and every other running-sum or recursive indicator turned
  `NaN` from that bar on.
- RSI counted the bar as unchanged and kept printing plausible values.
- A `NaN` time left the series unsorted.

Every candle must now have a finite `time`, `open`, `high`, `low`, `close`
and `volume`, or the call throws an error naming the bar and the field, for
example `candle 12 has a non-finite close (NaN)`. Input padded with `NaN`
(a filler some wrappers use around a buffer) throws as well.

**Where it is checked.**

- Every public function that takes candles: indicators, signals,
  backtests (`runBacktest`, `runBacktestScaled`, portfolio and walk-forward
  runs), scoring, screening, `resample` and `normalizeCandles`.
- The streaming inputs: pipeline and MTF `next()` / `peek()`, each
  incremental indicator, `createCandleResampler().addCandle()`,
  `createLiveCandle().addCandle()`, and the trades given to
  `createCandleAggregator().addTrade()` and `createLiveCandle().addTick()`.
- An array is scanned once. When the same array reaches another function,
  only bars appended since are checked, so nested and per-bar calls pay
  nothing extra. If its first or last checked candle was replaced (a rolling
  window, or a forming bar updated with a new object), the whole array is
  scanned again. A candle modified in place, or replaced anywhere but the
  first or last position, is not re-checked. A scan costs a few
  milliseconds per million candles.

**Not checked: the data validator.** `validateCandles`, and
`normalizeAndValidate` when given validation options, report non-finite
values as findings instead of throwing. Use them to find and drop bad
rows.

**How the other packages compare.** The MCP server already rejects these
candles. The chart's `setCandles` already drops bars with non-finite prices
or volume.

**Why throw.** Silently replacing a `NaN` would hide a problem: a `NaN`
should prompt the question of why it is there. Throwing asks that question at the
boundary.

`runScreening` still skips a symbol whose data has such a row, as before; the
reason now names the bar. `screenStock` itself throws.

### Fixed — margin interest counts against equity while the position is open

Margin interest is charged in cash when a position closes. Until then it was
invisible:

- The equity curve stayed flat and then dropped by the whole charge on the
  exit bar, which also understated drawdowns during the hold.
- The margin-call check judged equity without it, so interest alone could
  never trigger a call, however long the loan ran.

The interest owed so far now counts against equity on every bar, in the
equity curve and in the margin ratio. Trade returns and final capital are
unchanged: the amount charged at the exit is the same. Runs with margin and
`interestRate` can show a different `maxDrawdown` and earlier margin calls.

### Breaking — `RiskParityOptions.riskFreeRate` is removed

`riskParityAllocation` never read `riskFreeRate`: passing it changed nothing.
Equal risk contribution on variance does not depend on a risk-free rate;
Riskfolio-Lib and skfolio take one only for lower-partial-moment risk
measures and reported ratios. Passing it in an object literal is now a
compile error. Remove it; results are unchanged.

### Breaking — scoring rejects invalid weights, thresholds and condition arguments

The score is `Σ value × weight / Σ weight`, and nothing checked its inputs:

- A negative signal weight flipped that signal's direction.
- A `NaN` weight turned every score into `NaN`.
- Strength thresholds out of order made a band unreachable; for example, a
  weak threshold above the moderate one meant "moderate" never appeared.
- `scoreAbove(150)` and the like could never fire.

Now:

- Weights must be finite and at least 0. Zero still switches a signal off.
- `strongThreshold`, `moderateThreshold` and `weakThreshold` must lie in
  [0, 100] with strong ≥ moderate ≥ weak.
- Score thresholds in `scoreAbove`, `scoreBelow`, `scoreWithMinSignals`,
  `isScoreAbove` and `isScoreBelow` must lie in [0, 100].
- `minActive` must be a non-negative integer, and `scoreIncreasing`'s
  `minIncrease` must be finite.

Where each check runs:

- `calculateScore` and `calculateScoreBreakdown` check the configuration.
- `ScoreBuilder` checks each weight and `setThresholds` as they are called.
- The score conditions check their arguments and configuration when they
  are created.

### Breaking — batch and incremental indicators agree on whether `period` has a default

Seven indicators defaulted `period` on one side and required it on the
other. Each pair now behaves the same.

**Default added (not breaking).** The new default is the one the other side
already used:
- `createDonchianChannel`, `createCci`, `createRoc`,
  `createStandardDeviation` and `createWilliamsR` now default `period` to
  20, 20, 12, 20 and 14, matching their batch functions.
- The batch `superSmoother` now defaults `period` to 10, matching
  `createSuperSmoother`, and its options argument may be omitted.

**Default removed (breaking).** `createHighestLowest` now requires `period`,
as `highestLowest` always has. It used to default to 20, a window with no
generally agreed value. Pass `{ period: 20 }` to keep the old behaviour. The streaming
presets already pass it. Its type says so too: `period` is required for a new
indicator and may be left out only when resuming with `fromState`, where it
comes from the snapshot.

### Fixed — `pipeline.peek()` moved stateful streaming conditions to the forming bar

Streaming conditions that compare with the previous bar (crosses, `*Rising` /
`*Falling`, `*Flip`, `newHigh` / `newLow`, `priceDroppedAtr` /
`priceGainedAtr`, `volatilityExpanding` / `volatilityContracting`) keep that
bar internally. `pipeline.peek()` evaluated them as if the forming bar were
confirmed, so the next confirmed bar was compared with the forming one.
`createTradingSession` peeks on every trade when `emitPartial` is set.

Conditions now take an optional third argument, `context: { mode: "next" |
"peek" }`: a realtime bar is rolled back before each update and committed
only on close. Stateful conditions record
the bar only on `"next"`, the default, and `pipeline.peek()` passes
`"peek"`. Unified conditions (`defineUnifiedCondition`) receive the same
argument through `toStreamingCondition()`. A custom condition that keeps
state should update it only when `context?.mode !== "peek"`.

### Breaking — streaming `and` / `or` / `not` and the unified combinators evaluate every child

`and`, `or`, `unifiedAnd` and `unifiedOr` stopped at the first decisive
child. A stateful child behind a false `and` sibling skipped those bars,
and later compared with values from bars ago, reporting crosses that never
happened. They now evaluate every child on every bar, then combine the
results. `not` and `unifiedNot` pass the context through.

This changes working code that relied on the short-circuit as a guard. In
`and(isReady, readsAFieldOnlyPresentWhenReady)`, the second child now runs
even when the first is false, and it may throw or record state. A child
that relied on a sibling to guard it must now check for itself.

History-dependent conditions must see every bar. TrendCraft's preset
conditions are closures that a caller cannot move out of an `and` / `or`,
so evaluating every child is how they get that guarantee.

### Breaking — scoring evaluator factories and `rotateStrategies` reject out-of-range numbers

The `create*Evaluator` factories in scoring check their arguments when they
are called. Periods must be positive integers, RSI and Stochastics thresholds
lie in `[0, 100]`, volume thresholds are positive, `tolerancePercent` is not
negative, a cross's short period is below its long one, and MACD's fast
period is below its slow one. The CMF thresholds keep to their side of zero:
`(0, 1]` for `createCmfPositiveEvaluator`, `[-1, 0)` for
`createCmfNegativeEvaluator`. Before, `createCmfNegativeEvaluator(0.1)`
scored a positive CMF as negative money flow, and a golden-cross evaluator
with its periods swapped scored death crosses. Bad periods used to throw only
when the first bar was scored. The `ScoreBuilder` methods built on these
factories (`addRsiOversold`, `addGoldenCross`, `addCmfPositive` and the rest)
build the evaluator immediately, so they throw at the builder call too.

`rotateStrategies` rejects a `lookbackTrades` or `maxActiveStrategies` that is
not a positive integer, and a `minAllocation` outside `[0, 1]`.
`maxActiveStrategies: 0` returned no allocations, `-1` dropped the
lowest-ranked strategy, and `lookbackTrades: NaN` ranked on every trade.

### Added — `runBacktestScaled` runs short positions with two or more tranches

The multi-tranche path rejected `direction: "short"` (it used to run it as a
long). It now runs it:

- Stop-loss, take-profit, partial take-profit, trailing and ATR levels are
  measured from the average entry in the short's direction. The trailing stop
  hangs from the lowest price since entry.
- Slippage moves both fills against the short. P&L, cash settlement and the
  mark-to-market equity curve use the same definitions as `runBacktest`, which
  are now shared helpers rather than two copies.
- With `intervalType: "price"`, a negative `priceInterval` adds tranches as
  price rises, so a short averages in at better prices just as a long does on
  a dip.
- `settings.direction` and each trade's `direction` record the short.
- A short can lose more than the account holds. Once capital is at or below
  zero, a new entry is refused, as `runBacktest` refuses it.

In either direction, a tranche whose size the commission alone would swallow
is no longer entered with negative shares; it is skipped and its capital stays
reserved.

With one tranche filled, a short run now matches `runBacktest` trade for trade
across the fill and stop modes, as a long run already did.

### Breaking — requires Node.js 22 or later

`engines.node` is now `>=22.0.0` (was `>=18.0.0`). Node.js 18 and 20 have
reached end of life, and 18 was never tested. CI now tests Node.js 22, 24
and 26. On Node.js 20 or older, most package managers warn when installing
`trendcraft`; some refuse (yarn 1, or npm and pnpm with
`engine-strict`). Nothing in the package itself changed.

### Breaking — Supertrend has no direction until price first breaks a band

`supertrend()` and `createSupertrend()` seeded the first bar after the ATR
warm-up as a downtrend unless the close was already above the upper band
(as TradingView's `ta.supertrend` does; pandas-ta seeds an uptrend
instead). In an uptrend that seed was corrected a few bars later, and
`supertrendFlip` / `detectCoachingSignals` reported the correction as a
bullish reversal (bar 14 on a steady +1%/bar rise). `direction` now stays
`0` — with `supertrend: null`; the bands are still reported — until the
close first breaks the upper band (`1`) or the lower band (`-1`), so the
first defined direction is a real break and the first flip a real
reversal. The bands do not depend on the direction, so from that first
break on the values are unchanged.

The undirected stretch is not short: with the defaults (10, 3) on 70
symbols' daily bars it lasted a median 12 bars after the bands appear,
25 at the 90th percentile and up to 57. During it `supertrendBullish` and
`supertrendBearish` are both false and a chart draws no Supertrend line.
Code that assumed a direction on every bar after the warm-up must handle
`0`. This deliberately departs from every implementation surveyed:
TradingView seeds down, pandas-ta up, and Skender's Stock.Indicators
seeds from the first bar's close against its `hl2` — which removes the
fixed bias but still takes a direction from one bar's noise.

### Breaking — cross signals separate what is known at the cross from the outcome

`validateCrossSignals()` graded each cross by the `holdingDays` bars after
it (`isFake`, `score`, `details.holdingConfirmed`), yet presented the result
as an assessment at the cross bar, and `fromCrossSignal()` turned that score
into the `confidence` of a trade signal stamped at the cross. Filtering
entries on them used the future: cutting the series at the cross changed
`score` or `isFake` for 20 of 21 test signals.

- `CrossSignalQuality` gains `realtimeScore` (15-70: the cross, volume, trend
  and price position — known at the cross bar, and the score the
  `validatedGoldenCross` / `validatedDeadCross` conditions gate on) and
  `confirmedAt` / `confirmedIdx`: the bar from which `isFake` and `score` are
  final (the reversal bar, or the `holdingDays`-th bar once the cross held),
  `null` until then. `score` is `realtimeScore` plus 30 when the cross held.
- A cross that reversed before the series ends is now settled
  (`holdingConfirmed: false`, `isFake: true`) even when fewer than
  `holdingDays` bars follow it; it used to stay `null`.
- `fromCrossSignal()` sets `confidence` to `realtimeScore` and drops the
  outcome fields: `metadata` is `{ volumeConfirmed, trendConfirmed,
  pricePositionConfirmed }` (no `isFake` / `holdingConfirmed`) and the reason
  no longer says "potential fake signal".
- Code that builds a `CrossSignalQuality` object must add the three new
  fields.
### Breaking — `dpo()` no longer reads future bars by default

`dpo()` returned `Price[i] - SMA[i + shift]` at bar `i` (with
`shift = floor(period / 2) + 1`): the classic centered chart line, whose
value at a bar depends on the `shift` bars after it. Used in a backtest or a
screen, it leaked future prices into every decision. It now returns
`Price[i - shift] - SMA[i]` — the same numbers, each stamped `shift` bars
later at the bar where it is first known: TA-Lib's `TA_DPO` (added in
TA-Lib 0.8.1) and StockCharts' "price `period/2 + 1` periods ago less the
`period` SMA". Pass
`centered: true` for the old values (for charting; StockCharts' and
TradingView's centered line). `createDpo()` already computed these values
but returned each with the time of the bar `shift` back; it now returns the
current bar's time, matching the batch default bar for bar.
The `dpo` indicator preset (`indicatorPresets`, used by `@trendcraft/chart`'s
`connectIndicators`) follows the default, so charts draw the causal line;
pass `centered: true` in its params for the classic one. Its instance name
(`snapshotName`, used by `conn.get` / `conn.remove`) gains a `c` when
centered (`dpo20c`), instead of a centered DPO beside the causal one coming
out as `dpo20#2`. `centered` is not in the preset's `paramSchema`, to keep
look-ahead values out of one-click settings panels (and `ParamSchema` is
numeric-only).

### Breaking — a profit factor with no losing trade is `Infinity` everywhere

A profit factor with profit but no losing trade was reported three ways.
`runBacktest`, `calculateTradeStats` and the Monte Carlo samples gave the
finite stand-in 999.99, which a real ratio can exceed, so ranking by profit
factor put a no-loss run below a large ratio. `applyEquityCurveFilter`'s
`filtered` result gave `Infinity`, so `improvement.profitFactor` came out as
`Infinity` (or `NaN`) next to an original of 999.99. `portfolioBacktest`
capped every ratio at 999.99. Rounding differed too: the rebuilt and Monte
Carlo results were not rounded, so a filter that skipped nothing still
reported an improvement.

Every result now reports the ratio rounded to 2 decimals, `Infinity` when
there is profit but no losing trade (`return < 0`; a breakeven trade is not
one), and 0 when there is neither. `Infinity` for no loss is what
`profitFactorFromReturns` and `rotateStrategies` already used. What changes:

- `BacktestResult.profitFactor`, `PortfolioBacktestResult.portfolio.profitFactor`,
  `calculateTradeStats(...).profitFactor`, `report(...).profitFactor` and
  Monte Carlo `originalResult.profitFactor` are `Infinity` instead of 999.99
  when no trade lost. `JSON.stringify` writes `Infinity` as `null`: code
  that stores results as JSON should read `null` back as "no losing trade".
- `portfolioBacktest` reports ratios above 999.99 as they are.
- `gridSearch` and `combinationSearch` rank `Infinity` first and can pick it
  as the best score; they used to drop every non-finite score. `NaN` (an
  undefined Calmar, MAR or recovery factor) is still dropped.
- Means treat `Infinity` as a value, so one infinite value makes the mean
  `Infinity`. Walk-forward averages also skip periods where a metric is
  `NaN`; `calculateStatistics` and the
  sensitivity means do not. `calculateStatistics` (and Monte Carlo `statistics.profitFactor`)
  ranks it in the median, percentiles and max, and one infinite sample makes
  `mean` `Infinity` and `stdDev` `NaN`; read the median instead.
  Interpolating between two infinities no longer gives `NaN`.
  `extractSensitivityData`'s cell means are `Infinity` when the cell holds a
  no-loss combination.
- `applyEquityCurveFilter(...).improvement.profitFactor` is 0 when neither
  side lost, and the rebuilt ratio is rounded like the original.
- Walk-forward `aggregateMetrics` no longer drops a period with no losing
  trade from the average: it used to leave out every non-finite value, so
  the best period vanished and a run that never lost averaged 0. A no-loss
  period now makes the average profit factor `Infinity`, and
  `stabilityRatio` is 1 when both sides are `Infinity` (it was 0).
- `formatCombinationResult` and `quickRobustnessScore`'s detail text show `PF: ∞`.
- `computeDnaGrade` marks "Parameter Sensitivity" unavailable when a grid
  result's metric is not finite. Its coefficient of variation came out `NaN`
  as soon as one combination had no losing trade, which graded the strategy
  F ("CV: NaN"), as if it were maximally parameter-sensitive.
- `generateBehaviorInsights` no longer reports a no-loss profit factor as a
  "Positive profit factor" strength.

A no-loss run is often one or two lucky trades. Optimizing on
`profitFactor` now ranks it first, as 999.99 nearly always did, so add a
trade-count constraint such as `constraint("tradeCount", ">=", 30)`.

### Changed — `applyEquityCurveFilter` compares the filtered run with the original measured alike

A filter that skipped nothing reported an improvement. On one run it showed a
drawdown 6.03 points lower and a Sharpe 4.88 higher. The original's Sharpe,
Sortino, drawdown and Calmar come from its per-bar equity. The filtered run
only has trades, so it measures them trade by trade, and `improvement`
subtracted one basis from the other.

`improvement` is now measured against the original rebuilt from its trades
the same way, so a no-op filter improves nothing on every field. The values
of `improvement.maxDrawdown` and `improvement.sharpeRatio` change for every
filter. `returnPercent` and `profitFactor` change only by rounding.

The `filtered` result is also built by the engine's own statistics instead of
a hand-written copy. Money, percentages and ratios are rounded to 2 decimals
and `avgHoldingDays` to 1, as in `runBacktest`, and a run with no trades left
no longer carries the original's fields.

`filtered` still differs from `original` in what needs a bar timeline:
- `maxDrawdown` is measured on equity after each trade.
- `sharpeRatio` and `sortinoRatio` are measured on per-trade returns.
- `calmarRatio` comes from that drawdown.
- `drawdownPeriods` is empty, because its `durationBars` and
  `recoveryBars` count bars.
- `equityCurve` is absent.

Compare those fields through `improvement`, not against `original`
directly.

### Changed — `stressTest` measures its worst drawdown with the shared drawdown tracker

`stressTest(...).worstCase` was found by a separate scan of the stressed
equity curve. It now comes from `drawdownFromEquityCurve`, the same tracker
that `runBacktest` reports its drawdowns from, so recovery is measured against
the drawdown's own starting peak by construction.

On 100,000 random return series (flat bars, exact round trips, wipe-outs,
empty and one-bar series) the result matches the old scan exactly, with one
deliberate difference. `worstCase.duration` now starts at the last bar at
which equity stood at its peak. That covers both equity that stayed at the
peak (a flat stretch) and equity that came back to it exactly. The old scan
started at the first such bar, so it counted the flat bars, or an earlier dip
that had already recovered, as part of the decline, although its own recovery
rule treats a return to the peak as recovered. `duration` therefore changes
only when equity touches its peak value more than once before falling;
`drawdown`, `recoveryDays` and `recovered` are unchanged.

### Breaking — `portfolioBacktest` rejects the options it does not support, and drops `rebalance`

`maxPositions`, `maxPortfolioDrawdown` and `rebalance` were accepted and
silently ignored. Each symbol is backtested independently against a fixed
allocation, so a run that asked for at most 3 concurrent positions reported
the figures of a strategy with no such limit.

- `maxPositions` and `maxPortfolioDrawdown` stay on the type for when the
  behaviour is implemented. Passing either now throws, and the error names
  every one passed and says what to do instead: read
  `peakConcurrentPositions`, read `portfolio.maxDrawdown`, or use
  `createPortfolioGuard` for a live halt.
- `rebalance`, the `RebalanceConfig` type and the always-0
  `PortfolioBacktestResult.rebalanceCount` are removed. The allocation is
  fixed for the whole run, and periodic rebalancing is not planned for this
  engine. Passing `rebalance` from untyped code throws instead of being
  ignored. To rebalance, run a new backtest per period with the weights you
  want.

### Fixed — `portfolioBacktest` miscounted `peakConcurrentPositions`

The count ordered same-bar fills by timestamp alone, with exits first, and
counted every Trade as a position:
- **Undercount, by 1.** Take a limit or stop entry with
  `fillMode: "same-bar-close"`, filled during a bar on which another symbol
  exits at the close. Both are held from the fill to the close, yet the
  exit counted first.
- **Overcount.** A partial take profit or scale-out records one Trade per
  slice, each with the position's entry time. Each slice counted as a
  position of its own.

Fills on one bar are now ordered by when in the bar they happen. Entries:
a market order at the open (`next-bar-open`) or the close
(`same-bar-close`), a limit or stop order during the bar (at the open or
close with `timeInForce` `"opg"` / `"cls"`). Exits: as the
engine fills them. When an entry and an exit both fill during the bar,
OHLC cannot say which came first, so the entry counts first and the peak
errs high. Each position counts once, from entry to its final exit.

### Fixed — importing one function from `trendcraft` bundled the whole library

`import { sma } from "trendcraft"` pulled about 400 kB (100 kB gzipped)
into an application bundle, whatever was imported: code that ran when the
module loaded (the condition registries' `register()` calls, the
indicator presets, the scoring signal definitions, a `require()` in the
condition pools) kept everything it referenced. That code now runs inside
functions that bundlers can drop, and `sma` alone bundles to about 2 kB
(under 1 kB gzipped); `runBacktest` with `goldenCross` to about 35 kB.
`backtestRegistry`, `streamingRegistry`, `indicatorPresets` and
`livePresets` hold the same entries as before.

### Fixed — `drawdownDistribution()` with equal depths or an invalid `numBins`

When every depth was the same, the bins ran one unit wide past the data
and the last one was inverted (`[5, 6], [6, 7], [7, 5]` for three depths
of 5). They are now all the zero-width range at that depth, with every
count in the first. A `numBins` of 0 or below crashed with a TypeError,
and a fractional one returned a bin ending past the data; any `numBins`
that is not a positive integer now throws an error that says so (for a
fractional value, a call that used to return bins now throws). Depths
that are not finite numbers, or that span more than a number can hold,
also crashed with a TypeError and now throw an error that says so; a
span too small for its bin width to be represented is now binned
instead of crashing.

### Fixed — docs: dead table-of-contents links in the API reference

Five entries of the API.md table of contents (four in API.ja.md) led
nowhere: anchored walk-forward analysis, `validateCandles`,
`normalizeAndValidate`, Meta-Strategy, and serialize / parse. They now
match their headings, and a docs test checks every in-page link against
the headings of its file.

### Fixed — docs: `createPortfolioGuard` and the drawdown analysis functions were undocumented

API.md and API.ja.md now document `createPortfolioGuard` (its options,
methods, that `canOpenPosition` returns `{ allowed, reason? }`, not a
boolean, and that it is used on its own, not through
`createGuardedSession`), and `conditionalDrawdown`, `drawdownDistribution`,
`estimateRecoveryTime` and `ulcerPerformanceIndex`, including that
`conditionalDrawdown` throws on inputs of different lengths. `llms-full.txt`
lists `createPortfolioGuard` with the other guards. The broken
"Risk Analytics" table-of-contents links are fixed.

### Fixed — the documentation links were dead on npm

The README's Documentation links (Guide, API Reference, Cookbook, llms.txt,
llms-full.txt) were relative paths to files the package does not ship, so
they led nowhere from npm or `node_modules`, and `llms.txt` pointed at a
repository path that does not exist. The package now ships `llms.txt`,
`llms-full.txt` and `CHANGELOG.md`, like `@trendcraft/chart`, and the README
and `llms.txt` links are absolute GitHub URLs.

### Breaking — invalid session definitions and regime thresholds throw

A `session` whose `startHour` / `startMinute` / `endHour` / `endMinute` (or a
break's) was missing, non-integer or out of range put every bar outside the
session, so `vwap`, `twap`, `openingRange`, the incremental `createVwap` /
`createTwap` and the session statistics returned all `null` with no error.
They now throw, naming the invalid field (hours 0-23, minutes 0-59).
`volatilityRegime` likewise throws when a `thresholds` value is not a number
from 0 to 100. A non-numeric threshold used to never match, so its regime was
never reported and those bars read `"normal"`. Numeric strings such as `"20"`,
which comparisons used to coerce and so worked, now throw too: pass numbers.

### Fixed — risk guards let a wiped-out account keep trading

`createRiskGuard`'s `maxDrawdownPercent` and `createPortfolioGuard`'s
`maxPortfolioDrawdown` were checked only while equity was above zero, so
once an account fell to zero or below — a drawdown of 100% or more — the
check was skipped and new entries were allowed. The same applied to
`maxPositionPercent` and the exposure limits, which compare against equity.
Once equity has been reported, the drawdown limits now apply at any
equity, and the position and exposure limits refuse new positions when
there is no equity left. Before any equity is reported, nothing changes.

A managed session (`createManagedSession`) also reported equity to its risk
guard only on candles while a position was open, so after an exit-signal,
force or manual close the drawdown check kept reading the mark before the
exit fill. Each close now reports the equity it left.

### Breaking — multi-series functions no longer pair different dates

Functions that take two or more series truncated them to the shortest length
and read from index 0, so histories that start on different dates were
compared bar 0 with bar 0: a pair whose prices match exactly on every shared
date could report a hedge ratio far from the true one and a correlation well
below 1. Each function now follows a stated rule:

- `analyzePair` and `analyzeCorrelation` take `{ time, value }` series and
  now join them on `time`, using only timestamps present in both.
- `pearsonCorrelation`, `spearmanRankCorrelation`, `olsRegression`,
  `spearmanCorrelation`, `rollingCorrelation`, `calculateSpread`,
  `detectIntermarketDivergence` and `conditionalDrawdown`
  take arrays that must describe the same bars, and now throw when their
  lengths differ (including `times`, where one is passed).
- `analyzeLeadLag` takes bare return arrays with no timestamps, so it now
  compares their common trailing window, like `riskParityAllocation` and
  `correlationAdjustedSize`. The arrays are assumed to share a cadence and to
  end on the same bar.

### Fixed — batch indicators tagged with metadata that disagreed with their preset

A chart places a series by its `__meta.overlay` before its own rules, so a
batch function and its live preset must describe the series the same way.
Several did not:

- `gapAnalysis()` and `liquiditySweep()` claimed `overlay: true`, so
  `chart.addIndicator(gapAnalysis(candles))` drew gap percentages on the
  price pane and stretched the price axis down to 0, while
  `connectIndicators(...).add("gapAnalysis")` gave it its own pane. Both now
  report `overlay: false`, like their presets.
- `awesomeOscillator`, `balanceOfPower`, `qstick`, `ppo`, `coppockCurve`,
  `massIndex`, `ultimateOscillator`, `tsi`, `kst`, `hurst`, `schaffTrendCycle`,
  `garmanKlass`, `historicalVolatility`, `ulcerIndex`, `easeOfMovement`, `dpo`
  and `linearRegression` omitted `__meta.kind`. They now carry it.
- `twap`, `standardDeviation`, `returns` and `fibonacciExtension` returned
  untagged series. They are now tagged.

Each of these now uses the exported `*_META` constant, and a test checks
every live preset against its batch function.

### Fixed — `report()` and `backtestByRegime()` annualised every bar size as daily

Both annualised candle-to-candle returns with a fixed 252 periods per year,
while the engine's `sharpeRatio` (which `report()` copies into the same
object) uses the rate implied by the candles' span. On five-minute bars one
report carried a headline Sharpe and a rolling Sharpe about 20x apart, and
understated annualised volatility by the same factor. `periodsPerYear` now
defaults to that span-derived rate (`periodsPerYearFromSpan`), which covers
`annualizedVolatilityPercent`, the rolling series, Omega, the capture ratios
and every per-regime statistic. Trading-day daily bars still get about 252;
bars on every calendar day (crypto) now get about 365. Pass
`periodsPerYear` to keep a fixed rate.

### Fixed — Volume Profile dropped the volume of zero-range bars

A bar with `high === low` traded all its volume at one price, but the
profile lost it: `volumeProfile()` put it in no level at all, and
`volumeProfileSeries()` dropped it at the window high and otherwise booked
only `1 / levels` of it. POC and Value Area were computed without that
volume (common on minute bars, thin markets and bars after a halt), and the
two functions disagreed on the same window. A zero-range bar now puts all of
its volume in the level containing its price, and `volumeProfile()` computes
its window with the same code as the series.

### Breaking — Volume Profile rejects a `period` that is not a positive integer

`volumeProfile()` and `volumeProfileSeries()` now require `period` to be a
positive integer. A fractional `period` was silently truncated by
`volumeProfile()` (2.5 profiled the last 2 candles) and made
`volumeProfileSeries()` throw a `TypeError`; `0`, negative and `NaN` values
were silently read as "all candles" or as a nonsense window
(`volumeProfile(candles, { period: 0 })` meant all candles). Each of these
now throws. Omitting `period` still profiles all candles in
`volumeProfile()` (the series defaults to 20).

### Fixed — a later FVG fill reached back into earlier bars (look-ahead)

`fairValueGap()` (and the incremental `createFairValueGap`) marked a gap
filled by mutating the gap object in place — the same object every earlier
bar's `activeBullishFvgs` / `activeBearishFvgs` / `newFvg` held. A gap filled
at bar j therefore read `filled: true, filledIndex: j` at every bar before j
where it was still open, so anything walking the series bar by bar saw the
fill before it happened (charts scrolled back to such a bar drew it filled
too). Gaps are no longer mutated: a fill emits a filled copy in
`filledFvgs`, and every bar's value holds its own copies, so editing one
bar's value cannot change another's or the indicator's live state.

### Fixed — `doubleBottom` rejected the stronger second trough

`doubleBottom` carried `doubleTop`'s guard verbatim, so it rejected a second
trough more than half the tolerance *above* the first — the textbook-strong,
sellers-exhausted form — and accepted a materially *lower* one, the
downtrend-continuation form. The guard is now mirrored: a second trough
more than half the tolerance below the first is rejected. Detection results
change for double bottoms whose troughs differ.

### Fixed — phantom Supertrend / SAR flips at the end of warm-up

Supertrend reports `direction: 0` while it warms up (Parabolic SAR on its
first bar). `detectCoachingSignals` and the streaming conditions
`supertrendFlip` and `sarFlip` compared that `0` with the first defined
direction and reported a flip — on an unbroken uptrend, a high-severity
`SUPERTREND_BEARISH` sell signal at bar 10. Only a change between two
defined directions now counts. Supertrend still seeds its first defined
direction as down unless the close is already above the upper band (as
TradingView's `ta.supertrend` does), so in an uptrend the first reported
flip — bullish, a few bars after warm-up (bar 14 on a steady +1%/bar
trend) — is that seed correcting itself rather than a reversal.

### Fixed — `filterPatterns` read breakout volume on the pivot bar

With `volumeConfirm`, a confirmed pattern's volume was checked at
`pattern.time` — the final pivot for most detectors, often many bars before
the breakout — so a breakout on 5× volume could be penalised (−10) for a
quiet pivot instead of rewarded (+5). It is now read on the breakout bar.

### Added — `PatternSignal.breakoutTime`

Confirmed patterns now carry `breakoutTime`, the breakout bar itself (point
D for harmonics). Unlike `confirmTime` it can precede `detectableTime`, so it
is for locating bar-level evidence such as breakout volume, not for entries.

### Breaking — walk-forward windows open with warm indicators

`walkForwardAnalysis` and `anchoredWalkForwardAnalysis` sliced each training
and test window bare, so every indicator restarted inside it and a lookback-L
rule could not signal for the first L − 1 bars of every window. The default
63-bar test window lost almost all of itself to a 60-bar cross, and a 200-day
trend filter sat out 200 of a 252-bar test year — walk-forward systematically
scored long lookbacks down, and the training-window search was biased toward
short ones for the same reason.

Each window is now fed the candles in front of it as history: indicators are
computed over them, but no trade is taken there, every window starts flat,
and trades, equity and metrics cover the window alone. The history is
strictly earlier data, so this adds no look-ahead. Out-of-sample (and
in-sample) figures change for any strategy whose indicators have a lookback;
`stabilityRatio`, the recommendation and the walk-forward dimension of
`calculateRobustnessScore` change with them.

The new `warmupBars` option on both caps the history (default `Infinity`, all
available bars, including bars before `anchorDate`); `warmupBars: 0` restores
the previous cold start. With the default, each window's indicators run over
everything before it, so later periods cost more; capping the option at the
strategy's longest lookback is faster. A strategy that keys off an absolute
bar `index` sees the index within the history-plus-window array, not within
the window. The walk-forward sets each window's warm-up itself, so a
`warmupBars` in a strategy factory's options (rolling) or in
`combinationOptions.backtestOptions` (anchored) now throws instead of being
overridden.

The `purgeBars` documentation said the gap prevents indicator lookback from
leaking into the test period. It never could — each window computed its own
indicators — and the real problem was the opposite. It now describes what the
gap does.

### Added — `warmupBars` backtest option

`runBacktest(candles, entry, exit, { capital, warmupBars })` treats the first
`warmupBars` candles as history only: indicators see them, nothing trades in
them, and the result (trades, `equityCurve`, drawdown, `firstBarTime`, every
metric) covers `candles.slice(warmupBars)`. Like bar 0 of a plain run,
`candles[warmupBars]` is the opening mark at the starting capital and is
never traded.

Where it is honoured: `gridSearch`, `combinationSearch` and
`paretoOptimization` score on the evaluated window when the option is in the
backtest options, and both walk-forwards set it per window. Where it is not:
`batchBacktest` and `portfolioBacktest` reject it (their merged equity curve
needs every candle), and `runBacktestScaled` rejects it for multi-tranche
runs. Anything else that reads a result against candles — `calculateAllMetrics`,
`calculateDailyReturns`, tearsheets and reports — must be given
`candles.slice(warmupBars)`.

### Breaking — `calculateDailyReturns` rejects an equity curve that does not match the candles

When a result carried an `equityCurve` of a different length from the candles
passed in, `calculateDailyReturns` silently fell back to rebuilding returns
from trades, producing a different Sharpe with no sign of the mismatch. It
now throws, naming both lengths — and so do the entry points built on it:
`calculateAllMetrics`, `report` (tearsheet), `backtestByRegime`, and
`scoreBacktestResult` when given `options.candles`. Results
without an `equityCurve` still use the trade reconstruction.

### Breaking — `Trade.return` carries the entry commission and margin interest

A trade's `return` (and `returnPercent`) deducted the exit commission and tax
but not the commission paid to open the position, nor the margin interest
settled when it closed. Both left the account without appearing on any
trade, so the trades summed to more than the account made, and `winRate`,
`profitFactor`, average win/loss and expectancy counted a trade whose gain
did not cover both commissions as a winner. Each close now also charges its
pro-rata share of the entry commission and the interest it settled, so the
trades of a run sum to `finalCapital − initialCapital`. On a 200-bar test
with a 50 fixed commission, the trades used to overstate the account's
gain by exactly 500 (10 trades × 50).

This applies to `runBacktest`, multi-tranche `runBacktestScaled` (each
tranche's commission) and the streaming position tracker, whose
`totalRealizedPnl` changes with it. `finalCapital`, the equity curve and
drawdown are unchanged — the cash always left the account; only its
attribution moves — unless a `sizing: { method: "custom" }` callback reads
`closedTrades`, which now sees the lower returns (and fewer wins) and may
size later entries differently. Runs with no commission and no margin
interest are unaffected. `returnPercent` stays a percentage of the closed shares' entry
notional. A `ManagedPosition` saved by an earlier version carries no entry
commission and is treated as having paid none.

### Breaking — `runBacktest` rejects an invalid margin configuration

`margin.leverage` below 1 implied a negative loan that was never repaid, so
the undeployed cash vanished at the first exit: a flat, zero-P&L trade at
`leverage: 0.5` ended with half the account gone. `runBacktest` now throws
unless `leverage` is at least 1, `maintenanceMargin` lies in [0, 1) (a
percentage such as `30` used to margin-call every bar; `0`, leverage without
maintenance calls, is still accepted), and `interestRate`, when set, is
non-negative.

### Breaking — `runBacktest` rejects an invalid `volumeConstraint`

A `volumeConstraint` without a usable `maxVolumePercent` failed silently:
a missing or `NaN` value filled `NaN` shares and returned a `NaN`
`finalCapital`, and a value at or below 0 cancelled every entry. This
happens only from JavaScript or a JSON-loaded strategy, since TypeScript
requires the key. `runBacktest` now throws unless `maxVolumePercent` is a
finite number above 0. Values above 100 are still accepted; they cap the
order at that multiple of the bar's volume.

### Breaking — combination search and anchored walk-forward default to 100,000 capital

Called without `backtestOptions`, `combinationSearch` and
`anchoredWalkForwardAnalysis` backtested with 1,000,000 of capital, and
`getAWFEquityCurve`'s `initialCapital` defaulted to 1,000,000, while
`gridSearch`, `walkForwardAnalysis` and `paretoOptimization` used
`DEFAULT_BACKTEST_CAPITAL` (100,000). All now default to
`DEFAULT_BACKTEST_CAPITAL`. Percentage results do not change; results in
currency scale with the capital: `recoveryFactor`, a search ranked by
`metric: "recoveryFactor"`, and the `getAWFEquityCurve` curve. Code that
passes its own `backtestOptions` is unaffected. Pass
`backtestOptions: { capital: 1_000_000 }` (or `getAWFEquityCurve`'s
`initialCapital`) to keep the old figures.

### Fixed — risk-based sizing put a wide-stop short at full capital

`sizing: { method: "risk-based" }` fell back to a full-capital entry whenever
the stop distance reached the entry price. For a short that is an ordinary
stop (it sits above entry), so a short with `stopLoss: 150` — easily reached
by a grid search — took 120× the risk asked for. Shorts now size on their
stop at any distance, and a long whose stop would sit at or below zero is
sized as a stop at 0 (a share can lose its whole price) rather than at full
capital.

### Fixed — MFE/MAE were 0 for a limit or stop fill that exited on its fill bar

With `fillMode: "same-bar-close"`, a pending limit/stop order that filled
mid-bar and was stopped out or took profit on that same bar recorded
`mfe: 0` and `mae: 0` (and no `mfeUtilization`) — a stop-loss exit with a
recorded adverse excursion of zero. The fill bar's post-fill range now
counts toward MFE/MAE before the exit checks; the trailing-stop anchors are
still updated only after them.

### Fixed — Monte Carlo levered every position up to 100% of equity

`runMonteCarloSimulation` rebuilt each simulated path by compounding
`Trade.returnPercent` — the return on the position's own cost — against the
whole account. That is only right for `full-capital` sizing. With
`fixed-fractional` 20%, a run whose engine result was −33.9% (max drawdown
32.3%) came back from Monte Carlo as a mean of −89.1% and a 100% risk of a
50% drawdown. Trades are now resampled as their return on account equity
(dollar P&L over the realised equity before the trade), so `totalReturnPercent`,
`maxDrawdown`, the confidence intervals, `probLoss`, `riskOfRuin` and the
robustness scores built on them are on the account's scale, and `shuffle`
reproduces the engine's total return exactly for any sizing, costs included
(see the `Trade.return` entry above). Compounding account
returns assumes position size scales with equity — exact for `full-capital`
and `fixed-fractional`, an approximation for sizing that does not compound.

### Fixed — Monte Carlo Sharpe shrank as the trade count grew

The resampled Sharpe was annualised by `sqrt(252 / tradeCount)`, which moves
the wrong way: the same per-trade edge scored 2.29 over 6 trades and 0.23
over 600. It is now annualised by the observed trade frequency
(`periodsPerYearFromSpan` over the original trade list's span), the rule the
backtest result itself uses for trade-based Sharpe, and computed by the shared
`sharpeFromReturns` kernel. `statistics.sharpe`, `confidenceInterval.sharpe`
and `summarizeMonteCarloResult().expectedSharpe` change accordingly.

### Fixed — anchored walk-forward re-tested an OR combination as AND

With `useOr: true`, `combinationSearch` scored the searched conditions joined
by OR, but `anchoredWalkForwardAnalysis` rebuilt the winner for the
out-of-sample test with a hard-coded AND (entries and exits alike), so the
test ran a different — often never-firing — rule. Both now build a
combination through one function, keeping required conditions ANDed and the
searched ones joined as searched.

### Fixed — anchored walk-forward lost `mar` from its aggregate

`aggregateMetrics.avgInSample.mar` / `avgOutOfSample.mar` were `undefined`,
so a run optimised on `metric: "mar"` always reported `stabilityRatio = 0` and
the pessimistic recommendation. The anchored aggregate also averaged a
period's undefined (NaN) metric as 0. Rolling and anchored walk-forward now
share one aggregation that covers every `OptimizationMetric` and averages
only the periods where a metric was defined.

### Fixed — MFI read 100 (maximum overbought) for a window with no money flow

`mfi` checked "no negative flow" first, so a window whose typical price never
moved, or whose volume was zero throughout, scored 100 — a halted symbol
tripped every "MFI > 80" screen for as long as it stayed halted. The same
window now reads 50 (neutral), the rule this library's RSI already applies to
a window without movement; only positive flow still reads 100, only negative 0.

The incremental `createMfi` follows the same rule and now rebuilds both flow
sums from the flows in its window on every bar instead of keeping running
sums with eviction. The running sums left floating-point residue behind once
the bars that produced it were gone, so on a window with no flow the old
incremental read 100, 0, an arbitrary value in between, or even `-Infinity`
(two residues of opposite sign), and on ordinary windows it drifted from the
batch `mfi` by up to ~1e-13. It is now bit-identical to the batch form on
every bar. The snapshot schema is unchanged; a snapshot taken by the previous
version resumes correctly (its stored sums are rebuilt on the first bar).

### Fixed — `volumeProfile` returned `vah = 0` / `val = 0` for a window with no volume

With zero total volume the value area came back as the sentinel prices 0 / 0
while `poc` was the midpoint of the lowest bin, so `val <= poc <= vah` did not
hold and every price classified as "above the value area" — per window in
`volumeProfileSeries` on feeds without volume (FX/CFD/index) or during halts.
Such a window is now read as uniformly traded: `val = periodLow`,
`vah = periodHigh`, `poc` at the midpoint. Windows with volume are unchanged;
for a binned profile the POC and value area are now derived by one helper
shared by the single profile and the rolling series.

Because a uniform reading would put every close "inside the value area", the
backtest conditions `inValueArea`, `nearPoc`, `priceAbovePoc`,
`priceBelowPoc`, `breakoutVah` and `breakdownVal` now return
`false` for a window without volume (previously `inValueArea` never fired on
such a window and the POC conditions compared against the lowest bin).

`levels` must now be an integer of at least 2 for both entry points, with one
error message. `volumeProfile` already rejected values below 2 but accepted
non-integers, which built a top bin above `periodHigh`; `volumeProfileSeries`
did not validate at all — it accepted `levels: 1` (a one-bin profile) and
failed with a TypeError or RangeError on 0, negative or non-numeric values.

### Fixed — `hmmRegimes([])` and `fitHmm([])` threw a TypeError from inside the fitter

`hmmRegimes([])` now returns `[]` like every other indicator, and `fitHmm([])`
(and `baumWelch([])`) throw a descriptive error instead of
"Cannot read properties of undefined".

### Fixed — scoring: the bullish volume-trend signal scored the bearish divergence

`createBullishVolumeTrendEvaluator` (behind `addBullishVolumeTrend`, used by the
`createTrendFollowingPreset` and `createBalancedPreset` presets) had a second
branch paying `confidence / 100` for any "price up" bar with confidence above
70 without looking at the volume side. Through the real `volumeTrend`
indicator that branch is reachable only when volume is falling — price up with
volume up is the confirmed case the first branch already scores as 1 — so the
only bars it ever scored were the weak rally (price up, volume down), which is
the bearish divergence and the very state `createBearishVolumeTrendEvaluator`
scores. A 40-bar rally at +2%/bar whose volume drops from 5000 to 100 halfway:

```
bar 24: volumeTrend = { priceTrend: "up", volumeTrend: "down", hasDivergence: true, confidence: 79 }
before → bullish 0.79, bearish 0.79
after  → bullish 0,    bearish 0.79
```

The bullish evaluator now also requires `volumeTrend === "up"`, so a rally on
collapsing volume scores 0 on the bullish signal. Bars with rising volume are
unchanged. In the trend-following preset such bars lose up to 0.80 × 1.5 raw
points (about 7.7 normalized points).

### Fixed — scoring: CMF evaluators jumped from 0.5 to 1 at the threshold

`createCmfPositiveEvaluator` and `createCmfNegativeEvaluator` (behind
`addCmfPositive`, used by the mean-reversion, trend-following, balanced and
conservative presets) were meant to ramp from 0.5 at the threshold to 1 at
twice the threshold, but the formula omitted the `- threshold` term: every
CMF at or beyond the threshold scored exactly 1, and the score jumped from
0.4995 to 1 across it. With the default threshold 0.1:

```
CMF   0.05   0.0999   0.10   0.15   0.20   0.50
before 0.25   0.4995   1      1      1      1
after  0.25   0.4995   0.5    0.75   1      1
```

The negative evaluator mirrors this on |CMF|. The 0 → 0.5 ramp below the
threshold is unchanged, so the score is now continuous and non-decreasing in
|CMF|. Presets score mildly positive money flow lower than before — for
example `createMeanReversionPreset` (threshold 0.05, weight 1.5) now credits a
CMF of 0.05 with 0.75 raw points instead of 1.5.

### Fixed — equity-curve filters read the strategy's own curve, not the filtered one

`applyEquityCurveFilter` evaluated the `ma` and `drawdown` checks on the
equity curve it was itself producing. In skip mode (`filteredSizeFactor: 0`)
that curve stops moving the moment a trade is skipped, so a drawdown pause
could never end: the peak and the current value were both frozen above the
threshold, and every later trade was skipped. An SMA pause ended, but only
because the MA window filled up with the frozen value — not because anything
recovered — and an EMA pause, which only decays toward that value, effectively
never ended (on a 220-trade series that recovers, 208 trades were skipped).
The `winRate` check already read the unfiltered trades.

Five +200 trades, three −400 trades (a 10.9% drawdown), then forty +500 trades,
with `{ type: 'drawdown', maxDrawdown: 10 }`:

```
before → 8 trades kept, 40 skipped, filtered final capital  9,800 (original 29,800)
after  → 47 trades kept, 1 skipped, filtered final capital 29,300
```

All checks now read the strategy's own curve — every trade at full size,
including the ones the filter declines, reconstructed from `result.trades`
(the mark-to-market `result.equityCurve` is not used) — so a pause ends when
the strategy recovers. Which trades are filtered no longer depends on
`filteredSizeFactor`; it only scales them. `ma`/`ema` decisions can differ
from before only after the first filtered trade, where the two curves diverge.
The profit factor of the rebuilt result is now computed by
`profitFactorFromReturns` (same rule; a `NaN` trade return now yields `NaN`
instead of `Infinity` or `0`).

### Fixed — `rotateStrategies` returned NaN weights for an infinite profit factor

A strategy with no losing trade in the lookback has a `profitFactor` of
`Infinity`. Under `allocationMethod: 'proportional'` the weights were computed
as `metric / total` with an infinite total, giving `NaN` for that strategy and
`0` for every other, and neither the minimum-allocation step nor the
normalization step caught a `NaN` — the result reported `activeCount: 0` with
the best strategy holding a `NaN` weight.

Proportional weights are now computed from metrics scaled by the largest one,
so the total is always finite: an infinite metric is the limit of
"proportional" — it takes the whole allocation, several share it equally,
finite metrics beside it get 0 — and two huge but finite metrics whose raw sum
overflows (previously all-zero weights) split it normally. Ranking ties keep
input order, a `NaN` metric ranks last, and a weight can no longer land one
ulp above 1 after the minimum-allocation redistribution. `metricValue` still
reports `Infinity` for a profit factor with no losing trade — the value
`profitFactorFromReturns`, which now computes it, gives — and `null` in JSON.
`BacktestResult.profitFactor` now follows the same convention (see "a profit
factor with no losing trade is `Infinity` everywhere" above).

### Fixed — `rotateStrategies` dropped zero-weight rows when redistributing below-minimum weights

When a strategy fell below `minAllocation`, the redistribution rebuilt
`allocations` from the above-minimum and below-minimum rows only, so a strategy
that already had `weight: 0` (a non-positive metric under `'proportional'`)
vanished from the output — but stayed in it when no strategy happened to fall
below the minimum. The array now keeps every strategy within
`maxActiveStrategies`, at `weight: 0` when it receives nothing.

### Fixed — risk functions aligned unequal-length return series from the oldest bar

`riskParityAllocation`, `correlationAdjustedSize` and the covariance matrix
behind them accept return series of different lengths. All of them kept the
**leading** `min(length)` observations of each series. Return arrays are ordered
oldest-first and every question these functions answer is anchored at the
present, so as soon as two histories differed in length the code compared
disjoint calendar periods, and both risk controls failed in the unsafe
direction.

`correlationAdjustedSize` with a 500-bar holding and a new position that is
literally that holding's last 100 bars — a duplicate exposure:

```
before → averageCorrelation 0.09, sizeFactor 1.00, adjustedSize 10,000
after  → averageCorrelation 1.00, sizeFactor 0.25, adjustedSize  2,500
```

The same function also divided the total correlation by *every* holding,
including ones it had skipped for having no overlap. One empty holding beside
one perfectly correlated holding reported an average of 0.5 and sized the
position at 6,250 instead of 2,500. Skipped holdings are now excluded from the
average instead of counted as uncorrelated.

`riskParityAllocation` was worse: the observation count came from the first
asset only, so a later asset with a shorter history was indexed out of bounds.
The resulting NaN covariance failed the `v > 0` test in the inverse-volatility
seed and became a weight of exactly **0** — an asset silently dropped from the
portfolio, with `weights` and `riskContributions` both NaN-free and both wrong
(the contributions were reported as perfectly equal). With the assets listed in
the other order there
was no NaN at all: the longer asset was truncated to its oldest bars while its
mean was still taken over its full history. Two assets whose oldest 300 bars are
anti-correlated and whose newest 300 bars are correlated came out as:

```
{ B, A } before → correlation -0.9946, portfolioVolatility 0.000576
{ A, B } before → correlation NaN,     portfolioVolatility NaN, B weighted 0
either   after  → correlation +0.9945, portfolioVolatility 0.011064
```

Before the fix the same data gave two different answers depending on JavaScript
object key order — one with the correlation's sign inverted and the portfolio
volatility understated 19x, the other with the asset dropped entirely. Both
orders now agree.

All of these now align on the common **trailing** window, which is the
positional stand-in for aligning on timestamps that a bare `number[]` API can
offer. Series are expected oldest-first, at the same cadence, and to end at the
same time; that expectation is now documented on both functions.

Two paths that used to return numbers now throw instead, because there is no
allocation to report and the previous return value hid that:

- a shared window shorter than two observations. This covers the asset with no
  returns at all (`riskParityAllocation({ A, B: [] })`, previously `{ A: 1, B: 0 }`
  with a NaN portfolio volatility) and the sharper case beside it: because the
  covariance matrix is built over the window ALL assets share, one asset with a
  single observation collapsed that window to one bar for every pair. Every
  deviation from the mean is then exactly 0, so the matrix is all zeros — finite,
  so no NaN appears anywhere — and the zero-volatility fallback returned
  `{ A: 1/3, B: 1/3, OneDayOld: 1/3 }` with `portfolioVolatility: 0`, discarding
  two 500-bar histories of real risk.
- a covariance matrix that comes out non-finite, whether from a NaN or Infinity
  in the input or from a sum that overflows on finite but extreme values

That the window is set by the shortest history and applies to every pair is now
documented; it is a property of estimating one covariance matrix rather than
per-pair correlations, and it is unchanged by this release.

`riskParityAllocation({})` now returns an empty allocation instead of throwing
`Cannot read properties of undefined`.

`correlationAdjustedSize` measures each holding over its own shared window, so a
thin holding does not shorten the others. It applies the same two-observation
rule per pair: a holding sharing one bar with the asset being sized used to read
as "uncorrelated" (`pearsonCorr` returns 0 for a zero-variance pair) and dilute
the average exactly as an empty holding did — one measurable holding at
correlation 1 plus one one-bar holding reported an average of 0.5 and sized the
position at 6,250 instead of 2,500. Such holdings are now excluded from the
average.

`correlationAdjustedSize` is otherwise unchanged: a non-finite input still
propagates to `adjustedSize`, where it is visible, rather than being turned into
a confident number.

Trailing alignment is only correct when the series end at the same time, which is
the case the functions are documented for. If you pass ragged series that share a
START instead — a delisted name or a discontinued strategy, paired with one still
running — the previous leading alignment happened to be right for you and this
release is not. Align such series yourself before calling.

### Fixed — stress test reported recovery to a new all-time high, not to the drawdown's peak

`stressTest`'s worst-case scan reuses its running `peak` variable, which by the
end of the loop holds the maximum of the entire stressed equity curve rather
than the peak the worst drawdown started from. The recovery loop compared
against that, so whenever the curve recovered and went on to make new highs,
`worstCase.recoveryDays` reported the bars to the new all-time high.

Returns `[-0.5, +1.0, 30 x +0.10]`: equity falls 1.0 → 0.5, is back at 1.0 one
bar later, then grows to ~17.4.

```
before → worstCase.recoveryDays 31   (bars until equity reached 17.4)
after  → worstCase.recoveryDays  1   (bars from the trough back to 1.0)
```

`worstCase` gains a `recovered: boolean`. Nothing previously distinguished "the
drawdown was never recovered" from "it recovered on the final bar" — both were
just a bar count. When `recovered` is false, `recoveryDays` is the bars from the
trough to the end of the sample, a lower bound. A curve that never draws down at
all now reports `recoveryDays: 0`; it used to report the full length of the
series (20 for a 20-bar rising curve), because "the running maximum" is the last
bar of a curve that only rises.

Two properties of the scan are unchanged but now documented, because `recovered`
makes them easier to misread: drawdowns of equal depth are reported
earliest-first, so an equally deep later drawdown that never recovered is not
what `worstCase` describes; and the trough is the first bar at the maximum depth,
so bars spent flat at the bottom count toward `recoveryDays`.

### Fixed — margin interest is charged for the time held, not per trade

`deductMarginInterest` converted the holding period to whole days with
`Math.max(1, Math.round(...))`. The floor made the bill a function of **trade
count** rather than time held: on intraday bars every round trip paid a full
overnight even though nothing was held overnight. The rounding distorted
multi-day holds in both directions on top of that.

400 five-minute bars (33.3 hours of wall clock), price flat, capital 1,000,000
at 2x leverage with `interestRate: 0.05`, entering every 4 bars and exiting 2
bars later — 99 round trips of ten minutes each, zero P&L:

```
before → finalCapital 986,528.98   (13,471.02 of interest — a day per trade)
after  → finalCapital   999,905.83 (     94.17 — the 0.6875 days actually held)
```

A break-even strategy was reported as −1.35%, and the error scales with how
often the strategy trades: the same run over a year of five-minute bars would
consume the account. The rounding half could also under-bill — a 34-hour hold
was charged 136.99 against an honest 194.06, while a 38-hour hold was charged
273.97 against 216.89.

The holding period is now measured in fractional days, floored at zero so a
non-monotonic exit time cannot produce a credit. Whole-day holds are unchanged,
which is why the existing interest tests never caught this.

`MarginConfig.interestRate` now documents the convention it bills on, and
`docs/API.md` gains a `MarginConfig` reference that had never been written.
This is simple interest over elapsed time, which is **not** what brokers
charge: they bill the overnight settled balance, so a real intraday round trip
accrues nothing at all. Modelling that needs a day boundary — a timezone and a
settlement cutoff, since margin interest accrues on calendar days including
weekends and holidays — and `BacktestOptions` takes neither today.

If you run margin backtests with `interestRate`, re-run them: `finalCapital`
and every metric derived from it move. Trades held for a **positive** exact
multiple of 24 elapsed hours are unchanged — `Math.round` was a no-op for
those, which is why the existing interest tests never caught this. Daily bars
are not automatically in that set: a bar stamped in an exchange timezone spans
23 or 25 hours across a DST transition, irregular timestamps can leave a hold
that is not a whole number of days, and a same-bar-close fill can exit on the
bar it entered — a zero-length hold, which the old floor billed a full day and
which now costs nothing.

### Breaking — the strategy registry no longer advertises values its factories cannot use

**Pattern subtype enums listed labels that make the condition permanently
false.** Five entries (`triangleDetected`, `wedgeDetected`, `channelDetected`,
`flagDetected`, `harmonicPatternDetected`) declared short labels
(`"ascending"`, `"rising"`, `"bull"`, `"gartley"`) while the factories need
full pattern identifiers (`"triangle_ascending"`, `"rising_wedge"`,
`"bull_flag"`, `"gartley_bullish"`). A label that is not a pattern identifier
finds no detector, so the condition returned no matches on every bar — and
because the enum was also enforced, the value that *works* was rejected:

```
{ name: "triangleDetected", params: { subtype: "symmetrical" } }
  before → valid, hydrates to patternDetected(symmetrical), never fires
  after  → invalid: value "symmetrical" not in allowed values

{ name: "triangleDetected", params: { subtype: "triangle_symmetrical" } }
  before → invalid: value not in allowed values
  after  → valid, hydrates to patternDetected(triangle_symmetrical)
```

Narrowing a working `flagDetected` to the bull side using the registry's own
enum produced a strategy with zero entries and a 0-trade backtest that looked
like a legitimate result. The enums now list real pattern identifiers, so
`"abcd"` (never a pattern in this codebase) is gone and the shark harmonics are
present.

`patternDetected`, `patternConfirmed`, `patternConfidenceAbove` and
`patternWithinBars` declared `type` as a free-form string with no `enum` at
all, which had the same outcome for any typo. They now share one enum built
from the pattern types the detectors actually resolve, and a contract test
asserts that no pattern param can advertise a value outside that set.

**`periods` was declared a number and is an array.** The shared schema behind
17 Perfect Order conditions declared `type: "number"` with a description
saying "array via JSON", so there was no value that both validated and worked:
the array form was rejected as `expected number, got object`, while the scalar
form validated and then made `hydrate` throw `periods.join is not a function`.
A saved, working strategy became unloadable the moment a registry was passed
to `parseStrategy`.

`ParamDef` gains `array`, `minItems`, `maxItems` and `minDistinct`. With
`array: true` the `type` names the ELEMENT type and `min` / `max` / `enum` /
`integer` apply per element, with errors reported at their index. Scalar type
errors now distinguish an array and `null` from an object, which `typeof`
reported as `"object"` for all three.

`minDistinct` exists because a factory may de-duplicate before it counts:
`perfectOrder` needs two different MA lengths, so `[5, 5]` is two items but one
period and used to validate before throwing at evaluate time. `[5, 5, 25]`
still validates, since two lengths survive de-duplication.

**`integer: true` is now enforced.** It was documented as a hint for UIs and
checked nowhere, so a param declaring it still accepted `5.5` and failed later
inside the indicator. 25 params across both registries declare it; none has a
fractional default, so no existing declaration changes meaning.

**The `params` container is now checked for shape.** `Object.entries(42)` is
`[]` and `Object.entries("ab")` yields index keys, so
`{ name: "goldenCross", params: 42 }` validated as "no parameters" and hydrated
with defaults, while `params: "x"` produced an error about a parameter named
`0`. `params` must be an object when present; `null` is rejected rather than
treated as omitted.

**A malformed combinator child crashed the validator.** `validateSpecRecursive`
tested `"op" in spec` without first checking that `spec` is an object, so a
`conditions` array holding a string, number or `null` — a bare condition name
where an object belonged is an ordinary hand-written or generated mistake —
threw `TypeError: Cannot use 'in' operator`. `parseStrategySafe` catches only
`JSON.parse` failures, so the `TypeError` escaped a function documented to
return a `Result` with a closed set of codes. Such a child is now reported as
`expected condition object, got string`, `hydrate` refuses one with a readable
message, and the registry-validation block is wrapped so nothing thrown inside
it can escape the `Result` contract.

**`hydrate` discarded parameters the entry does not declare.** It iterated the
entry's own schema, so `{ threshold: 30, lookback: 10 }` passed to a streaming
entry that accepts only `key` was dropped without a word, and a strategy tuned
against one registry streamed with the tuning gone. Unknown parameters now
throw, naming both the offenders and what the entry accepts.

### Fixed — registry parity can no longer pass a pair it never compared

The parity test skips any parameter the other registry lacks. Thirteen shared
names have no overlapping parameters at all, so zero comparisons ran and they
passed automatically. Only four are the paradigm difference the exemption was
designed for — `macdCrossUp` / `macdCrossDown` / `stochCrossUp` /
`stochCrossDown`, where both sides cross the same two lines and differ only in
whether the indicator is computed from periods or read from a snapshot.

The other **nine implement different rules behind the same name**:

- `perfectOrderBullish` / `perfectOrderBearish` — the backtest condition fires
  on the bar the order FORMS (an edge, plus a strength floor) over an SMA
  ribbon; the streaming one fires on every bar an EMA ribbon is in order (a
  level).
- `perfectOrderCollapsed` — backtest reads "the alignment broke"; streaming
  reads "the spread stopped widening", a different quantity.
- `obvCrossUp` / `obvCrossDown` — backtest crosses two moving averages of OBV;
  streaming crosses raw OBV over a single signal line.
- `obvRising` / `obvFalling` — backtest compares OBV to its value `period` bars
  ago; streaming compares to the previous bar.
- `volatilityExpanding` / `volatilityContracting` — backtest needs the ATR
  percentile to move past its lookback mean by a threshold; streaming fires on
  any tick.

Every disjoint pair must now be listed with a written justification, and the
test fails both for an unlisted pair and for a listed one that no longer
drifts. Reconciling the nine is a separate change, since it means either
altering streaming semantics or renaming published entries.

### Added — `calculateAtrPercentDetail`

Returns `{ atrPercent, sampleCount }`. `sampleCount` is how many bars
contributed; `0` means nothing could be measured and `atrPercent` is a
placeholder rather than a reading. `calculateAtrPercent` is unchanged and now
delegates to it.

### Breaking — the screener no longer reports what it could not evaluate

Screening turned "not evaluable" into an ordinary in-band value in several
places. Each is fixed to say so instead.

`ScreeningResult` gains a required `atrSampleCount` field; code that
constructs one (rather than reading one) must supply it. The exported
`firstUncomputableField` validates it as a positive whole number rather than
comparing it to `0`. The count also reaches that function from JavaScript
callers, who are not held to the type, and from results that have been through
JSON, where a field this old predates is simply absent (`undefined`) and a
`NaN` arrives as `null`. Every one of those is `!== 0`, so an equality check
would have admitted them all.

**A symbol whose headline numbers cannot be computed is skipped, not kept.**
The `minAtrPercent` filter was written in negated form (`atrPercent < min`),
which is `false` for `NaN` — so the one symbol the filter should have excluded
was the one it let through. One malformed OHLC row is enough to get there, and
the CSV parser accepts the literal `null` that historical exports write for a
halted day. On five 150-bar low-volatility symbols where one carries a single
`2024-02-20,null,null,null,null,null` row, a `minAtrPercent: 2.3` screen used
to return exactly one hit — the broken symbol, with `atrPercent: NaN` — while
correctly skipping the four clean ones. It now returns no hits, and the broken
symbol appears in `skipped`.

The check covers `currentPrice`, `timestamp` and `atrPercent` together,
because a malformed row takes out different ones depending on where it sits: a
mid-series row poisons every later ATR value through Wilder smoothing, while a
row at the END leaves `atrPercent` finite and takes out `currentPrice`
instead. A trailing `null` row used to produce a reported hit reading
`currentPrice: NaN, atrPercent: 4.00`. The skip now applies even when no
`minAtrPercent` is set: `atrPercent` is the key results are sorted by, so a
`NaN` there left the result order undefined too. The threshold test itself is
now written positively (`atrPercent >= min`), matching `passesAtrFilter`.

A finite ATR% is not automatically a measured one: `calculateAtrPercent`
substitutes `0` when it has no bar it can measure — fewer candles than the ATR
period, or no bar with a positive close — and `0` is a real reading no
finiteness check can tell from a placeholder. `ScreeningResult` gains
`atrSampleCount` (bars that contributed) so the two are distinguishable, and a
symbol whose count is 0 is skipped like any other unevaluable one. An 8-bar
symbol under `minDataPoints: 5` used to be listed with `atrPercent: 0`, and
under `minAtrPercent: 2.3` was reported as "ATR% too low (0.00%)" — judged on a
number that was never computed.

**`metrics` report absence rather than a number that was never computed.**
`volumeRatio` was `1` — the exact value meaning "volume is precisely average".
A 10-bar symbol (inside the 20-bar volume MA warm-up) and a 60-bar symbol that
never traded were byte-identical on this field to a healthy symbol trading at
exactly its average. `undefined` is what the field's optional type already
declared and what `rsi14` on the adjacent line already did.

Every field of `metrics` now follows that rule, not just `volumeRatio`:
`volume` was an unchecked passthrough that reported `NaN` for a malformed
volume column, and `volumeRatio` itself had three more shapes of the same
problem once the average overflowed — `Infinity / Infinity` gave `NaN`,
a cancelling window gave `+Infinity`, and `1e308 / Infinity` gave a
plausible-looking `0` for a bar whose true ratio was `1`.

Note for JSON consumers: `formatTable` renders an absent metric as `-` and
`formatCsv` as an empty field, but `formatJson` passes the object to
`JSON.stringify`, which **omits the key entirely**. `metrics.volumeRatio` used
to be present on every result; it is now absent for symbols that have no
volume average.

**`summary.processedFiles` counts files that screened through.** It was
`loadedStocks.length`, which included files that were subsequently skipped, so
`processedFiles` and `skippedFiles` overlapped and neither reconciled with
`totalFiles`: two CSVs both filtered out reported `Total 2 / Processed 2 /
Skipped 2`. `processedFiles + skippedFiles === totalFiles` now holds, and
`processedFiles === results.length`. `totalFiles` is taken from the directory
listing the run actually used rather than from a second scan taken after
screening finished.

### Fixed — `trendcraft-screen` no longer runs a screen you did not ask for

`parseArgs` recognised only space-separated long options. Anything else
starting with `-` matched no branch and was discarded silently, after which an
empty entry list fell back to the built-in default:

```
trendcraft-screen ./data --entry=rsiAbove70 --min-atr=99 --all
  before → { dataPath: "./data", entry: ["goldenCross", "volumeAnomaly"], showAll: true }
  after  → { dataPath: "./data", entry: ["rsiAbove70"], minAtr: 99, showAll: true }
```

So the tool reported a successful screen for criteria nobody requested, with
the volatility filter silently disabled. A typo'd flag was worse still — the
flag was dropped and its value became the data path:

```
trendcraft-screen ./data --entries rsiAbove70
  before → { dataPath: "rsiAbove70", entry: ["goldenCross", "volumeAnomaly"] }
  after  → exits 1 with "Unknown option: --entries"
```

`--opt=value` now parses identically to `--opt value` for long options;
unknown options, missing values, unparseable numbers and unsupported
`--output` formats all exit non-zero with a message naming the argument. A
value is parsed with `Number`, not `parseFloat` / `parseInt`, so a numeric
prefix is rejected rather than truncated: `--min-atr 2.5abc` no longer becomes
`2.5`, and `--min-data 2.9` no longer becomes `2` under an error message that
promises an integer. An empty value (`--entry ""`) is a missing value, and a
flag that takes none rejects `--all=x`.

A negative bound is rejected too: `--min-atr -1` passes every finite ATR% and
`--min-data -100` turns the data-sufficiency check off entirely, which disables
a filter as silently as dropping the flag used to. `runScreening` validates
`minAtrPercent` and `minDataPoints` the same way and throws otherwise. A second
positional argument is an error rather than a silent replacement of the first,
so `trendcraft-screen ./correct-data stray-token` no longer scans
`stray-token`.

`passesAtrFilter` gained the same treatment: `atrPercent >= threshold` rejects
`NaN` but accepted `+Infinity` (which an overflowing price column produces) and
the substituted `0` (which clears `threshold: 0`), so a volatility that could
not be measured cleared a volatility minimum. A genuinely flat series still
passes.

Argument parsing moved into `screening/cli-args.ts` as `parseScreenArgs`,
which returns its error instead of exiting, so it is testable without invoking
the CLI. It is not exported from the package entry.

### Breaking — anchored walk-forward no longer tests a combination it never selected

`anchoredWalkForwardAnalysis` optimizes a condition combination on each
expanding training window, then backtests it on the following test window. When
the training search selected **nothing** — every combination violated a
constraint, produced no trades, or scored non-finitely — the period was still
tested. The unselected combination is an empty condition list, filtering the
condition pools by it yields no definitions, and `and()` over zero conditions is
vacuously `true`, so the test window was backtested with an always-true entry
AND an always-true exit. That always-in-the-market result was then stored as the
period's out-of-sample performance and fed to the aggregate metrics, the
stability analysis and the recommendation.

On 800 daily candles with `constraints: [{ metric: "tradeCount", operator: ">=",
value: 1e9 }]` — a threshold nothing can pass — both periods reported:

```
bestEntryConditions: []   bestExitConditions: []
inSampleMetrics:     {}   // every key undefined, while typed Record<_, number>
outOfSampleMetrics:  { tradeCount: 99, returns: 19.17 }   // period 1
outOfSampleMetrics:  { tradeCount: 99, returns: 18.19 }   // period 2
recommendation: { useOptimized: true, entryConditions: [], exitConditions: [],
                  reason: "Moderate stability (ratio=1.00)..." }
```

99 trades and an affirmative recommendation from a strategy that was never
selected. Constraints are not required to reach this: a training window in which
no combination trades at all takes the same path.

Such a period is now recorded in the new `AWFResult.skippedPeriods` and is not
backtested. It contributes nothing to `aggregateMetrics`, `stabilityAnalysis` or
`recommendation`. `periodNumber` still counts across all boundaries, so
`periods` has gaps when `skippedPeriods` is non-empty. If **no** period selects a
combination the call now throws instead of returning a fabricated result;
`anchoredWalkForwardAnalysisSafe` surfaces that as `OPTIMIZATION_FAILED`.

`AWFPeriod.inSampleMetrics` now comes from the winning combination itself rather
than from a name-join lookup back into the search results that fell back to an
empty object cast to the metric record.

`summarizeAWFResult` gains `skippedPeriodCount`, and `formatAWFResult` lists the
skipped periods with the reason each was skipped.

### Breaking — `combinationSearch` no longer counts combinations it cannot select

`validCombinations` counted every combination that passed the constraints, but
selection compares `score > bestScore`, which is false for `NaN`. A training
window with no drawdown scores every combination `NaN` under `calmar` (matching
`calculateCalmarRatio`, which returns `NaN` when max drawdown is 0), so the
search reported `bestScore: null` next to `validCombinations: 3` — two answers
to "did the search find anything".

Non-finite scores are now excluded from `validCombinations` and from `results`,
mirroring the guard `gridSearch` already applies, and `results` sorts non-finite
scores to the end deterministically when `keepAllResults` keeps them. After this
change `bestScore === null`, `bestResult === null` and `validCombinations === 0`
are equivalent.

### Added — `CombinationSearchResult.bestResult`

The winning `CombinationResultEntry`, or `null` when nothing was selected.
`bestEntry`, `bestExit` and `bestScore` are projections of it.

Prefer it over inspecting those: `bestEntry` is empty both when nothing was
selected and when an empty entry combination legitimately won, which
`minEntryConditions: 0` — or required conditions already covering the minimum —
makes reachable.

### Added — `AWFSkippedPeriod`

Describes an AWF period whose training window selected no combination: the
period's boundaries, how many combinations were evaluated, and why nothing was
selected. Exported from `trendcraft`.

### Breaking — `portfolioBacktest` no longer loses the capital `maxSymbolExposure` withholds

`maxSymbolExposure` caps each symbol's share of total capital by shrinking the
capital that symbol's backtest is started with. Nothing accounted for the
remainder. Metrics were then computed against the **full** `capital`, so the
undeployed cash was counted on the initial-capital side and missing from the
final side.

Three equal-weight symbols, `capital: 3_000_000`, `maxSymbolExposure: 25` and a
condition that never fires — a portfolio that placed **zero trades** — reported:

```
{ initialCapital: 3000000, finalCapital: 2250000, totalReturn: -750000,
  totalReturnPercent: -25, maxDrawdown: 25, tradeCount: 0 }
equityCurve[0] = { equity: 2250000 }
```

The same run with the cap omitted correctly reported 0% and no drawdown, so the
entire −25% was manufactured by the cap. The merged equity curve had a second
form of the same mismatch: a symbol's pre-first-bar filler used its **uncapped**
allocation, so a symbol whose data starts late produced a step down on its first
bar that no trade caused (1,500,000 → 1,000,000 in a two-symbol run).

Capital the cap keeps out of the market is now held as portfolio cash: it sits
at every point of `equityCurve` and in `portfolio.finalCapital`, and the curve's
filler uses the capital each symbol was actually started with. A tighter cap now
dilutes the portfolio's return instead of reading as a loss. Only runs where the
cap actually binds (`maxSymbolExposure / 100` below a symbol's allocation weight)
change; with the default of 100 nothing moves.

The documented default for `maxSymbolExposure` said `100 / numSymbols` while the
implementation used `100`. The documentation was wrong — under a `fixed`
allocation with unequal weights the documented default would bind on the largest
sleeve on every call — and now says `100`.

### Breaking — `batchBacktest` and `portfolioBacktest` reject a repeated symbol

Capital allocation and the merged equity curve are keyed by symbol, so a
dataset list naming the same symbol twice collapsed several datasets into one
on those paths while every sleeve still ran and still counted toward the
result. Two 500-capital sleeves for the same symbol against a 1,000,000
portfolio produced a merged equity curve holding only 500,000 at every point,
and metrics that moved with zero trades — a 50% gain, or a 50% loss with a 25%
exposure cap on top, depending on which side of the mismatch dominated. Both
functions now throw, naming the repeated symbols. Two datasets for one
instrument had no defined meaning here, so no correct call changes.

### Breaking — `portfolioBacktest.rebalanceCount` is always 0, and unenforced options say so

`rebalanceCount` was documented as "Number of times rebalance occurred" but was
a calendar estimate: span divided by 30 or 90 days. No rebalancing logic exists
— each symbol is backtested once against a fixed allocation — so a two-year,
two-symbol run reported `rebalanceCount: 24` with zero trades and an equity
curve byte-identical to the same run without the option.

It now reports `0`. `rebalance` and `maxPortfolioDrawdown` carry the same
"accepted but not yet enforced" caveat `maxPositions` already had, on the option
types and in the `portfolioBacktest` summary. `maxPortfolioDrawdown` never
halted anything: its `if` block was empty. (The same-named option on the live
`PortfolioGuardOptions` is a different, working feature.)

### Breaking — drawdown is measured on account equity, not on the cash balance

`runBacktest` and `runBacktestScaled` tracked `maxDrawdown` and
`drawdownPeriods` against the realized **cash** balance, updated only when a
trade closed. Cash is 0 while a position is open and jumps to the realized
slice on a partial exit, so the reported drawdown had little to do with the
account's actual equity path:

- **A partial exit fabricated a drawdown.** A strictly rising account with
  `partialTakeProfit: { threshold: 5, sellPercent: 50 }` returned an
  `equityCurve` that never declined by a cent —
  `[1000000, 1000000, 1019801.98, …, 1188118.81]` — alongside
  `maxDrawdown: 45.54` and a `drawdownPeriods` entry claiming a
  `troughEquity` of 544,554. That "trough" was just the cash left after
  selling half the position. A two-level `scaleOut` on the same path reported
  56.44 while finishing at 1,186,534; three tranches plus a partial exit under
  `runBacktestScaled` reported 46.75 while finishing at 1,161,747.
- **A real decline was invisible.** An account held through
  100 → 50 → 110 reported `maxDrawdown: 0` and no drawdown periods, because
  cash never moved.
- **The end-of-data close was not counted at all.** It updated the period
  tracker but not the scalar, so a run ending with a losing open position
  reported `maxDrawdown: 0` while `drawdownPeriods` said 33.33 — three fields
  of one result contradicting each other. Closing the identical path with an
  explicit exit signal instead gave 33.33.

Both engines now derive drawdown from the finished `equityCurve` itself, in
one pass, so `maxDrawdown` equals the deepest decline of `equityCurve` and the
largest `maxDepthPercent` in `drawdownPeriods` by construction rather than by
agreement.

**What changes for you:** any strategy using `partialTakeProfit`, `scaleOut`,
margin `reduceToMaintenance`, or ending with an open position reports a
different `maxDrawdown` than before — usually much smaller for partial-exit
strategies and larger for buy-and-hold-style runs. Everything derived from it
moves with it: `calmarRatio`, `scoreBacktestResult`, the `"maxDrawdown"`,
`"calmar"` and `"mar"` optimization objectives and constraints, drawdown
analysis and tear sheets. Grid search and walk-forward stop penalising
partial-exit strategies as though they had taken a ~50% loss.
`drawdownPeriods` also gains bar-accurate `durationBars`/`recoveryBars`, since
peaks and troughs are now located on the bar they occur rather than on the
next trade close.

### Added — `runBacktestScaled` reports an equity curve

`runBacktestScaled` now returns `equityCurve` and a populated
`drawdownPeriods` (previously always `[]`). Equity is cash plus the shares
held across every tranche plus the capital the position still reserves for
tranches it has not entered — that reserve leaves the cash balance when the
position opens, so counting it keeps a partially-entered position from
reading as an instant loss. Because the result now carries an equity curve,
its `sharpeRatio` and `sortinoRatio` are annualized from that curve's
bar-to-bar returns, matching `runBacktest`, instead of from per-trade returns.

### Breaking — pattern direction now comes from one table; `fromPatternSignal` can return `null`

Two functions each decided on their own whether a chart pattern points up or
down, and both lists had gone stale against `PatternType`:

- `fromPatternSignal` recognised only `double_bottom`, `inverse_head_shoulders`
  and `cup_handle` as bullish, so **9 of the 12 bullish pattern types came out as
  `SELL`/`SHORT`** — `bull_flag`, `bull_pennant`, `triangle_ascending`,
  `falling_wedge` and all five `*_bullish` harmonics. A bull flag produced a
  short. The 4 directionless types were forced short the same way.
- `projectFromPatterns` treated only `double_top` and `head_shoulders` as
  bearish, so **9 of the 11 bearish pattern types were projected upward**: a
  `bear_flag` followed by a 10% decline was reported as a −10% return, turning a
  pattern that worked into one that failed. The 4 directionless types were
  scored as bullish.

Both now read `PATTERN_BIAS`, a new `Record<PatternType, PatternBias>` exported
alongside `PatternType`. Because it is a total record, adding a pattern type
without declaring its direction is a compile error rather than a silent default.

Shape alone is not enough, though. The triangle and channel detectors accept a
breakout in either direction and measure `target`/`stopLoss` from the one they
found, but that direction was dropped from the returned `PatternSignal`. A
confirmed `channel_ascending` that broke DOWN therefore produced:

```
action: BUY, direction: LONG, takeProfit: 112.00, stopLoss: 140.00
```

— a long whose take-profit sits 28 points below its stop. `PatternSignal` now
carries `breakoutDirection?: "up" | "down"`, populated by the triangle, channel
and wedge detectors, and both consumers resolve direction through the new
`resolvePatternDirection(signal)`: **a recorded breakout wins, otherwise the
shape's bias**. Detectors whose confirmation is a break in the shape's own
direction by construction (double top/bottom, head and shoulders, flags,
harmonics) leave the field unset and keep using bias.

`PatternBias` also has a third value, `"neutral"`, for the four shapes that carry
no direction of their own: `triangle_symmetrical` and the whole channel family
resolve either way. That matches what the pattern table in the API reference has
always said — the old code disagreed with the published docs on channels.
Consequently:

- `fromPatternSignal` returns `TradeSignal | null`. It yields `null` only when
  nothing settles the direction — a neutral shape that has not broken out yet.
  A confirmed neutral pattern now produces a signal in the direction it actually
  broke, so a confirmed symmetrical triangle is tradable for the first time.
  Callers that mapped over patterns need a filter:
  `patterns.map(p => fromPatternSignal(p)).filter(s => s !== null)`.
- `projectFromPatterns` measures each signal the way it resolved and excludes
  the ones with no direction yet. `patternCount` counts only the signals
  actually projected, so it can now be lower than `signals.length`.

The resulting table matches the pattern reference table that has been published
in the API docs all along — including on channels, where the old code disagreed
with the docs. No directional classification was invented for this change.

### Added — `PATTERN_BIAS`, `PatternBias`, `resolvePatternDirection`

`PATTERN_BIAS` maps every `PatternType` to `"bullish" | "bearish" | "neutral"`,
so consumers that need a pattern's direction — to colour a marker, pick a side,
or filter a list — can read the same table the library uses instead of writing
their own:

```ts
import { PATTERN_BIAS, detectHarmonicPatterns } from "trendcraft";

const longs = detectHarmonicPatterns(candles)
  .filter((p) => PATTERN_BIAS[p.type] === "bullish");
```

Bias is deliberately a separate axis from reversal-vs-continuation: a cup and
handle is bullish continuation and an inverse head and shoulders is bullish
reversal, and both are `"bullish"` here.

`resolvePatternDirection(signal)` applies the full rule — confirmed breakout
first, then bias, `null` when neither settles it — and is what the library uses
internally, so consumers deciding a side get the same answer the library does:

```ts
import { resolvePatternDirection, detectChannel } from "trendcraft";

for (const p of detectChannel(candles)) {
  const dir = resolvePatternDirection(p); // "bullish" | "bearish" | null
  if (dir === null) continue; // still forming, no side to take
}
```

### Breaking — 18 batch indicators now reject fractional and non-finite periods

A period is a bar count, but the batch indicators only checked a lower bound,
so a value that is not a positive integer passed straight through and changed
what the indicator computed — usually without any error:

- `atr(candles, { period: 14.5 })` never reached its `i === period` seed
  branch, so the missing seed was coerced to 0 by `prevAtr ?? 0` and the whole
  series came out roughly 15x too small. `rsi` and `mfi` degraded the same way.
- `cci`, `standardDeviation`, `ulcerIndex` and `historicalVolatility` indexed
  fractional offsets and pushed `NaN` into a `Series<number | null>` — 16 of 30
  values for `cci(candles, { period: 14.5 })`.
- `period: NaN` made the `i < period - 1` warm-up guard false for every bar, so
  `donchianChannel`, `williamsR`, `highestLowest` and `stochastics` emitted a
  structurally valid but completely different indicator: an all-time expanding
  channel starting at bar 0, with no warm-up nulls. `volumeMa(14.5)` summed 15
  bars and divided by 14.5.
- `bollingerBands`, `roc`, `aroon`, `choppinessIndex`, `dpo` and `cmo` crashed
  with a raw `TypeError` from deep inside the window loop.

These now throw a validation error, matching what the moving-average family and
every incremental counterpart have always done. Affected: `atr`, `rsi`, `mfi`,
`cci`, `standardDeviation`, `ulcerIndex`, `historicalVolatility`,
`donchianChannel`, `williamsR`, `highestLowest`/`highest`/`lowest`,
`stochastics` (`kPeriod`, `dPeriod`, `slowing`), `volumeMa`, `bollingerBands`,
`roc`, `aroon`, `choppinessIndex`, `dpo`, `cmo`.

Existing error messages and lower bounds are unchanged, and valid integer
periods behave exactly as before. Rejected values are those that were already
producing wrong numbers or a crash: fractional, `NaN`, `±Infinity`, and — for
the few options with no default (`highestLowest`, `highest`, `lowest`,
`volumeMa`) — omitting the option entirely. Callers that reach these indicators
indirectly surface the error too, so a fractional period fed through a
parameter sweep, a serialized strategy, or a wrapper such as `supertrend`,
`keltnerChannel` or `vsa` now fails loudly instead of returning a plausible
wrong series.

### Breaking — the remaining batch indicators reject fractional and non-finite periods too

The same rule now covers every batch indicator: 76 more bar-count guards in 42
indicators, which had a lower bound but no integer check (`stochRsi`'s
`rsiPeriod` was already rejected by its inner `rsi()` call). `swingPoints(candles,
{ leftBars: 1.5 })` crashed with `TypeError: Cannot read properties of undefined
(reading 'high')`; most of the others ran on and returned a different series.
They now throw `<label> must be an integer`, which the Safe API reports as
`INVALID_PARAMETER`.

Affected: `adaptiveBollinger`, `adaptiveMa` (`erPeriod`), `adaptiveRsi` and
`adaptiveStochastics` (`minPeriod`), `roofingFilter`, `superSmoother`, `adxr`,
`awesomeOscillator`, `balanceOfPower`, `coppockCurve`, `dmi`, `imi`, `macd`,
`massIndex`, `ppo`, `qstick`, `stochRsi`, `trix`, `tsi`, `ultimateOscillator`,
`breakOfStructure`, `fractals`, `returns`, `swingPoints`, `benchmarkRS`,
`rankByRS`, `liquiditySweep`, `orderBlock` (including `maxActiveOBs` and
`maxBarsActive`), `ichimoku` (including `displacement`), `linearRegression`,
`schaffTrendCycle`, `supertrend`, `vortex`, `atrStops`, `chandelierExit`
(including `lookback`), `garmanKlass`, `keltnerChannel`, `cmf`,
`easeOfMovement`, `elderForceIndex`, `klinger`, `volumeAnomaly`.

The incremental swing-based indicators get the same check, so both surfaces
agree: `createSwingPoints` (and the four that wrap it:
`createFibonacciRetracement`, `createFibonacciExtension`, `createChannelLine`,
`createAutoTrendLine`) for `leftBars` / `rightBars`, `createBreakOfStructure`
for `swingPeriod`, and `createLiquiditySweep` for `swingPeriod`,
`maxRecoveryBars` and `maxTrackedSweeps`. `createSwingPoints({ leftBars: 1.5 })`
used to crash with `RangeError: Invalid array length`; the others accepted the
value.

`Infinity` is no longer accepted as "no cap" for `orderBlock`'s `maxActiveOBs`
or `liquiditySweep`'s `maxTrackedSweeps`. It used to work because `slice(-Infinity)`
keeps the whole array; pass a large integer instead.

Valid integer periods behave exactly as before, and the lower bounds are
unchanged. `superSmoother` declares `period` as required; omitting it now
throws instead of running with `undefined`. Some error messages now name the
option. Indicators that used to report one message for several periods name
the one that failed, for example `MACD periods must be at least 1` became
`MACD slowPeriod must be at least 1`. `dmi` now says `DMI period` / `DMI
adxPeriod` instead of a bare `period`, and `orderBlock`'s `maxBarsActive`
says `must be at least 0` instead of `must be non-negative`.

### Breaking — bar-count options that had no validation at all now reject invalid values

Some bar-count options were never checked, not even against a lower bound, so
`0`, negative, fractional and non-finite values all ran:
`connorsRsi(candles, { rocPeriod: NaN })` returned a full series, and
`calculateAtrPercent(candles, { lookbackPeriod: 2.5 })` crashed with a
`TypeError`. They now throw `<label> must be at least 1` or
`<label> must be an integer`, like every other period.

Affected: `connorsRsi` (`rocPeriod`), `kst` (each `rocPeriods` / `smaPeriods`
entry, `signalPeriod`), `benchmarkRS` (`rankingLookback`),
`calculateAtrPercent` / `passesAtrFilter` / `filterStocksByAtr`
(`lookbackPeriod`), `cvdWithSignal` (`smoothing`, `signalPeriod`),
`volumeTrend` (`pricePeriod`, `volumePeriod`, `maPeriod`), `vwap` (`period`
when `resetPeriod` is `"rolling"`, and a numeric `resetPeriod`), `twap` /
`createTwap`, `marketProfile`, `openingRange` / `createOpeningRange` (a numeric
`sessionResetPeriod`), and `wyckoffPhases` (`minRangeBars`). The incremental
counterparts of the others already rejected these values, or do not take the
option.

An option is now rejected whatever the data and whatever mode it applies to,
so a bad option fails before the input is looked at. Wrappers that
used to rely on an inner indicator's check skipped it on empty input, or on
input shorter than the period: `calculateAtrPercent(twoBars, { atrPeriod: 2.5
})` returned `atrPercent: 0`. These now check at entry: the swing-based
`andrewsPitchfork`, `autoTrendLine`, `channelLine`, `fibonacciRetracement` and
`fibonacciExtension` (`leftBars`, `rightBars`), `connorsRsi` (`rsiPeriod`,
`streakPeriod`, whose message used to say `RSI period`), `vsa` and
`wyckoffPhases` (`atrPeriod`, `volumeMaPeriod`, `swingPeriod`), `benchmarkRS`
(`smaPeriod`), `calculateAtrPercent` and `atrPercentSeries` (`atrPeriod`),
`srZones` (`swingLookback`, even with `includeSwingPoints: false`), `emaRibbon`
(each `periods` entry, which now also enforces at least 1; the message changed
from `EMA Ribbon periods must be integers` to `EMA Ribbon period must be an
integer` / `must be at least 1`), `vwap` (`period`,
in every `resetPeriod` mode) and `zigzag` (`atrPeriod`, which also sets the
fallback start when `useAtr` is off).

`cvdWithSignal`'s `smoothing: 0` used to mean no smoothing, as `1` does; use
`1`.

### Breaking — real-valued options reject non-finite and out-of-range values

Multipliers, factors, thresholds and percentages accepted `NaN` and
`Infinity`: a guard like `if (multiplier <= 0)` is false for `NaN`, and
`Infinity` passes any lower bound. `bollingerBands(candles, { stdDev: NaN })`
returned `NaN` bands, and `srZones(candles, { restarts: Infinity })` never
returned. About half of these options had no range check at all either, so
`t3(candles, { vFactor: -1 })` or `cci(candles, { constant: 0 })` ran on. They
now throw `<label> must be a finite number`, or a message naming
the range.

- **Must be positive:**
  - `cci` (`constant`), `supertrend` (`multiplier`), `parabolicSar` (`step`,
    `max`), `bollingerBands` (`stdDev`), `atrStops` (both multipliers),
    `keltnerChannel`, `chandelierExit` (`multiplier`);
  - `garmanKlass`, `historicalVolatility` (`annualFactor`), `zigzag`
    (`deviation`, `atrMultiplier`), `openingRange` (`minutes`), `srZones`
    (`zoneWidth`), `mcginleyDynamic` (`k`), `alma` (`sigma`);
  - `vsa` (all four thresholds), `nvi` (`initialValue`), `volumeAnomaly`
    (all three thresholds), and `adaptiveBollinger` (`minMultiplier`;
    `baseStdDev`; `maxMultiplier` must be finite and keeps its
    `>= minMultiplier` check), `easeOfMovement` (`volumeDivisor`).
- **Must be non-negative:** `fairValueGap` and `gapAnalysis`
  (`minGapPercent`), `orderBlock` (`minVolumeRatio`, `displacementAtr`),
  `liquiditySweep` (`minSweepDepth`), `wyckoffPhases` (`rangeTolerance`),
  `weisWave` (`threshold`), `marketProfile` (`tickSize`; `0` still means
  automatic), `volumeTrend` (`minPriceChange`), `benchmarkRS`
  (`flatThreshold`).
- **Must be between 0 and 1:** `t3` (`vFactor`), `alma` (`offset`),
  `adaptiveMa` (`fastConstant`, `slowConstant`, which must also be positive),
  `adaptiveStochastics` (`adxThreshold`, between 0 and 100), and
  `valueAreaPercent` in `marketProfile`, `volumeProfile` and
  `volumeProfileSeries` (which must also be positive).
- **Must be finite:** `schaffTrendCycle` (`factor`, which keeps its `(0, 1]`
  check), `isOutperforming` (`minOutperformance`).
- **Must be integers of any sign:** `srZones` and the HMM (`seed`). A seed is
  truncated to 32 bits, so `42.9` used to seed the same stream as `42`.
- **Must be integers:** the adaptive family's bar counts, which it reads one
  option at a time and which no check covered: `adaptiveRsi` (`basePeriod`,
  `maxPeriod`, `atrPeriod`, `volLookback`), `adaptiveStochastics`
  (`basePeriod`, `maxPeriod`, `adxPeriod`, `kSmoothing`, `dSmoothing`),
  `adaptiveBollinger` (`kurtosisLookback`, at least 4, the minimum for a sample
  kurtosis). Also `hurst` (`minWindow`, `maxWindow`), `srZones`
  (`maxIterations`, `restarts`), and `anchoredVwap` (`bands`), which must
  also be at most 2, as `createAnchoredVwap` already required.
- **Options read as `options?.x`, which no earlier pass reached:**
  - `garch` (`maxIterations` an integer ≥ 1, `tolerance` positive);
  - `ewmaVolatility` and `createEwmaVolatility` (`lambda` strictly between 0
    and 1, as in RiskMetrics' decay factor; `seedSize` an integer ≥ 1);
  - `sessionStats` (`lookback`, an integer ≥ 1);
  - `hmmRegimes`, `fitHmm` and `baumWelch` (`numStates` an integer ≥ 2,
    `maxIterations` and `numRestarts` integers ≥ 1, `tolerance` and
    `varianceFloor` positive, and `featureOptions` windows integers ≥ 1).
    `numStates: NaN` used to die with `Invalid array length`, and
    `numRestarts: 0` only failed after fitting, with "no model produced".
- **`annualizationFactor` (public):** now throws unless `periodsPerYear`, or a
  calendar's `tradingDaysPerYear`, is a positive finite number. That reaches its
  callers: `garch`, `ewmaVolatility`, `createEwmaVolatility`,
  `volatilityRegime`, `ulcerPerformanceIndex` and `calculateMetricsFromReturns`.
  The return metrics in `analysis/` read `periodsPerYear` themselves; see the
  next entry.
- **`filterByRSPercentile`:** `minPercentile` must be between 0 and 100.
- **Incremental counterparts that accepted these values now apply the same
  rule, with the same messages:** `createCci`, `createBollingerBands`,
  `createT3`, `createGarmanKlass`, `createHistoricalVolatility`,
  `createZigzag`, `createOpeningRange`, `createVsa`, `createNvi`,
  `createVolumeAnomaly`, `createFairValueGap`, `createGapAnalysis`,
  `createLiquiditySweep`, `createVolumeTrend` and `createMcGinleyDynamic`
  (`k`, which had no check). Every incremental factory that validates through
  the shared option reader now rejects `NaN` and `±Infinity`: several checks
  were bare comparisons such as `v > 0`, which let `Infinity` through
  (`createAlma`'s `sigma`, `createWeisWave`'s `threshold`, `createEmv`'s
  `volumeDivisor`).

`openingRange`'s `minutes` of `0`, a negative value or `NaN` used to return a
series with no range. It is an invalid option, so it now throws. For the
indicators it wraps, the Safe API reports all of these as `INVALID_PARAMETER`.

### Breaking — return metrics reject an invalid `periodsPerYear` or rolling window

The return metrics took `periodsPerYear` as given. `0` scaled a Sharpe,
Sortino or rolling volatility to `0` (`sqrt(0)`), a negative value turned it
into `NaN`, and `NaN` or `Infinity` propagated. It now throws, as
`annualizationFactor` already does. `periodsPerYear` must now be a positive
finite number — fractional values such as the span-derived `251.7` stay valid
— in `omegaRatio`, `sharpeFromReturns`, `sortinoFromReturns`, `rollingSharpe`,
`rollingVolatility`, `captureRatios`, `calculateSharpeRatio`, and, when given
explicitly, `report` and `backtestByRegime`. The check runs before the data is
looked at, so it also throws on empty or short input.

`calculateRuntimeMetrics` applies the same rule to its legacy
`annualizationFactor` (or the calendar's `tradingDaysPerYear`). That value is
only the fallback rate when the trades span no usable time, so an invalid one
used to be ignored for most inputs, return zeros with no trades, and fail with
a message naming `sharpeFromReturns` otherwise. It now throws on entry, naming
`calculateRuntimeMetrics`.

The rolling window of `rollingSharpe` and `rollingVolatility`, and `report`'s
`rollingWindow`, must be an integer of at least 1. `1.5` used to return all `NaN`, with the computed values written
to stray keys such as `"0.5"` on the array, and `NaN` or `Infinity` returned
all `NaN`. The messages name the function, e.g.
`rollingSharpe window must be at least 1` (was `rollingSharpe: window must be
at least 1`).

### Breaking — return metrics reject an invalid rate or tail cutoff

Rates were used as given. `sharpeFromReturns(returns, { riskFree: -1 })`
de-annualised the rate to `-1` per period, so every excess return was about
`+1` and the Sharpe became roughly `sqrt(252) / sd`, in the hundreds or
thousands for daily returns; below `-1` the de-annualising root is `NaN`, and a `NaN` rate
propagated into every ratio. A rate of return of -100% or less has no
meaning, so these options must now be finite and greater than -1, whatever
the data:

- **Risk-free rate:** `riskFree` in `sharpeFromReturns`, `sortinoFromReturns`,
  `rollingSharpe`, `omegaRatio`, `report` and `backtestByRegime`;
  `riskFreeRate` in `calculateSharpeRatio`, `calculateAllMetrics`,
  `calculateRuntimeMetrics` and `ulcerPerformanceIndex`.
- **Required return:** `requiredReturn` in `omegaRatio` and `report`.
  `omegaRatio` used to return `NaN` for `requiredReturn <= -1`; it now
  throws. With `periodsPerYear: 1` it used no bound at all.

`tailRatio` and `commonSenseRatio` now require `cutoff` in `[0.5, 1]`. A
cutoff above 1 or `NaN` returned `NaN`, a quantile that does not exist. Below
0.5 the "upper" percentile falls under the lower one, so
`tailRatio(returns, 0.05)` silently returned the reciprocal of the 0.95
ratio, while the documented range was already `(0.5, 1)`.

Several functions that read the annualisation through `annualizationFactor`
returned before reaching it on empty, short or flat input, so an invalid
`periodsPerYear` or calendar was only caught for some data. They now check it
on entry: `ewmaVolatility` and `ewmaVolatilityFromCandles` (which also
checks `lambda` before returning on fewer than two candles),
`volatilityRegime`, `calculateMetricsFromReturns` and
`ulcerPerformanceIndex`.

### Breaking — session reset options reject an unknown keyword

A reset option is a keyword or a bar count, but only the bar count was
checked. An unknown keyword such as `vwap(candles, { resetPeriod: "week" })`
matched neither branch, so the indicator never reset: on the first bar of the
second day VWAP and TWAP still averaged in the whole first day, and
`openingRange` kept the first day's range and flagged a breakout against it.
These options now throw on anything but their keywords or a positive integer,
whatever the data and including when an incremental indicator resumes from a
saved state that carries such a keyword, so a typo fails loudly instead of
silently computing something else:

- `resetPeriod` in `vwap`: `"session"`, `"rolling"` or a bar count.
- `sessionResetPeriod` in `twap` and `createTwap`, and in `marketProfile`:
  `"session"` or a bar count.
- `sessionResetPeriod` in `openingRange` and `createOpeningRange`: `"day"` or a
  bar count.

The message reads, e.g., `VWAP resetPeriod must be one of "session", "rolling"
or a bar count, got "week"`, and `trendcraft/safe` classifies it as
`INVALID_PARAMETER`.

`volatilityRegime` also checks `atrPeriod`, `bbPeriod` and `lookbackPeriod` on
entry. The first two were checked only inside `atr()` and `bollingerBands()`,
which empty input never reaches. `lookbackPeriod` was not checked at all: `0`
or a negative value labelled every bar `"normal"` with confidence 0, and a
fraction crashed with a `TypeError`.

### Breaking — options that take a fixed set of keywords reject an unknown value

Keyword options were read through a `switch` whose `default` quietly picked a
fallback, or through a single comparison such as `direction === "short" ? …`
that sent every other value down the remaining branch. A misspelt keyword
returned a result for a setting nobody asked for. They are now checked on
entry, whatever the data.

The worst case was `runBacktest(…, { direction: "Short" })`: the engine tested
`=== "short"` and entered long, while each trade's return was computed with
`=== "long"` and came out with the short sign, so a run reported
`totalReturnPercent: -20` beside a trade return of `+20`.

**Price source.** `getPrice` and `getSourcePrice` read the close for any value
they did not know, so `sma(candles, { source: "hcl3" })` returned the close
SMA. Every indicator that takes `source` now checks it, in both the batch and
the incremental forms, as do `perfectOrder`, `perfectOrderEnhanced`,
`highestLowest` and `ewmaVolatilityFromCandles`; `getPrice` and
`getSourcePrice` throw. `highestLowest` checked `source` for truthiness, so
`""` fell back to the high/low default.

**Backtest.** In `runBacktest` and `runBacktestScaled`: `direction`,
`fillMode`, `slTpMode`, `timeInForce`, `orderType.type` and `sizing.method`.
In `runBacktestScaled`: `scaledEntry.strategy` (an unknown one gave no tranche
weights, so nothing was entered) and `scaledEntry.intervalType`. Also
`margin.marginCallAction` (an unknown action reduced to maintenance) and
`batchBacktest`'s `allocation` (an unknown one used equal weights).

**Optimization.** `metric` in `gridSearch`, `combinationSearch`,
`walkForwardAnalysis` and `anchoredWalkForwardAnalysis`; each constraint's
`metric` and `operator`; and each `paretoOptimization` objective's `metric` and
`direction`, where "minimise" used to maximize. An unknown metric scored every
combination as `undefined`, and an unknown operator failed every combination.
`checkConstraint` throws too. Also `runMonteCarloSimulation`'s `method`
(unknown: bootstrap), and `rotateStrategies`' `rankingMetric` and
`allocationMethod`.

**Analysis and risk.** `applyEquityCurveFilter`'s `type` (an unknown one kept
every trade) and `maType`; `eventStudy`'s `baseline`; `calculateVaR` and
`rollingVaR`'s `method`; `riskBasedSize`, `atrBasedSize`,
`createPositionTracker`, `calculateAtrStop`, `calculateAtrTakeProfit`,
`calculateAtrTrailingStop`, `accountEquity` and `updateMarginState`'s
`direction`; `recommendedAtrMultiplier`'s `style` (unknown: 2.0); and
`createManagedSession`'s `sizing.method` (an unknown one sized every entry at
0 shares, so the session never traded).

**Indicators and conditions.** `pivotPoints` and `createPivotPoints`' `method`
(unknown: standard pivots in the batch form, all-`null` levels in the
incremental one); `returns` and `cumulativeReturns`' `type`; `volumeMa`'s
`type`; `weisWave`'s `method`; `seriesToCandles`' `fillMode`;
`generateNarrative`'s `language` and `signalType`; `hasRecentSweepSignal`'s
`type`; and the condition factories `bollingerBreakout` and `bollingerTouch`
(`band`), `scoreStrength` (`strength`), the seven SMC conditions (`type`) and
the seventeen perfect-order conditions (`maType`), which now check when the
condition is built rather than on its first evaluation. The SMC conditions
tested `type` for truthiness, so `"Bullish"` never matched and `""` meant
either side; omit `type` for either side, since `""` now throws. Also
`projectPatternOutcome`, which checks the `direction` each extractor call
returns: `"short"` or `"Bearish"` used to be scored as bullish.

**Timeframes.** `resample`'s `timeframe.unit` (an unknown unit put every candle
in its own period, so the series came back unchanged). `resample` parses the
timeframe before returning on empty input, and an unknown shorthand now reads
`timeframe must be one of "1m", … , got "1y"` (was `Unknown timeframe
shorthand: 1y`). Shorthands are looked up as own keys, so `"toString"` no
longer returns a function as the timeframe.

The message names the option and lists what it accepts, e.g. `SMA source must
be one of "open", "high", "low", "close", "hl2", "hlc3", "ohlc4", "volume", got
"hcl3"`, and `trendcraft/safe` classifies it as `INVALID_PARAMETER`. Each list
is declared with `keywords<T>()` against the option's own type, and the check
accepts only such a list, so a list that leaves out a member of the type, or
names one it lacks, does not compile.

Scope: every keyword option declared in an options type, plus string-union
parameters of exported functions. The incremental `weisWave` and `returns`
already rejected an unknown value through `requireParam`. The direction, price
source, pivot, resample, perfect-order and ATR-style cases were run on the
previous build; the rest were read from the code.

### Fixed — Safe API reports a non-integer period as INVALID_PARAMETER

`trendcraft/safe` classifies a thrown error into a typed code, but its
classifier only recognised "must be at least", "positive" and similar wordings.
"must be an integer" fell through to `INDICATOR_ERROR`, which is meant for a
failure inside the computation rather than a bad argument. This already
affected the moving-average family — `smaSafe(candles, { period: 14.5 })`
returned `INDICATOR_ERROR` — and would have applied to every indicator covered
by the period validation above. Such errors now classify as
`INVALID_PARAMETER`. The message text is unchanged; only the code differs.

### Breaking — incremental VSA scans the full 10-bar window for 'test' (schema v2)

The incremental VSA's 'test' rule ("low volume near the lowest low of the last
10 bars") saw only 9 previous bars: the internal candle buffer held 10 entries,
and pushing the current bar before classification evicted the bar exactly 10
back. When that bar held the decisive lowest low, `createVsa` reported a
spurious `'test'` where the batch `vsa` says `'normal'` (`peek` mirrored the
same window, so peek and next agreed — both wrong). In randomized 300-bar
streams this fired on roughly 2-4 bars per stream; all other rules and the
numeric fields were unaffected.

The buffer now holds 11 entries (the current bar plus the 10 the rule scans),
making the incremental classification identical to batch on every bar. Because
a v1 snapshot's buffer cannot supply the 11th bar — resuming one would
silently keep the 9-bar window — **VSA snapshot schema moves to v2 and v1
snapshots are refused with a re-warm error**.

### Fixed — incremental ADXR no longer crashes at `period: 1`

`createAdxr({ period: 1 })` threw `RangeError: Index N out of bounds` on the
first bar with a non-null ADX — from `next()`, `peek()`, and even the
`isWarmedUp` getter, so it could not be guarded from outside. Both validators
accept `period >= 1`, and the batch `adxr` handles it fine (at period 1 the
pair `adx[i] + adx[i - (period - 1)]` is the current ADX twice, so ADXR
degenerates to ADX). The incremental read for the paired value indexed one
past the newest buffer element in that case; it now returns the current ADX
directly, matching batch on every bar. Behavior at `period >= 2` is unchanged,
and snapshots keep schema v1.

### Fixed — incremental Weis Wave: bar-0 volume no longer drops out of the first wave

When a stream's first move was downward, `createWeisWave` treated the second
bar as a direction reversal — it had provisionally labeled bar 0 "up" — and
reset the wave, so `waveVolume` was understated by exactly bar 0's volume on
every bar of the first wave. With a `threshold` set and an opening drift of
sub-threshold down moves, the direction also stayed "up" indefinitely, because
only the reversal path (which the threshold gates) could correct it.

The first observed move now defines the initial wave direction, with no
threshold applied and no reset — the same seeding the batch `weisWave` uses.
`waveVolume` now matches batch on every bar, and `direction` from bar 1 on.
Bar 0's direction is the one value a streaming consumer cannot reproduce: the
batch labels bar 0 using the bar0→bar1 move, which has not happened yet when
the incremental must emit, so bar 0 stays provisionally "up".

Snapshots keep schema v1. A snapshot written by an earlier version *during the
first wave* of a down-starting stream carries the understated total; resume it
and the understatement persists until the first reversal. Re-warm from history
to get corrected values. Streams whose first move was upward were never
affected.

### Fixed — incremental Fair Value Gap: `peek` honors `maxActiveFvgs`; same-bar fills listed oldest-first

Two streaming/batch mismatches in `createFairValueGap`:

- `peek()` did not apply the `maxActiveFvgs` cap when previewing a bar that
  forms a new gap while the active list is already full, so it reported one
  more active gap than the `next()` it is supposed to preview — including the
  zone `next()` evicts. `peek` is now implemented by running the real `next()`
  against a copy of the state, so it structurally cannot drift from it again.
- When several gaps of the same direction filled on a single bar, `filledFvgs`
  listed them newest-first, while the batch `fairValueGap` lists them in
  insertion (oldest-first) order. The incremental detector now matches the
  batch order.

Values are otherwise unchanged: gap detection, fill detection, and the active
lists after each bar are identical to before. Snapshots keep their schema
version and resume without a re-warm.

### Breaking — incremental `vwap` and `twap` snapshots need a re-warm

`createVwap` and `createTwap` take the same `session` option as their batch
counterparts, with the same meaning: only bars inside the session contribute,
and bars outside the window or inside one of its breaks return `null` while the
running totals stay put. `count` still advances for them — the bar was
consumed, it just did not contribute.

The field tracking which period the totals belong to is now an occurrence key
rather than a UTC day index, and is named `currentOccurrence` (was
`currentDay` on `VwapState`, `lastDayIndex` on `TwapState`). A snapshot written
by the previous version cannot be told apart from one written under a
different anchoring, so both schema versions move to 2 and older snapshots are
refused with the usual re-warm error. **Snapshots persisted before this release
must be re-warmed**, whether or not you use `session`.

`session` travels in `meta.params`, so resuming under a different one throws
through the existing parameter-mismatch rule — the totals encode which session
they were accumulated over. Omitting the option when resuming keeps the
snapshot's session, as with every other param.

`createTwap` rejects `session` combined with a bar-count `sessionResetPeriod`,
matching the batch indicator.

### Added — `session` option on `openingRange`

The opening range was measured from the first bar of each UTC calendar day.
For regular-hours-only data that bar is usually the open, so the two agree.
Once the series carries extended hours it is not: UTC midnight is 19:00 or
20:00 in New York, so the UTC day begins with a post-market bar, the "opening
range" is built from it, and every breakout is measured against that.

Passing a `SessionDefinition` measures the range from the session's official
open instead, in its own timezone, covering its first `minutes`. Bars outside
the session, and bars inside one of its breaks, report `null`.

A day whose open was never observed reports no range at all. A series starting
at 09:45 does not get a fresh 30-minute range measured from there: a range
built from part of the window would be quoted as if it were the whole one, and
breakouts would be checked against a level the market never set. The next
session, once its open is observed, behaves normally.

Combining `session` with a bar-count `sessionResetPeriod` throws; leaving it at
its `"day"` default is what a session run expects. Without `session`, the
indicator behaves exactly as before.

### Added — `session` option on `vwap` and `twap`

Both averages restart at UTC midnight rather than at a session boundary. For a
series limited to regular trading hours the two often coincide — a US equity
day sits inside one UTC date — but it breaks once the series carries extended
hours: UTC midnight is 19:00 or 20:00 in New York, part-way through the
post-market, so a single reset period runs from there through the next day's
pre-market, regular session and post-market, mixing extended hours into the
figure and never restarting at the open. It never lines up for a session that
itself crosses UTC midnight, whatever the data contains.

Passing a `SessionDefinition` anchors the average to that session instead:

```ts
const nyVwap = vwap(candles, {
  session: {
    name: "regular",
    startHour: 9, startMinute: 30,
    endHour: 16, endMinute: 0,
    timezone: "America/New_York",
  },
});
```

The average then restarts when the session does, in the session's own
timezone, and only bars inside it contribute. Bars outside the window, and bars
inside one of its breaks, return `null` and leave the running totals untouched
— so a lunch break pauses the average rather than restarting it, and the value
after the break continues from where trading left off. Sessions that cross
midnight stay whole, as do sessions running through a DST change.

Combining `session` with `resetPeriod: "rolling"`, a bar count, or a bar-count
`sessionResetPeriod` on `twap` throws, naming both options: a session brings its
own boundaries, so honoring one of the two silently would report a figure the
caller did not ask for. Leaving the reset option at its `"session"` default is
what a session run expects.

Without `session`, both indicators behave exactly as before.

### Fixed — sessions restart on the next day in regular-hours-only data

`detectSessions`, `sessionStats` and `sessionBreakout` decided that one
occurrence of a session had ended by watching bars fall outside its window.
That never happens in a series that contains only in-session bars — the shape
most vendors return for regular trading hours — so every day ran together as a
single unbroken session:

- `detectSessions` kept counting `barIndex` upward across days (0..11 over two
  six-bar days instead of 0..5 twice) and held `sessionOpen`, `sessionHigh` and
  `sessionLow` at the first day's values for the whole series.
- `sessionStats` merged every day into one occurrence, so `avgRange` reported
  the spread of the entire series rather than a typical session, and
  `avgVolume` summed all the bars in it.
- `sessionBreakout` never completed a session, so no range was ever published
  and `rangeHigh`/`rangeLow` stayed `null` for every bar — the indicator
  produced nothing at all.

A new occurrence is now recognised when the local calendar day the session
opened on changes, which needs no out-of-session bar to be present. Bars before
the open of a window that crosses midnight are attributed back to the previous
day, so `22:00`-`06:00` reads as one continuous session rather than being split
at `00:00`. Keying off the day rather than the clock also keeps a session whole
across a DST fall-back, where the local clock rewinds an hour and repeats it —
a New York overnight session running through 2024-11-03 is one session, not
two.

Sessions are unchanged for data that does contain out-of-session bars.

### Breaking — partial exit percentages outside `(0, 100]` are rejected

`sellPercent` is a fraction of the shares currently held, but nothing checked
it. `scaleOut.levels[].sellPercent: 150` sold half again as many shares as the
position owned and credited the account for all of them: 100,000 of capital
finished a five-bar run at 164,973, out of thin air. Zero and `NaN` were
accepted just as quietly.

`partialTakeProfit.sellPercent` and every `scaleOut.levels[].sellPercent` are
now validated at the entry points — `runBacktest`, `runBacktestScaled` and
`createPositionTracker` — and values at or below zero, above 100, or `NaN`
throw with the offending option named. `100` remains valid everywhere and means
"close what is left", as the `scaleOut` documentation already showed.

### Fixed — a 100% partial take profit closes the position instead of emptying it

`partialTakeProfit.sellPercent: 100` sold every share, then left the position
open with none in it. The next exit — or the end of the data — "closed" that
empty position a second time, charging another exit commission and appending a
trade with no shares and no return, which then contaminated the aggregate
metrics.

All three engines that implement partial exits were affected: `runBacktest`,
the multi-tranche path of `runBacktestScaled`, and the streaming
`createPositionTracker`. Each now closes the position when the sale empties it,
and reports the trade as a full exit rather than a partial one — matching what
`scaleOut` already did in the same situation.

`runBacktestScaled` additionally releases the capital reserved for tranches
that will now never be entered. A run with 100,000 of capital, two equal
tranches and a 100% partial take profit finished at 104,969 with 50,000 of the
reserve still stranded; it now finishes at 104,979 with the reserve returned.

### Breaking — `UpdatePriceResult.position` is typed `ManagedPosition | null`

`updatePrice()` has always returned `null` for `position` on the bar that
closes a position, and when no position was open — the field was simply typed
as though it could not. The cast that hid this is gone, so callers reading
`result.position` now have to handle `null`, which is what the value has been
all along.

This was not only cosmetic: on a bar where a 100% partial take profit closed
the position, `updatePrice()` returned `{}` — a spread of the nulled position —
and the declared type meant nothing flagged it. Reading `result.position.shares`
gave `undefined` rather than failing.

### Breaking — `runBacktestScaled` rejects the options its multi-tranche engine does not implement

With two or more tranches, `runBacktestScaled` runs a second engine that never
grew the feature set of `runBacktest`. It accepted the full `BacktestOptions`
surface anyway and quietly ignored most of it, so a backtest could be
configured one way and executed another — `direction: "short"` in particular
behaved exactly like a long position and reported the inverse P&L as though it
were real.

Fourteen options are now rejected with an error naming them, instead of being
ignored, when `scaledEntry.tranches >= 2`:

`direction`, `atrTrailingStop`, `breakevenStop`, `scaleOut`, `timeExit`,
`slippageModel`, `orderType`, `orderTTL`, `timeInForce`, `volumeConstraint`,
`margin`, `sizing`, `fundamentals`, `validateData`

The last two are the quietest of the set: `fundamentals` left PER/PBR
conditions unable to fire, and `validateData: true` reported nothing because no
validation ran.

Runs with a single tranche are unaffected — they delegate to `runBacktest`,
which implements everything — so `ScaledBacktestOptions` still accepts these
keys. Whether an option is honored depends on `scaledEntry.tranches`, a value
rather than a type, so the check is a runtime one.

If you were passing one of these with two or more tranches, the result you were
reading did not reflect it. Call `runBacktest` directly, or use `tranches: 1`.

Support for short positions in the multi-tranche path is tracked separately;
implementing it removes `direction` from the rejected list.

### Fixed — `runBacktestScaled` sizes every tranche from the capital the trade cycle actually has

In the multi-tranche path, the first tranche was sized from the capital
available when the position opened, but every additional tranche was sized
from the backtest's *initial* capital. The two agree only for the first trade
cycle; after any closed trade the tranche weights no longer sum to the capital
committed to the new cycle.

After a profitable cycle the position was under-invested and the shortfall sat
in reserve doing nothing; after a losing cycle the later tranches spent more
than had been reserved for them, driving the reserve negative and inflating
the position. Either way P&L was computed from the wrong exposure. With
100,000 of capital, two equal tranches, a first cycle bought at 100 and sold
at 110, and a second cycle bought at 110 and sold back at 100, the run should
end exactly where it started at 100,000; it reported 100,454.55, having
invested 55,000 and 50,000 into a cycle that had 110,000 to deploy.

Each position now records the capital it committed when it opened, and every
tranche of that position is weighted against it. The final tranche takes
whatever is still reserved, so rounding in the weights (1/3 + 1/3 + 1/3 falls
a hair short of 1 in binary floating point) can no longer strand a sliver of
capital outside the market.

Multi-tranche results change for any backtest that closes more than one trade.

### Fixed — swing levels are adopted when the pivot is confirmed, not when it prints

`swingPoints` reports two different things: `isSwingHigh` / `isSwingLow` mark
the pivot bar itself, and `swingHighPrice` / `swingLowPrice` /
`swingHighIndex` / `swingLowIndex` trail the most recent swing level. A pivot
is decided by the `rightBars` bars that follow it, so it is only knowable that
many bars later — but the trailing fields were updated on the pivot bar. Read
bar by bar, as a backtest or any per-bar consumer does, they handed out a level
the market had not confirmed yet. On a 200-bar random walk with the default
5/5, 103 of the 200 bars disagreed with a run that ended at that bar.

The trailing fields now adopt a pivot at `pivotIndex + rightBars`, so a run
over the whole series and a run that stops at bar `k` report the same levels at
bar `k`. `swingHighIndex` / `swingLowIndex` are therefore at least `rightBars`.
`isSwingHigh` / `isSwingLow` keep marking the pivot bar and stay retrospective
— that is what draws a swing marker on the chart at the right place — and this
is now stated in their documentation.

`liquiditySweep` read those trailing fields once per bar, so it replaced its
tracked swing high and low at the pivot bar as well. A newer, still-unconfirmed
pivot could hide an older level that price was in fact sweeping. With
`swingPeriod: 2`, a swing high of 105 confirmed earlier and an outside bar
printing a 110 pivot that only confirms two bars later, the next bar trading up
to 107 reported nothing, while a run ending at that bar reported a bearish
sweep of 105. It now promotes a pivot to a tracked level at
`pivotIndex + swingPeriod`, and the two runs agree.

`createLiquiditySweep`, the streaming counterpart, adopted a newly confirmed
pivot *before* judging the bar that confirmed it, so it missed a sweep of the
older level on that bar — the case above, where the bar trades above the level
still being tracked and below the pivot it is confirming. It now judges the bar
first and adopts afterwards, matching the batch indicator bar by bar. A bar
cannot break the pivot it confirms: swing detection is strict, so every bar in
the confirmation window is below it.

Bars emitted by both indicators are also snapshots now. `sweep` and the entries
in `recentSweeps` used to be the live sweep objects, which keep being mutated
while they wait for recovery, so a recovery several bars later retroactively set
`recovered` and `recoveredIndex` on bars that had already been emitted.

Swing-level values and sweep detection change. Indicators that build on the
`isSwingHigh` / `isSwingLow` flags — Fibonacci levels, channel lines,
pitchfork, S/R zones, pattern detection — are untouched.

### Fixed — a poisoned recursive snapshot is refused instead of reviving as a number

A bad tick — a zero or negative price — can push a recursive indicator's
running value to `Infinity` or `NaN`. While the indicator keeps running that is
at least obvious, because the output is non-finite too. Persisting it is not:
`JSON.stringify` writes both as `null`, and the arithmetic in the resumed run
coerces that `null` to `0`. The series stops looking broken and starts looking
like data.

`createMcGinleyDynamic` resumed from such a snapshot emitted a constant `0`
from then on, where the run it continued was emitting `NaN`.
`createEwmaVolatility` was worse: `lambda * null` is 0, so the recursion
re-seeded itself from the next return and produced volatility figures in a
realistic range — 7.4, 8.0, 8.5 — while the uninterrupted run stayed at
`Infinity`.

Both now refuse to resume such a snapshot, with the usual `re-warm required`
error, and they check every number the state carries rather than only the
headline one. `createMcGinleyDynamic` validates the warm-up total as well: it
is the recursive state until warm-up ends, and `null + price` is a number, so a
poisoned total used to come back as an average seeded from the bars after the
bad tick alone. `createEwmaVolatility` validates the previous price as well: as
`null` it reads as "no candle seen yet", which silently drops the next bar's
return. The check is a shared helper, `requireFiniteState`, so this guard reads
like the other resume policies. Snapshots taken before warm-up are unaffected —
`null` is a legitimate value there, and each field is only checked from the
point the state itself says it must hold a number.

Neither the streaming nor the batch form produces the non-finite value in the
first place any more. A step counts as a zero return whenever its log return is
not a finite number. Non-positive prices were already treated that way in
`ewmaVolatilityFromCandles`; `Infinity` was not, because it passes a "price is
positive" test, and `ln(Infinity / price)` poisoned the estimate just the same.
Nor were two finite prices far enough apart for their ratio to overflow — a
tick at `Number.MIN_VALUE` next to one at `Number.MAX_VALUE` did it — so the
result is what gets checked, not only the inputs. Batch and streaming share one
helper for that decision now, so they agree bar for bar across a bad tick, and
`garch.ts`'s `ewmaVolatilityFromCandles` returns finite volatility where it used
to return `NaN`.

Tolerating a bad tick holds across persistence as well. `createEwmaVolatility`
kept the offending price as its "previous price", so a snapshot taken on that
bar came back from JSON with the field nulled and could not be resumed — the
one bar where a caller might most want to save. It now stores `0` for a price
it cannot use, which survives the round trip and is rejected by the same rule
when the next return is computed, so an interrupted run and an uninterrupted
one produce identical values.

### Fixed — snapshots keep the numbers JSON has no syntax for

`JSON.stringify` writes `NaN`, `Infinity` and `-Infinity` as `null`, and drops
the sign of `-0`. Every incremental indicator promises a JSON-serializable
snapshot, so a state that had gone non-finite — a bad tick is enough — came
back from persistence with a `null` where a number belonged. The arithmetic on
resume then coerced that `null` to `0`, and the indicator carried on emitting
numbers that no uninterrupted run would produce. A probe across the whole
incremental registry found **71 of 94** indicators behaving that way.

Snapshots now carry those four values through a tagged encoding, so a run
resumed from JSON matches one resumed from the object in memory, which matches
one that was never interrupted. `createEma` fed a `NaN` price keeps reporting
`NaN` after a round trip, where it used to report `16`.

Nothing about the runtime shape of a snapshot changes: `state` still holds
plain numbers, `Object.keys` is unchanged, spreading and resuming from
`getState()` behave as before, and a state whose numbers are all ordinary
serializes to exactly the same bytes as it did. The encoding rides on a
non-enumerable `toJSON`, so the `JSON.stringify(snapshot)` a caller already
writes is enough — as is `JSON.stringify(snapshot.state)`, or stringifying a
spread of the snapshot.

Two paths cannot carry a function and so cannot carry the hook:
`structuredClone`, and spreading the state object itself. `structuredClone`
keeps non-finite numbers natively, so resuming from a clone was never affected;
serializing one now has an explicit route:

```ts
import {
  serializeIndicatorSnapshot,
  deserializeIndicatorSnapshot,
} from "trendcraft/incremental";

const text = serializeIndicatorSnapshot(structuredClone(ema.getState()));
const restored = deserializeIndicatorSnapshot<EmaState>(text);
```

(They live with the rest of the streaming API, so they are also reachable as
`incremental.serializeIndicatorSnapshot` from the main entry point.)

A snapshot carrying the reserved `$trendcraft` key in any shape this codec does
not write is rejected rather than read as data.

Refusing to resume stays an indicator's own decision, separate from transport:
`createMcGinleyDynamic` still refuses a snapshot whose running value is not
finite, because that state can only ever produce `NaN` again — and it now
refuses identically whether the snapshot arrived as an object or as JSON.

## [0.5.0] - 2026-07-26

### Read this first — your numbers will change

This release is mostly correctness work, so the same code over the same data
will report different figures than 0.4.0 did. That is the fix, not a
regression. The changes you are most likely to notice:

| What | Was | Now |
| --- | --- | --- |
| `sharpeRatio` / `sortinoRatio` | Annualized as if one trade were one day, so the value grew with holding period — the same equity path packaged as 21-day trades scored over four times higher | Annualized from the equity curve at the frequency its bars actually occurred |
| Backtest entries and fills | Pattern and limit/stop entries could use prices from bars the strategy could not have seen | Fills use only price action the position already owned |
| Cornish-Fisher VaR | Skew term carried the wrong sign, so fat left tails *lowered* reported risk | Risk rises with negative skew, as it should |
| `"mar"` optimization metric | Average monthly return over max drawdown — about a twelfth of the ratio the name denotes | Annualized return over max drawdown |
| Bollinger Bands, correlation, regression slopes | Lost all precision once prices were large relative to their spread (yen, won, rupiah levels); bands could collapse to zero width | Computed in two passes, accurate at any price level |
| Candles stamped in epoch **seconds** | Silently treated as milliseconds, so every day bucket advanced once every 2.7 years: session VWAP never reset, `detectSessions` found nothing | Converted as documented |
| Portfolio `sharpeRatio` / `equityCurve` / `maxDrawdown` | Built from realized trade P&L only, blind to price moves inside open positions, and ending at the last trade | Per-bar mark-to-market across the whole window |

Snapshots of the incremental `standardDeviation`, `bollingerBands`,
`linearRegression`, `historicalVolatility`, `emv` and `garmanKlass` taken with
0.4.0 are rejected and must be re-warmed.

Required-field additions to `PatternSignal` and `DivergenceSignal`, and the
removal of `setBenchmark` and of option keys that were never read, are the
source-level breaks — each is described in its own section below.

### Breaking — snapshot sentinels survive persistence (`emv`, `garmanKlass` schema v2)

Both indicators mark "this bar produced no usable value" inside their window
buffer, and both used `NaN` as that marker. The state contract promises
JSON-serializable snapshots, but `JSON.stringify` writes `NaN` as `null`: a
snapshot that was persisted and read back had ordinary null slots where the
resume path was looking for NaN, so the marker was gone. The resumed indicator
then reported a number on bars where an uninterrupted run reported nothing —
no error, no gap, just a confident wrong value. Ease-of-movement, whose
`isWarmedUp` also consults the marker, additionally declared itself warmed up
while an unusable bar was still inside its window. It triggered on any
snapshot taken within `period` bars of a zero-range or zero-volume bar
(ease-of-movement) or a non-positive price (Garman-Klass).

Both now hold `null` in the buffer, which survives the round trip unchanged.
Their schema versions bump to 2, so earlier snapshots are rejected with the
usual "re-warm required" error.

### Breaking — second-stamped candles are converted again; multi-week resampling and long weekend gaps fixed

`normalizeTime` documents a numeric time below 1e10 as Unix **seconds**, but
every indicator gates conversion behind `isNormalized(candles) ? candles :
normalizeCandles(candles)`, and `isNormalized` accepted any number. So
second-stamped candles — the shape most exchange REST APIs return — were
declared already normalized and never converted. Nothing errored; instead
every `Math.floor(time / 86_400_000)` day bucket advanced once every 2.7
years, so session VWAP and TWAP never reset, opening ranges and market
profiles covered the whole history, `detectSessions` found no sessions at all,
and resampling produced meaningless buckets. `isNormalized` is now
magnitude-aware, matching the range `normalizeTime` leaves untouched.

Callers passing epoch-second candles will see different (correct) output from
every time-bucketed indicator. Callers already passing milliseconds are
unaffected. Note that a numeric time below 1e10 is now treated as seconds
everywhere, so toy timestamps like `time: 1` are scaled by 1000 rather than
taken literally.

`resample` ignored `value` for the `'week'` unit, so `{ value: 2, unit:
'week' }` silently returned ordinary weekly candles. Multi-week periods now
bucket against a fixed Monday reference the way multi-day and multi-month
periods already bucketed against theirs.

`detectGaps` classified any Friday-to-Monday hole as a weekend regardless of
length, so a seventeen-day — or three-month — hole passed validation in
silence whenever its endpoints happened to fall that way. A weekend gap now
has to be short enough to be one.

### Breaking — three financial formulas corrected: Cornish-Fisher VaR, deflated Sharpe, MAR

**Cornish-Fisher VaR pointed risk the wrong way.** The expansion was evaluated
at the positive quantile and the result negated. The kurtosis and squared-skew
terms are odd in z and survive that, but the skew term `(z²−1)·S/6` is even,
so it kept its sign: for the usual negatively skewed returns the fat-tail
correction *reduced* VaR below the plain parametric figure instead of raising
it, by `(z²−1)|S|σ/3` — 1.87 percentage points at 99% confidence on a skew of
−1.25. The hybrid CVaR inherited the wrong cutoff, and `rollingVaR` inherited
both. The expansion is now evaluated at the left-tail quantile.

**Deflated Sharpe silently stopped deflating.** `perReturnSharpe` returns
±Infinity for a zero-variance trial by design, and a grid trial with a single
trade always has zero variance. One such trial made the variance across trials
`NaN`, which `expectedMaxSharpe` read as "no selection took place" and answered
with the benchmark — so the deflated Sharpe collapsed to a plain probabilistic
Sharpe against zero and reported a credible edge exactly when it was meant to
be warning about overfitting (0.994 against a correctly deflated 0.444 in the
documented example). The three kinds of trial value are now told apart: `±Infinity` is
excluded from the spread but still counts towards `trials`, since the search
for it did happen; a `NaN` trial is broken input and propagates; and fewer
than two finite trials among two or more searches leaves the spread
unestimable, which is reported as `NaN` rather than as an absence of
selection. `expectedMaxSharpe` propagates `NaN` rather than swallowing it.

**MAR was a twelfth of the ratio its name denotes.** `calculateMAR` divided
the arithmetic average *monthly* return by max drawdown; the canonical MAR is
annualized return over max drawdown. Anything screening on the `"mar"`
optimization metric — grid-search ranking, constraints, walk-forward
aggregation — was comparing against the usual MAR thresholds an order of
magnitude away. It is not a monotone rescaling either, so rankings could differ: over
two years, 300% return against a 50% drawdown beat 200% against 36% on the
monthly form (0.250 vs 0.231) and loses on the annualized one (2.00 vs 2.03).
Note that this makes `"mar"` and `"calmar"` coincide for full-history results,
which is what the two ratios are when computed over the same window.

### Breaking — Sharpe and Sortino are annualized from the equity curve, not from per-trade returns

Five places annualized a series holding one return per **trade** by
`sqrt(252)` — the factor for one return per *day*. The reported ratio
therefore grew with how long positions were held: the same equity path
packaged as 21-day trades scored `sqrt(21)` (over four times) higher than the
same path marked daily, and it did not move at all when the same trades were
spread over ten years instead of one. Any comparison between strategies of
different trade frequency was being made on numbers that were not comparable,
and `BacktestResult.sharpeRatio` was documented as "annualized" throughout.

Sharpe and Sortino now come from the equity curve's bar-to-bar returns,
annualized by the frequency those bars actually occurred at, which is the
canonical definition and is independent of trade packaging. Where no equity
curve exists — a result rebuilt from trades alone, or live metrics from a
trade log — the trade returns are annualized by the observed trade frequency
instead, an approximation of the same quantity rather than a different metric.

`PortfolioBacktestResult.equityCurve` changed with it. It used to step only
when a trade closed, which made it a realized-P&L curve rather than the
mark-to-market one its documentation described: every price move made while a
position was open was invisible, so a strategy that bought early and sold at
the end produced a single step no matter how violent the ride, and two paths
with the same final P&L were indistinguishable. It also ran only as far as the
last trade exit, so a portfolio that traded for a month and then sat flat for
eleven was annualized as a one-month run. The curve is now the per-bar
mark-to-market equity of each symbol merged on timestamp, covering the whole
window. Portfolio max drawdown is computed from that curve and therefore now
includes drawdowns suffered inside an open position.

Affected: `runBacktest`, `runBacktestScaled`, `batchBacktest`,
`portfolioBacktest`, `calculateRuntimeMetrics` and
`applyEquityCurveFilter`. Reported Sharpe/Sortino values change — typically
downward for anything holding positions longer than a bar. Portfolio Sharpe
changes the most: it pooled per-trade returns across symbols, measuring
cross-sectional trade dispersion rather than portfolio risk, even though a
mark-to-market portfolio equity curve was already being built alongside it.

`calculateRuntimeMetrics`'s `annualizationFactor` / `calendar` options are now
the fallback for when the trades do not span a usable stretch of time, rather
than the assumed period length.

`sortinoFromReturns` is exported alongside the existing `sharpeFromReturns` so
the pair can be computed with matching conventions.

### Breaking — variance and correlation are computed in two passes; four incremental snapshots bump their schema version

Fifteen modules derived a variance, correlation or regression slope from the
one-pass shortcuts `Σx²/n − mean²` and `n·Σxy − Σx·Σy`. Both subtract two
nearly equal large numbers whenever values are large relative to their spread,
and lose every significant digit of the result. Prices quoted in yen, won or
rupiah — and raw share volumes — sit in exactly that range, so the failures
were reachable with ordinary data, and they were not gradual:

- `bollingerBands` collapsed to zero-width bands at price ~1e8 (a false
  squeeze signal, with `percentB` pinned to its 0.5 fallback), and the error
  grew with the length of the stream because the sliding sum-of-squares was
  never recomputed. Bands no longer satisfied the documented
  `middle ± stdDev · standardDeviation()` relation.
- `olsRegression` returned a hedge ratio of −0.7 where the true slope was 0.5,
  with `rSquared` of −4.76 — a pairs trade would have hedged in the wrong
  direction while still reporting the pair as cointegrated.
- `pearsonCorrelation` returned 0 for perfectly anti-correlated series at
  large offsets, and −1.0000000000095 at ordinary price levels, outside its
  documented range.
- The incremental `standardDeviation`, `bollingerBands`, `linearRegression`
  and `historicalVolatility` disagreed with their batch counterparts (up to
  732% for standard deviation at 1e8; `rSquared` forced to 0 on 204 of 287
  bars), breaking the batch/incremental parity contract. Worse, the drifted
  running totals were serialized into snapshots, so the error survived
  save/restore.
- `volumeAnomaly` (batch and incremental) missed genuine outliers at large
  volumes: a true 3.73-sigma spike scored 0.0008.
- `linearRegression` (batch and incremental) reported a slope of 0.482 for a
  series rising by exactly 0.5 per bar at price ~1e15.

All of them now compute the mean first and accumulate squared deviations
about it. Bollinger bands are now bit-identical
to `middle ± stdDev · standardDeviation()` at every price level tested
(1e2, 1e7, 1e9).

Breaking: the incremental `standardDeviation`, `bollingerBands`,
`linearRegression` and `historicalVolatility` no longer keep running sums in
their state — the retained buffer is the only state a window needs, which is
what makes a resumed stream drift-free. Their schema versions are bumped to 2,
so snapshots taken with an earlier version are rejected with the usual
"re-warm required" error and must be re-warmed. Statistics values change
(they were wrong before) — mostly below float noise at ordinary price levels.
### Breaking — `DivergenceSignal` gains a confirmation bar; trade-signal converters emit at causal timestamps

`detectDivergence` (and `rsiDivergence` / `obvDivergence` / `macdDivergence` /
`cvdDivergence`) anchors each signal at its second pivot. A pivot is only
identifiable `swingLookback` bars after it occurs, so `time` and `secondIdx`
point at a bar that was not knowable when it printed — and it is by
construction a local price extreme. `fromDivergenceSignal` re-stamped that
time onto an actionable BUY/SELL `TradeSignal`, and the documented usage
passed `candles[s.secondIdx].close` as the entry price, so consumers were
entering at the swing extreme five bars before the divergence could be seen.

`DivergenceSignal` now carries `confirmedAt` (and `confirmedIdx`): the first
bar at which the divergence is knowable, being the later of the price and
indicator pivots plus `swingLookback`. Verified against a truncated re-run —
each signal is detectable from the prefix ending at `confirmedAt` and not one
bar earlier. `time`/`secondIdx` remain as pivot annotation (chart markers
still want the pivot), and both new fields are required, so any code
constructing a `DivergenceSignal` must supply them. A divergence whose
confirmation bar falls outside the candle array is withheld rather than
reported at the last bar — only reachable through `detectDivergence` when the
price/indicator series passed are longer than `candles`.

`fromDivergenceSignal` now stamps `time` and `id` from `confirmedAt`, keeping
the pivot time in `metadata.pivotTime`. `fromPatternSignal` had the same
problem and now stamps at the pattern's actionable bar (`confirmTime` when
confirmed, otherwise `detectableTime`), keeping the pivot in
`metadata.patternTime`. Emitted timestamps and ids therefore change for both
converters; the streaming divergence detector was already causal, so batch
and streaming now agree.

### Fixed — `runBacktestScaled` (tranches ≥ 2) now honors `fillMode` and `slTpMode`

The multi-tranche path of `runBacktestScaled` accepted `fillMode`/`slTpMode`
and recorded them in `result.settings`, but never used them:

- Entries (first and additional tranches) always filled at the signal bar's
  own close — a same-bar fill even under the default `next-bar-open`, giving
  the backtest the signal bar's close before it could have acted on it.
- Stop loss, take profit, partial take profit, and trailing stops always
  triggered on intrabar wicks and exited at the trigger price, ignoring the
  default `close-only` mode. A bar that dipped through the stop but closed
  above it stopped the position out anyway.
- The single-tranche fallback honored both modes, so semantics silently
  flipped when `tranches` went from 1 to 2, and `result.settings` misreported
  what actually ran.

The multi-tranche path now mirrors the single-entry engine: `next-bar-open`
queues entries/exits and fills them at the next bar's open, `same-bar-close`
fills at the signal bar's close; SL/TP/partial/trailing route through the
same trigger helpers as `runBacktest`, honoring `slTpMode`. With identical
options and only one tranche filling, `runBacktestScaled` now produces
trade-for-trade identical results to `runBacktest`. Scaled trades also carry
`exitReason` now (previously undefined).

Additionally, tranche additions no longer look ahead: the bar that triggers
an additional tranche evaluates its exit checks against the pre-tranche
average entry price (a `same-bar-close` tranche fill only exists from the
close, a `next-bar-open` fill from the next bar's open), so price action
from before the fill can no longer trigger take-profits computed off the
updated average. Exit checks also run before tranche additions, so a bar
that exits does not add a tranche at the same close.

A partial take profit followed by a later tranche addition also computed the
average entry price wrong: the sold shares were left inside the per-tranche
records at full weight, so the recomputed average over-weighted the old cost
basis (e.g. buy 500 @100, sell 250, add ~511 @97.9 → average reported as
~98.94 instead of the correct ~98.59), skewing subsequent SL/TP levels and
the final P&L. Tranche shares are now scaled down by the sold fraction, so
later additions average against the remaining position only.

Multi-tranche backtest results will change (honestly): entries shift to the
next bar's open under the default mode, and wick-based stop-outs disappear
under the default `close-only` mode; previous results carried same-bar
look-ahead.

### Breaking — `PatternSignal` gains causal timestamps; pattern backtest conditions no longer enter at the pivot bar

Chart-pattern detectors anchor `PatternSignal.time` at the pattern's final
structural pivot (e.g. a double bottom's second trough), but that pivot is
only identifiable `swingLookback` bars later, and breakout confirmation can
come weeks after that. The pattern backtest conditions (`patternDetected`,
`patternConfirmed`, `patternWithinBars`, `patternConfidenceAbove`,
`anyBullishPattern`, `anyBearishPattern`, and friends) matched entries
against `time`, so a backtest bought the exact double-bottom low with
knowledge of a breakout that had not happened yet — a measured ~10% per-trade
look-ahead edge on synthetic data.

- `PatternSignal` now carries `detectableTime` (required — the bar where the
  formation becomes knowable in real time: final pivot + `swingLookback`
  bars) and `confirmTime` (optional — where the breakout confirmation
  becomes knowable: the later of the breakout bar and `detectableTime`; only
  set when `confirmed` is true). All detectors (double top/bottom, head &
  shoulders, cup & handle, triangle, wedge, channel, flag/pennant, harmonics)
  populate them. Code constructing `PatternSignal` values by hand must now
  provide `detectableTime`.
- Pattern backtest conditions match against these causal timestamps instead
  of `time`: `patternDetected` fires when the formation is knowable,
  `patternConfirmed` when the breakout is knowable, and
  `patternConfidenceAbove` gates a confirmed pattern's confidence (which
  folds in breakout-bar information) on the confirmation bar.
  `patternWithinBars` looks back over actionable bars.

Backtests entering on pattern conditions will show later (honest) entries
and typically lower returns; previous results carried systematic look-ahead
bias. `PatternSignal.time` itself is unchanged, so chart rendering and
pattern-marker placement are unaffected.

### Fixed — mid-bar fills no longer monetize pre-fill price action

When a pending limit/stop order filled mid-bar, the new position's
peak/trough were seeded from the fill bar's full high/low, and same-bar
stop/take-profit/trailing checks ran against the whole bar — including price
action from before the order filled. A limit buy at 90 on a bar that spiked
to 110 first could exit the same bar via "trailing" at 104.5 (a price the
position never owned) and report an MFE of 22% instead of the real 5.6%.
Now:

- Peak/trough seed from the fill price.
- On the fill bar, position management only uses post-fill knowledge (the
  fill price and the close): profit-side triggers cap at
  `max(fillPrice, close)`, stop-side at `min(fillPrice, close)`, and the
  close is folded into peak/trough history only after the fill bar's checks
  (the known path is fill → close, so the close is not a peak the entry
  price then appears to dip below).
- From the next bar on, management is unchanged. Next-bar-open entries are
  unaffected (an open fill owns the whole bar). Exit-signal conditions still
  evaluate against the real candle — market data is not altered, only the
  position's price knowledge.

Backtests entering via limit/stop orders on wide bars will report different
(correct) same-bar exits and lower, honest MFE values.

### Fixed — limit/stop order fills no longer use future or pre-trigger prices

- **Function-based order prices now resolve against the signal candle.**
  `LimitPriceFunc`/`StopPriceFunc` are documented as deriving a level from the
  entry-signal bar (e.g. `stopAboveHigh()` = break of the signal bar's high),
  but the engine re-resolved them against every later fill-check bar. The
  level drifted bar by bar and self-referenced the bar being tested —
  `stopAboveHigh(0)` degenerated to `high >= high` and filled unconditionally,
  even in a falling market; `limitBelowClose(1)` filled in rallies that never
  touched the intended level. Prices are now frozen once at order creation
  (new `freezeOrderPrices` helper, exported for direct `tryFillOrder` users).
  All 10 price presets were affected; fixed numeric prices were always
  correct.
- **stopLimit orders no longer fill at the pre-trigger open on the bar that
  activates them.** The order goes live intra-bar at the stop trigger, so on
  the trigger bar it now fills at `max(stopPrice, open)` (long; mirrored for
  short) when within the limit, or at the limit when the bar also trades
  through it. Previously it fell straight into the resting-limit formula and
  filled at the bar's open — a price from before the order existed. Fills on
  later bars (already-activated orders) are unchanged.

Backtests using function-based prices or same-bar stopLimit activations will
report different (correct) entries; results previously carried a look-ahead
advantage.

### Fixed — per-run state no longer leaks through a shared `IndicatorCache`

- `perfectOrderPullbackEntry` / `perfectOrderPullbackSellEntry` kept a mutable
  breakdown-tracking state object on the indicators proxy under a shareable
  key, so a later `runBacktest` on the same candles + shared cache (exactly
  what grid search and walk-forward do) inherited the previous run's end
  state — producing phantom trades that a fresh-cache run does not have. The
  state now lives under a run-local key that never enters the shared cache,
  and the key includes the full option set (previously two conditions
  differing in `maType`/`collapseEps`/etc. shared one state object within a
  run).
- The engine-injected fundamentals scalars (`per`/`pbr` from the
  `fundamentals` option) leaked the same way: a later run **without**
  fundamentals on a shared cache read the previous run's last values on every
  bar, making `perBelow`/`pbrAbove`-style conditions fire when they should
  see no data. They are now run-local, like the relative-strength benchmark.
- If you write a custom condition that keeps per-run mutable state on the
  indicators object, prefix its key with `__runLocal_`: such keys are never
  read from or written to a shared `IndicatorCache`, so the state cannot
  survive into another run.

### Fixed — condition caches no longer collide across parameter values

Several backtest condition caches omitted parameters from their cache keys, so
two conditions differing only in that parameter shared one cached series —
whichever evaluated first silently poisoned the other, both within a run
(`and()`/`or()` combos) and across runs sharing an `IndicatorCache` (grid
search sweeps over the omitted parameter returned identical results for every
value). Fixed keys:

- `bollingerBreakout` / Bollinger conditions — key now includes `stdDev`
- `regimeIs` / `regimeNot` / `volatilityAbove`-family — the module-level cache
  now differentiates the full `VolatilityRegimeOptions` (previously the first
  options seen were pinned for the candles array, even across separate
  `runBacktest` calls)
- `atrPercentAbove` / `atrPercentBelow` — the module-level cache now
  differentiates `atrPeriod`
- `perfectOrderBullishConfirmed` and every other `perfectOrderEnhanced`-backed
  condition (12 sites) — keys now include `collapseEps`
- `volumeExtreme` — key now includes `threshold`
- `candleFormerBullish` / `candleFormerBearish` — the predictions cache now
  keys on the model weights identity, so mixing two trained models in one
  backtest (or reusing a cache across runs with different models) no longer
  serves the first model's predictions to the second

Sweeps over `stdDev`, `atrPeriod`, `collapseEps`, volume thresholds, or regime
options now produce genuinely distinct results per value; previously-poisoned
runs may report different (correct) numbers.

### Added — 22 scoring exports that were unreachable are now on the main entry

- The scoring module's signal-evaluator factories and pre-built signal
  definitions were not reachable from the package entry point, and there is no
  `trendcraft/scoring` subpath, so they were impossible to import even though
  the documentation referenced them. Now available from `trendcraft`:
  - Evaluator factories: `createStochOversoldEvaluator`,
    `createStochOverboughtEvaluator`, `createStochBullishCrossEvaluator`,
    `createRsiNeutralEvaluator`, `createGoldenCrossEvaluator`,
    `createDeathCrossEvaluator`, `createPerfectOrderBearishEvaluator`,
    `createPriceAboveEmaEvaluator`, `createPriceBelowEmaEvaluator`,
    `createCmfPositiveEvaluator`, `createCmfNegativeEvaluator`,
    `createBullishVolumeTrendEvaluator`, `createBearishVolumeTrendEvaluator`,
    `createHighVolumeUpCandleEvaluator`
  - Pre-built signals: `stochOversold`, `stochOverbought`,
    `goldenCross50200`, `priceAboveEma20`, `pullbackEntry20`, `cmfPositive`,
    `bullishVolumeTrend`, `highVolumeUpCandle`

### Fixed — `highestLowest` now honors the `source` option

- `highestLowest(candles, { period, source })` previously ignored `source` and
  always computed the highest from candle highs and the lowest from candle
  lows. Passing `source: "close"` now computes both extremes from that field,
  e.g. close-based ranges for breakout logic. Omitting `source` keeps the
  previous high/low behavior. The option also widened from
  `"high" | "low" | "close"` to the full `PriceSource` union (adding `open`,
  `hl2`, `hlc3`, `ohlc4`, `volume`), matching other source-accepting
  indicators.

### Changed — robustness parameter sensitivity uses random perturbation samples

- `calculateRobustnessScore` now honors `RobustnessOptions.perturbationSamples`
  (default: 10), which was previously declared and documented but never read.
  The Parameter Sensitivity dimension draws that many random parameter sets
  within the perturbation neighborhood (seeded via `options.seed`) and
  backtests each, instead of grid-searching the narrowed ranges with the
  original step sizes. Sensitivity scores may differ from previous releases;
  the sample count is now independent of the ranges' steps, which removes the
  degenerate "Insufficient parameter combinations" case that occurred when the
  narrowed ranges contained fewer than 3 grid points.

### Breaking — removed option keys that were never read

- **`ScreeningOptions.concurrency`** — `runScreening` is fully synchronous;
  the documented "max concurrent file processing" never existed.
- **`CandleFormerTrainOptions.temperature`** — softmax temperature is an
  inference-time parameter; setting it at training time never had any effect.
  Use `CandleFormerOptions.temperature` (the `candleFormer` indicator option),
  which is wired.
- **`ParseFundamentalsOptions.encoding`** — `parseFundamentals` takes an
  already-decoded string, so the option could never influence decoding. Decode
  the CSV content before calling.

  None of these keys ever changed behavior, so removing them cannot change
  results — but code that sets them will now fail to type-check; delete the
  key at the call site.

### Fixed — documentation: streaming imports and a stale helper reference

- The API docs imported streaming exports from a `trendcraft/streaming` subpath
  that was never published — those imports failed to resolve. Streaming exports
  are reached through the `streaming` namespace of the main entry; the docs now
  use `import { streaming } from "trendcraft"` accordingly.
- Removed a leftover `setBenchmark(...)` reference from the docs (the helper was
  removed; use the `benchmark` backtest option).

### Added — `benchmark` backtest option for Relative Strength

- **`runBacktest` now accepts a `benchmark` option** carrying the benchmark
  candles (e.g. S&P 500, Nikkei 225). This is the supported, ergonomic way to
  supply the reference series that Relative Strength conditions (`rsAbove`,
  `rsRising`, `rsRatingAbove`, `outperformanceAbove`, …) compare against:

  ```ts
  runBacktest(candles, rsAbove(1.0), rsBelow(0.9), {
    capital: 1_000_000,
    benchmark: sp500Candles,
  });
  ```

  Previously there was no working public path — the documented `setup:` callback
  was never a real option and never took effect. The benchmark is a per-run
  input (not a candle-derived value), so pass it on every run that uses RS
  conditions; the derived RS series is still cached and reused across runs that
  share an `IndicatorCache`, the same candles, and the same benchmark.
- The option flows through every backtest entry point: `runBacktestScaled`
  (including the multi-tranche path, which previously had no way to receive a
  benchmark), `batchBacktest`, and `portfolioBacktest` (one benchmark shared by
  all symbols).

### Fixed — benchmark/shared-cache correctness for Relative Strength

- The benchmark is now treated as a run-local input and is never stored in a
  shared `IndicatorCache`. Reusing one cache across runs with the same candles no
  longer lets a benchmark supplied on an earlier run leak into a later run that
  omits it (which previously made RS conditions trade when they should evaluate
  `false`, leaving results order-dependent).
- The cached RS series key now includes the benchmark identity, so reusing one
  cache across runs that share the same candles but use **different** benchmarks
  no longer returns RS data computed against the previous benchmark. Runs that
  share a benchmark still hit the cache as before.

### Breaking — removed `setBenchmark` helper

- **`setBenchmark(indicators, benchmark)` has been removed.** It only mutated an
  indicators object and never reached a backtest run on its own (the documented
  `setup:` callback it was paired with does not exist). Use the new `benchmark`
  backtest option instead. `BENCHMARK_CACHE_KEY` remains exported as the
  indicators-object slot for advanced callers that evaluate RS conditions
  directly against a hand-built indicators object.

### Added — MTF conditions in screening

- **`screenStock` / `screenStockSafe` / `screenStockSeries` accept an
  `mtfTimeframes` option** (and `runScreening` via `ScreeningOptions`), so
  multi-timeframe conditions (`weeklyRsiAbove`, `mtfPriceAboveSma`, `mtfUptrend`,
  …) can now be used in a screen. Without it, MTF conditions cannot evaluate and
  resolve to `false` (with a warning), as before.
- Screening builds the MTF context exactly like the backtest engine — same
  resampling and same closed-bar alignment — so a screen and a backtest see
  identical higher-timeframe data. New `ScreenStockOptions` /
  `ScreenStockSeriesOptions` types are exported.
- The MTF context now registers each timeframe under all of its interchangeable
  spellings, so a condition built with an alias (e.g. `weeklyRsiAbove`, which
  looks up `"weekly"`) resolves against a context requested with the canonical
  form (`mtfTimeframes: ["1w"]`) and vice versa, instead of silently evaluating
  `false`. This applies everywhere the shared MTF setup is used (backtest engine,
  scaled-entry, screening).

### Fixed — MTF look-ahead bias (behavior change)

- **Multi-timeframe conditions no longer see the forming higher-timeframe
  candle.** The base→higher-timeframe index map pointed each base bar at the
  higher-timeframe candle *containing* it, but a resampled candle carries the
  whole period's OHLC (built from bars still in the future relative to a base bar
  mid-period), so e.g. on Monday a `weekly` condition could already read that
  week's Friday close. The map now points at the last **closed** higher-timeframe
  candle (`-1` until one has closed), matching the established convention that a
  higher-timeframe bar becomes visible only after it closes.
- This is a correctness fix that **changes existing MTF backtest results**: MTF
  conditions (`weeklyRsiAbove`, `mtfPriceAboveSma`, `mtfUptrend`, …) now evaluate
  against the prior completed higher-timeframe bar and return `false` early in
  the series until the first higher-timeframe bar has closed. `getMtfCandle` /
  `getCurrentMtfIndicatorValue` return `null` during that initial window.
- Streaming MTF (`createStreamingMtf`) was already correct — it only feeds closed
  candles to indicators and builds the in-progress bar incrementally from bars
  already seen — and is unchanged.

### Added — time-series screening

- **`screenStockSeries(ticker, candles, criteria)`** — screens a stock across
  every bar of its history, returning the entry/exit signal as of each bar,
  rather than only the latest bar like `screenStock`. Useful for finding *when* a
  stock first matched a screen, backtesting a screen, or screening as of a past
  date (`result.points[i]`). Returns `{ ticker, points }` with one
  `ScreeningSeriesPoint` (`index`, `time`, `close`, `entrySignal`, `exitSignal`)
  per candle.
- It evaluates each bar with the same per-bar condition evaluator the backtest
  engine uses, so its latest-bar result matches `screenStock` and its per-bar
  results match what a backtest sees. Indicators are computed once over the full
  series; as with backtesting, that is point-in-time correct for causal
  indicators but can look ahead near the right edge for non-causal ones
  (forward-displaced Ichimoku spans, swing points that need future bars).

### Added — warmup detection helpers

- **`firstValidIndex(series)` / `warmupBars(series)` / `trimWarmup(series)`** —
  series utilities that report (or strip) an indicator's warmup region by reading
  the actual output: the index of the first valid value, the count of leading
  warmup placeholders, and the series with that region removed. The warmup is
  derived from the output rather than a hand-maintained per-indicator formula,
  so it stays correct for option-dependent
  warmups (e.g. `sma({ period })`) without drifting from the implementations.
- For scalar `number | null` series (moving averages, RSI, ATR, …) a warmup bar
  is simply `null`/non-finite, which is the default. Object-valued outputs have
  no reliable generic warmup rule — a null field can mean "warming up" (Bollinger
  Bands) or a normal state (`swingPoints` between swings), and some use non-null
  sentinels while warming up — so the typed overloads **require an explicit
  validity predicate** for non-scalar series (e.g.
  `firstValidIndex(macd(c), (v) => v.macd !== null)`), making the per-indicator
  semantics the caller's choice instead of an unsafe guess.

### Added — S/R zone clustering multi-restart

- **`srZones()` / `srZonesSeries()` accept a `restarts` option** (default `1`):
  K-means is only locally optimal, so the clustering can settle in a worse
  arrangement depending on its initialization. With `restarts > 1` the algorithm
  runs that many initializations and keeps the lowest-inertia (within-cluster sum
  of squares) result. Restart 0 always uses the existing deterministic
  k-means++ seeding, so `restarts: 1` reproduces previous results exactly and any
  higher value can only match or improve on them — never degrade.
- Extra restarts use randomized D²-weighted k-means++ seeding driven by a seeded
  PRNG, controlled by the new `seed` option (default `42`); results stay fully
  deterministic for a given seed.

### Added — hidden (continuation) divergence

- **`detectDivergence()` now detects hidden divergence** in addition to regular
  divergence, selected via the new `DivergenceOptions.kinds` option. Hidden
  divergence is a continuation signal: hidden bullish is a price higher low
  against an indicator lower low; hidden bearish is a price lower high against an
  indicator higher high (the mirror of the regular/reversal forms).
- Every `DivergenceSignal` now carries a `kind: "regular" | "hidden"` field
  alongside its directional `type`. `kinds` defaults to `["regular"]`, so
  existing callers keep getting reversal signals only; pass
  `["regular", "hidden"]` (or `["hidden"]`) to opt into continuation signals.
  The `obvDivergence` / `rsiDivergence` / `macdDivergence` / `cvdDivergence`
  wrappers forward the option unchanged.
- New `DivergenceClass` type export.

### Added — event study: `eventStudy()`

- **`eventStudy(candles, events, options?)`** — measures whether a pattern
  detector's firings carry predictive power, via the conditional-vs-
  unconditional forward-return comparison of Lo, Mamaysky & Wang (2000) within
  the abnormal-return / AAR framework of MacKinlay (1997) and Brown & Warner
  (1985). `events` is a list of event bar timestamps (epoch ms, matching
  `candle.time`) or a `Series<boolean>` whose `true` entries mark events, so the
  output of any detector maps in with a `.filter(...).map(p => p.time)`.
- Per horizon it reports `n`, mean / median / abnormal-mean (AAR) forward
  return, sample std, a cross-sectional t-test, a deterministic **pseudo-event
  bootstrap** p-value (the non-parametric workhorse), a hit rate with a binomial
  test, and distribution shape (skewness, excess kurtosis, percentiles).
  Bootstrap p-values are Benjamini-Hochberg adjusted across the horizons.
- Default baseline is **mean-adjusted** (subtract the unconditional mean forward
  return); `"raw"` tests against zero. The bootstrap is seeded (default 42) so
  results are reproducible. `minSeparation` thins overlapping events and
  `overlappingEvents` flags the non-independence they cause.
- New shared statistics primitives on `core/statistics`: `normalCdf`,
  `skewness`, `kurtosis`.

### Added — first-class equity curve on `BacktestResult`

- **`BacktestResult.equityCurve`** — `runBacktest` now emits the mark-to-market
  account equity at each candle's close, aligned index-for-index with the
  candles (`equityCurve[0]` is the starting capital, `equityCurve.length ===
  candles.length`). Equity is `cash + position claim − loan`, signed by
  direction, matching the engine's own margin-equity accounting. This is a
  faithful curve: it tracks an open position's unrealized P&L and realizes each
  partial exit / scale-out leg correctly.

### Fixed

- **Daily-returns-based metrics are now faithful for shorts and partial
  exits.** The returns underlying `report()`, `backtestByRegime()` and the
  optimization metrics were reconstructed from trade records, which (a) marked
  open positions long-only — so a profitable short showed interim losses — and
  (b) treated the first partial exit as closing the whole position, dropping the
  P&L of every later scale-out leg. These metrics now derive from the engine's
  `equityCurve` when present, which handles direction, partials and margin
  correctly. The from-trades reconstruction remains as a fallback for hand-built
  results and was itself corrected to respect trade direction.

### Added — regime-conditioned attribution: `backtestByRegime()`

- **`backtestByRegime(result, { candles, regimes, ... })`** — attributes a
  backtest's performance to the market regime active on each bar. Returns a
  per-regime performance table (bars, share of period, total/annualised
  return, annualised volatility, Sharpe, regime-local max drawdown, win rate,
  and an entry-attributed trade count) plus the empirical regime transition
  matrix. `regimes` is a per-bar label series aligned to `candles` — the
  output of `hmmRegimes(candles)` satisfies it directly, but any per-bar
  `{ regime, label }` source works.
- Attribution is **bar/return-level** (each daily return is assigned to the
  regime of the bar it is realised on, the convention shared across the quant
  ecosystem), so a position held across a regime change has its P&L split
  across regimes. The per-regime `tradeCount` is a separate trade-level view,
  counted by the regime at trade entry.
- The transition matrix is **row-stochastic** (`matrix[from][to]`, each row
  summing to 1, the diagonal being regime persistence) and is returned with a
  parallel `counts` matrix so small-sample cells are visible.
- Documented caveats: regime labels from a full-sequence (smoothed/Viterbi)
  fit embed look-ahead bias, making the table descriptive rather than
  tradeable; and per-regime ratios from few `bars` are unreliable.

### Added — tearsheet metrics and `report()`

- **Return-distribution metrics** operating on a periodic-returns array
  (fractions): `omegaRatio`, `tailRatio`, `gainToPainRatio`,
  `commonSenseRatio`, `cpcIndex`, plus the building blocks
  `profitFactorFromReturns`, `winRateFromReturns`, `payoffRatioFromReturns`
  and the `percentileLinear` helper. Definitions follow the established quant
  convention: undefined ratios (zero/empty denominator) return `NaN`, except
  the returns-based profit factor, which returns `Infinity` when there are
  gains but no losses (and so can propagate into `commonSenseRatio`).
  Percentiles use linear interpolation and rolling deviations use the sample
  estimator (ddof = 1).
- **Rolling metrics**: `rollingSharpe` and `rollingVolatility` over a trailing
  window (default 126 periods), returning arrays aligned index-for-index with
  the input (leading `window - 1` entries are `NaN`). Sharpe is annualised by
  `sqrt(periodsPerYear)`; volatility always is. `sharpeFromReturns` exposes the
  scalar annualised Sharpe kernel they (and the per-regime attribution) share.
- **`captureRatios(returns, benchmark, periodsPerYear?)`** — up/down capture
  versus a benchmark, dividing the strategy's geometric annualised return by
  the benchmark's over the periods where the benchmark is strictly up or down.
- **`report(result, { candles, ... })`** — a single aggregated tearsheet
  object combining the engine's headline statistics (return, CAGR, Sharpe,
  Sortino, Calmar, max drawdown, profit factor, win rate) with the
  distribution metrics, Ulcer Index / Ulcer Performance Index, optional
  capture ratios, the drawdown summary, and the daily equity, underwater and
  rolling series. The distribution and rolling figures are computed from the
  daily equity returns reconstructed from `candles`.

### Added — overfitting defense: PBO (CSCV), purged walk-forward, MinTRL

- **`pbo(returnsMatrix, { blocks, metric })`** — Probability of Backtest
  Overfitting via Combinatorially Symmetric Cross-Validation (Bailey,
  Borwein, López de Prado & Zhu). Takes a T×N matrix of per-period returns
  (N parameter combinations over T periods), evaluates all C(S, S/2)
  in-sample/out-of-sample block splits, and reports how often the IS-best
  configuration ranks below the OOS median (λ < 0, the canonical CSCV
  criterion; ties take the average rank so an exactly-median winner is
  neutral, not overfit). PBO ≥ 0.5 means parameter selection is no better
  than chance out of sample. `pboSafe` variant included. Building the matrix is the caller's
  responsibility for now (a grid-search adapter is planned); the default
  ranking metric is the newly exported `perReturnSharpe`.
- **`purgeBars` option on `walkForwardAnalysis` / `anchoredWalkForwardAnalysis`**
  — excludes the last N bars between each training window and its test
  window, so indicator lookbacks and multi-bar exit labels cannot leak
  in-sample information across the boundary. Size it to the longest
  indicator period or holding horizon the strategy uses. Default 0
  (legacy adjacent windows). An embargo after the test window is a
  combinatorial-split concept and intentionally not part of causal
  walk-forward.
- **`minTrackRecordLength(sharpe, benchmark?, confidence?, skew?, kurt?)`**
  — the exact inverse of `probabilisticSharpe`: the shortest number of
  return observations before the observed Sharpe is statistically
  distinguishable from the benchmark at the given confidence. Returns
  `Infinity` when there is no edge to establish.

### Fixed — leveraged backtests now repay the margin loan on position close

`runBacktest` with a `margin` config credited the full exit proceeds —
including the loan-funded notional — back to capital without ever deducting
the borrowed principal, overstating final capital by roughly the borrowed
amount (e.g. 1M capital at 2x leverage on a +20% trade reported 2.4M instead
of 1.4M). The borrowed principal is now repaid proportionally as the position
unwinds (full exits, partial take profits, scale-outs, margin-call
liquidations, and end-of-data closes), and margin interest is settled against
the outstanding loan before repayment.

Margin-call detection was also broken: the equity check passed the entry
notional instead of remaining cash into the margin-ratio computation, so the
ratio could effectively never fall below maintenance. The check now uses
cash + position claim − loan, and is direction-aware
(`updateMarginState` gained optional `direction` / `entryValue` params): a
short's equity rises as the price falls — proceeds plus unrealized P&L —
so profitable shorts are no longer at risk of being liquidated while losing
shorts breach maintenance correctly, and `marginCallAction: "liquidate"`
actually triggers.

`marginCallAction: "reduceToMaintenance"` is now implemented (it was
accepted by the config type but did nothing): on a maintenance breach the
engine sells just enough of the position — a fair-value partial close with
`exitReason: "marginCall"` — to restore the margin ratio to the maintenance
level, repaying the loan proportionally; if equity is exhausted it falls
back to full liquidation.

Margin interest is now charged per repaid tranche: partial take profits and
scale-outs settle interest on the repaid portion for exactly the days it
was outstanding, instead of the final close charging only the residual
loan. Settled interest also no longer inflates `accumulatedInterest` (which
the equity check subtracts as *unpaid* interest — recording paid charges
there double-counted them against equity). Leveraged results (final
capital, drawdowns, Sharpe) will be lower — and correct — after these
fixes; unlevered backtests are unaffected. The `repayLoan` helper is
exported alongside the other margin utilities.

### Added — position sizing wired into the backtest engine (`sizing` option)

`runBacktest` now accepts a `sizing` option (`BacktestSizingConfig`) that
sizes every entry instead of always deploying full capital:

```ts
runBacktest(candles, entry, exit, {
  capital: 1_000_000,
  stopLoss: 5,
  sizing: { method: "risk-based", riskPercent: 1 },
});
```

Methods — mirroring the streaming `PositionSizingConfig` so a strategy sizes
identically in backtest and live contexts:

- `full-capital` (default, the previous behavior)
- `fixed-fractional` — a fixed percentage of current equity per entry
- `risk-based` — risk `riskPercent` of equity against the configured stop
  (`stopLoss` percent, or `atrRisk.atrStopMultiplier`); falls back to
  full-capital when no stop is configured
- `atr-based` — risk against an ATR-implied stop distance
  (`atrValue × atrMultiplier`); entries are skipped during ATR warmup
- `kelly` — Kelly criterion from user-supplied `winRate` / `winLossRatio`
  (half-Kelly by default, capped at 25%); entries are skipped when there is
  no positive edge
- `custom` — per-entry callback receiving a `BacktestSizingContext` (current
  equity, entry price, proposed full-capital shares, ATR, closed trades so
  far); return the desired share count, or 0 to skip

All sized methods compute their risk on current (compounding) cash equity
and are clamped to available buying power — so with `margin` configured,
`risk-based` / `atr-based` entries can deploy leveraged notional up to the
buying-power cap. Shares stay fractional, and sizing composes with
`volumeConstraint` (the tighter limit wins). The full sizing config is
recorded in `result.settings.sizing` for reproducibility (the `custom`
variant as `{ method: "custom" }` only).

Strategy JSON gains an optional `backtest.sizing` field (the JSON-safe
subset, `BacktestSizingConfigJSON` — every method except `custom`), loaded by
`loadStrategy`. `portfolioBacktest` picks sizing up through
`tradeOptions.sizing`; its never-wired `positionSizing` field is now marked
deprecated in favor of that path.

## [0.4.0] - 2026-06-09

### Breaking — `dmiBullish` / `dmiBearish` ADX param renamed `minAdx` → `threshold`

The backtest `dmiBullish(threshold, period)` / `dmiBearish(threshold, period)`
conditions renamed their first parameter from `minAdx` to `threshold` and
raised its default from `20` to `25` (Wilder's strong-trend level). This aligns
them with the streaming registry, the shared `adxStrong` condition, and the
direct factory signatures — the ADX threshold now has one name and one default
everywhere. A persisted StrategyJSON leaf `{ "name": "dmiBullish", "params": {
"minAdx": 30 } }` must be updated to `{ "params": { "threshold": 30 } }`; an
unrecognized `minAdx` is otherwise ignored and the new default (25) applies.

### Fixed — backtest ↔ streaming registry parity for shared condition params

Conditions registered under the same name in both registries had drifted on
portability-relevant param schema, so a portable StrategyJSON behaved
differently per registry. Reconciled: `cmfAbove` / `cmfBelow` `threshold`
default (now `0`, the CMF zero-line, on both), `priceDroppedAtr` `multiplier`
default (now `2.0` on both), `atrPercentAbove` `threshold` default (now the
shared `DEFAULT_ATR_THRESHOLD` constant on both), `atrPercentBelow` `threshold`
(backtest now defaults it to `1.0` instead of requiring it), and
`bollingerBreakout` / `bollingerTouch` `band` (streaming now defaults to
`"lower"` instead of requiring it). A new parity test fails CI on any future
shared-param drift between the two registries.

The condition factories behind these entries were aligned with the reconciled
defaults so a directly-constructed condition and a registry-hydrated one behave
identically when a param is omitted: the streaming `cmfAbove` / `cmfBelow`
(`0`), `priceDroppedAtr` (`2.0`), `atrPercentAbove` (`DEFAULT_ATR_THRESHOLD`),
`rsiBelow` (`30`) / `rsiAbove` (`70`) factories now carry those defaults; the
backtest `atrPercentBelow` factory defaults `threshold` to `1.0` instead of
requiring it; and the streaming and backtest `bollingerBreakout` /
`bollingerTouch` factories default `band` to `"lower"` instead of requiring it.

### Fixed — volume-constrained partial fills no longer erase un-deployed capital

`runBacktest` with a `volumeConstraint` (and the default `partialFill: true`)
zeroed `currentCapital` on entry regardless of how many shares actually filled.
For a partial fill the cost basis is only the deployed notional, so the
un-deployed cash was erased from equity and never credited back on exit — on a
flat market a constrained backtest reported a ~99.9% phantom loss. Only the
filled notional + commission is now deducted; full (unconstrained) fills are
unchanged.

### Fixed — walk-forward analysis aggregates the `mar` metric

`calculateAggregateMetrics` omitted `"mar"` from its metric list, so
`walkForwardAnalysis(..., { metric: "mar" })` left the aggregate `mar`
undefined, collapsing `stabilityRatio` to 0 and forcing the pessimistic
recommendation regardless of true out-of-sample performance.

### Fixed — live `PositionTracker` equity/drawdown for short positions

`updateUnrealized` used a long-only equity formula, so an open short's equity
(and therefore `peakEquity` / `maxDrawdownPercent`) moved the wrong way with
price — a winning short looked like a losing one mid-trade, firing phantom-loss
drawdown stops. Equity is now direction-agnostic (`cash + entryPrice·shares +
unrealizedPnl`).

### Fixed — NaN / divide-by-zero guards in relative-strength, Pareto, and stress-test

`rankByRS` returned `NaN` percentile for a single-symbol input; `benchmarkRS`
returned `NaN` `rsRating` for a degenerate `rankingLookback`; `paretoOptimization`
let NaN objective metrics (calmar / mar / recoveryFactor on zero-drawdown data)
pollute the front; and `stressTest`'s CVaR dropped the VaR observation from its
tail (off-by-one). All four are now guarded.

### Fixed — sloped Head & Shoulders neckline breakout + RSI registry default drift

`findNecklineBreakIndex` projected a sloped neckline from the wrong anchor, so
the breakout threshold was mis-placed (false confirmations on down-sloping
necklines, suppressed breaks on up-sloping ones); flat necklines were
unaffected. Separately, the streaming registry marked `rsiBelow` / `rsiAbove`
`threshold` as required while the backtest registry defaulted it, so a portable
StrategyJSON omitting `threshold` validated differently per registry — the
streaming entries now share the same default.

### Added — `extractTradeReturns` re-exported from the package root

`extractTradeReturns` is now exported from `trendcraft` (it was only on the
`optimization` barrel), so the documented `deflatedSharpeFromReturns` example —
`extractTradeReturns(result)` — no longer throws at runtime.

### Added — incremental price / SMC factories

Five batch indicators gained streaming counterparts, exposed on the
`incremental` barrel: `createAutoTrendLine`, `createChannelLine`,
`createFibonacciExtension`, `createFibonacciRetracement` (price), and
`createLiquiditySweep` (SMC). Each maintains running state across `next()`
calls instead of recomputing over the full candle history.

### Added — `getIndicatorPreset(kind)` + `alwaysTrue` / `alwaysFalse` conditions

`getIndicatorPreset(kind)` resolves a manifest kind (long name or short
key) to its `IndicatorPreset`, returning `undefined` when the kind has no
preset. The `alwaysTrue` / `alwaysFalse` backtest conditions provide
constant-truth leaves for composing or disabling strategy branches.

### Added — Schaff Trend Cycle `factor` option; T3 `vFactor` exposed in presets

`schaffTrendCycle` gains a `factor` option (default `0.5`, validated to
`(0, 1]`) controlling the smoothing of both stochastic passes. Separately,
T3's existing `vFactor` volume-factor option is now surfaced in the
streaming presets — `livePresets.t3` and `indicatorPresets.t3.paramSchema`
expose `vFactor` (default `0.7`) so hosts can drive it from the UI, and the
snapshot name now incorporates it (`t3_<period>_<vFactor>`).

### Added — optimizer cross-parameter constraints (`validateParams` + `paramFilter`)

The grid-search engine can now reject structurally-invalid parameter
combinations *before* backtesting them. `GridSearchOptions` and `WalkForwardOptions`
gain a `paramFilter?: (params) => boolean`; combinations it rejects never
run, never enter `results`, and don't count toward `validCombinations`
(distinct from metric `constraints`, which filter *after* backtesting on
realized metrics).

Condition registry entries gain an optional
`validateParams?: (params) => boolean` for cross-field invariants no
per-field range can express — `goldenCross` / `deadCross` /
`validatedGoldenCross` / `validatedDeadCross` now declare
`shortPeriod < longPeriod`. `gridSearchFromJSON` and
`walkForwardAnalysisFromJSON` automatically build a `paramFilter` from the
strategy's leaves and their registered `validateParams` (AND-composed with
any caller-supplied `paramFilter`), so an inverted-cross combo can neither
appear in grid results nor be chosen as a walk-forward window's best
parameters. Walk-forward's no-valid-combination fallback honors the same
filter rather than defaulting to raw range minima.

### Added — `walkForwardAnalysisFromJSON` (JSON-first rolling walk-forward)

Sibling of `gridSearchFromJSON` for rolling walk-forward analysis. Drives
`walkForwardAnalysis` directly from a `StrategyJSON` plus path-addressed
`PathParameterRange[]`, so callers no longer have to hand-write a
`StrategyFactory` to walk-forward a JSON strategy. Per-period `bestParams`
keys are paths (e.g. `"entry.0.shortPeriod"`), matching
`gridSearchFromJSON`, so a window's optimized params plug straight back
into `applyParamOverrides`. `walkForwardAnalysisFromJSONSafe` returns a
`Result` (range-path errors → `INVALID_PARAMETER`, oversized grid →
`TOO_MANY_COMBINATIONS`, too-short slice → `INSUFFICIENT_DATA`).

Covers rolling walk-forward only; anchored walk-forward runs a
condition-combination search rather than a parameter sweep and does not
share this shape.

Internally, the shared JSON→factory translation (path validation, factory
construction, range conversion, error classification) is now factored into
`optimization/strategy-json-factory.ts`, which both `gridSearchFromJSON`
and `walkForwardAnalysisFromJSON` delegate to, so the two entry points
cannot drift on validation rules.

### Changed — Monte Carlo: bootstrap resampling by default + downside-risk summary (replaces p-value)

`runMonteCarloSimulation` gains a `method?: "shuffle" | "bootstrap"`
option and now defaults to **`"bootstrap"`** (was an unconditional
order shuffle). Bootstrap draws N trades with replacement, so total
return, Sharpe, and profit factor vary across simulations — the basis
for outcome-uncertainty and probability-of-loss estimates. The previous
behaviour is still available as `method: "shuffle"` for sequence-risk
analysis, where only the path-dependent max drawdown varies.

Bootstrap (with replacement) answers "how reliable is this edge?", and
order shuffling is the narrower sequence-risk test.

The result's significance fields are replaced by a **downside-risk
summary measured directly on the resampled outcomes**. The previous
`pValue` / `assessment.isSignificant` shape forced a binary
significance verdict (a permutation-test concept) onto a resampling
distribution and compared mismatched Sharpe formulas. In its place
`MonteCarloResult.downside` reports `probProfit`, `probLoss`,
`riskOfRuin` (the fraction of simulations whose path-dependent max
drawdown reaches a configurable `ruinThreshold`, default 50%), and the
`ruinThreshold` used. `runMonteCarloSimulation` accepts a matching
`ruinThreshold?: number` option. `assessment` keeps a method-aware,
human-readable `reason` and the `confidenceLevel` but no longer carries
`isSignificant`. `summarizeMonteCarloResult` returns `{ probProfit,
probLoss, riskOfRuin, expectedSharpe, sharpe95CI, originalSharpe }`.
`originalResult` is unchanged (still the backtest's reported metrics).

### Added — Robustness helpers: walk-forward efficiency, stitched OOS equity, Deflated Sharpe

- **`wfeRatio(result)`** — Pardo's Walk-Forward Efficiency: the average
  per-period ratio of annualized out-of-sample to annualized in-sample
  return. Both windows are annualized over their calendar span before
  the ratio, periods with non-positive in-sample return are skipped, and
  the result is `NaN` when none qualify. Uncapped, so a strategy that
  beats its optimization out-of-sample scores above 1.0. Pardo treats
  ≥ 0.5 as the threshold for a robust (rather than curve-fit) strategy.
- **`stitchOosEquity(result, initialCapital?)`** — stitches every
  walk-forward period's out-of-sample trades into one continuous equity
  curve, one point per trade (plus a leading anchor). A finer-grained
  companion to the period-granularity `getOutOfSampleEquityCurve`.
- **`deflatedSharpe(params)`** / **`deflatedSharpeFromReturns(returns,
  trialSharpes)`** — Deflated Sharpe Ratio (Bailey & López de Prado
  2014): the probability the true Sharpe is positive after correcting
  for selection bias across `N` trials, non-normality (skew / kurtosis),
  and sample length. Building blocks `probabilisticSharpe(...)` (PSR) and
  `expectedMaxSharpe(trials, variance)` (the SR0 selection benchmark) are
  exported too. All Sharpe inputs are per-return (non-annualized).

### Added — `listTunables(strategy)` for numeric parameter introspection

Walks a `StrategyJSON`'s entry / exit conditions and emits one `Tunable`
per numeric registry-declared parameter, with its range and type, so a
search grid or a settings form can be built without knowing the condition
types.

Each `Tunable.key` follows the canonical `<bucket>.<leafIndex>.<paramName>`
path syntax so the result feeds `gridSearchFromJSON` without
translation. The full registry `ParamDef` is attached as `schema` so
callers can read `min` / `max` / `default` / `integer` / `precision` /
`suggestedMin` / `suggestedMax` directly. There is **no** heuristic on
top — integer / continuous typing is read from the explicit
`schema.integer` annotation, so optimizers and UIs read it instead of
guessing from the default value.

Conditions whose registry entry is missing or whose params are all
non-numeric are silently skipped, so a strategy with `alwaysTrue` /
`alwaysFalse` returns `[]`. Defaults to `backtestRegistry`.

Also adds `ParamDef.tunable?: boolean` so registry entries can opt out
of enumeration when they declare `type: "number"` for compactness but
the runtime value is non-scalar — applied internally to the Perfect
Order `periods` param (consumed as `number[]`).

### Added — `getIndicatorPresetKey(kind)` for manifest-kind → preset-key resolution

Forward sibling of `getIndicatorPreset(kind)`: returns the preset's
short key (`"bb"`) when given either the manifest's canonical long name
(`"bollingerBands"`) or the short key itself. Returns `undefined` when
the kind has no preset (regime classifiers, smc events).

Typical use is bridging manifest output to chart-side APIs that key on
the short name, e.g. `connectIndicators({ presets }).add(key, ...)`.
Hosts that previously did their own reverse scan over `indicatorPresets`
can drop that and read directly from the canonical alias table.

Both helpers share the same `KIND_ALIASES` table internally, so they
cannot drift on which kind maps where.

### Added — Extended `BacktestResult` metrics (Sortino, Calmar, CAGR, Expectancy, Exposure, per-trade aggregates)

`BacktestResult` gains **eleven** new fields filled in by every call to
`runBacktest` / `runScaledEntryBacktest`:

- `sortinoRatio` — like Sharpe but divides by *downside* deviation
  only, so upside volatility no longer penalizes the score. `0` when
  there are no negative returns. Annualized with `sqrt(252)` to match
  Sharpe's convention.
- `calmarRatio` — `cagrPercent / maxDrawdown`: "return per unit of pain". `0` when `maxDrawdown` is zero.
- `cagrPercent` — compound annual growth rate, computed from the
  candle span (first bar time → last bar time). Replaces having to
  guess at "what's my actual annualized return" from
  `totalReturnPercent` + holding period.
- `expectancyPercent` — average of `trade.returnPercent` across all
  trades. Equivalent to `(winRate × avgWin) − (lossRate × avgLoss)`.
  Positive = strategy is profitable per trade on average; the
  canonical "is this an edge?" check.
- `exposurePercent` — total holding time divided by the candle span.
  A Sharpe of 2 at 10% exposure is materially different from a
  Sharpe of 2 at 100% exposure; this surfaces that distinction.
  **Computed via merged `(entryTime, exitTime)` intervals** so
  scale-out / partial-exit strategies (which emit several `Trade`
  records that share an entry time) report the actual time-in-market
  rather than the naive `sum(holdingDays)` that would double-count.
- `avgWinPercent` / `avgLossPercent` — average % return of winning /
  losing trades. `avgLossPercent` is reported as a positive number
  ("how much did the average loser lose").
- `largestWinPercent` / `largestLossPercent` — best / worst single-
  trade return, same positive-for-loss convention.
- `firstBarTime` / `lastBarTime` — the candle span the backtest ran
  over (epoch ms). Stored so derived analyses (equity-curve filter,
  slicing, post-hoc annualization) can recompute time-based metrics
  without re-supplying the window.

The metric math is consolidated into a single
`computeExtendedMetrics(...)` helper exported from
`backtest/engine-utils.ts`, used by every `BacktestResult`
construction site — the main `runBacktest` engine, the scaled-entry
engine, and `meta-strategy/equity-curve.ts:rebuildResult` (which
filters trades and recomputes metrics against the same candle
window).

`calculateStats` and `emptyResult` (internal) gained an optional
`span` parameter (`{ firstTime, lastTime }`). Engines that have
candle data pass it automatically so CAGR / exposure are accurate.
External consumers wrapping `calculateStats` directly get `0` for
those metrics if they don't supply `span` — back-compatible.

All new fields default to `0` in `emptyResult` and round to 2 decimal
places. No existing field semantics change. **Type-level note:**
because the new fields are required on `BacktestResult`, external
code that *constructs* this type (e.g. test fixtures, mock results)
must supply the new properties. Reading code is unaffected.

### Breaking — Indicator State Contract (`getState` / `fromState` wire format)

Every incremental indicator (`createSma`, `createEma`, `createMacd`,
… — all ~94 of them) now exchanges state through a versioned
envelope instead of a bare state object:

```ts
type IndicatorSnapshot<TState> = {
  meta: {
    version: number;                  // per-indicator schema version
    indicator: string;                // "sma" | "ema" | … runtime guard
    params: Record<string, unknown>;  // params captured at snapshot time
  };
  state: TState;                       // indicator-specific state
};
```

- `getState()` now returns `IndicatorSnapshot<TState>` (previously
  the bare `TState`).
- `createXxx(options, { fromState })` now expects an
  `IndicatorSnapshot<TState>` for `fromState` (previously the bare
  `TState`).

**Pre-0.4.0 snapshots cannot be resumed.** They have no `meta`
field; `fromState` detects this and throws
`<indicator>: incompatible snapshot, re-warm required`. The fix is
to re-warm the indicator from candle history (replay candles through
`next()`), or fall back to a fresh instance. There is no automatic
migration in 0.4.0 — `throw + re-warm` is the policy.

Resume behaviour is now defined per **state category**:

- **Windowed** (SMA, WMA, ALMA, Donchian, Highest/Lowest, …) —
  carry-forward: resuming with a different `period` reuses the
  saved buffer and re-warms only the shortfall. A `source` change
  still throws.
- **Recursive / Mixed / Cascaded** (EMA, ZLEMA, FRAMA, KAMA, MACD,
  DEMA, TEMA, HMA, …) — any state-shaping param change on resume
  throws; the recursive accumulator encodes past params and cannot
  be reconfigured mid-stream.
- **Event log** (BOS, FVG, Liquidity Sweep, Pivot Points, Swing
  Points, …) — append-only: a params change keeps the recorded
  events and continues appending.

A new orthogonal **param-role** axis lets *resume-invariant* params
change freely on resume regardless of category. These params (e.g.
a band-width `multiplier` that only scales the state→output
projection, never the state itself) are exempt from the resume
compatibility check — the saved state is reused verbatim and the new
value takes effect immediately. `source` is never eligible.

Streaming sessions (`createLiveCandle` / `createPipeline` /
`createSession`) persist per-indicator `getState()` output, so
**0.3.x streaming session snapshots cannot be resumed in 0.4.0** —
re-warm from candle history. Strategy JSON
(`serializeStrategy` / `parseStrategy`) describes configurations,
not runtime state, and is unaffected.

See `docs/migration-0.3-to-0.4.md` for the 5-minute upgrade guide.

### Breaking — Elder's Force Index returns `{ short, long }`

`elderForceIndex` and the incremental `createElderForceIndex` now
emit Elder's canonical pair on every bar: a **2-period** EMA for
entry timing and a **13-period** EMA for trend bias. The legacy
single-period output (default `period: 13`) is gone.

Migration:

- Old: `elderForceIndex(c, { period: 13 })` → `Series<number | null>`
- New: `elderForceIndex(c)` → `Series<{ short: number | null, long: number | null }>`

Callers that only need the long line should read `.long`; callers
that previously passed a custom `period` should pass it as
`longPeriod` (and optionally a custom `shortPeriod` to match
Elder's two-screen approach).

The streaming preset wrappers (`indicatorPresets.elderForceIndex`,
`livePresets.elderForceIndex`) now expose `shortPeriod` /
`longPeriod` instead of `period`. The live snapshot key is now
`efi_${shortPeriod}_${longPeriod}` so old `efi` snapshots from
the single-period era are discarded cleanly on resume — no
mixed-period state corruption.

The chart introspection rule auto-detects the new shape and
plots the `short` (orange) and `long` (purple) lines together
in the sub-pane, so chart consumers don't need any host-side
changes when the chart picks up the new core.

### Breaking — Roofing Filter / FRAMA align with canonical Ehlers formulas

`roofingFilter` / `createRoofingFilter` and `frama` / `createFrama` now
match John Ehlers' published reference formulas; both previously used
variants that diverged from spec.

- **Roofing Filter** (Cybernetic Analysis ch. 13 / Predictive Indicators):
  the high-pass coefficients switched from a Butterworth-shape form to the
  canonical critically-damped form (`alpha1 = (cos θ + sin θ − 1) / cos θ`
  with `θ = √2·π / highPassPeriod`). The `highPassPeriod` minimum was also
  raised from `1` to `2` — the canonical recurrence is stable for period ≥ 2
  but diverges at period 1 (Nyquist-degenerate). Output difference is small
  at default parameters (<1% at period 48).
- **FRAMA** (Ehlers 2005): the fractal-dimension range calculation now uses
  each candle's `high` / `low` (`Highest(High, N/2) − Lowest(Low, N/2)`)
  instead of the smoothing source price. The `source` option still drives
  the recursive smoothing step; only the period-range slope inputs change.
  Incremental FRAMA state now stores separate `highBuffer` / `lowBuffer`
  instead of a single source-price `buffer`.

**Breaking** for callers depending on the prior numeric output (values
change for every parameter combination) and for `highPassPeriod: 1`
(now rejected). Because FRAMA is a recursive smoother, `createFrama(opts,
{ fromState })` refuses to resume with a different `period` / `source`, and
pre-canonical (close-only `buffer`) snapshots are rejected rather than
silently migrated — re-warm from candle history instead.

### Breaking — Ease of Movement default `volumeDivisor`

`easeOfMovement` and the incremental `createEmv` now default
`volumeDivisor` to `100_000_000` (1e8), matching the StockCharts /
ChartSchool canonical scaling. The previous default was `10000`, which
produced values ~10000× *smaller* than every reference implementation
(EMV is proportional to `volumeDivisor`). The streaming preset wrappers
(`indicatorPresets.emv`, `livePresets.emv`) now also inherit the
canonical default — previously they hard-coded 10000 independently.

For trading-decision use cases the **sign** and **slope** of EMV are
what matter, and both are invariant to `volumeDivisor` — strategies
relying on EMV crossings or zero-line crosses are unaffected. Code
that compares EMV's absolute magnitude to a hard-coded threshold or
to a value pinned from the prior trendcraft default needs to either
multiply the threshold by 10000 or pass `volumeDivisor: 10000`
explicitly.

State resume preserves the captured divisor: a state captured under
the legacy 10000 divisor and resumed via `createEmv(opts, { fromState })`
continues at 10000, not the new 1e8 default. Explicit `opts.volumeDivisor`
still wins over both the snapshot and the default.

### Added — strategy JSON round-trip depth tests

`serialize / parse` is now pinned across:

- all condition shapes (preset leaf, `and`, `or`, `not`)
- 3- and 4-level nesting
- presence and absence of optional fields (`tags`, `metadata`,
  `description`, `backtest.*`, `params`)
- unicode / quotes / backslashes / newlines in `id` / `name` /
  `description`; long descriptions; 20-element tag arrays
- every entry in `backtestRegistry`: each preset's default-param
  shape round-trips through `serialize → parse → serialize` to
  byte-identical JSON

The contract enforced is `serialize(parse(serialize(s))) === serialize(s)`
plus structural equality after parse. No production behavior change;
this is regression coverage for the JSON layer that downstream
consumers (MCP, Strategy Studio, Strategy DNA) all build on.

### Fixed — incremental Volume Trend / Chandelier Exit match their batch functions

Two incremental indicators diverged from their batch counterparts
on a handful of bars; both are now corrected so the streaming and
batch APIs produce identical output.

- **Volume Trend** — when the price trend was `neutral`, the
  incremental `createVolumeTrend` discarded the `volumeTrend`
  reading and reported `volumeTrend: "neutral"`. The volume trend
  is an independent measurement and is now reported on every bar,
  matching batch `volumeTrend()`. `isConfirmed` / `hasDivergence` /
  `confidence` are still zeroed when the price trend is neutral.
- **Chandelier Exit** — the incremental `createChandelierExit`
  emitted a running partial `highestHigh` / `lowestLow` during the
  warmup period, while batch `chandelierExit()` (and the library's
  `highest()` / `lowest()`) report `null` until the lookback window
  is full. The incremental now reports `null` for these fields
  during warmup. The actual exit levels (`longExit` / `shortExit` /
  `direction`) were already correct and are unchanged.

The `consistency.test.ts` suite now also asserts the previously
unchecked `highestHigh` / `lowestLow` / `atr` fields and gains a
Volume Trend batch-parity block.

### Fixed — GARCH / EWMA volatility input and stationarity guards

- `garch(returns)` and `ewmaVolatility(returns)` now throw early when
  any input element is `NaN` / `±Infinity`. A single contaminated
  return previously poisoned the negative log-likelihood and every
  downstream parameter, returning a silently broken model with
  `converged: result.converged` from the optimiser.
- `garch` no longer reports `converged: true` when the optimiser's
  output had to be clamped (`omega <= 0`, negative `alpha` / `beta`,
  or `alpha + beta >= 1`). The returned params are not the optimiser's
  settled answer in that case, so flagging convergence is misleading.
- If the optimiser drifts to non-finite parameters, `garch` now
  falls back to the unconditional-variance degenerate result with
  `converged: false` instead of returning a `NaN` forecast.
- `forecastVar` is `Number.isFinite`-checked before `sqrt`; falls back
  to the unconditional variance on the rare case the recursive update
  drifts non-finite under finite input.

### Fixed — Ulcer Index uses the canonical Peter Martin two-stage formula

`ulcerIndex` now matches Peter Martin & Byron McCann's original
(1987) two-stage definition:

1. For each bar `j`: `rolling_max[j] = max(close[j - N + 1 .. j])`
2. For each bar `j`: `drawdown[j] = (close[j] - rolling_max[j]) / rolling_max[j] × 100`
3. `UI[i] = sqrt(mean(drawdown[i - N + 1 .. i]^2))`

Each per-bar drawdown is now measured against that bar's own rolling
peak. The previous implementation used a single peak shared across
the whole window, which the docstring already described in canonical
terms; the code is now consistent with the docstring.

**Breaking** for callers that depended on the prior numeric output:

- Total warmup is now `2 × period - 1` bars (was `period`). First
  non-null is at index `2 × period - 2` (was `period - 1`).
- Numeric values change for every period combination.

The same fix is applied to `createUlcerIndex` (incremental). The
incremental version now keeps two `period`-sized buffers — rolling
prices for stage 1 and rolling drawdowns for stage 2 — and warms up
over `2 × period - 1` bars to match the batch output.

`UlcerIndexState` schema changed accordingly: the previous single
`buffer` field is replaced with `prices` and `drawdowns` buffers.
Per-bar drawdowns aren't recoverable from the old shape, so
`fromState` now throws a clear `"legacy state snapshot detected"`
error when it sees the old format — re-warm from candles instead.

A cross-validation regression test pins the new behavior at
9-decimal precision against an independent reference fixture.

### Added — pandas-ta cross-validation for Coppock / Mass Index / TSI / Choppiness

- Four additional indicators with no TA-Lib counterpart now have
  parity tests against `pandas-ta` at 9-decimal precision:
  - `coppockCurve(close, { wmaPeriod: 10, longRocPeriod: 14, shortRocPeriod: 11 })`
  - `massIndex(candles, { emaPeriod: 9, sumPeriod: 25 })`
  - `tsi(close, { longPeriod: 25, shortPeriod: 13, signalPeriod: 13 })` — line only
  - `choppinessIndex(candles, { period: 14 })`
- TSI signal-line warmup differs by 1 bar between pandas-ta and
  TrendCraft (EMA seeding convention), so only the line is compared.
- Cross-validation suite: 43 → 47 indicators.

Three Tier-2 candidates were probed and deferred:
- `ulcerIndex` — pandas-ta warmup is 2× TrendCraft's; needs deeper
  formula reconciliation.
- `pvt` — TrendCraft output is 100× smaller than pandas-ta on the
  same input; potential scaling bug, tracked separately.
- `nvi` — values diverge significantly (1129 vs 1013), formula
  variants need reconciliation.

### Added — pandas-ta cross-validation for HMA / VWMA / CMF / Vortex / Awesome Oscillator

- Five indicators with no TA-Lib counterpart now have parity tests
  against `pandas-ta` at 9-decimal precision:
  - `hma(close, period)` for periods 9 and 14
  - `vwma(candles, { period: 20 })`
  - `cmf(candles, { period: 20 })`
  - `vortex(candles, { period: 14 })` — both VI+ and VI- legs
  - `awesomeOscillator(candles, { fastPeriod: 5, slowPeriod: 34 })`
- Each test pairs `assertNullAlignment` (warmup parity) with
  `assertSeriesMatch` (numeric parity) to catch both shifts and drift.

### Added — TA-Lib cross-validation for TRIX and Balance of Power

- `trix(close, period)` line is now compared against `talib.TRIX` at
  6-decimal precision (period 9 and 15).
- `balanceOfPower(candles, { smoothPeriod: 1 })` is compared against
  `talib.BOP` at 8-decimal precision. The default `smoothPeriod = 14`
  remains unchanged; the test pins `smoothPeriod = 1` so it can
  match TA-Lib's raw `(close-open)/(high-low)` formula.
- Cross-validation suite: 36 → 43 indicators (38 with TA-Lib + 5 with
  pandas-ta as ground truth).

### Fixed — `+Infinity` scores leaking into grid search ranking

- `calculateCalmarRatio` / `calculateRecoveryFactor` / `calculateMAR`
  previously returned `Number.POSITIVE_INFINITY` when
  `maxDrawdown === 0` and the return was positive. Combined with
  `gridSearch`'s `if (score > bestScore)` ranking, this caused a
  flat strategy with maxDD = 0 (e.g. one tiny coincidental winning
  trade) to outrank legitimate strategies and become `bestScore =
  Infinity`. Downstream (Strategy DNA, MCP recommendations) inherited
  the bad ranking. The three functions now return `NaN` when the
  ratio is undefined, following the empyrical / pyfolio convention
  (`np.nan` on `max_dd >= 0` or non-finite). **Breaking** for callers
  that compared the result to `Number.POSITIVE_INFINITY` — branch on
  `Number.isFinite(value)` instead.
- `gridSearch` now filters NaN / ±Infinity scores out of `bestScore`
  selection and out of the returned `results` array (default), so
  downstream consumers like `strategy-dna`'s `computeRecommendedParams`
  / `extractSensitivityData` no longer have to re-guard before sorting
  or averaging. Pass `keepAllResults: true` to surface the rejected
  combinations for inspection — they sink to the end of the sorted
  list deterministically.
- `walkforward.calculateAggregateMetrics` now averages only across
  periods where the metric was actually defined, instead of coercing
  NaN to 0. The earlier coercion silently collapsed the average to
  0 when every period had an undefined primary metric (e.g. Calmar
  on a flat strategy across all windows), which made
  `stabilityRatio` look perfect (`avgIn === avgOut === 0` → 1) and
  caused `generateRecommendation` to endorse params whose primary
  metric was never measurable. The recommendation path now treats
  "no finite samples on either side" as `stabilityRatio = 0`.
- Length=0 guards added in `walkforward.generateRecommendation` for
  `periods.length === 0` and empty `paramKeys`.
- `risk/var.ts` internal `mean` / `stdDev` / `skewness` /
  `excessKurtosis` helpers now return 0 on empty arrays; the public
  `calculateVaR` was already guarded but the helpers themselves
  could be reused (or accidentally wired) elsewhere.

### Added — `parseStrategy` opt-in registry validation + `parseStrategySafe`

- `parseStrategy(json, registry?)` gains an optional second argument.
  When a `ConditionRegistry` is passed, the parser runs
  `validateStrategyJSON` (structural shape) plus
  `validateConditionSpec` on the entry / exit trees and aggregates
  every finding into the thrown error message. Without a registry,
  behavior is unchanged (back-compat: only `$schema` and `version`
  are checked).
- New `parseStrategySafe(json, registry?)` returns
  `Result<StrategyJSON>` with one of five error codes —
  `INVALID_JSON`, `INVALID_SCHEMA`, `UNSUPPORTED_VERSION`,
  `INVALID_STRUCTURE`, `INVALID_CONDITION` — letting MCP / LLM
  consumers branch on the failure reason instead of pattern-matching
  on a thrown error message.
- Surfaces unknown conditions / out-of-range params / malformed
  `not` arity at parse time instead of deferring them to
  `loadStrategy()` or runtime; aligned with the existing
  `gridSearch` / `gridSearchFromJSON` `*Safe` pattern.

### Fixed — `detectOhlcErrors` now flags NaN / Infinity OHLCV fields

- `detectOhlcErrors(candles)` previously only checked relational
  invariants (`high < low`, etc.). Non-finite values silently slipped
  through because every `NaN < x` comparison is `false`, so a candle
  with `close: NaN` would pass validation and then propagate `NaN`
  through every rolling indicator (Bollinger Bands, RSI, ATR, …).
- Each non-finite OHLCV field is now reported as an error finding
  with the field name and value (`"close (NaN) is not a finite
  number at index 7"`). Once a candle has any non-finite field, the
  relational checks for that candle are skipped to avoid confusingly-
  passing follow-up findings.
- Audit-driven (no specific bug report). Cheap belt-and-suspenders
  guard for a class of debug black holes.

### Added — Strategy DNA primitives (`optimization/strategy-dna`)

- New `optimization/strategy-dna.ts` module exposing post-optimization
  analytics that previously lived only as user-space helpers in
  example apps:
  - `buildGenomeSegments(bestParams, paramRanges, bestScore)` — maps
    each best-param value onto a `[0, 1]` position within its declared
    search range, for "where in the space did the optimizer land"
    visualizations.
  - `extractSensitivityData(results, metric)` — aggregates per-param
    and pairwise mean-metric tables plus top-25% safe zones from a
    grid search's `results[]`.
  - `computeRecommendedParams(grid, walkForward?, sensitivity?)` —
    three-step recommendation: safe-zone median → walk-forward
    stable-period median override → sensitivity-peak penalty. Returns
    `{ params, ranges, confidence, reason, sources }` with
    `confidence: "high" | "medium" | "low"`. Handles
    `gridSearch.bestParams === null` (PR-A2 contract) by falling back
    to `results[0]?.params` so the explored grid still informs a
    recommendation.
  - `computeDnaGrade(grid?, walkForward?, monteCarlo?)` — A–F grade
    across four dimensions (WF stability 30%, MC significance 30%,
    parameter sensitivity 20%, win-rate stability 20%). Items whose
    inputs are missing are marked `available: false` and excluded
    from the renormalized weighted average — distinct from
    `robustness/calculateRobustnessScore` which runs new backtests.
- New types: `GenomeSegment`, `SensitivitySingle`, `SensitivityPair`,
  `SafeZone`, `SensitivityData`, `RecommendedParams`, `DnaGrade`,
  `DnaGradeItem`, `DnaGradeReport`. The `Dna` prefix avoids collision
  with `robustness/RobustnessGrade`.
- `core.examples.echarts-viewer` cleaned up: its
  `utils/strategyDna.ts` (574 lines) is now an ~80-line shim that
  re-exports the core APIs (with backwards-compatible aliases) plus
  the viewer-specific URL codec.

### Added — `percentile` / `median` / `quartiles` statistics utilities

- New `packages/core/src/core/statistics.ts` with three exported
  helpers: `percentile(values, p)`, `median(values)`, and
  `quartiles(values)` — all linear-interpolation, all empty-safe
  (return `0` / `[0, 0, 0]` for empty input), all non-mutating.
- Consolidates two private `getPercentile` / `percentile` copies
  inside `optimization/monte-carlo.ts` and `risk/drawdown-analysis.ts`
  into one canonical algorithm. Internal call sites that already
  share a sorted array continue to use a local sorted-input variant
  to avoid re-sorting on every percentile lookup.
- Foundation for upcoming post-optimization analytics
  (`computeParameterSensitivity`, `safeZoneFromResults`, etc.) that
  need quartile filtering across many param/score arrays.

### Added — `gridSearchFromJSON` + strategy walker primitives

- `gridSearchFromJSON(candles, strategy, ranges, registry, options?)` —
  JSON-first wrapper around `gridSearch`. Drives the engine directly
  from a `StrategyJSON` plus path-addressed `PathParameterRange[]`
  (`{ path: "entry.0.shortPeriod", min, max, step }`), so callers no
  longer need to hand-write a strategy walker / param-injector. The
  returned `bestParams` keys are paths, plug straight back into
  `applyParamOverrides`. Companion `gridSearchFromJSONSafe` returns a
  `Result<GridSearchResult>` with codes `INVALID_PARAMETER`,
  `TOO_MANY_COMBINATIONS`, or `OPTIMIZATION_FAILED`.
- `flattenStrategyLeaves(strategy)` — depth-first leaf enumeration
  across `entry` and `exit`, tagged with `bucket`, `leafIndex`, `name`,
  and `params`. Handles `and` / `or` / `not` combinators uniformly.
- `applyParamOverrides(strategy, overrides)` — pure: returns a new
  strategy with the addressed leaves' params updated. Throws on
  out-of-range leaf indices, malformed paths, or paths that omit a
  param name. Inputs are never mutated.
- `parseLeafPath(path)` — exported parser for the
  `<bucket>.<leafIndex>.<paramName>` syntax. Useful for tools that
  want to surface or validate paths without invoking the optimization
  engine (parameter editors, deep-link routes, MCP tools).
- New types: `PathParameterRange`, `LeafInfo`, `ParsedLeafPath`.

Path syntax constraint: `paramName` cannot contain `.` (consistent
with all current registry param names). Paths are case-sensitive.

### Breaking — `bestScore` / `bestParams` are now `number | null`

- `GridSearchResult.bestScore` and `CombinationSearchResult.bestScore` are
  now `number | null`. Previously they fell back to `0` when no parameter
  combination satisfied all constraints (or no combination produced
  trades), which callers mistook as "the optimum is zero" instead of
  "no valid result". Update consumers to handle `null` explicitly:

  ```ts
  // Before
  console.log(`Best Sharpe: ${result.bestScore.toFixed(3)}`);

  // After (preserve prior behavior)
  console.log(`Best Sharpe: ${(result.bestScore ?? 0).toFixed(3)}`);

  // Or branch
  if (result.bestScore !== null) {
    console.log(`Best Sharpe: ${result.bestScore.toFixed(3)}`);
  } else {
    console.log("No combination passed constraints");
  }
  ```

- `GridSearchResult.bestParams` is now `Record<string, number> | null`
  for the same reason — the legacy `{}` fallback was indistinguishable
  from the legitimate "no params to optimize" case (empty
  `parameterRanges`). `result.validCombinations > 0` and
  `result.bestParams !== null` are now equivalent guards.
- `CombinationSearchResult.bestEntry` / `bestExit` keep their `string[]`
  type (empty arrays unambiguously signal "no entry/exit conditions"),
  so this breaking change is limited to `bestScore` and `bestParams`.

### Added — `GRID_SEARCH_EPSILON_FACTOR`

- Exported constant (`1_000_000`) used by `getParameterValues` for the
  inclusive `<= max + ε` upper-bound comparison (epsilon = step / FACTOR).
  Exposed so external tools (UIs deriving the same grid points, MCP
  callers pre-validating LLM output) can reproduce the comparison
  semantics without re-deriving the constant.

### Added — ParamDef annotations (`integer`, `precision`, `suggestedMin/Max`)

- `ParamDef` gains optional `integer?: boolean` and `precision?: number`
  fields. UIs and optimization helpers that derive parameter ranges or
  step inputs from a registry entry no longer need to heuristically
  guess whether a param is integer-valued (period etc.) or what its
  decimal grid is. The two fields are mutually exclusive: when
  `integer: true`, `precision` is ignored.
- `ParamDef` also gains optional `suggestedMin?` / `suggestedMax?` UI
  hints. Unlike `min` / `max` these are **not** enforced by
  `validateConditionSpec`, so adding them to a registry entry never
  invalidates persisted strategy JSON. Use them for params where the
  indicator mathematically accepts a wider range than is practical to
  surface in a slider (e.g. periods accept any positive integer, but a
  UI usually wants 1..200).
- Representative entries in `backtestRegistry` now carry these
  annotations as a starting set: `goldenCross` / `deadCross` periods
  (`integer: true`, `suggestedMax`), `bollingerBreakout` /
  `bollingerTouch` `stdDev` (`precision: 1`, existing `min: 0.1`
  preserved as runtime contract, new `suggestedMax: 5` UI hint),
  `bollingerBreakout` / `bollingerTouch` `period`
  (`integer: true`, `suggestedMax: 200`), and `cmfAbove` / `cmfBelow`
  `threshold` (`precision: 2`, `suggestedMin: -1`, `suggestedMax: 1`).
  All bounds are UI hints, not validation limits, so adding them never
  invalidates persisted strategy JSON. Remaining entries will be
  annotated as needed.

## [0.3.0] - 2026-04-26

### Breaking — Indicator Quality Fixes

- **TRIX warmup**: nested EMA stages no longer treat `null` upstream values
  as `0`. Each EMA stage now waits for `period` consecutive non-null
  upstream samples before seeding its SMA, so the first valid TRIX
  appears at `index = 3 * (period - 1) + 1` and the early-bar values
  match StockCharts canonical TRIX. Late-bar values were already correct;
  only warmup-region values change. The same fix is applied to the
  signal line so it is no longer contaminated by zero-padded TRIX inputs.
  Affects both `trix()` (batch) and `createTrix()` (incremental).
- **`adaptiveBollinger` kurtosis input**: rolling excess kurtosis is now
  computed on log returns (`ln(p_t / p_{t-1})`), not on raw close prices.
  This matches the canonical financial definition of fat-tail risk; the
  prior behavior conflated trend (price level distribution) with tail
  risk. The `effectiveMultiplier` and `kurtosis` outputs change for
  trending series. Band shape interpretation is unchanged: high return
  kurtosis still produces wider bands.

### Added — ewmaVolatilityFromCandles

- `ewmaVolatilityFromCandles(candles, options)` — candle-shaped wrapper
  around `ewmaVolatility(returns)`. Computes log returns internally and
  realigns the output onto candle times so the result composes with
  other candle-based indicators on the same timeline. Accepts the same
  `lambda` / `calendar` / `periodsPerYear` options as `ewmaVolatility`,
  plus an optional `source` (default `"close"`). Resolves the long-
  standing API outlier where every other indicator takes
  `(candles, options)` but `ewmaVolatility` took `(returns, options)`.

### Documented — Volatility stddev conventions

- `historicalVolatility()` JSDoc now explicitly notes it uses **sample**
  stddev (`/ (N - 1)`) on log returns; `standardDeviation()` JSDoc notes
  it uses **population** stddev (`/ N`) for TA-Lib / Bollinger Band
  parity. The two conventions are intentional and not interchangeable —
  pick by use case.

### Added — More Incremental Indicators

- `createLinearRegression()` — incremental rolling least-squares linear
  regression. Maintains O(1)-updateable running sums (`sumY` / `sumY²` /
  `sumXY`) plus a `period`-sized CircularBuffer; the four-field output
  (`value`, `slope`, `intercept`, `rSquared`) matches batch
  `linearRegression()` to 6 decimal places. R² is computed via the
  Pearson form (`(n·sumXY − sumX·sumY)² / ((n·sumXX − sumX²)·(n·sumYY − sumY²))`)
  rather than iterating ssRes / ssTot. Exposed via
  `incremental.createLinearRegression`.
- `createStandardDeviation()` — incremental rolling population standard
  deviation. Maintains `sum` / `sumSq` running totals plus a `period`-sized
  CircularBuffer for O(1) per-bar updates. Matches batch `standardDeviation()`
  to 8 decimal places. Exposed via `incremental.createStandardDeviation`.
- `createSuperSmoother()` — incremental Ehlers 2-pole Super Smoother filter.
  State carries `prevPrice` and the last two outputs; first 2 bars emit
  `null` (matches the batch IIR seeding). Exposed via
  `incremental.createSuperSmoother`.
- `createRoofingFilter()` — incremental Ehlers Roofing Filter (2-pole
  high-pass cascaded into a Super Smoother). State carries the last two
  inputs, last two high-pass outputs, and last two filter outputs. Matches
  batch `roofingFilter()` to 10 decimal places. Exposed via
  `incremental.createRoofingFilter`.

Parity with the batch versions is covered by 18 new tests in
`src/indicators/incremental/__tests__/stddev-ehlers.test.ts`, including
default + custom params, multiple price sources, snapshot resume, and
`peek` non-mutation.

### Added — Trading Calendar (market-specific annualization)

- New `src/calendar/` module exposes a minimal `TradingCalendar` interface plus five presets:
  `US_EQUITY_CALENDAR` (252), `JPX_CALENDAR` (245), `HKEX_CALENDAR` (247),
  `CRYPTO_CALENDAR` (365), `FX_CALENDAR` (260). The presets carry only
  `name` + `tradingDaysPerYear`; they do **not** ship holiday tables. Users
  who need bar-level holiday gap detection can attach their own
  `isTradingDay(date)` predicate.
- `annualizationFactor({ calendar?, periodsPerYear? })` helper — single source
  of truth for annualization across risk / volatility / runtime-metrics.
- Wired into existing sites (all additive, defaults unchanged):
  - `calculateMetricsFromReturns`, `stressTest`, `runAllStressTests` now accept
    an `AnnualizationOptions` bag — Sharpe scales by `sqrt(periodsPerYear)`.
  - `ulcerPerformanceIndex` accepts `AnnualizationOptions` — the annualized
    return exponent `(1 + r) ** (N / n)` uses the configured `N`.
  - `garch` / `ewmaVolatility` option types extend `AnnualizationOptions` —
    the annualized volatility forecast uses `sqrt(N)` from the calendar.
  - `volatilityRegime` accepts `calendar` / `periodsPerYear` through
    `VolatilityRegimeOptions` — historical volatility annualization follows.
  - `calculateRuntimeMetrics` gains a `calendar` field on `RuntimeMetricsOptions`;
    it takes precedence over the legacy numeric `annualizationFactor`.
  ```typescript
  import { stressTest, PRESET_SCENARIOS, JPX_CALENDAR } from "trendcraft";
  // Sharpe on a Japanese-equity strategy uses 245 bars/year, not 252
  const result = stressTest(dailyReturns, PRESET_SCENARIOS.covidCrash2020, 100_000, {
    calendar: JPX_CALENDAR,
  });
  ```

### Documented — Price Source Helpers

- The pure helpers `getPrice(candle, source)` and `getPriceSeries(candles, source)`
  (already exported since v0.1.0) are now covered in `docs/API.md` /
  `docs/API.ja.md` under a new **Price Source Helpers** subsection. The
  streaming equivalent `incremental.getSourcePrice` is cross-referenced.
- `PriceSource` type listing in the API docs corrected to include the
  `"volume"` variant that has always been part of the implementation.
- `llms.txt` Data Utilities section enumerates `getPrice`,
  `getPriceSeries`, and `incremental.getSourcePrice`.

### Added — Price Source Coverage

- `RsiOptions.source`, `MacdOptions.source`, `CciOptions.source` — `rsi()` / `macd()` / `cci()` and their incremental counterparts (`createRsi` / `createMacd` / `createCci`) now accept a `PriceSource` (`"close" | "hl2" | "hlc3" | "ohlc4" | ...`). Defaults preserve current behavior (`"close"` for RSI/MACD, `"hlc3"` for CCI), so existing call sites are unaffected.
  ```typescript
  // Use typical price (HLC3) as RSI input
  const rsiTypical = rsi(candles, { period: 14, source: "hlc3" });
  ```
- `StochRsiOptions.source`, `ConnorsRsiOptions.source` — derived RSI indicators now thread the price source through every internal component. `stochRsi()` / `createStochRsi()` pass `source` to the inner RSI. `connorsRsi()` / `createConnorsRsi()` use the same `source` for the price RSI, the streak comparison, and the 1-period ROC used by `rocPercentile`. Defaults remain `"close"`.
  ```typescript
  // Compute StochRSI / Connors RSI on the typical price
  const srsi = stochRsi(candles, { rsiPeriod: 14, stochPeriod: 14, source: "hlc3" });
  const crsi = connorsRsi(candles, { rsiPeriod: 3, streakPeriod: 2, rocPeriod: 100, source: "hlc3" });
  ```

### Added — Incremental Price Indicators

- `createHeikinAshi()` — incremental Heikin-Ashi. Emits the same `{open, high, low, close, trend}` shape as `heikinAshi()` and supports `getState()` / `fromState` snapshot resumption for live sessions. Exposed via `incremental.createHeikinAshi`.
- `createReturns()` — incremental simple or log returns of close prices. `{ period?: number; type?: "simple" | "log" }`; emits `null` until `period + 1` candles have been seen. Exposed via `incremental.createReturns`.
- `createSwingPoints()` — incremental Swing Points (leftBars/rightBars window). Confirmation lags by `rightBars` bars; the emitted `time` is the swing candidate bar's original time. The set of confirmed swing-high / swing-low bar times matches batch `swingPoints()` exactly on the same input.
- `createZigzag()` — incremental Zigzag with percent-deviation or ATR-based thresholds. Pivots are emitted at the pivot bar's original time as reversals confirm; the collapsed-by-time pivot sequence matches batch `zigzag()` on the same input. Uses `createAtr` internally for ATR mode (state snapshot includes the nested ATR state).
- `createBreakOfStructure()` / `createChangeOfCharacter()` — incremental BOS and CHoCH. Each emits per-candle `BosValue` at the current candle's time and matches batch `breakOfStructure()` / `changeOfCharacter()` value-by-value, including the running `trend` and the trailing `swingHighLevel` / `swingLowLevel`.

Parity with batch is covered by `heikin-ashi-returns.test.ts`, `swing-points.test.ts`, `zigzag.test.ts`, and `break-of-structure.test.ts` under `src/indicators/incremental/__tests__/`.

### Added — Session: Lunch Breaks & Timezone Awareness

- `SessionDefinition.breaks?: SessionBreak[]` — sessions can now define one or more intra-session breaks (e.g. JPX/HKEX lunch). Bars inside a break report `inSession: false`, the session anchor (name, open, high, low) is preserved, and `barIndex` does not advance. `sessionStats` and `sessionBreakout` skip break bars but still treat the surrounding session as a single occurrence.
- `SessionDefinition.timezone?: string` — interpret session and break times in any IANA timezone (e.g. `"America/New_York"`, `"Asia/Tokyo"`). DST transitions are handled automatically via the runtime's built-in `Intl.DateTimeFormat` (zero new dependencies). `KillZoneDefinition` accepts the same field.
  ```typescript
  // Define NYSE in ET — DST follows automatically
  const nyse = [{ name: "NYSE", startHour: 9, startMinute: 30, endHour: 16, endMinute: 0,
                  timezone: "America/New_York" }];
  ```
- New session presets and helpers: `getJpxSessions()`, `getHkexSessions()`, `isInSessionWindow()`, `isInAnyBreak()`, `getTzHourMinute()`. New exported types: `SessionBreak`.

### Notes

- All additions are optional; omitting `source`, `breaks`, and `timezone` produces byte-identical results to v0.2.0.

## v0.2.0 (2026-04-20)

Minor bump introducing live-streaming, indicator-registry, and series-metadata APIs, plus parameterized indicator labels.

### Added — Series Metadata

- `SeriesMeta` type and `tagSeries(series, meta)` helper — attach domain metadata (`label`, `overlay`, `yRange`, `referenceLines`) to indicator output via a non-enumerable `__meta` property. Any renderer or UI can read it; indicator consumers that do not care can ignore it.
- `indicator-meta` constants — shared single-source-of-truth metadata used by 42+ batch indicators (SMA, EMA, RSI, MACD, BB, Ichimoku, etc.).
- `SeriesMeta.kind?: string` — parameter-independent identifier for the indicator that produced a series. Matches the key used in `livePresets` / `indicatorPresets` (`"sma"`, `"rsi"`, `"macd"`, `"bollingerBands"`, etc.). Use this for identity matching — `label` is for display and changes with parameters.
  ```typescript
  const series = rsi(candles, { period: 14 });
  series.__meta.kind;    // "rsi"     ← stable across periods
  series.__meta.label;   // "RSI(14)" ← changes with params
  ```
  All ~95 built-in indicators emit a `kind`. Filter by indicator type regardless of period:
  ```typescript
  const smas = allSeries.filter((s) => s.__meta?.kind === "sma");
  ```
- `withLabelParams(meta, params)` helper in `tag-series` for building parameterized labels (`"SMA(20)"`, `"MACD(12, 26, 9)"`, `"BB(20, 2)"`, etc.) when authoring custom indicators. All ~50 built-in parametric indicators — moving averages, the momentum/oscillator set (RSI, MACD, Stochastics, Aroon, CCI, Williams %R, ROC, TRIX, DPO, Hurst, Ultimate Oscillator, Awesome Oscillator, Mass Index, KST, Coppock, TSI, PPO, StochRSI, Connors RSI, CMO, Balance of Power, QStick, ADXR, DMI, IMI), volatility (BB, ATR, Donchian, Keltner, Chandelier Exit, Choppiness, Ulcer, HV, Garman-Klass), trend (Supertrend, Parabolic SAR, Vortex, STC, Linear Regression), and parametric volume (MFI, CMF, Klinger, Elder Force Index, EMV, Volume Anomaly) — emit labels in this form, so three SMAs on one chart render as `"SMA(5)"` / `"SMA(20)"` / `"SMA(60)"` rather than collapsing to identical legend entries.

### Added — Live Streaming

- `createLiveCandle(options, fromState?)` — unified tick/candle aggregator with dynamically registered incremental indicators and an event bus (`tick`, `candleComplete`). Supports both tick mode (`addTick`) and candle mode (`addCandle`), with state save/restore for resumable sessions.
- `livePresets` — registry of 76 incremental indicator presets (factory + metadata + default params + snapshot-name) for zero-config registration in live mode.
- `indicatorPresets` — unified registry of 95 indicator presets with both batch `compute` and incremental `createFactory`, usable from both static and streaming flows.

### Added — Incremental Indicators (+73 exports)

Incremental exports grew from 90 to 163 across:

- **Moving Averages (+5)**: `createDema`, `createTema`, `createZlema`, `createAlma`, `createFrama`
- **Momentum (+12)**: Connors RSI, IMI, Ultimate Oscillator, Awesome Oscillator, Mass Index, KST, Coppock Curve, TSI, PPO, CMO, Balance of Power, QStick
- **Volatility (+5)**: Choppiness Index, Ulcer Index, Historical Volatility, Garman-Klass, Standard Deviation
- **Volume (+7)**: Anchored VWAP, Elder Force Index, Ease of Movement, Klinger, TWAP, Weis Wave, Market Profile additions (full list in `packages/core/src/indicators/incremental/volume`)
- **Price & Wyckoff (+7)**: Fair Value Gap, Fractals, Gap Analysis, Highest/Lowest, Opening Range, Pivot Points, VSA

All new factories support `restoreState` for session resumption.

### Fixed

- `garmanKlass`: guard non-positive high/close values to avoid `NaN` propagation.
- `zlema`: validate `period` parameter (throws on <= 0).
- `portfolioBacktest`: remove dead `currentOpenPositions` variable.

### Notes

- No breaking changes for `trendcraft@0.1.0` users — all additions are net-new surface area. `SeriesMeta.pane` → `overlay` rename affects only internal code; the symbol was not exported in v0.1.0.

---

## v0.1.0 (2026-03-23)

Initial public release.

### Indicators (130+)

- **Moving Averages** (14): SMA, EMA, WMA, VWMA, KAMA, T3, HMA, McGinley Dynamic, EMA Ribbon, DEMA, TEMA, ZLEMA, FRAMA, ALMA
- **Momentum** (25): RSI, MACD, Stochastics, DMI/ADX, ADXR, StochRSI, CCI, Williams %R, ROC, TRIX, Aroon, DPO, Hurst, Connors RSI, IMI, Ultimate Oscillator, Awesome Oscillator, Mass Index, KST, Coppock Curve, TSI, PPO, CMO, Balance of Power, QStick
- **Trend** (6): Ichimoku, Supertrend, Parabolic SAR, Vortex, Schaff Trend Cycle, Linear Regression
- **Volatility** (11): Bollinger Bands, ATR, Donchian Channel, Keltner Channel, Chandelier Exit, Choppiness Index, Ulcer Index, Historical Volatility, Garman-Klass, Standard Deviation, GARCH
- **Volume** (18): OBV, MFI, VWAP (with Bands), CMF, Volume Profile, Anchored VWAP, Elder Force Index, Ease of Movement, Klinger, TWAP, Weis Wave, Market Profile, CVD, ADL, Volume Anomaly, Volume Trend, PVT, NVI
- **Price** (14): Swing Points, Pivot Points, FVG, BOS, CHoCH, ORB, Gap Analysis, S/R Zone Clustering, Fractals, Zigzag, Fibonacci, Heikin-Ashi, Median/Typical/Weighted Close
- **Smart Money Concepts**: Order Block, Liquidity Sweep
- **Session**: ICT Kill Zones, Session Analytics, Session Breakout
- **Regime**: HMM-based Regime Detection (Baum-Welch, Viterbi)
- **Wyckoff**: VSA (Volume Spread Analysis), Wyckoff Phase Detection

### Backtesting

- 155 preset conditions (entry/exit)
- Stop-loss, take-profit, trailing stop, ATR trailing stop
- Partial take-profit, break-even stop
- Commission, slippage, and tax simulation
- Short selling support
- Multi-timeframe (MTF) conditions
- Portfolio backtesting with allocation control
- Signal explainability (condition traces + narratives)

### Optimization

- Grid Search with constraint filtering
- Walk-Forward Analysis (out-of-sample validation)
- Combination Search (entry/exit pair optimization)
- Monte Carlo simulation
- Pareto Multi-Objective (NSGA-II)
- Strategy Robustness Scoring (A+ to F grade)

### Streaming

- Incremental indicators (43 factories) for bar-by-bar processing
- Streaming conditions with full combinator support (and/or/not)
- Position management with partial TP and break-even stops
- Regime-aware position sizing

### Additional Features

- Signal Scoring system with presets and fluent API
- Position Sizing (Risk-Based, ATR-Based, Kelly Criterion, Fixed Fractional)
- Risk Analytics (VaR, CVaR, Risk Parity, Correlation-Adjusted Sizing)
- Meta-Strategy (Equity Curve Trading, Strategy Rotation)
- Stock Screening with CLI
- Pairs Trading / Cointegration analysis
- Cross-Asset Correlation
- Harmonic Pattern Detection (Gartley, Butterfly, Bat, Crab, Shark)
- Chart Pattern Detection (Double Top/Bottom, H&S, Cup & Handle, Triangles, Wedges, Flags)
- 37 indicators cross-validated against TA-Lib
- Zero runtime dependencies
- ESM + CJS dual output
- Full TypeScript types
