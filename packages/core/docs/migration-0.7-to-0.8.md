# Migrating trendcraft 0.7.x → 0.8.0

0.8.0 has 25 breaking changes. Most of them need no new code: the same call
gives a different, more realistic number. Those are easy to miss, so they come
first:

- [Find what affects you](#find-what-affects-you): a table by feature.
- [Same code, different numbers](#same-code-different-numbers): results that
  change without any change to your code.
- [Code you must change](#code-you-must-change): calls that no longer compile,
  now throw, or need a new option.
- [Saved data to regenerate](#saved-data-to-regenerate): streaming state,
  stored results and screening CSV files.
- [Deprecated](#deprecated) and [Fixes that also move numbers](#fixes-that-also-move-numbers).

This page compares 0.8.0 with 0.7.0. The [CHANGELOG](../CHANGELOG.md) has the
reasons and the details, and each section links to its entries.

## Find what affects you

| If you use | Read |
|---|---|
| `slTpMode: "intraday"` with a stop or a target | [Intraday stops and targets](#intraday-stops-and-targets) |
| `taxRate` | [Tax](#tax) |
| `sizing: { method: "atr-based" }` or `"custom"` | [Position sizing](#position-sizing) |
| `slippageModel` of type `"volatility"` or `"composite"` | [Slippage](#slippage) |
| `metric: "maxDrawdown"` in an optimizer | [Optimizing on `maxDrawdown`](#optimizing-on-maxdrawdown) |
| `killZones()`, `detectSessions()`, `sessionStats()`, `sessionBreakout()` | [ICT sessions and kill zones](#ict-sessions-and-kill-zones) |
| `applyIndicator()`, `through()` | [Chained indicators](#chained-indicators) |
| `bollingerSqueeze()` | [Bollinger squeeze](#bollinger-squeeze) |
| `resample()` with a `{ value, unit }` period; streaming weeks | [Higher timeframes](#higher-timeframes) |
| `createLiveCandle()`, `createCandleAggregator()`, `createCandleResampler()` | [Higher timeframes](#higher-timeframes), step [7](#7-live-candles-leave-the-forming-bar-out-of-history), [Streaming state](#streaming-state) |
| `createStreamingMtf()` | [Higher timeframes](#higher-timeframes), step [6](#6-createstreamingmtf-one-timeframe-per-interval), [Streaming state](#streaming-state) |
| `createManagedSession()`, `createPositionTracker()` | [Live exits](#live-exits), [Risk guard](#risk-guard), steps [3](#3-managed-session-updatestoploss-and-updatetakeprofit-return-events) and [4](#4-position-tracker-pass-each-completed-bar-once) |
| `createGuardedSession()`, `createRiskGuard()` | [Live exits](#live-exits), [Risk guard](#risk-guard), step [5](#5-risk-guard-report-the-time-the-trade-closed) |
| `analyzePair()`, `analyzeMeanReversion()`, `calculateSpread()` | [Pairs statistics](#pairs-statistics), steps [1](#1-analyzepair-pass-hedgeratiowindow-to-get-signals) and [2](#2-values-that-can-now-be-null) |
| `analyzeAlphaDecay()` | [Alpha decay](#alpha-decay), step [2](#2-values-that-can-now-be-null) |
| `runScreening()`, `screenStock()`, the `trendcraft-screen` command | [Deprecated](#deprecated), [Screening CSV](#screening-csv-files) |
| Candlestick, chart-pattern, divergence or Wyckoff detection, `mfi()`, `cci()`, `klinger()`, `awesomeOscillator()`, `weisWave()` with `method: "highlow"` or a `threshold` | [Fixes that also move numbers](#fixes-that-also-move-numbers) |
| `require("trendcraft")`, Jest, or TypeScript with `module: node16` or `node18` | step [9](#9-esm-only-and-nodejs-2212) |
| Hand-built results or mocks in TypeScript tests | step [8](#8-objects-you-build-by-hand) |

Backtests with the default `slTpMode: "close-only"` and none of the options in the first
four rows keep their 0.7.0 fills, as long as their conditions use no indicator or signal
listed on this page and the candles were in time order.

## Same code, different numbers

None of these throw. Re-run any backtest, screen or optimization whose results
you compare against figures from 0.7.

### Intraday stops and targets

**Most likely to affect you.** With `slTpMode: "intraday"`, `runBacktest()`,
`runBacktestScaled()` and everything built on them (portfolio, batch,
walk-forward, optimization) now fill a stop or a target on the bar that reaches
it. With the default `fillMode: "next-bar-open"`, 0.7 waited for the next open.

A long from 100, `slTpMode: "intraday"` and the default `fillMode`, when the
bar after the one tested opens at 103:

| Options | Bar (open / high / low / close) | 0.7 exit | 0.8 exit |
|---|---|---|---|
| `stopLoss: 5` | 100 / 104 / 95 / 103 | 103 (+3%) | 95 (−5%) |
| `stopLoss: 5` | 80 / 82 / 79 / 81 | 103 (+3%) | 80 (−20%) |
| `takeProfit: 10` | 100 / 111 / 99.5 / 105 | 103 (+3%) | 110 (+10%) |
| `takeProfit: 10`, half sold at +5% | 100 / 111 / 99.5 / 108 | 103 (+3%) | half at 105, half at 110 |
| `takeProfit: 10`, `stopLoss: 5` | 112 / 113 / 94 / 100 | 103 (+3%), as a stop | 110 (+10%), as a target |

With `fillMode: "same-bar-close"`, 0.7 already filled on the bar itself. The
first and third rows are the same there. It sold at 95 in the second row, a price
that bar never traded at, sold everything at 110 in the fourth, and at 95 in the
fifth.

The rules, in both fill modes:

- A stop that the bar gapped through fills at the open. A target fills at its
  price, also when the bar opens beyond it.
- When a bar reaches both a stop and a target, the stop fills, unless the open
  already reached the target. Of several stops, the nearest to the price fills.
- A trailing stop is tested against the peak of the earlier bars, and a
  breakeven stop from the bar after the one that armed it.
- ATR stops and targets use the ATR of the bar before the one tested.
- Partial take profits and scale-outs on the way to the full target fill first.
- A margin call is judged at the close, on what the bar left open.
- `mfe` and `mae` count the exit bar only up to the exit.
- `runBacktestScaled()` tests the open against the stops before it buys a queued
  tranche there.

**Action:** none in code. Re-tune stops you optimized on 0.7.

CHANGELOG:
[fills on the bar](../CHANGELOG.md#breaking--sltpmode-intraday-stops-and-targets-fill-on-the-bar-that-reaches-them),
[price order](../CHANGELOG.md#breaking--sltpmode-intraday-fills-partial-exits-and-queued-tranches-in-price-order),
[gapped and trailing stops](../CHANGELOG.md#breaking--sltpmode-intraday-filled-gapped-stops-at-the-stop-and-assumed-the-high-came-first),
[ATR stops](../CHANGELOG.md#breaking--sltpmode-intraday-set-atr-stops-with-the-tested-bars-own-atr)

### Tax

`taxRate` used to tax each winning trade and ignore losses. It now taxes the net
gain of a tax year, after commissions, slippage and interest. A loss after a gain
refunds tax, and a year's net loss is carried forward. `Trade.tax` holds what each
close paid, negative for a refund.

With 100,000, `taxRate: 20.315`, one trade from 100 to 110 and one from 110 back
to 100, the final capital was 98,153 and is now 100,147.

**Action:** none for a calendar year in UTC with unlimited carryforward. Otherwise
set your rules:

```ts
import { runBacktest } from "trendcraft";

// Japan: calendar year in JST, losses carried for 3 years
const taxed = runBacktest(candles, entry, exit, {
  capital: 1_000_000,
  taxRate: 20.315,
  taxTimezoneOffsetMs: 9 * 3_600_000,
  lossCarryforwardYears: 3,
});
```

A tax year that starts on another day is `taxYearStart`, for example
`{ month: 4, day: 6 }`. `batchBacktest()` and `portfolioBacktest()` net each
symbol on its own. A negative or non-finite `taxRate` now throws.

[CHANGELOG entry](../CHANGELOG.md#breaking--taxrate-nets-gains-and-losses-within-a-tax-year)

### Position sizing

With `fillMode: "next-bar-open"` or an `orderType`, `atr-based` sizing used the
ATR of the bar the order filled on, whose range is not known when the order is
placed. It now uses the signal bar.

**Action:** for `atr-based`, none. In a `custom` callback, `ctx.index`,
`ctx.candle` and `ctx.atr` are now those of the signal bar, one bar earlier with
`next-bar-open`. `ctx.entryPrice` is still the fill price.

[CHANGELOG entry](../CHANGELOG.md#breaking--atr-based-and-custom-sizing-read-the-fill-bars-range)

### Slippage

The `volatility` and `composite` slippage models read the ATR and close of the bar the
order filled on, which are not known at its open. They now read the bar before it, for
every kind of fill. The volume part still uses the fill bar.

**Action:** none.

[CHANGELOG entry](../CHANGELOG.md#breaking--volatility-and-composite-slippage-read-the-bar-before-the-fill)

### Optimizing on `maxDrawdown`

`gridSearch()`, `combinationSearch()` and the walk-forward analyses returned the
parameters with the **deepest** drawdown for `metric: "maxDrawdown"`. They now
return the shallowest. Runs without trades cannot win, and walk-forward stability
for this metric is no longer inverted.

**Action:** discard parameters you chose with this metric on 0.7, and search again.

[CHANGELOG entry](../CHANGELOG.md#breaking--optimizing-on-maxdrawdown-picked-the-deepest-drawdown)

### ICT sessions and kill zones

The presets were fixed UTC windows. They are now New York times that follow
daylight saving time, and some of the windows changed length:

| Preset | Window | 0.7 (UTC) | 0.8 (New York) |
|---|---|---|---|
| `getIctKillZones()` | Asian KZ | 00:00–05:00 | 20:00–00:00 |
| | London Open KZ | 07:00–09:00 | 02:00–05:00 |
| | NY Open KZ | 12:00–14:00 | 07:00–10:00 |
| | London Close KZ | 15:00–17:00 | 10:00–12:00 |
| `getIctSessions()` | Asia | 00:00–05:00 | 20:00–00:00 |
| | London | 07:00–10:00 | 02:00–05:00 |
| | NY AM | 13:30–16:00 | 08:30–11:00 |
| | NY PM | 18:30–21:00 | 13:30–16:00 |

New York is 5 hours behind UTC in winter and 4 in summer. In summer every window
therefore starts and ends an hour earlier in UTC than in winter.

**Action:** code that reads `startHour` or `endHour` of the presets gets New York
hours. To keep the 0.7 windows, pass your own, in UTC (no `timezone`):

```ts
import { killZones, type KillZoneDefinition } from "trendcraft";

const zone = (name: string, startHour: number, endHour: number): KillZoneDefinition => ({
  name,
  startHour,
  startMinute: 0,
  endHour,
  endMinute: 0,
  characteristic: "",
});

const zones = killZones(candles, [
  zone("Asian KZ", 0, 5),
  zone("London Open KZ", 7, 9),
  zone("NY Open KZ", 12, 14),
  zone("London Close KZ", 15, 17),
]);
```

For sessions, `defineSession("Asia", 0, 0, 5, 0)` gives a UTC window in the same
way.

CHANGELOG: [daylight saving time](../CHANGELOG.md#breaking--ict-sessions-and-kill-zones-follow-new-york-daylight-saving-time),
[hours](../CHANGELOG.md#breaking--ict-kill-zones-and-the-asia-session-use-the-more-common-hours)

### Chained indicators

`applyIndicator()` and `through()` read the warm-up of the previous indicator as
a price of 0. They now skip bars without a value, so the second indicator starts
later and at the right level: EMA(9) of RSI(14) has its first value on bar 22, not
an EMA climbing from 0 since bar 0.

**Action:** expect `null` at the start of the result, even from an indicator whose
own type has no `null`. A rule such as "below 30" no longer fires there. To get
the 0.7 values, pass `seriesToCandles(series)` to the indicator yourself.

[CHANGELOG entry](../CHANGELOG.md#breaking--applyindicator-and-through-skip-bars-without-a-value)

### Bollinger squeeze

`bollingerSqueeze()` gives one signal per squeeze, on the bar it starts. It used
to repeat every 5 bars while the squeeze lasted.

**Action:** code that counted the repeats, or read them as "still in a squeeze",
needs its own per-bar test, for example the Bollinger Bands inside the Keltner
Channel.

[CHANGELOG entry](../CHANGELOG.md#breaking--bollingersqueeze-signals-once-per-squeeze)

### Higher timeframes

Every timeframe shorthand (`"5m"`, `"4h"`, `"1w"`, …) gives the same periods as
before in `resample()`. The periods below change. Whole weeks start on Monday in any
unit, so 168 hours are a week too:

| Period | 0.7 | 0.8 |
|---|---|---|
| `resample()`, over 60 minutes with `unit: "minute"`, such as 90 or 240 | 60-minute candles | their length, from midnight UTC |
| `resample()`, minutes that do not divide an hour, such as 45 | restarted every hour: 45 and 15 in turn | their length, from midnight UTC |
| `resample()`, over 24 hours, such as 36 | daily candles | their length, counted from 1970-01-01 |
| `resample()`, `{ value: 7, unit: "day" }` and multiples | weeks from Thursday | weeks from Monday |
| Streaming, 7 days and multiples | weeks from Thursday | weeks from Monday |
| Streaming, intraday periods that do not divide a day, such as 5 hours | counted from 1970-01-01 | restart at each midnight UTC |

"Streaming" is `createCandleResampler()`, `createStreamingMtf()`,
`createCandleAggregator()` and `createLiveCandle()`.

**Action:** none in code; see [Streaming state](#streaming-state) for state saved
in the middle of a candle. To start intraday candles at a market's open instead of
UTC midnight, pass the new `session` option:

```ts
import { defineSession, resample } from "trendcraft";

const nyse = { ...defineSession("NYSE", 9, 30, 16, 0), timezone: "America/New_York" };
const fourHour = resample(candles, "4h", { session: nyse }); // 9:30 and 13:30, all year
```

[CHANGELOG entry](../CHANGELOG.md#breaking--streaming-weeks-start-on-monday-and-uneven-intraday-periods-keep-their-length)

### Live exits

`createPositionTracker()` and `createManagedSession()` now fill exits by the rules
in [Intraday stops and targets](#intraday-stops-and-targets), so a strategy exits
live as it does in an `"intraday"` backtest. On a long from 100 with a 5% stop, a
bar that opens at 80 closes the position at 80. It was recorded as 95.

When a time guard forces an exit, the stops and targets its candle reached fill
first, and the rest closes at the close. The `force-close` event now comes after
that candle's `candle` event, in `createGuardedSession()` too.

**Action:** none, unless your code expects `force-close` before `candle`. If you
call `updatePrice()` yourself, see
[step 4](#4-position-tracker-pass-each-completed-bar-once).

CHANGELOG: [fill rules](../CHANGELOG.md#breaking--the-streaming-position-tracker-fills-exits-by-the-backtests-rules),
[forced exits](../CHANGELOG.md#breaking--a-forced-exit-no-longer-skips-the-stops-its-candle-reached)

### Risk guard

Some limits that did nothing now apply. Check your `riskGuard` options:

- **Daily candles.** `maxDailyLoss` and `maxDailyTrades` blocked nothing in a
  guarded or managed session on daily candles. They now do.
- **`maxPositionPercent`** was ignored by `createManagedSession()`. It now blocks
  an entry above the limit. The default `sizing` uses 100% of the equity, so any
  lower limit blocks **every** entry until you choose a smaller `sizing`.
- **Cooldown.** `cooldownMs` runs from the loss that reached
  `maxConsecutiveLosses`, not from the next check. A new day no longer ends it.
  On daily candles, a `maxConsecutiveLosses` above 1 needs a `cooldownMs`.

```ts
import { streaming } from "trendcraft";

declare const sessionOptions: streaming.SessionOptions;

const managed = streaming.createManagedSession(
  sessionOptions,
  { riskGuard: { maxPositionPercent: 25 } },
  // Without this sizing, the limit of 25% blocks every entry
  { capital: 1_000_000, sizing: { method: "fixed-fractional", fractionPercent: 20 } },
);
```

CHANGELOG: [daily limits and position size](../CHANGELOG.md#breaking--the-risk-guards-daily-limits-work-on-daily-candles-and-maxpositionpercent-is-applied),
[cooldown](../CHANGELOG.md#breaking--the-risk-guards-cooldown-starts-with-the-loss-that-reaches-the-limit)

### Pairs statistics

- `analyzePair()` compares its test statistic with critical values made for an
  estimated hedge ratio, which are stricter: −3.36 instead of −2.86 at 5% for 250
  bars. Fewer pairs are reported as cointegrated.
- `hurstExponent` reads below 0.5 for a mean-reverting spread. It read above 0.5,
  so `confidenceFactor` came out negative for good pairs; that is now between 0 and
  1.
- A spread that flips sign every bar has a finite half-life instead of `Infinity`.

**Action:** re-check thresholds you set on `hurstExponent` or `confidenceFactor`.

CHANGELOG: [critical values](../CHANGELOG.md#breaking--analyzepair-judges-cointegration-with-engle-granger-critical-values),
[Hurst exponent](../CHANGELOG.md#breaking--the-pairs-hurst-exponent-reads-below-05-for-a-mean-reverting-spread)

### Alpha decay

`analyzeAlphaDecay()` called most stable strategies `degraded`. Its CUSUM test now
runs on separate blocks of `window` observations, and only a break in the last two
blocks affects the status. It needs three blocks, so with less than `3 × window`
observations `breaks` and `cusumSeries` are empty.

**Action:** `cusumSeries` has one point per block, so match it by `time`, not by
index; `breaks[].index` counts blocks too. `assessment.breaks` holds only the breaks behind the current status; `breaks`
still lists all of them.

[CHANGELOG entry](../CHANGELOG.md#breaking--alpha-decay-cusum-no-longer-flags-stable-signals-as-degraded)

## Code you must change

### 1. `analyzePair`: pass `hedgeRatioWindow` to get signals

`signals` is now empty without it. The old signals used a hedge ratio and a mean
fitted on the whole sample, so each one depended on later bars.

```ts
import { analyzePair } from "trendcraft";

const pairA = candlesGOOG.map((c) => ({ time: c.time, value: c.close }));
const pairB = candlesMSFT.map((c) => ({ time: c.time, value: c.close }));

// 0.7: analyzePair(pairA, pairB).signals
const pair = analyzePair(pairA, pairB, { hedgeRatioWindow: 60, rollingWindow: 20 });
```

The signals differ from those of 0.7. `hedgeRatioWindow` throws a `RangeError` when
it is longer than the series, so check the length first if yours can be short.

CHANGELOG: [signals](../CHANGELOG.md#breaking--analyzepair-gives-signals-only-with-hedgeratiowindow),
[look-ahead](../CHANGELOG.md#breaking--analyzepair-signals-without-look-ahead-and-rolling-z-scores-warm-up)

### 2. Values that can now be `null`

These no longer compile under `strictNullChecks` without a check:

| Field | `null` when |
|---|---|
| `spreadSeries[].spread`, `.zScore`, `.mean`, `.stdDev` of `analyzePair()`; `.zScore`, `.mean`, `.stdDev` of `calculateSpread()` | the window you passed is not full yet |
| `rollingIC[].ic`, `.pValue` and `assessment.currentIC` of `analyzeAlphaDecay()` | all signals, or all returns, in the window are equal |

`createObservationsFromTrades(trades)` gives every trade the signal 1, so there the
IC is always `null` and the status rests on the hit rate. It used to be 0, which
made every strategy `degraded` or worse. To measure an IC, give each trade a
`signal`.

```ts
import { analyzeAlphaDecay, createObservationsFromTrades } from "trendcraft";

const { assessment } = analyzeAlphaDecay(createObservationsFromTrades(result.trades));
const ic = assessment.currentIC?.toFixed(3) ?? "n/a";
```

CHANGELOG: [pairs](../CHANGELOG.md#breaking--analyzepair-signals-without-look-ahead-and-rolling-z-scores-warm-up),
[alpha decay](../CHANGELOG.md#breaking--alpha-decay-from-trades-no-longer-reports-an-ic-of-0)

### 3. Managed session: `updateStopLoss` and `updateTakeProfit` return events

A level you change while a bar forms applies from then on. The bar so far is tested
against the old one, so the call itself can close the position, and it returns the
events. It used to return nothing. Handle them as you handle those of `onTrade()`:

```ts
import { streaming } from "trendcraft";

declare const managed: streaming.ManagedSession;
declare const handle: (event: streaming.ManagedEvent) => void;

// 0.7: managed.updateStopLoss(99);
for (const event of managed.updateStopLoss(99)) handle(event);
```

If the call closed the position, the new level is dropped.

[CHANGELOG entry](../CHANGELOG.md#breaking--a-stop-or-target-moved-while-a-bar-forms-applies-from-then-on)

### 4. Position tracker: pass each completed bar once

`createPositionTracker().updatePrice()` tests a trailing stop against the bars
before the one you pass. If you call it repeatedly with a bar that is still forming,
that bar is tested against its own earlier high and low. Call it once, when the bar
is complete. `createManagedSession()` already does.

[CHANGELOG entry](../CHANGELOG.md#breaking--the-streaming-position-tracker-fills-exits-by-the-backtests-rules)

### 5. Risk guard: report the time the trade closed

A cooldown now starts at the time you pass to `RiskGuard.reportTrade()`, or to a
managed session's `closePosition()`. Pass the time the trade closed, not the start of
its candle: from there, a cooldown no longer than the candle is already over. In a
replay, use the time of the data, not `Date.now()`.

To count the trade toward its candle's day as well, pass the candle's start as the
third argument:

```ts
import { streaming } from "trendcraft";

declare const closedAt: number; // when the trade closed

const guard = streaming.createRiskGuard({ maxConsecutiveLosses: 3, cooldownMs: 1_800_000 });
guard.reportTrade(-1200, closedAt, candle.time);
const { allowed } = guard.check(closedAt, candle.time);
```

CHANGELOG: [cooldown](../CHANGELOG.md#breaking--the-risk-guards-cooldown-starts-with-the-loss-that-reaches-the-limit),
[daily limits](../CHANGELOG.md#breaking--the-risk-guards-daily-limits-work-on-daily-candles-and-maxpositionpercent-is-applied)

### 6. `createStreamingMtf`: one timeframe per interval

It throws when two timeframes have the same `intervalMs`. One used to replace the
other in the snapshot. Put their indicators in one timeframe.

[CHANGELOG entry](../CHANGELOG.md#breaking--streaming-weeks-start-on-monday-and-uneven-intraday-periods-keep-their-length)

### 7. Live candles: leave the forming bar out of `history`

`createLiveCandle()` now counts the last `history` candle as completed, and ignores
any candle that is not later than the last completed one. If your feed's latest bar is
still forming, its later updates would be dropped:

```ts
import { streaming } from "trendcraft";

const HOUR = 3_600_000;
const completed = candles.filter((c) => c.time + HOUR <= Date.now());
const live = streaming.createLiveCandle({ intervalMs: HOUR, history: completed });
```

`createCandleResampler()` likewise ignores a second candle with the same time, which it
used to merge. Give it each completed candle once. `getState().ignoredInputs` counts what
was ignored.

[CHANGELOG entry](../CHANGELOG.md#changed--streaming-input-that-goes-back-in-time-is-ignored)

### 8. Objects you build by hand

TypeScript asks for the new required fields if you construct these yourself, for
example in tests:

| Type | New field |
|---|---|
| `ScreeningResult`, `AtrFilterResult`, `AtrPercentDetail`, and the entries of `filterStocksByAtr()` | `avgAtrPercent` |
| `MonteCarloResult` | `originalResult.tradeMaxDrawdown` |
| an element of `partialFills`, which `updatePrice()` of a position tracker returns | `remainingPosition` |

A mock of `ManagedSession` must return an array of events from `updateStopLoss` and
`updateTakeProfit`. `ValidationFinding["category"]` has a new member, `"order"`, which matters for an
exhaustive `switch`.

### 9. ESM only, and Node.js 22.12

The CommonJS build is gone, and Node.js 22.12 or later is required. `import`, and
`require("trendcraft")` in Node.js, work as before, except that
the object `require()` returns is read-only: a test can no longer replace an export on
it. Two setups need a change:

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
  `node --experimental-vm-modules node_modules/jest/bin/jest.js`.

[CHANGELOG entry](../CHANGELOG.md#breaking--esm-only-and-nodejs-2212-or-later)

## Saved data to regenerate

### Streaming state

State saved by 0.7 loads. Three cases to know about:

- **Higher timeframes that changed** (7 days, or an intraday period that does not
  divide a day; see [Higher timeframes](#higher-timeframes)). The candle that was half
  built keeps its old start and ends at the next new boundary, so it is shorter than
  usual, and the candle after it can miss what came before the save. Rebuild the state from candle history instead.
- **`taxRate`.** A tracker or managed session starts a fresh tax year at its next close:
  the gains and losses of the current year so far are not netted with later ones.
- **`cooldownMs`.** A risk guard saved right after the loss that reached
  `maxConsecutiveLosses` starts that cooldown at its first check, as 0.7 did.

CHANGELOG: [periods](../CHANGELOG.md#breaking--streaming-weeks-start-on-monday-and-uneven-intraday-periods-keep-their-length),
[tax](../CHANGELOG.md#breaking--taxrate-nets-gains-and-losses-within-a-tax-year)

### Screening CSV files

The CSV column `atr_percent` is now `avg_atr_percent`, and the table column `ATR%` is
`AvgATR%`. Update what reads them. JSON saved by 0.7 is still read.

[CHANGELOG entry](../CHANGELOG.md#changed--the-average-atr-is-named-avgatrpercent)

### Stored results

Regenerate stored backtests, optimizations and pairs or decay reports that a section
above covers.

## Deprecated

The average ATR% of the screener was easy to confuse with the current bar's ATR%, which
the `atrPercentAbove` condition reads. It has a new name:

| Old name | New name |
|---|---|
| `calculateAtrPercent()` | `calculateAvgAtrPercent()` |
| `calculateAtrPercentDetail()` | `calculateAvgAtrPercentDetail()` |
| `atrPercent` in `ScreeningResult`, `AtrFilterResult`, `AtrPercentDetail` and the output of `filterStocksByAtr()` | `avgAtrPercent` |
| `runScreening({ minAtrPercent })` | `runScreening({ minAvgAtrPercent })` |

The old names still work, with the same values, and will be removed in a future release.

[CHANGELOG entry](../CHANGELOG.md#changed--the-average-atr-is-named-avgatrpercent)

## Fixes that also move numbers

**Indicators and signals**

- `mfi()` and `cci()` no longer read floating-point rounding as a price move
  ([CHANGELOG](../CHANGELOG.md#fixed--mfi-and-cci-read-floating-point-rounding-as-a-price-move)).
- Neither do `klinger()` and `weisWave()` with `method: "highlow"`
  ([CHANGELOG](../CHANGELOG.md#fixed--klinger-and-weiswave-read-floating-point-rounding-as-a-price-move)).
- The same goes for `awesomeOscillator()` around 0 and for `weisWave()` moves of exactly
  `threshold`
  ([CHANGELOG](../CHANGELOG.md#fixed--awesomeoscillator-and-the-weiswave-threshold-read-rounding-as-a-price-move)).
- `candlestickPatterns()` finds far more engulfings on markets that trade around the
  clock ([CHANGELOG](../CHANGELOG.md#changed--an-engulfing-body-may-share-one-end-with-the-previous-body)).
- `detectTriangle()`, `detectWedge()` and `detectChannel()` search the whole series, not
  only its end, and so do the tokens of `tokenizePatterns()` ([CHANGELOG](../CHANGELOG.md#fixed--detecttriangle-detectwedge-and-detectchannel-looked-only-at-the-end-of-the-data)).
- The streaming `atrPercentAbove` and `atrPercentBelow` conditions include the threshold, as
  the backtest conditions do
  ([CHANGELOG](../CHANGELOG.md#changed--the-average-atr-is-named-avgatrpercent)).
- `rsiDivergence()` and `macdDivergence()` find no pivots in the warm-up
  ([CHANGELOG](../CHANGELOG.md#fixed--rsidivergence-and-macddivergence-found-pivots-in-the-warm-up)).
- `wyckoffPhases()` reports a `test` after a UTAD
  ([CHANGELOG](../CHANGELOG.md#added--wyckoff-the-test-after-a-utad)).
- `processSignalsBatch()` counts cooldown and debounce in bars when you pass the candles as
  its third argument; without them it still counts signals
  ([CHANGELOG](../CHANGELOG.md#fixed--processsignalsbatch-counted-signals-as-bars)).

**Input order**

- Candles in epoch milliseconds that are out of time order are sorted first, as other
  input already was. `validateCandles()` reports them as an `"order"` error, so its
  `valid` can turn `false`; `order: false` turns the check off
  ([CHANGELOG](../CHANGELOG.md#fixed--candles-in-epoch-milliseconds-out-of-time-order-gave-wrong-values)).
- `createCandleAggregator()` ignores a trade from a period it has already completed, and an
  older trade of the current period no longer sets the close
  ([CHANGELOG](../CHANGELOG.md#changed--streaming-input-that-goes-back-in-time-is-ignored)).

**Analysis**

- `stitchOosEquity()` moves by each trade's effect on the account, not on the position
  ([CHANGELOG](../CHANGELOG.md#fixed--stitchoosequity-levered-every-trade-up-to-the-whole-account)).
- The Monte Carlo shuffle verdict compares drawdowns measured the same way
  ([CHANGELOG](../CHANGELOG.md#fixed--the-monte-carlo-shuffle-verdict-compared-two-different-drawdowns)).
- `calculateRuntimeMetrics()` reports the deepest drawdown in percent
  ([CHANGELOG](../CHANGELOG.md#fixed--calculateruntimemetrics-reported-the-wrong-maximum-drawdown-percent)).

**Live sessions**

- An entry on the candle of a stop-out is held to the risk limits
  ([CHANGELOG](../CHANGELOG.md#fixed--an-entry-on-the-candle-of-a-stop-out-is-held-to-the-risk-limits)), and drawdown counts from the
  starting capital ([CHANGELOG](../CHANGELOG.md#fixed--a-managedsession-risk-guard-did-not-count-drawdown-from-the-starting-capital)).
- A time guard forces the exit even when no candle closes in its zone
  ([CHANGELOG](../CHANGELOG.md#changed--the-time-guard-forces-the-exit-even-when-no-candle-closes-in-the-zone)), and `close()` goes through the guards
  ([CHANGELOG](../CHANGELOG.md#changed--close-of-a-guarded-or-managed-session-no-longer-bypasses-the-guards)).
- `createSignalEmitter()` no longer misses signals from crosses
  ([CHANGELOG](../CHANGELOG.md#fixed--createsignalemitter-missed-signals-from-stateful-conditions)).
