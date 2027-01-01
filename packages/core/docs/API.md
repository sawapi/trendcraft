# TrendCraft API Reference

## Table of Contents

- [Indicators](#indicators)
  - [Moving Averages](#moving-averages)
  - [Trend](#trend)
  - [Momentum](#momentum)
  - [Volatility](#volatility)
  - [Volume](#volume)
  - [Relative Strength](#relative-strength)
  - [Price](#price)
  - [S/R Zone Clustering](#sr-zone-clustering)
  - [Fibonacci Retracement](#fibonacci-retracement)
  - [Smart Money Concepts (SMC)](#smart-money-concepts-smc)
  - [Session / Kill Zones](#session--kill-zones)
  - [HMM Regime Detection](#hmm-regime-detection)
- [Signals](#signals)
  - [Cross Detection](#cross-detection)
  - [Divergence Detection](#divergence-detection)
  - [CVD Divergence](#cvd-divergence)
  - [Squeeze Detection](#squeeze-detection)
  - [Range-Bound Detection](#range-bound-detection)
  - [Price Patterns](#price-patterns)
- [Backtesting](#backtesting)
  - [Running Backtest](#running-backtest)
  - [Preset Conditions](#preset-conditions)
  - [Combining Conditions](#combining-conditions)
- [Utilities](#utilities)
  - [Data Normalization](#data-normalization)
  - [Price Source Helpers](#price-source-helpers)
  - [Resampling](#resampling)
- [Signal Scoring](#signal-scoring)
  - [ScoreBuilder](#scorebuilder)
  - [Calculating Scores](#calculating-scores)
  - [Presets](#presets)
  - [Backtest Conditions](#scoring-backtest-conditions)
- [Position Sizing](#position-sizing)
  - [Risk-Based Sizing](#risk-based-sizing)
  - [ATR-Based Sizing](#atr-based-sizing)
  - [Kelly Criterion](#kelly-criterion)
  - [Fixed Fractional](#fixed-fractional)
- [ATR Risk Management](#atr-risk-management)
  - [Chandelier Exit](#chandelier-exit)
  - [ATR Stops](#atr-stops)
- [Volatility Regime](#volatility-regime)
- [Optimization](#optimization)
  - [Grid Search](#gridsearchcandles-strategyfactory-paramranges-options)
  - [Walk-Forward Analysis](#walkforwardanalysiscandles-strategyfactory-paramranges-options)
  - [Combination Search](#combinationsearchcandles-entrypool-exitpool-options)
  - [Monte Carlo Simulation](#runmontecarlosimulationresult-options)
  - [Anchored Walk-Forward Analysis](#anchoredwalkforwardanalysiscandles-entryconditions-exitconditions-options)
- [Scaled Entry](#scaled-entry)
- [Streaming](#streaming)
  - [Layer 1: Candle Aggregation](#layer-1-candle-aggregation)
  - [Layer 2: Signal Detectors](#layer-2-signal-detectors)
  - [Layer 3: Conditions](#layer-3-conditions)
  - [Layer 4: Pipeline & MTF](#layer-4-pipeline--mtf)
  - [Layer 5: Session & Guards](#layer-5-session--guards)
  - [Layer 6: Position Management](#layer-6-position-management)
- [Trade Signals](#trade-signals)
  - [TradeSignal Type](#tradesignal-type)
  - [Signal Converters](#signal-converters)
  - [Signal Emitter](#signal-emitter)
- [Signal Lifecycle](#signal-lifecycle)
  - [SignalManager](#signalmanager)
  - [Batch Processing](#batch-processing)
- [Short Selling](#short-selling)
  - [Backtest Short Selling](#backtest-short-selling)
  - [Streaming Short Selling](#streaming-short-selling)
  - [Portfolio / Batch Short Selling](#portfolio--batch-short-selling)
  - [Short Strategy Recipes](#short-strategy-recipes)
- [Trade Analysis](#trade-analysis)
  - [analyzeDrawdowns](#analyzedrawdownsperiods)
  - [Pattern Projection](#pattern-projection)
- [Data Validation](#data-validation)
  - [validateCandles](#validatecandlescandles-options)
  - [normalizeAndValidate](#normalizeandvalidatecandles-validation)
  - [Individual Detectors](#individual-detectors)
- [Custom Indicators (Plugin System)](#custom-indicators-plugin-system)
  - [defineIndicator](#defineindicator)
  - [TrendCraft.use()](#trendcraftuse)
  - [Built-in Plugins](#built-in-plugins)
- [Signal Explainability](#signal-explainability)
- [Composable Indicator Algebra](#composable-indicator-algebra)
- [Alpha Decay Monitor](#alpha-decay-monitor)
- [Adaptive Indicators](#adaptive-indicators)
- [Strategy Robustness Score](#strategy-robustness-score)
- [Pairs Trading](#pairs-trading)
- [Cross-Asset Correlation](#cross-asset-correlation)
- [Wyckoff / VSA](#wyckoff--vsa)
- [Risk Analytics](#risk-analytics)
  - [VaR / CVaR](#calculatevarreturns-options)
  - [Rolling VaR](#rollingvarreturns-options)
  - [Risk Parity](#riskparityallocationreturnsseries-options)
  - [Correlation-Adjusted Sizing](#correlationadjustedsizecurrentreturns-portfolioreturns-options)
  - [Drawdown Distribution](#drawdowndistributiondrawdowndepths-numbins)
  - [Conditional Drawdown](#conditionaldrawdownreturns-drawdowndepths-volatilities)
  - [Recovery Time Estimate](#estimaterecoverytimecurrentdrawdown-historicaldrawdowns)
  - [Ulcer Performance Index](#ulcerperformanceindexequitycurve-riskfreerate-annualizationopts)
- [Meta-Strategy](#meta-strategy)
  - [Equity Curve Filter](#applyequitycurvefilterresult-options)
  - [Strategy Rotation](#rotatestrategiesresults-options)
- [Harmonic Pattern Detection](#harmonic-pattern-detection)
- [GARCH Volatility](#garch-volatility)
- [Pareto Multi-Objective Optimization (NSGA-II)](#pareto-multi-objective-optimization-nsga-ii)
- [Backtest Realism](#backtest-realism)
- [Stress Testing](#stress-testing)
- [Strategy JSON Serialization](#strategy-json-serialization)
  - [Pre-built Registries](#pre-built-registries)
  - [ConditionRegistry](#conditionregistry)
  - [Serialize / Parse](#serializestrategystrategy--parsestrategyjson)
  - [Hydrate / Load](#hydrateconditionspec-registry--loadstrategyjson-registry)
  - [Validate](#validateconditionspecspec-registry--validatestrategyjsonjson)
- [Live Streaming & Series Metadata](#live-streaming--series-metadata)
  - [createLiveCandle](#createlivecandleoptions-fromstate)
  - [livePresets](#livepresets)
  - [indicatorPresets](#indicatorpresets)
  - [tagSeries / SeriesMeta](#tagseries--seriesmeta)
- [Types](#types)

---

## Indicators

### Moving Averages

#### `sma(candles, options)`

Simple Moving Average.

```typescript
const result = sma(candles, { period: 20 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | required | Number of periods |
| `source` | `PriceSource` | `'close'` | Price source (`'open'`, `'high'`, `'low'`, `'close'`, `'hl2'`, `'hlc3'`, `'ohlc4'`) |

**Returns:** `Series<number | null>`

---

#### `wma(candles, options)`

Weighted Moving Average.

```typescript
const result = wma(candles, { period: 20 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | required | Number of periods |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<number | null>`

---

#### `ema(candles, options)`

Exponential Moving Average.

```typescript
const result = ema(candles, { period: 12 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | required | Number of periods |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<number | null>`

---

#### `hma(candles, options)`

Hull Moving Average — reduces lag while maintaining smoothness using nested WMA calculations.

```typescript
const result = hma(candles);
const custom = hma(candles, { period: 20, source: 'close' });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `9` | HMA period (must be >= 2) |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<number | null>`

**Formula:** `HMA(n) = WMA(2 * WMA(n/2) - WMA(n), sqrt(n))`

---

#### `mcginleyDynamic(candles, options)`

McGinley Dynamic — an adaptive moving average that automatically adjusts speed based on market conditions, reducing lag in fast markets.

```typescript
const result = mcginleyDynamic(candles);
const custom = mcginleyDynamic(candles, { period: 14, k: 0.6 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | Lookback period |
| `k` | `number` | `0.6` | Adjustment constant |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<number | null>`

**Formula:** `MD[i] = MD[i-1] + (Close - MD[i-1]) / (k × period × (Close/MD[i-1])^4)`

---

#### `emaRibbon(candles, options)`

EMA Ribbon — multiple EMAs plotted together to visualize trend strength and direction. Bullish when shorter EMAs are above longer ones.

```typescript
const result = emaRibbon(candles);
const custom = emaRibbon(candles, { periods: [8, 13, 21, 34, 55] });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `periods` | `number[]` | `[8, 13, 21, 34, 55]` | EMA periods (shortest to longest) |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<EmaRibbonValue>`

```typescript
interface EmaRibbonValue {
  values: (number | null)[];    // EMA values (sorted by period, shortest first)
  bullish: boolean | null;      // True if all EMAs in bullish order
  expanding: boolean | null;    // True if ribbon spread is widening
}
```

**Interpretation:**
- **Bullish alignment**: Shorter EMAs above longer EMAs — strong uptrend
- **Bearish alignment**: Shorter EMAs below longer EMAs — strong downtrend
- **Expanding**: Trend is strengthening
- **Contracting**: Trend is weakening or reversing

The result's `__meta.label` names the periods, shortest first (`"EMA Ribbon(8, 13, 21, 34, 55)"`), and `__meta.lineLabels` names each line in the order of `values` (`["EMA 8", "EMA 13", ...]`).

The `emaRibbon` entry of `indicatorPresets` / `livePresets` takes one period per line, `period1` … `period5` (defaults 8, 13, 21, 34, 55), each with a field in `paramSchema`. A `periods` array passed in takes precedence over `period1` … `period5` (they are then ignored) and may hold any number of periods.

---

### Trend

#### `ichimoku(candles, options)`

Ichimoku Kinko Hyo (一目均衡表).

```typescript
const result = ichimoku(candles);
const custom = ichimoku(candles, { tenkanPeriod: 7, kijunPeriod: 22, senkouBPeriod: 44 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `tenkanPeriod` | `number` | `9` | Tenkan-sen (Conversion Line) period |
| `kijunPeriod` | `number` | `26` | Kijun-sen (Base Line) period |
| `senkouBPeriod` | `number` | `52` | Senkou Span B period |
| `displacement` | `number` | `26` | Displacement period for Kumo and Chikou |

**Returns:** `IchimokuSeries` — a `Series<IchimokuValue>`, one row per candle, plus `future`

```typescript
interface IchimokuValue {
  tenkan: number | null;   // Conversion Line (転換線)
  kijun: number | null;    // Base Line (基準線)
  senkouA: number | null;  // Leading Span A (先行スパンA)
  senkouB: number | null;  // Leading Span B (先行スパンB)
  chikou: number | null;   // Lagging Span (遅行スパン)
}
```

The Senkou spans are plotted `displacement` bars ahead, so the last candles
already fix the cloud for the next `displacement` bars. Those bars have no
candle yet, so the rows stop at the last candle and the cloud ahead is in
`result.future`:

```typescript
const ichi = ichimoku(candles);
ichi.future.length;  // 26 (displacement); empty without candles
ichi.future[0];      // { senkouA, senkouB } one bar after the last candle
ichi.future[25];     // 26 bars after it
```

`future` is non-enumerable, like `__meta`: the rows compare and serialize as
before, and a copy of the array (`slice`, `map`, JSON) leaves it out. The
series label is `Ichimoku(9, 26, 52)`, with the periods used, and names the
displacement when it is not 26 (`Ichimoku(9, 26, 52, 22)`). The incremental
`createIchimoku()` returns the same values from its `future()` method;
`future(candle)` gives the cloud ahead of a bar still forming without
changing the state, as `peek()` does.

---

#### `supertrend(candles, options)`

Supertrend trend-following indicator.

```typescript
const result = supertrend(candles);
const custom = supertrend(candles, { period: 7, multiplier: 2 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `10` | ATR period |
| `multiplier` | `number` | `3` | ATR multiplier |

**Returns:** `Series<SupertrendValue>`

```typescript
interface SupertrendValue {
  supertrend: number | null;  // Supertrend value (support/resistance)
  direction: 1 | -1 | 0;      // 1 = bullish, -1 = bearish, 0 = undefined (warm-up, or no band broken yet)
  upperBand: number | null;   // Upper band
  lowerBand: number | null;   // Lower band
}
```

---

#### `parabolicSar(candles, options)`

Parabolic SAR (Stop and Reverse) trend-following indicator.

```typescript
const result = parabolicSar(candles);
const custom = parabolicSar(candles, { step: 0.01, max: 0.1 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `step` | `number` | `0.02` | Acceleration Factor increment |
| `max` | `number` | `0.2` | Maximum Acceleration Factor |

**Returns:** `Series<ParabolicSarValue>`

```typescript
interface ParabolicSarValue {
  sar: number | null;       // SAR value
  direction: 1 | -1 | 0;    // 1 = bullish (SAR below), -1 = bearish (SAR above), 0 = undefined
  isReversal: boolean;      // True when trend reverses
  af: number | null;        // Current Acceleration Factor
  ep: number | null;        // Extreme Point (highest high or lowest low)
}
```

---

#### `linearRegression(candles, options)`

Least-squares line over a rolling window, with a band at a multiple of the residual standard deviation.

```typescript
const lr = linearRegression(candles);                          // period 14, stdDev 2
const custom = linearRegression(candles, { period: 20, stdDev: 1.5 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | Bars in each fit (at least 2) |
| `stdDev` | `number` | `2` | Residual standard deviations between the line and `upper` / `lower` |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<LinearRegressionValue | null>` (null for the first `period − 1` bars)

```typescript
interface LinearRegressionValue {
  value: number;          // The line fitted over the last `period` bars, at this bar (matches TA-Lib LINEARREG)
  upper: number;          // value + stdDev × residualStdDev
  lower: number;          // value − stdDev × residualStdDev
  slope: number;          // Price per bar
  intercept: number;      // The line at the first bar of the window
  rSquared: number;       // Coefficient of determination (0-1)
  residualStdDev: number; // √(Σ residual² / period): spread of the prices about the line
}
```

Each bar has its own fit, so joining `value`, `upper` and `lower` across bars gives a curved band that follows the price (the `linearRegression` preset, "Linear Regression Band"). A regression channel is one straight line instead: take the last bar's fit, put the line at `intercept + slope × t` for bar `t = 0 … period − 1` of the window, and the channel lines `stdDev × residualStdDev` above and below it. The `linearRegressionChannel` preset ("Linear Regression Channel", period 100) draws that over the last `period` bars.

The incremental `createLinearRegression({ period, stdDev, source })` gives the same values bar by bar.

---

### Momentum

#### `rsi(candles, options)`

Relative Strength Index (Wilder's method).

```typescript
const result = rsi(candles, { period: 14 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | RSI period |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<number | null>` (0-100 scale)

---

#### `macd(candles, options)`

Moving Average Convergence Divergence.

```typescript
const result = macd(candles, { fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `fastPeriod` | `number` | `12` | Fast EMA period |
| `slowPeriod` | `number` | `26` | Slow EMA period |
| `signalPeriod` | `number` | `9` | Signal line period |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<MacdValue>`

```typescript
interface MacdValue {
  macd: number | null;      // MACD line
  signal: number | null;    // Signal line
  histogram: number | null; // MACD - Signal
}
```

---

#### `stochastics(candles, options)`

Stochastics Oscillator.

```typescript
// Slow Stochastics (default, slowing = 3)
const result = stochastics(candles, { kPeriod: 14, dPeriod: 3 });

// Fast Stochastics
const fast = fastStochastics(candles, { kPeriod: 14, dPeriod: 3 });

// Slow Stochastics
const slow = slowStochastics(candles, { kPeriod: 14, dPeriod: 3 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `kPeriod` | `number` | `14` | %K period |
| `dPeriod` | `number` | `3` | %D smoothing period |
| `slowing` | `number` | `3` | %K smoothing (for slow stochastics) |

**Returns:** `Series<StochasticsValue>`

```typescript
interface StochasticsValue {
  k: number | null;  // %K line
  d: number | null;  // %D line
}
```

The series label names all three periods, `Stoch(kPeriod, dPeriod, slowing)` (`"Stoch(14, 3, 3)"` by default). `fastStochastics` and `slowStochastics` are named after themselves with the two periods they take: `"Fast Stoch(14, 3)"` and `"Slow Stoch(14, 3)"`.

---

#### `dmi(candles, options)`

Directional Movement Index with ADX.

```typescript
const result = dmi(candles, { period: 14, adxPeriod: 14 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | DI period |
| `adxPeriod` | `number` | `14` | ADX smoothing period |

**Returns:** `Series<DmiValue>`

```typescript
interface DmiValue {
  plusDi: number | null;   // +DI
  minusDi: number | null;  // -DI
  adx: number | null;      // ADX
}
```

A bar whose high rises by exactly as much as its low falls counts as neither direction.
The two moves are compared as computed, so with decimal prices floating-point rounding can
make equal moves differ and count such a bar for one side. TA-Lib reads these bars
the same way.

---

#### `stochRsi(candles, options)`

Stochastic RSI.

```typescript
const result = stochRsi(candles, {
  rsiPeriod: 14,
  stochPeriod: 14,
  kPeriod: 3,
  dPeriod: 3
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `rsiPeriod` | `number` | `14` | RSI period |
| `stochPeriod` | `number` | `14` | Stochastics period |
| `kPeriod` | `number` | `3` | %K smoothing |
| `dPeriod` | `number` | `3` | %D smoothing |

**Returns:** `Series<StochRsiValue>`

```typescript
interface StochRsiValue {
  stochRsi: number | null;  // Raw StochRSI value (0-100)
  k: number | null;  // %K line (smoothed StochRSI)
  d: number | null;  // %D line (SMA of %K)
}
```

---

#### `cci(candles, options)`

Commodity Channel Index.

```typescript
const result = cci(candles);
const custom = cci(candles, { period: 14 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | CCI period |
| `constant` | `number` | `0.015` | Constant multiplier |

**Returns:** `Series<number | null>` (typically -100 to +100, but can exceed)

---

#### `williamsR(candles, options)`

Williams %R momentum indicator.

```typescript
const result = williamsR(candles);
const custom = williamsR(candles, { period: 7 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | Williams %R period |

**Returns:** `Series<number | null>` (-100 to 0 scale)

---

#### `roc(candles, options)`

Rate of Change.

```typescript
const result = roc(candles);
const custom = roc(candles, { period: 9 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `12` | ROC period |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<number | null>` (percentage)

---

#### `connorsRsi(candles, options)`

Connors RSI — composite momentum oscillator combining RSI, streak RSI, and ROC percentile rank.

```typescript
const result = connorsRsi(candles);
const custom = connorsRsi(candles, { rsiPeriod: 3, streakPeriod: 2, rocPeriod: 100 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `rsiPeriod` | `number` | `3` | RSI period for price |
| `streakPeriod` | `number` | `2` | RSI period for up/down streak |
| `rocPeriod` | `number` | `100` | Lookback period for ROC percent rank |

**Returns:** `Series<ConnorsRsiValue>`

```typescript
interface ConnorsRsiValue {
  crsi: number | null;          // Composite Connors RSI (average of 3 components)
  rsi: number | null;           // RSI of price
  streakRsi: number | null;     // RSI of consecutive up/down streak
  rocPercentile: number | null; // Percent rank of 1-period ROC
}
```

**Interpretation:**
- Below 10: Strongly oversold (mean reversion buy signal)
- Above 90: Strongly overbought (mean reversion sell signal)
- CRSI = (RSI + StreakRSI + PercentRank) / 3

---

#### `imi(candles, options)`

Intraday Momentum Index — a variation of RSI using open-to-close price movement with simple rolling sums instead of Wilder's smoothing.

```typescript
const result = imi(candles);
const custom = imi(candles, { period: 14 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | Rolling sum period |

**Returns:** `Series<number | null>` (0-100 scale)

**Formula:** `IMI = 100 × SUM(gains, n) / (SUM(gains, n) + SUM(losses, n))`
- Gain = Close - Open (when Close > Open)
- Loss = Open - Close (when Open > Close)

**Interpretation:**
- Above 70: Overbought (strong intraday buying pressure)
- Below 30: Oversold (strong intraday selling pressure)
- 50: Neutral (equal buying and selling pressure)

---

#### `adxr(candles, options)`

ADXR (Average Directional Movement Index Rating) — smoothed version of ADX providing a lagging confirmation of trend strength.

```typescript
const result = adxr(candles);
const custom = adxr(candles, { period: 14, dmiPeriod: 14, adxPeriod: 14 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | ADXR lookback period |
| `dmiPeriod` | `number` | `14` | DMI calculation period |
| `adxPeriod` | `number` | `14` | ADX smoothing period |

**Returns:** `Series<number | null>`

**Formula:** `ADXR = (ADX[i] + ADX[i - (period - 1)]) / 2` (TA-Lib-conformant lookback)

**Interpretation:**
- Above 25: Trending market confirmed
- Below 20: Weak trend / ranging market
- Smoother than ADX, fewer false signals

---

### Volatility

#### `bollingerBands(candles, options)`

Bollinger Bands.

```typescript
const result = bollingerBands(candles, { period: 20, stdDev: 2 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | SMA period |
| `stdDev` | `number` | `2` | Standard deviation multiplier |
| `source` | `PriceSource` | `'close'` | Price source |

**Returns:** `Series<BollingerBandsValue>`

```typescript
interface BollingerBandsValue {
  upper: number | null;     // Upper band
  middle: number | null;    // Middle band (SMA)
  lower: number | null;     // Lower band
  percentB: number | null;  // %B indicator
  bandwidth: number | null; // Band width
}
```

---

#### `atr(candles, options)`

Average True Range (Wilder's method).

```typescript
const result = atr(candles, { period: 14 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | ATR period |

**Returns:** `Series<number | null>`

---

#### `historicalVolatility(candles, options)`

Historical (close-to-close) volatility: the sample standard deviation of log returns over `period`, annualized and in percent (`StdDev × √annualFactor × 100`).

```typescript
const hv = historicalVolatility(candles, { period: 20 });
// Hourly bars of a 6.5-hour session (7 bars a day): 252 × 7 bars a year
const hvHourly = historicalVolatility(candles, { annualFactor: 252 * 7 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | Returns in the window (at least 2) |
| `annualFactor` | `number` | `252` | Bars per year. 252 fits daily bars of a stock market; for other bars give the number of bars a year (365 for daily crypto, 252 × bars per session for intraday) |
| `source` | `PriceSource` | `'close'` | Price the returns are taken from |

**Returns:** `Series<number | null>` (annualized %, null until there are `period` returns)

---

#### `garmanKlass(candles, options)`

Garman-Klass volatility: an estimator from each bar's open, high, low and close, more efficient than close-to-close volatility. Annualized and in percent, like `historicalVolatility()`.

```typescript
const gk = garmanKlass(candles, { period: 20 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | Bars in the window |
| `annualFactor` | `number` | `252` | Bars per year (see `historicalVolatility()`) |

**Returns:** `Series<number | null>` (annualized %)

---

#### `donchianChannel(candles, options)`

Donchian Channel.

```typescript
const result = donchianChannel(candles, { period: 20 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | Lookback period |

**Returns:** `Series<DonchianValue>`

```typescript
interface DonchianValue {
  upper: number | null;   // Highest high
  middle: number | null;  // (Upper + Lower) / 2
  lower: number | null;   // Lowest low
}
```

---

#### `keltnerChannel(candles, options)`

Keltner Channel volatility envelope using EMA and ATR.

```typescript
const result = keltnerChannel(candles);
const custom = keltnerChannel(candles, { emaPeriod: 20, atrPeriod: 10, multiplier: 2 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `emaPeriod` | `number` | `20` | EMA period for the middle line |
| `atrPeriod` | `number` | `10` | ATR period for band calculation |
| `multiplier` | `number` | `2` | ATR multiplier for band width |

**Returns:** `Series<KeltnerChannelValue>`

```typescript
interface KeltnerChannelValue {
  upper: number | null;   // Upper band (EMA + multiplier * ATR)
  middle: number | null;  // Middle line (EMA)
  lower: number | null;   // Lower band (EMA - multiplier * ATR)
}
```

---

#### `choppinessIndex(candles, options)`

Choppiness Index — measures whether the market is choppy (range-bound) or trending.

```typescript
const result = choppinessIndex(candles);
const custom = choppinessIndex(candles, { period: 7 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | Lookback period |

**Returns:** `Series<number | null>` (0-100 scale)

**Formula:** `CHOP = 100 * LOG10(SUM(ATR(1), period) / (Highest High - Lowest Low)) / LOG10(period)`

**Interpretation:**
- Above 61.8: Market is choppy/consolidating — avoid trend-following strategies
- Below 38.2: Market is trending strongly — good for trend-following
- Values oscillate between these extremes

---

### Volume

#### `vwap(candles, options)`

Volume Weighted Average Price.

```typescript
// Session VWAP (resets at UTC midnight)
const result = vwap(candles);

// Rolling VWAP over 20 periods
const rolling = vwap(candles, { resetPeriod: 'rolling', period: 20 });

// Anchored to a trading session: resets at the open, ignores extended hours
const nyVwap = vwap(candles, {
  session: { name: 'regular', startHour: 9, startMinute: 30, endHour: 16, endMinute: 0, timezone: 'America/New_York' },
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `resetPeriod` | `'session' \| 'rolling' \| number` | `'session'` | Reset period type. Only the default `'session'` may be combined with `session` |
| `period` | `number` | `20` | Period for rolling VWAP |
| `bandMultipliers` | `number[]` | — | Additional σ-band multipliers (e.g., `[2, 3]` for ±2σ, ±3σ) |
| `session` | `SessionDefinition` | — | Anchor the average to a trading session (see below) |

**Session anchoring**

Without `session`, the average restarts at UTC midnight rather than at a session boundary. For a series limited to regular trading hours the two often coincide — a US equity day sits inside one UTC date — but it breaks once the series carries extended hours: UTC midnight is 19:00 or 20:00 in New York, part-way through the post-market, so one reset period runs from there through the next day's pre-market, regular session and post-market. It never lines up for a session that itself crosses UTC midnight.

With `session`, the average restarts when the session does, in the session's own timezone, and only bars inside it contribute. Bars outside the window, and bars inside one of its breaks, return `null` and leave the running totals untouched, so a lunch break pauses the average rather than restarting it. Sessions that cross midnight stay whole, as do sessions running through a DST change.

Combining `session` with `resetPeriod: 'rolling'` or a bar count throws, rather than silently honoring one of them.

**Returns:** `Series<VwapValue>`

```typescript
interface VwapValue {
  vwap: number | null;   // VWAP value
  upper: number | null;  // Upper band (VWAP + stdDev)
  lower: number | null;  // Lower band (VWAP - stdDev)
  bands?: VwapBand[];    // Additional bands when bandMultipliers is set
}

interface VwapBand {
  upper: number;  // Upper band value
  lower: number;  // Lower band value
}
```

---

#### `obv(candles)`

On-Balance Volume.

```typescript
const result = obv(candles);
```

**Returns:** `Series<number>`

---

#### `mfi(candles, options)`

Money Flow Index.

```typescript
const result = mfi(candles, { period: 14 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | MFI period |

**Returns:** `Series<number | null>` (0-100 scale). A window with no money flow on either side — flat typical price, or zero volume — reads `50` (neutral); only positive flow reads `100`, only negative `0`.

---

#### `volumeMa(candles, options)`

Volume Moving Average.

```typescript
const result = volumeMa(candles, { period: 20 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | required | MA period |
| `type` | `'sma' \| 'ema'` | `'sma'` | Moving average type |

**Returns:** `Series<number | null>`

---

#### `cmf(candles, options)`

Chaikin Money Flow - measures buying and selling pressure over a period.

```typescript
const result = cmf(candles);
const custom = cmf(candles, { period: 21 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | CMF period |

**Returns:** `Series<number | null>` (-1 to +1 scale)

**Interpretation:**
- Positive values indicate buying pressure (accumulation)
- Negative values indicate selling pressure (distribution)
- Values above +0.1 suggest strong buying pressure
- Values below -0.1 suggest strong selling pressure

---

#### `volumeAnomaly(candles, options)`

Detect unusual volume spikes using statistical methods.

```typescript
const result = volumeAnomaly(candles);
const custom = volumeAnomaly(candles, { period: 20, highThreshold: 2.0, extremeThreshold: 3.0 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | Period for average volume calculation |
| `highThreshold` | `number` | `2.0` | Ratio threshold for "high" volume |
| `extremeThreshold` | `number` | `3.0` | Ratio threshold for "extreme" volume |

**Returns:** `Series<VolumeAnomalyValue>`

```typescript
interface VolumeAnomalyValue {
  volume: number;           // Current volume
  avgVolume: number;        // Average volume over period
  ratio: number;            // Current / Average ratio
  isAnomaly: boolean;       // True if ratio exceeds threshold
  level: 'normal' | 'high' | 'extreme' | null;  // Anomaly level
  zScore: number | null;    // Z-score for statistical significance
}
```

---

#### `volumeProfile(candles, options)`

Calculate Volume Profile with Point of Control (POC) and Value Area.

```typescript
const result = volumeProfile(candles);
const custom = volumeProfile(candles, { period: 20, levels: 24, valueAreaPercent: 0.7 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | all candles | Lookback period (last N candles; omit to use the entire array) |
| `levels` | `number` | `24` | Number of price levels (integer, at least 2) |
| `valueAreaPercent` | `number` | `0.7` | Value Area fraction, in (0, 1] |

**Returns:** `VolumeProfileValue`

```typescript
interface VolumeProfileValue {
  levels: VolumePriceLevel[];  // Volume at each price level
  poc: number;                 // Point of Control (highest volume price)
  vah: number;                 // Value Area High
  val: number;                 // Value Area Low
  periodHigh: number;          // Period high price
  periodLow: number;           // Period low price
}
```

`val <= poc <= vah` always holds within `[periodLow, periodHigh]`. A window with no volume at all is read as uniformly traded: `val = periodLow`, `vah = periodHigh`, `poc` at the midpoint. The value-area and POC backtest conditions (`inValueArea`, `nearPoc`, `priceAbovePoc`, `priceBelowPoc`, `breakoutVah`, `breakdownVal`) do not fire on such a window.

```typescript
interface VolumePriceLevel {
  priceLow: number;   // Price level lower bound
  priceHigh: number;  // Price level upper bound
  priceMid: number;   // Price level midpoint
  volume: number;     // Total volume at this price level
  volumePercent: number;  // Percentage of total volume
}
```

---

#### `volumeProfileSeries(candles, options)`

Calculate Volume Profile as a time series (rolling window).

```typescript
const result = volumeProfileSeries(candles, { period: 20 });
```

**Returns:** `Series<VolumeProfileValue | null>`

---

#### `volumeTrend(candles, options)`

Analyze whether volume confirms or diverges from price trend.

```typescript
const result = volumeTrend(candles);
const custom = volumeTrend(candles, { pricePeriod: 10, volumePeriod: 10, maPeriod: 20 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `pricePeriod` | `number` | `10` | Period for price trend detection |
| `volumePeriod` | `number` | `10` | Period for volume trend detection |
| `maPeriod` | `number` | `20` | Period for volume MA baseline |
| `minPriceChange` | `number` | `2.0` | Minimum price change % for trend |

**Returns:** `Series<VolumeTrendValue>`

```typescript
interface VolumeTrendValue {
  priceTrend: 'up' | 'down' | 'neutral';    // Price direction
  volumeTrend: 'up' | 'down' | 'neutral';   // Volume direction
  isConfirmed: boolean;                      // Volume confirms price trend
  hasDivergence: boolean;                    // Volume diverges from price
  confidence: number;                        // Confidence score (0-100)
}
```

**Interpretation:**
- **Confirmed uptrend**: Price rising + volume increasing
- **Confirmed downtrend**: Price falling + volume increasing (strong selling)
- **Bullish divergence**: Price falling + volume decreasing (selling exhaustion)
- **Bearish divergence**: Price rising + volume decreasing (weak rally)

---

#### `anchoredVwap(candles, options)`

Anchored VWAP — calculates VWAP from an arbitrary anchor timestamp. Used by institutional investors to determine cost basis from significant events.

```typescript
const result = anchoredVwap(candles, { anchorTime: Date.parse('2024-01-15') });
const withBands = anchoredVwap(candles, { anchorTime: Date.parse('2024-01-15'), bands: 2 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `anchorTime` | `number` | required | Anchor timestamp (ms since epoch) |
| `bands` | `number` | `0` | Number of standard deviation bands (0, 1, or 2) |

**Returns:** `Series<AnchoredVwapValue>`

```typescript
interface AnchoredVwapValue {
  vwap: number | null;     // VWAP value
  upper1?: number | null;  // +1σ band (if bands >= 1)
  lower1?: number | null;  // -1σ band (if bands >= 1)
  upper2?: number | null;  // +2σ band (if bands >= 2)
  lower2?: number | null;  // -2σ band (if bands >= 2)
}
```

---

#### `elderForceIndex(candles, options)`

Elder's Force Index — measures the force behind price movements by combining price change and volume, smoothed with EMA.

```typescript
const result = elderForceIndex(candles);
const custom = elderForceIndex(candles, { shortPeriod: 2, longPeriod: 13 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `shortPeriod` | `number` | `2` | Short EMA period (entry timing) |
| `longPeriod` | `number` | `13` | Long EMA period (trend bias) |

**Returns:** `Series<ElderForceIndexValue>` (`{ short: number|null; long: number|null }`)

**Formula:** `Force = (Close - Previous Close) × Volume`, then smoothed with EMA.

**Interpretation:**
- Positive: Bulls are in control
- Negative: Bears are in control
- Zero-line crossovers signal trend changes

---

#### `easeOfMovement(candles, options)`

Ease of Movement (EMV) — measures the relationship between price change and volume, indicating how easily price moves.

```typescript
const result = easeOfMovement(candles);
const custom = easeOfMovement(candles, { period: 14, volumeDivisor: 100_000_000 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | SMA smoothing period |
| `volumeDivisor` | `number` | `100_000_000` | Volume scaling divisor |

**Returns:** `Series<number | null>`

**Formula:** `EMV = ((H+L)/2 - (prevH+prevL)/2) / ((Volume/divisor) / (H-L))`

**Interpretation:**
- Positive: Price is moving up easily on low volume
- Negative: Price is moving down easily
- Near zero: Price is having difficulty moving (high volume required)

---

#### `klinger(candles, options)`

Klinger Volume Oscillator — compares short-term and long-term volume force to identify long-term money flow trends.

```typescript
const result = klinger(candles);
const custom = klinger(candles, { shortPeriod: 34, longPeriod: 55, signalPeriod: 13 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `shortPeriod` | `number` | `34` | Short EMA period |
| `longPeriod` | `number` | `55` | Long EMA period |
| `signalPeriod` | `number` | `13` | Signal line EMA period |

**Returns:** `Series<KlingerValue>`

```typescript
interface KlingerValue {
  kvo: number | null;        // KVO line (short EMA - long EMA of Volume Force)
  signal: number | null;     // Signal line (EMA of KVO)
  histogram: number | null;  // KVO - Signal
}
```

**Interpretation:**
- KVO above signal: Bullish volume trend
- KVO below signal: Bearish volume trend
- Zero-line crossover confirms trend direction

---

#### `twap(candles, options)`

Time-Weighted Average Price — equal-weighted average of typical prices within a session, commonly used as an execution benchmark.

```typescript
const result = twap(candles);
const fixed = twap(candles, { sessionResetPeriod: 30 });

// Anchored to a trading session, like session VWAP
const nyTwap = twap(candles, {
  session: { name: 'regular', startHour: 9, startMinute: 30, endHour: 16, endMinute: 0, timezone: 'America/New_York' },
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `sessionResetPeriod` | `'session' \| number` | `'session'` | Reset at each day or every N candles. Only the default `'session'` may be combined with `session` |
| `session` | `SessionDefinition` | — | Anchor the average to a trading session — same semantics as [`vwap`](#vwapcandles-options) |

**Returns:** `Series<number | null>`

**Formula:** `TWAP = Cumulative Sum(Typical Price) / Count` within session

---

#### `weisWave(candles, options)`

Weis Wave Volume — accumulates volume within directional price waves. When price reverses direction, a new wave begins.

```typescript
const result = weisWave(candles);
const custom = weisWave(candles, { method: 'highlow', threshold: 0.5 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `method` | `'close' \| 'highlow'` | `'close'` | Price method for direction detection |
| `threshold` | `number` | `0` | Minimum price change to trigger a new wave |

**Returns:** `Series<WeisWaveValue>`

```typescript
interface WeisWaveValue {
  waveVolume: number;            // Cumulative volume for current wave
  direction: 'up' | 'down';     // Current wave direction
}
```

**Interpretation:**
- Large up-wave volume with small down-wave volume: Strong accumulation
- Large down-wave volume with small up-wave volume: Strong distribution
- Divergence between wave volume and price: Potential reversal

---

#### `marketProfile(candles, options)`

Market Profile / TPO — analyzes time spent at each price level, identifying POC and Value Area per session.

```typescript
const result = marketProfile(candles);
const custom = marketProfile(candles, { tickSize: 0.5, valueAreaPercent: 0.70 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `tickSize` | `number` | `auto` | Price bucket size (0 = auto-detect) |
| `sessionResetPeriod` | `'session' \| number` | `'session'` | Session reset logic |
| `valueAreaPercent` | `number` | `0.70` | Fraction of TPOs for the Value Area, in (0, 1] (0.70 = 70%) |

**Returns:** `Series<MarketProfileValue>`

```typescript
interface MarketProfileValue {
  poc: number | null;                    // Point of Control (most visited price)
  valueAreaHigh: number | null;          // Value Area High
  valueAreaLow: number | null;          // Value Area Low
  profile: Map<number, number> | null;   // Price level → TPO count
}
```

**Interpretation:**
- **POC**: Strongest support/resistance level — "fair value"
- **Value Area**: 70% of time spent here — acceptance zone
- Price above VAH: Breakout potential, overbought
- Price below VAL: Breakdown potential, oversold

---

#### `cvd(candles, options?)`

Cumulative Volume Delta — the running total of each bar's buying (up) volume minus selling (down) volume. With `lowerTimeframeCandles`, each bar's delta is built from the lower-timeframe bars inside it; without them, from the bar's own direction. `anchor` sets when the total starts again from zero.

```typescript
// Daily chart, each day's delta from its intraday (e.g. 5-minute) bars
const cvdData = cvd(dailyCandles, { lowerTimeframeCandles: intradayCandles });

// Hourly chart from its own bars, starting again every UTC day
const intraday = cvd(hourlyCandles, { anchor: "day" });

const current = cvdData[cvdData.length - 1].value;
const previous = cvdData[cvdData.length - 2].value;

// CVD increasing = net buying pressure
if (current > previous) {
  // Buying pressure dominant
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `lowerTimeframeCandles` | `Candle[] \| NormalizedCandle[]` | — | Lower-timeframe candles over the same period, in ascending time order with no repeated time, stamped at their open like `candles` |
| `anchor` | `"none" \| "session" \| "day" \| "week" \| "month" \| "year"` | `"session"` with `session`, else `"none"` | When the running total starts again from zero. Calendar periods are UTC; weeks start on Monday |
| `session` | `SessionDefinition` | — | Session for the `"session"` anchor: the total starts again at each session's first bar, in the session's timezone. Bars outside the session window keep adding to the current total. Cannot be combined with another anchor |

**Calculation:**
- Each bar (a lower-timeframe bar when `lowerTimeframeCandles` is given, else the chart bar) counts its whole volume as up when `close > open` and as down when `close < open`.
- When `close == open`: up if the close is above the previous bar's close, down if below, and the previous bar's side if equal. The first bar, with no previous bar, counts as up. Lower-timeframe bars are compared with the previous lower-timeframe bar, also across chart bar boundaries.
- `delta = up volume - down volume` of each chart bar
- `CVD = running sum of delta`, restarted at each `anchor` period

Both `candles` and `lowerTimeframeCandles` must be stamped at the open of their period (an hourly bar for 10:00–11:00 at 10:00). With bars stamped at their close, each chart bar picks up the lower-timeframe bars of the period after it.

A lower-timeframe candle counts toward the chart bar whose interval contains its time. A chart bar's interval runs from its time until the next bar starts, but no longer than the bar spacing, the median gap between consecutive chart bars (one hour for an hourly chart, one day for a daily chart with weekend gaps); the last bar's interval is that spacing long. Bars four weeks or more apart (months, quarters, years) run up to the next bar unless the gap is more than 1.25 times the spacing (a missing month), since months differ in length. The last of them ends where the next period's bar would be when the bars are clearly calendar periods, each stamped near a month start (from less than a day before it to a week after it): at the same offset from the next month start when every bar has the same offset (the 1st, a fixed day such as the 5th, local midnight) and the gaps vary as months do, or the bars are yearly; at the last bar's offset when the offsets are at most an hour apart (local midnight shifted by daylight saving time, so the end can be an hour off in the month the clocks change); at the next UTC month start when the offsets differ otherwise, as first trading days do (or at the last bar's local midnight if that is on the 1st, before the UTC month start). A market that opens before 00:00 UTC (Sydney, Auckland) can then have its next period's first hours counted under the last bar. Otherwise, as for bars a fixed number of days apart (4-week or 13-week bars) and short runs whose gaps happen to be equal, the last bar is the spacing long. A lower-timeframe candle outside every interval is ignored: one before the first bar, one after the last bar's interval (data newer than the chart), or one in a gap between bars (such as after-hours and pre-market data under regular-hours bars). With a single chart bar there is no spacing to measure, and every later lower-timeframe candle counts toward it. A chart bar with no lower-timeframe candle inside it (e.g. older than the lower-timeframe history) uses its own direction.

Without lower-timeframe candles each bar's delta is `+volume` or `-volume`: a coarse estimate, since a bar that closed up may have traded mostly down. Lower-timeframe candles narrow that down; neither form sees which side of the book each trade hit, which needs tick data.

**Returns:** `Series<number>`

**Throws:** if `anchor` is unknown, `"session"` is given without `session`, `session` is combined with another anchor, or `lowerTimeframeCandles` is not in ascending time order or has two candles at the same time.

**Interpretation:**
- Rising CVD: Net buying pressure (accumulation)
- Falling CVD: Net selling pressure (distribution)
- CVD diverging from price signals potential reversal

**Streaming:** `incremental.createCvd({ anchor?, session? })` gives the same values bar by bar. To build deltas from lower-timeframe bars, feed it the lower-timeframe bars: its value after a chart bar's last lower-timeframe bar equals the batch value for that chart bar, as long as every chart bar has lower-timeframe bars inside it, none falls outside the chart bars' intervals, and each anchor period starts at a chart bar.

---

#### `cvdWithSignal(candles, options)`

CVD with optional EMA smoothing and a signal line.

```typescript
const data = cvdWithSignal(candles, { smoothing: 5, signalPeriod: 9 });
const last = data[data.length - 1].value;

// CVD crossing above signal = bullish
if (last.cvd > last.signal!) {
  // Bullish momentum
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `smoothing` | `number` | `1` | EMA smoothing period for CVD (1 = no smoothing) |
| `signalPeriod` | `number` | `9` | EMA period for the signal line |
| `lowerTimeframeCandles`, `anchor`, `session` | | | As for [`cvd`](#cvdcandles-options) |

**Returns:** `Series<CvdWithSignalValue>`

```typescript
interface CvdWithSignalValue {
  cvd: number;              // CVD value (optionally smoothed)
  signal: number | null;    // Signal line (EMA of CVD), null during warmup
}
```

The series label names the signal line, `CVD + EMA(signalPeriod)` (`"CVD + EMA(9)"` by default), so it is not taken for plain `cvd`, which is `"CVD"`.

---

### S/R Zone Clustering

#### `srZones(candles, options)`

Identifies support and resistance zones by collecting price levels from multiple sources and clustering them using K-means++. Each zone is scored by touch count, source diversity, and recency.

```typescript
const result = srZones(candles);
console.log(result.zones[0]);
// { price: 100.5, low: 99.8, high: 101.2, touchCount: 5,
//   sourceDiversity: 3, sources: ['swing', 'pivot', 'round'], strength: 85 }
```

**Sources collected:**
- **Swing points**: Swing highs and lows
- **Pivot points**: PP, R1, R2, S1, S2
- **VWAP**: Last VWAP value
- **Volume Profile**: POC, Value Area High/Low
- **Round numbers**: Auto-detected interval based on price range
- **Custom levels**: User-provided price levels

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `numZones` | `number` | `auto` | Number of zones (auto: `min(max(3, levels/3), 15)`) |
| `zoneWidth` | `number` | `0.5` | ATR multiplier for zone width |
| `includeRoundNumbers` | `boolean` | `true` | Include round number levels |
| `includeSwingPoints` | `boolean` | `true` | Include swing point levels |
| `includePivotPoints` | `boolean` | `true` | Include pivot point levels |
| `includeVwap` | `boolean` | `true` | Include VWAP level |
| `includeVolumeProfile` | `boolean` | `true` | Include volume profile levels |
| `customLevels` | `number[]` | `[]` | Custom price levels |
| `swingLookback` | `number` | `5` | Swing point lookback bars |
| `maxIterations` | `number` | `50` | Max K-means iterations |

**Returns:** `SrZonesResult`

```typescript
interface SrZonesResult {
  zones: SrZone[];              // Zones sorted by strength descending
  rawLevels: PriceLevelSource[];  // All raw levels before clustering
}

interface SrZone {
  price: number;          // Weighted centroid
  low: number;            // Lower boundary (centroid − zoneWidth × ATR)
  high: number;           // Upper boundary (centroid + zoneWidth × ATR)
  touchCount: number;     // Number of raw levels in cluster
  sourceDiversity: number; // Number of unique source types
  sources: string[];      // List of unique source types
  strength: number;       // Score 0-100 (touchCount 40% + diversity 40% + recency 20%)
}
```

---

#### `srZonesSeries(candles, options)`

Rolling version of `srZones` — computes zones at each bar using a lookback window.

```typescript
const series = srZonesSeries(candles, { numZones: 5 });
const currentZones = series[series.length - 1].value;
```

**Returns:** `Series<SrZone[]>`

---

### Relative Strength

#### `benchmarkRS(candles, benchmark, options)`

Calculate Relative Strength comparing a stock against a benchmark (e.g., S&P 500, Nikkei 225).

```typescript
import { benchmarkRS } from 'trendcraft';

// Compare stock against market index
const rs = benchmarkRS(stockCandles, sp500Candles, { period: 52 });

// Find outperforming stocks
const latest = rs[rs.length - 1];
if (latest.value.rsRating !== null && latest.value.rsRating > 80 && latest.value.trend === 'up') {
  console.log('Strong relative strength!');
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `52` | Performance calculation period |
| `smaPeriod` | `number` | `52` | SMA period for Mansfield RS |
| `rankingLookback` | `number` | `252` | Lookback for percentile ranking |
| `flatThreshold` | `number` | `0.01` | Threshold for flat trend detection |

**Returns:** `Series<RSValue>`

```typescript
interface RSValue {
  rs: number;                    // Raw RS ratio (>1 = outperforming)
  rsRating: number | null;       // Percentile rank 0-100
  trend: 'up' | 'down' | 'flat'; // RS trend direction
  mansfieldRS: number | null;    // Deviation from SMA (%)
  outperformance: number;        // % outperformance vs benchmark
}
```

**Interpretation:**
- **RS > 1.0**: Stock outperforming benchmark
- **RS Rating > 80**: Stock in top 20% of historical comparisons
- **Mansfield RS > 0**: RS above its moving average (strengthening)

---

#### `calculateRSRating(candles, benchmark, period)`

Quick calculation of RS Rating only.

```typescript
const rating = calculateRSRating(stockCandles, sp500Candles, 52);
// Returns: 85 (stock in top 15%)
```

---

#### `isOutperforming(candles, benchmark, period, minOutperformance)`

Check if stock is outperforming benchmark.

```typescript
if (isOutperforming(stockCandles, sp500Candles, 52, 10)) {
  console.log('Stock beating benchmark by at least 10%');
}
```

---

#### Multi-Symbol RS Ranking

Compare relative strength across multiple stocks.

```typescript
import { rankByRS, topByRS, filterByRSPercentile } from 'trendcraft';

// Rank all stocks by RS
const symbolsData = new Map([
  ['AAPL', aaplCandles],
  ['GOOGL', googlCandles],
  ['MSFT', msftCandles],
]);

const rankings = rankByRS(symbolsData, { period: 52 });
// [{ symbol: 'AAPL', rank: 1, percentile: 92, ... }, ...]

// Get top 5 stocks
const top5 = topByRS(symbolsData, 5);

// Filter stocks in top 20%
const leaders = filterByRSPercentile(symbolsData, 80);
```

| Function | Description |
|----------|-------------|
| `rankByRS(symbolsData, options)` | Rank all symbols by RS |
| `topByRS(symbolsData, n, options)` | Get top N stocks by RS |
| `bottomByRS(symbolsData, n, options)` | Get bottom N stocks by RS |
| `filterByRSPercentile(symbolsData, minPercentile, options)` | Filter by RS percentile |
| `compareRS(symbol1, symbol2, period)` | Compare two stocks directly |

---

### Price

#### `highest(candles, period)` / `lowest(candles, period)`

Highest High / Lowest Low over n periods.

```typescript
const highestHigh = highest(candles, 20);
const lowestLow = lowest(candles, 20);
```

**Parameters:** `period` (number, required) — lookback period, passed as a positional parameter (the options-object form is only for `highestLowest(candles, { period })`).

**Returns:** `Series<number | null>`

---

#### `returns(candles, options)`

Price returns calculation.

```typescript
const simpleReturns = returns(candles, { period: 1 });
const logReturns = returns(candles, { period: 1, type: 'log' });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `1` | Return period |
| `type` | `'simple' \| 'log'` | `'simple'` | Return type (simple or log) |

**Returns:** `Series<number | null>` as fractions (a 1% rise is `0.01`). For simple returns in percent, use [`roc()`](#roccandles-options).

---

#### `pivotPoints(candles, options)`

Pivot Points for support and resistance levels.

```typescript
const result = pivotPoints(candles);
const fib = pivotPoints(candles, { method: 'fibonacci' });
// Daily levels on intraday bars, flat for each UTC day
const daily = pivotPoints(intradayCandles, { period: 'day' });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `method` | `'standard' \| 'fibonacci' \| 'woodie' \| 'camarilla' \| 'demark'` | `'standard'` | Calculation method |
| `period` | `'auto' \| 'day' \| 'week' \| 'month' \| 'bar'` | `'bar'` | The period whose high, low and close set the levels (see below) |

Each bar gets the levels of the previous period. With `'bar'` that is the
previous bar. With `'day'`, `'week'` or `'month'` it is the previous
completed period, so the levels stay the same for the whole period and step
at its boundary; the first period has none. The period the data begins in
still sets the second period's levels, unless the data begins clearly inside
it: later into its period than the next period's first bar, by more than the
longest gap between its bars (data from the 15th with `'month'`, or from
mid-session with `'day'`); then the second period has no
levels either. A holiday at the start, or a session that opens after 00:00
UTC, does not count against it. The rule cannot tell a few missing bars from
a holiday: data that starts up to about one bar gap late (a weekend for
daily bars, one bar for 24/7 data) counts as a full period, and the second
period's levels then come from it. If the data may start partway into a
period, drop the bars before the first full one.

Boundaries are in UTC, as in `resample()`: a day starts at 00:00 UTC, a week
on Monday 00:00 UTC, a month on the 1st. Bars stamped at local midnight east
of UTC (00:00 JST is 15:00 UTC the day before) fall in the previous UTC day,
so the periods start a bar early or late.

`'auto'` picks the period from the median gap between bars: `'day'` up to
15 minutes, `'week'` above that and below a day, `'month'` from a day up.
The `pivotPoints` entries in `indicatorPresets` and `livePresets` default to
`'auto'`. `createPivotPoints` takes the same option and settles `'auto'`
the same way from the candles in its `periodFrom` (or `warmUp`) option
before any bar is fed; the live preset gets them from the `LiveCandle`
history. Fed bar by bar with neither, it decides from the gap between its
first two bars.

Woodie weights the open of the current period: `(H + L + 2 × open) / 4`.
DeMark weights the previous period's high or low by whether that period
closed above or below its own open, and gives only R1 and S1.

The series label names a method other than `'standard'` and the period
used, e.g. `"Pivot(fibonacci, weekly)"`.

**Returns:** `Series<PivotPointsValue>`

```typescript
interface PivotPointsValue {
  pivot: number | null;  // Pivot Point (central level)
  r1: number | null;     // Resistance level 1
  r2: number | null;     // Resistance level 2
  r3: number | null;     // Resistance level 3
  s1: number | null;     // Support level 1
  s2: number | null;     // Support level 2
  s3: number | null;     // Support level 3
}
```

---

#### `autoTrendLine(candles, options)`

Automatic trend line detection using swing points. Draws resistance and support lines through recent swing highs and swing lows.

```typescript
const tl = autoTrendLine(candles, { leftBars: 10, rightBars: 10 });
const last = tl[tl.length - 1].value;
console.log(`Resistance: ${last.resistance}, Support: ${last.support}`);
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `leftBars` | `number` | `10` | Bars to the left for swing confirmation |
| `rightBars` | `number` | `10` | Bars to the right for swing confirmation |

**Returns:** `Series<AutoTrendLineValue>`

```typescript
interface AutoTrendLineValue {
  resistance: number | null;  // Resistance line value (interpolated)
  support: number | null;     // Support line value (interpolated)
}
```

---

#### `channelLine(candles, options)`

Channel line indicator that draws upper, lower, and middle channel lines using swing points.

```typescript
const ch = channelLine(candles, { leftBars: 10, rightBars: 10 });
const last = ch[ch.length - 1].value;
console.log(`Upper: ${last.upper}, Lower: ${last.lower}, Dir: ${last.direction}`);
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `leftBars` | `number` | `10` | Bars to the left for swing confirmation |
| `rightBars` | `number` | `10` | Bars to the right for swing confirmation |

**Returns:** `Series<ChannelLineValue>`

```typescript
interface ChannelLineValue {
  upper: number | null;                   // Upper channel line
  lower: number | null;                   // Lower channel line
  middle: number | null;                  // Middle channel line (average)
  direction: "up" | "down" | null;        // Channel direction
}
```

---

#### `fibonacciExtension(candles, options)`

Fibonacci Extension levels calculated from three swing points (A-B-C pattern).

```typescript
const ext = fibonacciExtension(candles, { leftBars: 10, rightBars: 10 });
const last = ext[ext.length - 1].value;
if (last.levels) {
  console.log(`161.8% target: ${last.levels["1.618"]}`);
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `leftBars` | `number` | `10` | Bars to the left for swing confirmation |
| `rightBars` | `number` | `10` | Bars to the right for swing confirmation |
| `levels` | `number[]` | `[0, 0.618, 1, 1.272, 1.618, 2, 2.618]` | Extension ratio levels |

**Returns:** `Series<FibonacciExtensionValue>`

```typescript
interface FibonacciExtensionValue {
  levels: Record<string, number> | null;           // Extension levels by ratio
  pointA: number | null;                           // Start of initial move
  pointB: number | null;                           // End of initial move
  pointC: number | null;                           // End of retracement
  direction: "bullish" | "bearish" | null;         // Extension direction
}
```

---

#### `andrewsPitchfork(candles, options)`

Andrew's Pitchfork indicator with median, upper, and lower handle lines.

```typescript
const pf = andrewsPitchfork(candles, { leftBars: 10, rightBars: 10 });
const last = pf[pf.length - 1].value;
console.log(`Median: ${last.median}, Upper: ${last.upper}, Lower: ${last.lower}`);
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `leftBars` | `number` | `10` | Bars to the left for swing confirmation |
| `rightBars` | `number` | `10` | Bars to the right for swing confirmation |

**Returns:** `Series<AndrewsPitchforkValue>`

```typescript
interface AndrewsPitchforkValue {
  median: number | null;  // Median line value
  upper: number | null;   // Upper handle line value
  lower: number | null;   // Lower handle line value
}
```

---

### Fibonacci Retracement

#### `fibonacciRetracement(candles, options)`

Calculate Fibonacci retracement levels based on swing points. Uses swing point detection to find the most recent swing high and swing low, then calculates retracement levels between them.

```typescript
const fib = fibonacciRetracement(candles, { leftBars: 10, rightBars: 10 });
const last = fib[fib.length - 1].value;
if (last.levels) {
  console.log(`61.8% level: ${last.levels["0.618"]}`);
  console.log(`Trend: ${last.trend}`);
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `leftBars` | `number` | `10` | Bars to the left for swing point confirmation |
| `rightBars` | `number` | `10` | Bars to the right for swing point confirmation |
| `levels` | `number[]` | `[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]` | Fibonacci ratio levels to calculate |

**Returns:** `Series<FibonacciRetracementValue>`

```typescript
interface FibonacciRetracementValue {
  levels: Record<string, number> | null;  // Fibonacci levels mapped by ratio string to price
  swingHigh: number | null;               // Price of the swing high used
  swingLow: number | null;                // Price of the swing low used
  trend: "up" | "down" | null;            // "up" if swing high is more recent
}
```

---

#### `openingRange(candles, options)`

Opening Range Breakout (ORB) — detects the opening range of a session and identifies breakouts.

```typescript
const result = openingRange(candles);
const custom = openingRange(candles, { minutes: 15, sessionResetPeriod: 'day' });

// Measured from a real session open rather than the first bar of the UTC day
const nyOrb = openingRange(candles, {
  minutes: 30,
  session: { name: 'regular', startHour: 9, startMinute: 30, endHour: 16, endMinute: 0, timezone: 'America/New_York' },
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `minutes` | `number` | `30` | Opening range duration in minutes |
| `sessionResetPeriod` | `'day' \| number` | `'day'` | Session reset mode. Only the default `'day'` may be combined with `session` |
| `session` | `SessionDefinition` | — | Measure the range from a trading session's open (see below) |

**Session anchoring**

Without `session`, the range is measured from the first bar of each UTC calendar day. For regular-hours-only data that bar is usually the open, so the two agree. Once the series carries extended hours it is not: UTC midnight is 19:00 or 20:00 in New York, so the UTC day begins with a post-market bar and the "opening range" is built from it.

With `session`, the range covers the first `minutes` of the session, measured from its official open in the session's own timezone. Bars outside the session, and bars inside one of its breaks, report `null`.

A day whose open was never observed reports **no range at all**. If a series starts at 09:45, it does not get a fresh 30-minute range measured from there: a range built from part of the window would be quoted as if it were the whole one, and breakouts would be measured against a level the market never set. The next day, once an open is observed, the range works normally.

**Returns:** `Series<OpeningRangeValue>`

```typescript
interface OpeningRangeValue {
  high: number | null;                      // Opening range high
  low: number | null;                       // Opening range low
  breakout: 'above' | 'below' | null;      // Breakout direction
}
```

---

#### `gapAnalysis(candles, options)`

Gap Analysis — detects and classifies price gaps between consecutive candles and tracks fill status.

```typescript
const result = gapAnalysis(candles);
const custom = gapAnalysis(candles, { minGapPercent: 1.0 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `minGapPercent` | `number` | `0.5` | Minimum gap percentage to qualify |

**Returns:** `Series<GapValue>`

```typescript
interface GapValue {
  type: 'up' | 'down' | null;                              // Gap direction
  gapPercent: number;                                       // Gap size as % of previous close
  classification: 'full' | 'partial' | 'unfilled' | null;  // Gap classification
  filled: boolean;                                          // Whether the gap has been filled
}
```

**Classification:**
- **Full gap up**: Open > Previous High
- **Partial gap up**: Open > Previous Close but ≤ Previous High
- **Full gap down**: Open < Previous Low
- **Partial gap down**: Open < Previous Close but ≥ Previous Low

---

### Smart Money Concepts (SMC)

#### `breakOfStructure(candles, options)`

Detect Break of Structure (BOS). A bullish BOS occurs when price closes above a recent swing high. A bearish BOS occurs when price closes below a recent swing low.

```typescript
const bos = breakOfStructure(candles, { swingPeriod: 5 });
const lastBos = bos[bos.length - 1].value;
if (lastBos.bullishBos) {
  console.log(`Bullish BOS! Broke above ${lastBos.brokenLevel}`);
}
console.log(`Current trend: ${lastBos.trend}`);
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `swingPeriod` | `number` | `5` | Swing detection period (bars on each side) |

**Returns:** `Series<BosValue>`

```typescript
interface BosValue {
  bullishBos: boolean;                            // Bullish break of structure
  bearishBos: boolean;                            // Bearish break of structure
  brokenLevel: number | null;                     // The level that was broken
  trend: "bullish" | "bearish" | "neutral";       // Current market trend
  swingHighLevel: number | null;                  // Most recent swing high level
  swingLowLevel: number | null;                   // Most recent swing low level
}
```

---

#### `changeOfCharacter(candles, options)`

Detect Change of Character (CHoCH). Similar to BOS but specifically detects the first break in the opposite direction, signaling a potential trend reversal.

```typescript
const choch = changeOfCharacter(candles, { swingPeriod: 5 });
const last = choch[choch.length - 1].value;
if (last.bullishBos) {
  console.log("Bullish CHoCH - potential trend reversal to upside");
}
```

**Options:** Same as `breakOfStructure`.

**Returns:** `Series<BosValue>` (same structure as `breakOfStructure`)

---

#### `orderBlock(candles, options)`

Detect Order Blocks. An Order Block is the last opposing candle before a Break of Structure. These zones act as support/resistance where price often returns.

```typescript
const obs = orderBlock(candles, { swingPeriod: 5, minVolumeRatio: 1.2 });
const lastOb = obs[obs.length - 1].value;

if (lastOb.newOrderBlock) {
  console.log(`New ${lastOb.newOrderBlock.type} OB at ${lastOb.newOrderBlock.low}-${lastOb.newOrderBlock.high}`);
}
if (lastOb.atBullishOB) {
  console.log("Price is at a bullish order block - potential support");
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `swingPeriod` | `number` | `5` | Swing detection period for BOS |
| `volumePeriod` | `number` | `20` | Volume MA period for strength calculation |
| `minVolumeRatio` | `number` | `1.0` | Minimum volume ratio for valid OB |
| `maxActiveOBs` | `number` | `10` | Maximum active order blocks to track |
| `partialMitigation` | `boolean` | `false` | Consider partial touch as mitigation |

**Returns:** `Series<OrderBlockValue>`

```typescript
interface OrderBlockValue {
  newOrderBlock: OrderBlock | null;      // New OB created at this bar
  activeOrderBlocks: OrderBlock[];       // Active (not mitigated) order blocks
  mitigatedThisBar: OrderBlock[];        // OBs mitigated at this bar
  atBullishOB: boolean;                  // Price at bullish OB zone
  atBearishOB: boolean;                  // Price at bearish OB zone
}

interface OrderBlock {
  type: "bullish" | "bearish";
  high: number;                          // Upper boundary
  low: number;                           // Lower boundary
  open: number;                          // Open price of OB candle
  close: number;                         // Close price of OB candle
  startIndex: number;                    // Index where OB was created
  startTime: number;                     // Time when OB was created
  strength: number;                      // Strength score (0-100)
  mitigated: boolean;                    // Whether OB has been mitigated
  mitigatedIndex: number | null;         // Index of mitigation
  mitigatedTime: number | null;          // Time of mitigation
}
```

---

#### `getActiveOrderBlocks(candles, options)`

Get currently active (not mitigated) order blocks.

```typescript
const { bullish, bearish } = getActiveOrderBlocks(candles, { swingPeriod: 5 });
console.log(`${bullish.length} bullish OBs, ${bearish.length} bearish OBs`);
```

**Options:** Same as `orderBlock`.

**Returns:** `{ bullish: OrderBlock[]; bearish: OrderBlock[] }`

---

#### `getNearestOrderBlock(candles, options)`

Find the nearest order block to the current price.

```typescript
const nearest = getNearestOrderBlock(candles);
if (nearest) {
  console.log(`Nearest OB: ${nearest.type} at ${nearest.low}-${nearest.high}`);
}
```

**Options:** Same as `orderBlock`.

**Returns:** `OrderBlock | null`

---

#### `liquiditySweep(candles, options)`

Detect Liquidity Sweeps. A sweep occurs when price briefly breaks a swing high/low to trigger stop losses, then quickly reverses back. This is a common institutional pattern.

```typescript
const sweeps = liquiditySweep(candles, { swingPeriod: 5 });
const last = sweeps[sweeps.length - 1].value;

if (last.recoveredThisBar.length > 0) {
  const sweep = last.recoveredThisBar[0];
  if (sweep.type === "bullish") {
    console.log("Bullish sweep recovered - potential long entry");
  }
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `swingPeriod` | `number` | `5` | Swing detection period |
| `maxRecoveryBars` | `number` | `3` | Maximum bars to wait for recovery |
| `maxTrackedSweeps` | `number` | `10` | Maximum recent sweeps to track |
| `minSweepDepth` | `number` | `0` | Minimum sweep depth percentage |

**Returns:** `Series<LiquiditySweepValue>`

```typescript
interface LiquiditySweepValue {
  isSweep: boolean;                        // New sweep on this bar
  sweep: LiquiditySweep | null;            // New sweep details
  recentSweeps: LiquiditySweep[];          // Recent sweeps
  recoveredThisBar: LiquiditySweep[];      // Sweeps recovered on this bar
}

interface LiquiditySweep {
  type: "bullish" | "bearish";
  sweptLevel: number;                      // The swing level that was swept
  sweptLevelIndex?: number;                // Index of the swing bar that set sweptLevel
  sweptLevelTime?: number;                 // Time of the swing bar that set sweptLevel
  sweepExtreme: number;                    // Extreme price during sweep
  sweepIndex: number;                      // Index of sweep
  sweepTime: number;                       // Time of sweep
  recovered: boolean;                      // Whether price recovered
  recoveredIndex: number | null;           // Index of recovery
  recoveredTime: number | null;            // Time of recovery
  sweepDepthPercent: number;               // How far past swing level (%)
}
```

`liquiditySweep()` always sets `sweptLevelIndex` and `sweptLevelTime`. With the streaming `createLiquiditySweep()`, `sweptLevelIndex` counts from the first bar the instance saw (0-based, continuing across a restored state), like `sweepIndex`. A sweep restored from a `getState()` snapshot made by an earlier version has neither field. A swing level restored from such a snapshot keeps its index but has no time, so a later sweep of that level has `sweptLevelIndex` but no `sweptLevelTime`.

---

#### `getRecoveredSweeps(candles, options)`

Get all recovered sweeps from the data.

```typescript
const { bullish, bearish } = getRecoveredSweeps(candles, { swingPeriod: 5 });
console.log(`${bullish.length} bullish recoveries, ${bearish.length} bearish recoveries`);
```

**Options:** Same as `liquiditySweep`.

**Returns:** `{ bullish: LiquiditySweep[]; bearish: LiquiditySweep[] }`

---

#### `hasRecentSweepSignal(candles, type, options)`

Check if there's a recent sweep signal at the current bar.

```typescript
if (hasRecentSweepSignal(candles, "bullish")) {
  console.log("Bullish sweep signal detected!");
}
```

**Parameters:**
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `candles` | `Candle[]` | required | Candle data |
| `type` | `"bullish" \| "bearish" \| "both"` | `"both"` | Sweep type to check |
| `options` | `LiquiditySweepOptions` | `{}` | Liquidity Sweep options |

**Returns:** `boolean`

---

#### `fairValueGap(candles, options)`

Detect Fair Value Gaps (FVG): three-bar gaps where the first bar's high stays below the third bar's low (bullish) or its low stays above the third bar's high (bearish). Price often comes back to fill them.

```typescript
const fvg = fairValueGap(candles, { minGapAtr: 0.5 });
const lastFvg = fvg[fvg.length - 1].value;
if (lastFvg.newFvg) {
  console.log(`New ${lastFvg.newFvg.type} FVG at ${lastFvg.newFvg.low}-${lastFvg.newFvg.high}`);
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `minGapPercent` | `number` | `0` | Minimum gap height as a percentage of price |
| `minGapAtr` | `number` | `0` | Minimum gap height as a multiple of the ATR on the bar that completes the gap (`0` = off). No gap is recorded while that ATR is still warming up |
| `atrPeriod` | `number` | `14` | ATR period for `minGapAtr` (only used when `minGapAtr` is above 0) |
| `maxActiveFvgs` | `number` | `10` | Maximum active gaps tracked per side |
| `partialFill` | `boolean` | `true` | Count a gap as filled once price enters it (`false`: only when price crosses the whole gap) |

**Returns:** `Series<FvgValue>` with `newBullishFvg`, `newBearishFvg`, `newFvg`, `activeBullishFvgs`, `activeBearishFvgs` and `filledFvgs`. Each gap is an `FvgGap`: `{ type, high, low, startIndex, startTime, filled, filledIndex, filledTime }`. The helpers `getUnfilledFvgs(candles, options)` and `getNearestFvg(candles, options)` take the same options.

---

### Session / Kill Zones

ICT-standard session detection, kill zone identification, session statistics, and session breakout detection. The ICT presets are defined in New York time and follow its daylight saving time.

#### `getIctSessions()`

Returns the 4 standard ICT sessions, in New York time (`timezone: "America/New_York"`).

```typescript
const sessions = getIctSessions();
// [{ name: 'Asia', startHour: 20, startMinute: 0, endHour: 0, endMinute: 0, timezone: 'America/New_York' },
//  { name: 'London', startHour: 2, ... }, { name: 'NY AM', ... }, { name: 'NY PM', ... }]
```

| Session | New York Time | UTC, winter | UTC, summer | Characteristics |
|---------|---------------|-------------|-------------|----------------|
| Asia | 20:00-00:00 | 01:00-05:00 | 00:00-04:00 | Low liquidity, range formation |
| London | 02:00-05:00 | 07:00-10:00 | 06:00-09:00 | European entry, fakeouts |
| NY AM | 08:30-11:00 | 13:30-16:00 | 12:30-15:00 | Maximum liquidity |
| NY PM | 13:30-16:00 | 18:30-21:00 | 17:30-20:00 | Reversals common |

---

#### `defineSession(name, startHour, startMinute, endHour, endMinute)`

Factory function to create custom session definitions.

```typescript
const preMarket = defineSession('Pre-Market', 9, 0, 13, 30);
```

---

#### `detectSessions(candles, sessions?)`

For each candle, determine which session it belongs to and track session OHLC.

```typescript
const sessionData = detectSessions(candles);
const i = sessionData.length - 1; // current bar index
const bar = sessionData[i].value;
if (bar.inSession) {
  console.log(`In ${bar.session}, high so far: ${bar.sessionHigh}`);
}
```

**Returns:** `Series<SessionInfo>`

```typescript
interface SessionInfo {
  session: string | null;       // Session name (null if outside all sessions)
  inSession: boolean;           // Whether in any defined session
  barIndex: number;             // Bar index within current session (0-based)
  sessionOpen: number | null;   // Session open price
  sessionHigh: number | null;   // Session high so far
  sessionLow: number | null;    // Session low so far
}
```

---

#### `sessionStats(candles, options?)`

Compute per-session aggregate statistics over a lookback period.

```typescript
const stats = sessionStats(candles, { lookback: 20 });
stats.forEach(s => {
  console.log(`${s.session}: avgRange=${s.avgRange.toFixed(2)}, bullish=${(s.bullishPercent * 100).toFixed(0)}%`);
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `sessions` | `SessionDefinition[]` | ICT sessions | Session definitions |
| `lookback` | `number` | `20` | Number of session occurrences to analyze |

**Returns:** `SessionStatsValue[]`

```typescript
interface SessionStatsValue {
  session: string;        // Session name
  avgRange: number;       // Average range per session occurrence
  avgVolume: number;      // Average volume per session occurrence
  bullishPercent: number; // Percentage of bullish bars (close > open)
  barCount: number;       // Total bar count across all occurrences
}
```

---

#### `getIctKillZones()`

Returns the 4 standard ICT Kill Zones, in New York time (`timezone: "America/New_York"`), with characteristic descriptions.

```typescript
const zones = getIctKillZones();
// [{ name: 'Asian KZ', ..., characteristic: 'Range formation, accumulation' }, ...]
```

| Kill Zone | New York Time | UTC, winter | UTC, summer | Characteristic |
|-----------|---------------|-------------|-------------|---------------|
| Asian KZ | 20:00-00:00 | 01:00-05:00 | 00:00-04:00 | Range formation, accumulation |
| London Open KZ | 02:00-05:00 | 07:00-10:00 | 06:00-09:00 | Fakeouts, stop hunts, initial move |
| NY Open KZ | 07:00-10:00 | 12:00-15:00 | 11:00-14:00 | Maximum liquidity, strongest moves |
| London Close KZ | 10:00-12:00 | 15:00-17:00 | 14:00-16:00 | Reversals, profit taking |

Sources differ on these hours by an hour or so, most of all on where the Asian zone starts and the NY Open zone ends. To use other hours, pass your own zones:

```typescript
const zones = getIctKillZones().map((z) =>
  z.name === 'NY Open KZ' ? { ...z, endHour: 9 } : z,
);
const kz = killZones(candles, zones);
```

---

#### `killZones(candles, zones?)`

For each candle, determine if it falls within a kill zone.

```typescript
const kz = killZones(candles);
const i = kz.length - 1; // current bar index
if (kz[i].value.inKillZone) {
  console.log(`In ${kz[i].value.zone}: ${kz[i].value.characteristic}`);
}
```

**Returns:** `Series<KillZoneValue>`

```typescript
interface KillZoneValue {
  zone: string | null;             // Kill zone name (null if outside)
  inKillZone: boolean;             // Whether in any kill zone
  characteristic: string | null;   // Expected behavior description
}
```

---

#### `sessionBreakout(candles, options?)`

Detect breakouts above/below the most recently completed session's range.

```typescript
const breakouts = sessionBreakout(candles);
const i = breakouts.length - 1; // current bar index
if (breakouts[i].value.breakout === 'above') {
  console.log(`Broke above ${breakouts[i].value.fromSession} high at ${breakouts[i].value.rangeHigh}`);
}
```

**Returns:** `Series<SessionBreakoutValue>`

```typescript
interface SessionBreakoutValue {
  fromSession: string | null;             // Previous session name
  breakout: 'above' | 'below' | null;    // Breakout direction
  rangeHigh: number | null;              // Previous session high
  rangeLow: number | null;               // Previous session low
}
```

---

### HMM Regime Detection

Hidden Markov Model for probabilistic market regime classification. Pure TypeScript implementation (Baum-Welch / Viterbi) with zero external dependencies.

#### `hmmRegimes(candles, options?)`

Detect market regimes using a Gaussian HMM. Extracts features (returns, volatility, volume ratio, range, body ratio), fits the model with EM, and decodes the most likely state sequence.

```typescript
const regimes = hmmRegimes(candles, { numStates: 3, seed: 42 });
const current = regimes[regimes.length - 1].value;
console.log(`Regime: ${current.label}, P=${current.probabilities}`);
// Regime: "trending-up", P=[0.02, 0.08, 0.90]
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `numStates` | `number` | `3` | Number of regime states |
| `maxIterations` | `number` | `100` | Max EM iterations |
| `seed` | `number` | `42` | Random seed for reproducibility |
| `numRestarts` | `number` | `5` | Random restarts to avoid local optima |
| `featureOptions` | `FeatureOptions` | `{}` | Feature extraction settings |

**Feature Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `returnLookback` | `number` | `1` | Return calculation lookback |
| `volatilityWindow` | `number` | `20` | Rolling volatility window |
| `volumeWindow` | `number` | `20` | Volume ratio window |

**Returns:** `Series<HmmRegimeValue>`

```typescript
interface HmmRegimeValue {
  regime: number;           // Regime index (0-based)
  label: string;            // "trending-up" | "ranging" | "trending-down" (3 states)
  probabilities: number[];  // Filtered state probabilities (whole-input parameters)
  logLikelihood: number;    // Log-likelihood of the fitted model
}
```

**Labels (3-state model):** States are sorted by mean return — lowest = "trending-down", middle = "ranging", highest = "trending-up". For N ≠ 3, labels are "state-0", "state-1", etc.

**Look-ahead.** The model is fitted on the whole input, and `regime` / `label` come from Viterbi decoding of the whole input, so the value at a past bar depends on the bars after it. `probabilities` are forward (filtered) probabilities: they use bars up to each bar, but with parameters fitted on the whole input. Only the last element uses no later data. On a 600-bar series, the label of 26 of 40 sampled bars changed between a fit on the candles up to that bar and a fit on all 600. Use the series as written to describe a past period. To gate trades or size positions over history, refit on the candles up to each decision bar and read the last element:

```typescript
const gate = candles.map((_, i) => {
  if (i < 200) return null; // enough bars to fit
  const fit = hmmRegimes(candles.slice(0, i + 1), { seed: 42 });
  return fit[fit.length - 1].value.label; // uses bars 0..i only
});
```

Each call refits the model (about 0.1 s for 600 bars), so refit every few bars when the series is long.

---

#### `fitHmm(candles, options?)`

Fit the HMM without decoding — returns the trained model for analysis.

```typescript
const model = fitHmm(candles, { numStates: 3 });
console.log(`Log-likelihood: ${model.logLikelihood}`);
console.log(`Converged: ${model.converged}`);
```

**Returns:** `HmmModel`. Throws on empty input (there is no empty model to return); `hmmRegimes([])` returns `[]` like every other indicator.

```typescript
interface HmmModel {
  numStates: number;
  pi: number[];                    // Initial state probabilities
  transitionMatrix: number[][];    // A[i][j] = P(state j | state i)
  emissionMeans: number[][];       // means[state][feature]
  emissionVariances: number[][];   // variances[state][feature]
  logLikelihood: number;
  converged: boolean;
}
```

---

#### `regimeTransitionMatrix(model, labels?)`

Extract transition analysis from a fitted model.

```typescript
const model = fitHmm(candles);
const info = regimeTransitionMatrix(model);
console.log(`Expected durations: ${info.expectedDurations}`);
console.log(`Stationary distribution: ${info.stationaryDistribution}`);
```

**Returns:** `RegimeTransitionInfo`

```typescript
interface RegimeTransitionInfo {
  matrix: number[][];             // Transition probability matrix
  labels: string[];               // Labels for each state
  expectedDurations: number[];    // Expected bars in each state: 1 / (1 - self-transition)
  stationaryDistribution: number[]; // Long-run state probabilities
}
```

---

## Signals

### Cross Detection

#### `crossOver(series1, series2)` / `crossUnder(series1, series2)`

Detect when one series crosses over/under another.

```typescript
const crosses = crossOver(shortMA, longMA);
```

**Returns:** `Series<boolean>` (true at the bar where the cross occurs)

---

#### `goldenCross(candles, options)` / `deadCross(candles, options)`

Detect Golden Cross (bullish) and Dead Cross (bearish) signals.

```typescript
const gc = goldenCross(candles, { short: 5, long: 25 });
const dc = deadCross(candles, { short: 5, long: 25 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `short` | `number` | `5` | Short MA period |
| `long` | `number` | `25` | Long MA period |

**Returns:** `Series<boolean>` (true at the bar where the cross occurs). Backtest-condition variants are `goldenCrossCondition`/`deadCrossCondition`.

---

#### `validateCrossSignals(candles, options)`

Detect cross signals with quality assessment.

```typescript
const signals = validateCrossSignals(candles, {
  short: 5,
  long: 25,
  volumeMaPeriod: 20,
  trendPeriod: 5,
});
```

**Returns:** `CrossSignalQuality[]`

```typescript
interface CrossSignalQuality {
  time: number;
  type: 'golden' | 'dead';
  isFake: boolean;              // reads the bars after the cross; final from confirmedAt
  score: number;                // 0-100: realtimeScore + 30 if it held; final from confirmedAt
  realtimeScore: number;        // 15-70: known at the cross bar (volume, trend, price position)
  confirmedAt: number | null;   // bar from which isFake / score are final; null until then
  confirmedIdx: number | null;
  details: {
    volumeConfirmed: boolean;
    trendConfirmed: boolean;
    holdingConfirmed: boolean | null;  // reads the bars after the cross
    pricePositionConfirmed: boolean;
    daysUntilReverse: number | null;   // reads the bars after the cross; annotation only
  };
}
```

`isFake` and `score` grade a cross by what price did after it, so they are a review of the past, not an input to a decision at `time`. To act on a cross when it happens, filter on `realtimeScore` (or use the `validatedGoldenCross` / `validatedDeadCross` backtest conditions, which gate on the same score); to study which crosses failed, read `isFake` / `score` only once `confirmedAt` is set.

---

### Divergence Detection

#### `obvDivergence(candles, options)`

Detect OBV divergence.

```typescript
const signals = obvDivergence(candles);
```

---

#### `rsiDivergence(candles, options)`

Detect RSI divergence.

```typescript
const signals = rsiDivergence(candles);
```

---

#### `macdDivergence(candles, options)`

Detect MACD divergence.

```typescript
const signals = macdDivergence(candles);
```

---

### CVD Divergence

#### `cvdDivergence(candles, options)`

Detect divergence between price and Cumulative Volume Delta (CVD). Uses `detectDivergence()` internally.

```typescript
const signals = cvdDivergence(candles);
const bullish = signals.filter(s => s.type === 'bullish');
// Bullish: price lower low, CVD higher low → buying pressure building
const bearish = signals.filter(s => s.type === 'bearish');
// Bearish: price higher high, CVD lower high → selling pressure building
```

---

**Options (all divergence functions):**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `swingLookback` | `number` | `5` | Swing point detection lookback |
| `minSwingDistance` | `number` | `5` | Minimum bars between swings |
| `maxSwingDistance` | `number` | `60` | Maximum bars between swings |
| `kinds` | `DivergenceClass[]` | `['regular']` | Divergence classes to detect (`['regular','hidden']` to include hidden/continuation divergences) |

**Returns:** `DivergenceSignal[]`

```typescript
interface DivergenceSignal {
  time: number;                 // Second pivot bar — annotation only, not a decision time
  confirmedAt: number;          // Bar where the divergence first becomes knowable
  confirmedIdx: number;         // Index of the confirmedAt bar
  type: 'bullish' | 'bearish';
  kind: 'regular' | 'hidden';   // Regular (reversal) vs hidden (continuation) divergence
  firstIdx: number;
  secondIdx: number;
  price: { first: number; second: number };
  indicator: { first: number; second: number };
}
```

A pivot is only identifiable `swingLookback` bars after it occurs, so `time`
(the second pivot) is not knowable when it happens. `confirmedAt` /
`confirmedIdx` give the first bar at which the divergence can be acted on — the
later of the price and indicator pivots plus `swingLookback` — and are what
causal consumers (entries, alerts, cross-signal alignment) should use.

---

### Squeeze Detection

#### `bollingerSqueeze(candles, options)`

Detect Bollinger Bands squeeze (low volatility periods). One signal per squeeze, on the bar it starts: the first bar whose bandwidth ranks at or below `threshold` among the `lookback` bars before it, after a bar that did not, so a squeeze that lifts for even one bar and then resumes is signalled again. A bar is ranked once at least half of its `lookback` bars have a bandwidth, so a signal never depends on later bars. For the squeeze state on every bar (e.g. for squeeze dots), compare the bands yourself.

```typescript
const signals = bollingerSqueeze(candles, { threshold: 10 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | Bollinger Bands period |
| `stdDev` | `number` | `2` | Standard deviation multiplier |
| `lookback` | `number` | `120` | Lookback for percentile calculation |
| `threshold` | `number` | `5` | Percentile threshold (e.g., 5 = bottom 5%) |

**Returns:** `SqueezeSignal[]`

```typescript
interface SqueezeSignal {
  time: number;
  type: 'squeeze';
  bandwidth: number;
  percentile: number;
}
```

---

### Range-Bound Detection

#### `rangeBound(candles, options?)`

Detect range-bound (sideways) market conditions.

```typescript
const rb = rangeBound(candles, { persistBars: 3 });
```

**Options:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `dmiPeriod` | `number` | `14` | DMI/ADX period |
| `bbPeriod` | `number` | `20` | Bollinger Bands period |
| `donchianPeriod` | `number` | `20` | Donchian Channel period |
| `atrPeriod` | `number` | `14` | ATR period |
| `adxWeight` | `number` | `0.50` | ADX score weight |
| `bandwidthWeight` | `number` | `0.20` | Bandwidth score weight |
| `donchianWeight` | `number` | `0.20` | Donchian score weight |
| `atrWeight` | `number` | `0.10` | ATR score weight |
| `adxThreshold` | `number` | `20` | ADX below this = range |
| `adxTrendThreshold` | `number` | `25` | ADX above this = trending |
| `rangeScoreThreshold` | `number` | `70` | Score threshold for range detection |
| `tightRangeThreshold` | `number` | `85` | Score threshold for tight range |
| `breakoutRiskZone` | `number` | `0.1` | Zone near boundary for breakout risk (10%) |
| `persistBars` | `number` | `3` | Bars required for confirmation |
| `lookbackPeriod` | `number` | `100` | Lookback for percentile calculations |
| `priceMovementPeriod` | `number` | `20` | Period for price movement calculation |
| `priceMovementThreshold` | `number` | `0.05` | 5% price movement = trending |
| `diDifferenceThreshold` | `number` | `10` | +DI/-DI difference for trend |
| `slopeThreshold` | `number` | `0.15` | Regression slope threshold (ATR ratio) |
| `consecutiveHHLLThreshold` | `number` | `3` | Consecutive HH/LL for trend |
| `hhllLookback` | `number` | `10` | Lookback for HH/LL detection |

**Returns:** `Series<RangeBoundValue>`

**RangeBoundValue properties:**

| Property | Type | Description |
|----------|------|-------------|
| `state` | `RangeBoundState` | Current state |
| `rangeScore` | `number` | Composite score (0-100) |
| `confidence` | `number` | Confidence level (0-1) |
| `persistCount` | `number` | Consecutive bars in current state |
| `isConfirmed` | `boolean` | True if persistCount >= persistBars |
| `rangeDetected` | `boolean` | Event: range conditions first detected |
| `rangeConfirmed` | `boolean` | Event: range first confirmed |
| `breakoutRiskDetected` | `boolean` | Event: breakout risk first detected |
| `rangeBroken` | `boolean` | Event: transition from range to trend |
| `adx` | `number \| null` | ADX value |
| `rangeHigh` | `number \| null` | Upper range boundary |
| `rangeLow` | `number \| null` | Lower range boundary |
| `pricePosition` | `number \| null` | Position within range (0=low, 1=high) |
| `trendReason` | `TrendReason` | Why market is trending (debug) |

**RangeBoundState values:**

| State | Description |
|-------|-------------|
| `NEUTRAL` | Insufficient data or mixed signals |
| `RANGE_FORMING` | Range conditions starting |
| `RANGE_CONFIRMED` | Range confirmed after persistBars |
| `RANGE_TIGHT` | Very tight range |
| `BREAKOUT_RISK_UP` | Price near upper boundary |
| `BREAKOUT_RISK_DOWN` | Price near lower boundary |
| `TRENDING` | Market is trending |

**TrendReason values:**

| Reason | Description |
|--------|-------------|
| `adx_high` | ADX >= adxTrendThreshold |
| `price_movement` | Price moved >= threshold |
| `di_diff` | +DI/-DI difference >= threshold |
| `slope` | Regression slope >= threshold |
| `hhll` | Consecutive HH or LL >= threshold |
| `null` | Not trending |

**Example:**

```typescript
import { rangeBound } from 'trendcraft';

const rb = rangeBound(candles);
const latest = rb[rb.length - 1].value;

// Check current state
console.log(`State: ${latest.state}`);
console.log(`Score: ${latest.rangeScore}/100`);

// Check range boundaries
if (latest.rangeHigh && latest.rangeLow && latest.pricePosition !== null) {
  console.log(`Range: ${latest.rangeLow} - ${latest.rangeHigh}`);
  console.log(`Position: ${(latest.pricePosition * 100).toFixed(0)}%`);
}

// Debug trend detection
if (latest.trendReason) {
  console.log(`Trending due to: ${latest.trendReason}`);
}
```

---

### Volume Signals

#### `volumeBreakout(candles, options)`

Detect when volume breaks out above N-day high.

```typescript
const signals = volumeBreakout(candles, { period: 20 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | Lookback period for highest volume |

**Returns:** `VolumeBreakoutSignal[]`

```typescript
interface VolumeBreakoutSignal {
  time: number;
  type: 'breakout';
  volume: number;
  previousHigh: number;
  ratio: number;
}
```

---

#### `volumeAccumulation(candles, options)`

Detect volume accumulation phases using linear regression slope.

```typescript
const signals = volumeAccumulation(candles, {
  period: 10,
  minSlope: 0.05,
  minConsecutiveDays: 3,
  minRSquared: 0.3
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `10` | Period for regression calculation |
| `minSlope` | `number` | `0.05` | Minimum normalized slope (5%/day) |
| `minConsecutiveDays` | `number` | `3` | Minimum consecutive days |
| `minRSquared` | `number` | `0.3` | Minimum R² for regression quality |

**Returns:** `VolumeAccumulationSignal[]`

```typescript
interface VolumeAccumulationSignal {
  time: number;
  type: 'volume_accumulation';
  volume: number;          // Current volume
  slope: number;           // Raw linear-regression slope (volume units per bar)
  normalizedSlope: number; // slope / average volume — the value compared against minSlope
  rSquared: number;        // R² quality score
  consecutiveDays: number; // Days of accumulation
}
```

---

#### `volumeAboveAverage(candles, options)`

Detect sustained high volume periods where volume is above the N-day moving average for consecutive days.

```typescript
const signals = volumeAboveAverage(candles, {
  period: 20,
  minRatio: 1.2,
  minConsecutiveDays: 3
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | Lookback period for average calculation |
| `minRatio` | `number` | `1.0` | Minimum ratio of current to average volume |
| `minConsecutiveDays` | `number` | `3` | Minimum consecutive days above average |

**Returns:** `VolumeAboveAverageSignal[]`

```typescript
interface VolumeAboveAverageSignal {
  time: number;
  type: 'volume_above_average';
  volume: number;           // Current volume
  averageVolume: number;    // N-day average volume
  ratio: number;            // Current / Average (e.g., 1.5 = 150%)
  consecutiveDays: number;  // Days above average
}
```

**Note:** `volumeAboveAverage` uses a simple ratio comparison, while `volumeAccumulation` uses linear regression to detect volume growth trends. Use `volumeAboveAverage` for sustained high activity detection, and `volumeAccumulation` for detecting accelerating volume patterns.

---

#### `volumeMaCross(candles, options)`

Detect volume moving average crossovers.

```typescript
const signals = volumeMaCross(candles, {
  shortPeriod: 5,
  longPeriod: 20
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `shortPeriod` | `number` | `5` | Short MA period |
| `longPeriod` | `number` | `20` | Long MA period |

**Returns:** `VolumeMaCrossSignal[]`

```typescript
interface VolumeMaCrossSignal {
  time: number;
  type: 'volume_ma_cross';
  volume: number;
  shortMa: number;
  longMa: number;
  direction: 'bullish' | 'bearish';
  ratio: number;
  daysSinceCross: number;
}
```

**Note:** Bearish (`direction: 'bearish'`) signals are only emitted when `bullishOnly: false` (default is `true`).

---

### Price Patterns

Detect classic chart patterns for reversal and continuation signals.

#### `doubleTop(candles, options)` / `doubleBottom(candles, options)`

Detect Double Top (bearish reversal) and Double Bottom (bullish reversal) patterns.

```typescript
import { doubleTop, doubleBottom } from 'trendcraft';

const bearishPatterns = doubleTop(candles, { tolerance: 0.02 });
const bullishPatterns = doubleBottom(candles);

bearishPatterns.forEach(p => {
  if (p.confirmed) {
    console.log(`Double Top confirmed, target: ${p.pattern.target}`);
  }
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `tolerance` | `number` | `0.02` | Max price difference between peaks/troughs (2%) |
| `minDistance` | `number` | `10` | Minimum bars between peaks/troughs |
| `maxDistance` | `number` | `40` | Maximum bars between peaks/troughs |
| `minMiddleDepth` | `number` | `0.1` | Minimum depth of middle trough/peak (10%) |
| `swingLookback` | `number` | `5` | Swing point detection lookback |

---

#### `headAndShoulders(candles, options)` / `inverseHeadAndShoulders(candles, options)`

Detect Head and Shoulders (bearish) and Inverse Head and Shoulders (bullish) patterns.

```typescript
import { headAndShoulders, inverseHeadAndShoulders } from 'trendcraft';

const bearish = headAndShoulders(candles);
const bullish = inverseHeadAndShoulders(candles);

bearish.forEach(p => {
  console.log(`H&S at ${new Date(p.time)}, neckline: ${p.pattern.neckline?.currentPrice}`);
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `shoulderTolerance` | `number` | `0.05` | Max difference between shoulders (5%) |
| `maxNecklineSlope` | `number` | `0.1` | Maximum neckline slope (10%) |
| `minHeadHeight` | `number` | `0.03` | Minimum head prominence (3%) |
| `swingLookback` | `number` | `5` | Swing point detection lookback |

---

#### `cupWithHandle(candles, options)`

Detect Cup with Handle bullish continuation pattern (William O'Neil).

```typescript
import { cupWithHandle } from 'trendcraft';

const patterns = cupWithHandle(candles, {
  minCupDepth: 0.15,
  maxCupDepth: 0.35
});

patterns.forEach(p => {
  if (p.confirmed) {
    console.log(`Cup with Handle breakout! Target: ${p.pattern.target}`);
  }
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `minCupDepth` | `number` | `0.12` | Minimum cup depth (12%) |
| `maxCupDepth` | `number` | `0.35` | Maximum cup depth (35%) |
| `minCupLength` | `number` | `30` | Minimum cup length in bars |
| `maxHandleDepth` | `number` | `0.12` | Maximum handle pullback (12%) |
| `minHandleLength` | `number` | `5` | Minimum handle length in bars |
| `swingLookback` | `number` | `5` | Swing point detection lookback |

---

#### `detectTriangle(candles, options)`

Detect symmetrical, ascending, and descending triangle patterns using OLS trendline fitting.

The whole series is scanned. Each window of swing highs is paired with the swing lows inside its bar span. Of overlapping patterns of the same type (sharing more than half of the shorter span), only the one detectable first is reported. A pattern is reported from its `detectableTime`, the bar at which its last pivot is confirmed, and from then on it is still reported, with the same type and span, when more bars are added. Its `time`, `confirmed`, breakout fields and target can still change until `maxBreakoutBars` bars have passed. The result is ordered by `detectableTime` (the bar at which the last pivot is confirmed), then by start, not by `time`. `detectWedge` and `detectChannel` work the same way.

```typescript
import { detectTriangle } from 'trendcraft';

const patterns = detectTriangle(candles);
patterns.forEach(p => {
  console.log(`${p.type}, confidence: ${p.confidence}, target: ${p.pattern.target}`);
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `swingLookback` | `number` | `3` | Swing point detection lookback |
| `minPoints` | `number` | `2` | Minimum points per trendline |
| `minRSquared` | `number` | `0.6` | Minimum R² for trendline fit quality |
| `flatTolerance` | `number` | `0.0003` | Threshold for flat slope detection |
| `minBars` | `number` | `15` | Minimum bars for pattern formation |
| `maxBreakoutBars` | `number` | `20` | Maximum bars to search for breakout |

---

#### `detectWedge(candles, options)`

Detect rising wedge (bearish) and falling wedge (bullish) patterns.

```typescript
import { detectWedge } from 'trendcraft';

const patterns = detectWedge(candles);
const fallingWedges = patterns.filter(p => p.type === 'falling_wedge');
```

The result is ordered by `detectableTime` (the bar at which the last pivot is confirmed), then by start, not by `time`.

**Options:** Same as `detectTriangle` (minus `flatTolerance`), except `minPoints` defaults to `3` (3 touches per trendline).

---

#### `detectChannel(candles, options)`

Detect ascending, descending, and horizontal channel patterns.

```typescript
import { detectChannel } from 'trendcraft';

const patterns = detectChannel(candles);
```

The result is ordered by `detectableTime` (the bar at which the last pivot is confirmed), then by start, not by `time`.

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `swingLookback` | `number` | `3` | Swing point detection lookback |
| `minRSquared` | `number` | `0.6` | Minimum R² for trendline fit |
| `flatTolerance` | `number` | `0.0003` | Threshold for flat slope |
| `parallelTolerance` | `number` | `0.0003` | Max slope difference for parallel |
| `minBars` | `number` | `20` | Minimum bars for pattern formation |

---

#### `detectFlag(candles, options)`

Detect flag and pennant continuation patterns (flagpole + consolidation).

```typescript
import { detectFlag } from 'trendcraft';

const patterns = detectFlag(candles);
const bullFlags = patterns.filter(p => p.type === 'bull_flag');
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `swingLookback` | `number` | `2` | Swing point detection lookback |
| `minAtrMultiple` | `number` | `2.0` | Minimum flagpole size (ATR multiples) |
| `maxPoleBars` | `number` | `8` | Maximum flagpole length |
| `minConsolidationBars` | `number` | `5` | Minimum consolidation length |
| `maxConsolidationBars` | `number` | `20` | Maximum consolidation length |

---

#### `filterPatterns(patterns, candles, options)`

Apply contextual filters (ATR ratio, trend direction, volume) to pattern signals.

```typescript
import { doubleTop, filterPatterns } from 'trendcraft';

const raw = doubleTop(candles);
const filtered = filterPatterns(raw, candles, {
  minATRRatio: 2.0,
  trendContext: true,
  minConfidence: 60,
});
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `minATRRatio` | `number` | `1.5` | Minimum pattern height / ATR ratio |
| `volumeConfirm` | `boolean` | `true` | Require volume confirmation, read on the breakout bar (`breakoutTime`) |
| `trendContext` | `boolean` | `true` | Check trend direction alignment |
| `minConfidence` | `number` | `50` | Minimum confidence after filtering |

---

#### Pattern Signal Structure

All pattern detection functions return `PatternSignal[]`:

```typescript
interface PatternSignal {
  time: number;              // Pattern completion time (final structural pivot)
  detectableTime: number;    // First bar where the formation is knowable in real time
                             // (final pivot + swingLookback confirmation bars)
  confirmTime?: number;      // First bar where the breakout confirmation is knowable
  breakoutTime?: number;     // Breakout bar itself (may precede detectableTime; for evidence such as breakout volume, not for entries)
                             // (only set when confirmed is true)
  type: PatternType;         // 'double_top' | 'double_bottom' | 'head_shoulders' | etc.
  pattern: {
    startTime: number;       // Pattern start
    endTime: number;         // Pattern end
    keyPoints: PatternKeyPoint[];  // Key points (peaks, troughs, neckline)
    neckline?: PatternNeckline;    // For H&S patterns
    target?: number;         // Price target (measured move)
    stopLoss?: number;       // Suggested stop loss
    height?: number;         // Pattern height (optional, for measured move calculation)
  };
  confidence: number;        // 0-100 confidence score
  confirmed: boolean;        // True if breakout occurred
  breakoutDirection?: "up" | "down"; // Direction it actually broke (triangle / channel / wedge)
}
```

| Pattern Type | Direction | Confirmation |
|--------------|-----------|--------------|
| `double_top` | Bearish | Price breaks below middle trough |
| `double_bottom` | Bullish | Price breaks above middle peak |
| `head_shoulders` | Bearish | Price breaks below neckline |
| `inverse_head_shoulders` | Bullish | Price breaks above neckline |
| `cup_handle` | Bullish | Price breaks above cup rim |
| `triangle_symmetrical` | Neutral | Price breaks above or below trendline |
| `triangle_ascending` | Bullish | Price breaks above flat resistance |
| `triangle_descending` | Bearish | Price breaks below flat support |
| `rising_wedge` | Bearish | Price breaks below lower trendline |
| `falling_wedge` | Bullish | Price breaks above upper trendline |
| `channel_ascending` | Neutral | Price breaks above or below channel |
| `channel_descending` | Neutral | Price breaks above or below channel |
| `channel_horizontal` | Neutral | Price breaks above or below channel |
| `bull_flag` | Bullish | Price breaks above consolidation |
| `bear_flag` | Bearish | Price breaks below consolidation |
| `bull_pennant` | Bullish | Price breaks above pennant |
| `bear_pennant` | Bearish | Price breaks below pennant |

---

## Backtesting

### Running Backtest

#### `runBacktest(candles, entryCondition, exitCondition, options)`

Run a backtest simulation on historical data.

```typescript
import { runBacktest, goldenCrossCondition, deadCrossCondition } from 'trendcraft';

const result = runBacktest(
  candles,
  goldenCrossCondition(5, 25),  // Entry: Golden Cross
  deadCrossCondition(5, 25),    // Exit: Dead Cross
  {
    capital: 1000000,
    commission: 0,
    commissionRate: 0.1,  // 0.1%
    slippage: 0.05,       // 0.05%
    stopLoss: 5,          // 5% stop loss
    takeProfit: 10,       // 10% take profit
    trailingStop: 3,      // 3% trailing stop
    taxRate: 20.315,      // Japan tax rate, netted per tax year (see Tax below)
    taxTimezoneOffsetMs: 9 * 3600_000, // tax year read in JST
    lossCarryforwardYears: 3,          // Japan carries losses 3 years
  }
);
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `capital` | `number` | required | Initial capital |
| `commission` | `number` | `0` | Fixed commission per trade |
| `commissionRate` | `number` | `0` | Commission rate (%) |
| `slippage` | `number` | `0` | Slippage rate (%) |
| `stopLoss` | `number` | - | Stop loss percentage |
| `takeProfit` | `number` | - | Take profit percentage |
| `trailingStop` | `number` | - | Trailing stop percentage |
| `taxRate` | `number` | `0` | Tax rate (%) on the tax year's net realized gain. See [Tax](#tax) |
| `taxYearStart` | `{ month, day }` | `{ month: 1, day: 1 }` | First day of the tax year |
| `taxTimezoneOffsetMs` | `number` | `0` | UTC offset (ms) of the clock that decides a close's tax year |
| `lossCarryforwardYears` | `number` | `Infinity` | Later tax years a net loss can offset (`0`: none) |
| `fillMode` | `FillMode` | `'next-bar-open'` | Order fill timing (see below) |
| `slTpMode` | `SlTpMode` | `'close-only'` | Stop loss/take profit evaluation mode (see below) |
| `direction` | `PositionDirection` | `'long'` | Position direction (`'long'` or `'short'`). See [Short Selling](#short-selling) |
| `sizing` | `BacktestSizingConfig` | `{ method: 'full-capital' }` | Position sizing per entry (see below) |
| `warmupBars` | `number` | `0` | Leading candles used only to warm indicators: never traded, and excluded from trades, equity curve and every metric. The run starts flat at `candles[warmupBars]`, which (like bar 0 of a plain run) is never traded. Score the result against `candles.slice(warmupBars)`. Rejected by `batchBacktest` / `portfolioBacktest` |

#### Position Sizing

By default every entry deploys all available capital. The `sizing` option
sizes each entry instead, using the same methods (and the same math) as the
streaming position manager, so a strategy sizes identically in backtest and
live contexts:

```typescript
// Risk 1% of current equity against the 5% stop
const result = runBacktest(candles, entry, exit, {
  capital: 1_000_000,
  stopLoss: 5,
  sizing: { method: 'risk-based', riskPercent: 1 },
});
```

| Method | Config | Behavior |
|--------|--------|----------|
| `'full-capital'` | — | Deploy all available capital (default, legacy behavior) |
| `'fixed-fractional'` | `fractionPercent` | Deploy a fixed percentage of current equity |
| `'risk-based'` | `riskPercent` | Risk a percentage of equity against the configured stop (`stopLoss`, or `atrRisk.atrStopMultiplier`). Falls back to full-capital when no stop is configured. A long stop at or below zero (`stopLoss >= 100`) is sized as a stop at 0 |
| `'atr-based'` | `riskPercent`, `atrMultiplier?` (2), `atrPeriod?` (14) | Risk against an ATR-implied stop distance, with ATR taken at the signal bar. Entries are skipped while ATR is warming up |
| `'kelly'` | `winRate`, `winLossRatio`, `kellyFraction?` (0.5), `maxKellyPercent?` (25) | Kelly criterion from user-supplied statistics. Entries are skipped when there is no positive edge |
| `'custom'` | `calculate(ctx)` | Per-entry callback receiving a `BacktestSizingContext` (current equity, fill price, proposed full-capital shares, the signal bar's candle, index and ATR, closed trades so far). Return the share count, or 0 to skip the entry |

All sized methods compute their risk on current (compounding) cash equity
and are clamped to available buying power — with `margin` configured,
`risk-based` / `atr-based` entries can deploy leveraged notional up to the
buying-power cap. Shares stay fractional, and sizing composes with
`volumeConstraint` (the tighter limit wins; `runBacktest` throws unless its
`maxVolumePercent` is a finite number above 0). The full sizing config is
recorded in `result.settings.sizing`. In strategy JSON, set `backtest.sizing`
with any method except `custom` (callbacks are not serializable).

Sizing reads the bar the entry was decided on. With `fillMode: 'next-bar-open'`
or an `orderType`, the order fills on a later bar whose high, low and close are
not known when it is placed, so `atr-based` and `custom` use the signal bar's
ATR and candle; only the fill price comes from the fill bar.

#### Tax

With a `taxRate`, tax is charged on realized P&L after commissions, slippage
and margin interest, netted within a tax year. At every close (partial exits
and scale-outs included):

1. the close's P&L is added to the tax year's net P&L so far;
2. losses carried from earlier years offset that net, oldest first and only as
   much as needed;
3. the tax due is `taxRate` × what remains (0 if it is not positive);
4. the difference from the tax already paid this year is paid, or refunded
   when negative, right away, and recorded on the trade as `Trade.tax`.

So a loss after a gain in the same year refunds tax, and over a year the tax
paid is `taxRate` × the year's net gain, without a lump at year end. A year
that ends with a net loss carries it to later years, for
`lossCarryforwardYears` years. A close belongs to the tax year of its exit
time, read in the clock of `taxTimezoneOffsetMs`; a close dated before the
current tax year (out-of-order input) is settled in the current year. A
February 29 `taxYearStart` begins on March 1 in a non-leap year. The same rules apply in
`runBacktestScaled` and in the streaming position tracker and
`createManagedSession`, whose saved state carries the tax year.

```typescript
// Japan: 20.315%, calendar year in JST, losses carried forward 3 years
const result = runBacktest(candles, entry, exit, {
  capital: 1_000_000,
  taxRate: 20.315,
  taxTimezoneOffsetMs: 9 * 3_600_000,
  lossCarryforwardYears: 3,
});
const taxPaid = result.trades.reduce((sum, t) => sum + (t.tax ?? 0), 0);

// UK: tax year from 6 April
runBacktest(candles, entry, exit, {
  capital: 1_000_000,
  taxRate: 20,
  taxYearStart: { month: 4, day: 6 },
});
```

Worked example, `taxRate: 20`, calendar years (P&L after costs, before tax):

| Close | P&L | Year net | Carried loss used | Tax due | `Trade.tax` |
|-------|----:|---------:|------------------:|--------:|------------:|
| 2024-03 | +10,000 | 10,000 | — | 2,000 | +2,000 |
| 2024-06 | −4,000 | 6,000 | — | 1,200 | −800 |
| 2024-11 | −8,000 | −2,000 | — | 0 | −1,200 |
| 2025-02 | +5,000 | 5,000 | 2,000 | 600 | +600 |

2024 nets −2,000, so it pays no tax and carries 2,000 into 2025.

Not modelled: different rates by holding period, offsetting trading losses
against other income, annual tax-free allowances, wash-sale rules, and tax on
open positions. `batchBacktest` and `portfolioBacktest` run each symbol as a
separate backtest, so each symbol nets on its own (a gain on one symbol is not
offset by a loss on another). With `maxPositions`, `portfolioBacktest` is
[one account](#one-account-for-all-symbols-maxpositions) and nets across the
symbols. The test windows of `walkForwardAnalysis` and
`anchoredWalkForwardAnalysis` are consecutive periods of one strategy, so they
settle tax through one ledger in time order: a loss in one test window
refunds tax paid in an earlier one the same year, and a year's net loss is
carried into later windows. Test windows that overlap (`stepSize` or
`expansionStep` below `testSize`) trade the same bars twice, so each then nets
on its own, as every training window does. The tax options are expected to be
the same in every window. In `walkForwardAnalysis` they come from each
window's `createStrategy(bestParams).options`; if they vary with the
parameters, each window's values apply to that window's closes, and a window
with `taxRate` 0 passes the ledger on unchanged. A `taxRate` of 0
(the default) charges no tax and leaves `Trade.tax` unset.
`BacktestSettings` records `lossCarryforwardYears` only when it is finite.

#### Look-Ahead Bias Prevention

TrendCraft provides options to prevent look-ahead bias in backtests:

**FillMode** - Controls when orders are executed:
| Mode | Description | Look-Ahead Bias |
|------|-------------|-----------------|
| `'next-bar-open'` | Execute at next bar's open price (default, recommended) | No |
| `'same-bar-close'` | Execute at signal bar's close price (legacy) | Yes |

**SlTpMode** - Controls how stop loss/take profit are evaluated:
| Mode | Description | Look-Ahead Bias |
|------|-------------|-----------------|
| `'close-only'` | Check only against close price (default, recommended) | No |
| `'intraday'` | Check against high/low within the bar | No, but the order of the high and low is unknown |

In `'intraday'` mode a stop, take-profit, trailing or breakeven exit fills on
the bar whose high or low reaches it, at its price, in both fill modes: the
price was set before the bar traded. `fillMode: 'next-bar-open'` delays only
what is decided at a close: entries, signal and time exits, margin calls, and
every exit in `'close-only'` mode. When one bar reaches both a stop (trailing
and breakeven stops included) and a target, the stop fills, unless the open
already reached the target: the open comes first. Of several stops, it is
the one nearest to the price. Partial take profits, scale-outs and the full
target fill nearest first, so a bar that reaches the full target sells the
partial levels on the way. A stop or target that the open already reaches fills
before a scaled-entry tranche bought at that open. Margin is judged at the
close, on what the bar left open.

Results can differ from TradingView's strategy tester, for example on two kinds
of bar. One that reaches both a stop and a target: by default TradingView
assumes that the price went first to whichever of the high and the low is nearer
to the open. One that opens beyond a target: TradingView fills at the open. In
both cases TrendCraft takes the result that is no better.

The trade's `mfe` and `mae` count the exit bar only from its open to the exit
price, since the rest of its range may have come after the exit.

In `'intraday'` mode a stop on a bar that opens beyond it (a gap) fills at
the open, not at the stop price. A take-profit on a bar that gaps past it
still fills at its target price, not at the better open: this asymmetry is
deliberate, so a gap never improves a result. The order of the high and the low within a
bar is unknown, so trailing stops are checked against the peak (trough for a
short) of the bars before the current one, and a breakeven stop armed by a
bar's high is checked from the next bar on. ATR stops, targets and trailing
stops (`atrRisk`, `atrTrailingStop`) use the ATR of the bar before, since the
current bar's ATR includes the range being tested; on a bar with no ATR before
it they are skipped. In `'close-only'` mode the close comes after the bar's
high and low, so the current bar counts, for the peak and the ATR alike.

**Example with bias prevention settings:**

```typescript
const result = runBacktest(candles, entry, exit, {
  capital: 1000000,
  stopLoss: 5,
  takeProfit: 10,
  // Recommended settings (default)
  fillMode: 'next-bar-open',
  slTpMode: 'close-only',
});

// Legacy mode (for comparison with older strategies)
const legacyResult = runBacktest(candles, entry, exit, {
  capital: 1000000,
  stopLoss: 5,
  takeProfit: 10,
  fillMode: 'same-bar-close',
  slTpMode: 'intraday',
});
```

**Returns:** `BacktestResult`

```typescript
interface BacktestResult {
  initialCapital: number;            // Initial capital
  finalCapital: number;              // Final capital
  totalReturn: number;               // Total return amount
  totalReturnPercent: number;        // Total return percentage
  tradeCount: number;                // Number of trades
  winRate: number;                   // Win rate (%)
  maxDrawdown: number;               // Deepest peak-to-trough decline of equityCurve (%)
  sharpeRatio: number;               // Sharpe ratio, annualized from the equity curve
  sortinoRatio: number;              // Sortino ratio (annualized, downside deviation)
  calmarRatio: number;               // CAGR / max drawdown
  cagrPercent: number;               // Compound annual growth rate (%)
  expectancyPercent: number;         // Average per-trade return (%)
  exposurePercent: number;           // Market exposure: time in position (%)
  avgWinPercent: number;             // Average winning trade (%)
  avgLossPercent: number;            // Average losing trade (%, positive value)
  largestWinPercent: number;         // Largest winning trade (%)
  largestLossPercent: number;        // Largest losing trade (%, positive value)
  firstBarTime: number;              // First candle time (epoch ms)
  lastBarTime: number;               // Last candle time (epoch ms)
  profitFactor: number;              // Profit factor (2 dp); Infinity when no trade lost, 0 with no profit either
  avgHoldingDays: number;            // Average holding days
  trades: Trade[];                   // Trade details
  costs?: CostBreakdown;             // What the run paid to trade, by cause (2 dp)
  settings: BacktestSettings;        // Settings used (for reproducibility)
  drawdownPeriods: DrawdownPeriod[]; // Individual drawdown periods
  equityCurve?: number[];            // Mark-to-market equity per candle close
}

interface DrawdownPeriod {
  startTime: number;         // Timestamp when drawdown started (peak equity)
  peakEquity: number;        // Peak equity value at start
  troughTime: number;        // Timestamp of maximum depth
  troughEquity: number;      // Equity at maximum depth
  recoveryTime?: number;     // Timestamp of recovery (undefined if not recovered)
  maxDepthPercent: number;   // Maximum drawdown depth (%)
  durationBars: number;      // Duration in bars
  recoveryBars?: number;     // Bars from trough to recovery
}

interface BacktestSettings {
  fillMode: FillMode;          // Order fill timing mode
  slTpMode: SlTpMode;          // SL/TP evaluation mode
  direction?: PositionDirection; // Position direction (default: "long")
  stopLoss?: number;           // Stop loss percentage
  takeProfit?: number;         // Take profit percentage
  trailingStop?: number;       // Trailing stop percentage
  slippage: number;            // Slippage percentage
  commission: number;          // Fixed commission per trade
  commissionRate: number;      // Commission rate (%)
  taxRate: number;             // Tax rate on the tax year's net gain (%)
  taxYearStart?: TaxYearStart; // First day of the tax year, when set
  taxTimezoneOffsetMs?: number; // UTC offset of the tax-year clock (ms), when set
  lossCarryforwardYears?: number; // Loss carryforward in years, when set
  sizing?: BacktestSizingConfigJSON | { method: "custom" }; // Sizing config used
}

interface Trade {
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  return: number;                // Realised P&L, net of every cost (entry share too)
  returnPercent: number;         // `return` as % of the closed shares' entry notional
  holdingDays: number;
  direction?: PositionDirection; // Position direction (default: "long")
  isPartial?: boolean;           // True when this row is a partial exit
  exitPercent?: number;          // % of the original position sold in this exit
  exitReason?: ExitReason;       // Why the trade was closed
  mfe?: number;                  // Maximum favorable excursion (%)
  mae?: number;                  // Maximum adverse excursion (%)
  mfeUtilization?: number;       // Actual return / MFE
  tax?: number;                  // Tax settled by this close (negative: refund); set with a taxRate
  costs?: CostBreakdown;         // What this trade cost, by cause
}

interface CostBreakdown {
  commission: number;            // Exit commission plus the share of the entry commission
  slippage: number;              // Loss to slippage on both fills
  marginInterest: number;        // Interest on the margin loan
  tax: number;                   // Tax settled (negative: refund)
  total: number;                 // Sum of the above
}
```

`costs` splits what trading cost by cause, on each trade and, summed, on the
result (and on `portfolio.costs` of `batchBacktest` / `portfolioBacktest`).
Costs are already included in the P&L, so adding them back gives the P&L before
costs:

```typescript
const { totalReturn, costs } = runBacktest(candles, entry, exit, {
  capital: 1000000,
  commissionRate: 0.1,
  slippage: 0.05,
});
if (costs && totalReturn < 0 && totalReturn + costs.total > 0) {
  console.log(`Costs turned a profit into a loss: ${costs.commission} commission, ${costs.slippage} slippage`);
}
```

These are the costs the run paid. A run without costs can differ by another
amount, because it can size its trades differently. On a result each figure is
rounded on its own, so the parts can miss `total` by a cent. A trade saved
by an earlier version has no `costs`; a result with such a trade has none either.

`profitFactor` is `Infinity` when there is profit but no losing trade (a trade with `return < 0`; a breakeven trade is not one), so a no-loss run ranks above every finite ratio. `gridSearch`, the other optimizers and `calculateStatistics` rank it that way, and a mean over values that include it is `Infinity`. Walk-forward averages also skip periods where a metric is `NaN`; `calculateStatistics` and the sensitivity means do not. `JSON.stringify` writes `Infinity` as `null`, so code that serializes a result should read `null` back as "no losing trade". A no-loss run is often one or two lucky trades, so when optimizing on `profitFactor` add a trade-count constraint such as `constraint("tradeCount", ">=", 30)`.

---

### Preset Conditions

#### Moving Average Cross

```typescript
goldenCrossCondition(shortPeriod = 5, longPeriod = 25)  // Short MA crosses above Long MA
deadCrossCondition(shortPeriod = 5, longPeriod = 25)    // Short MA crosses below Long MA
```

#### RSI Conditions

```typescript
rsiBelow(threshold = 30, period = 14)  // RSI < threshold (oversold)
rsiAbove(threshold = 70, period = 14)  // RSI > threshold (overbought)
```

#### MACD Conditions

```typescript
macdCrossUp(fast = 12, slow = 26, signal = 9)   // MACD crosses above signal
macdCrossDown(fast = 12, slow = 26, signal = 9) // MACD crosses below signal
```

#### Bollinger Bands Conditions

```typescript
bollingerBreakout('upper', period = 20, stdDev = 2)  // Price breaks above upper band
bollingerBreakout('lower', period = 20, stdDev = 2)  // Price breaks below lower band
bollingerTouch('upper', period = 20, stdDev = 2)     // Price touches upper band
bollingerTouch('lower', period = 20, stdDev = 2)     // Price touches lower band
```

#### Price vs SMA

```typescript
priceAboveSma(period)  // Price is above SMA
priceBelowSma(period)  // Price is below SMA
```

#### Validated Cross (with Fake Signal Detection)

```typescript
validatedGoldenCross({
  shortPeriod: 5,
  longPeriod: 25,
  volumeMaPeriod: 20,
  trendPeriod: 5,
  minScore: 50
})

validatedDeadCross({
  shortPeriod: 5,
  longPeriod: 25,
  volumeMaPeriod: 20,
  trendPeriod: 5,
  minScore: 50
})
```

#### Range-Bound Conditions

```typescript
inRangeBound()       // Currently in any range state
rangeForming()       // Range conditions starting
rangeConfirmed()     // Range has been confirmed
rangeBreakout()      // Transitioning from range to trend
tightRange()         // In a very tight range
breakoutRiskUp()     // Price near upper boundary
breakoutRiskDown()   // Price near lower boundary
rangeScoreAbove(70)  // Range score above threshold
```

#### Advanced Volume Conditions

```typescript
// Volume Anomaly conditions
volumeAnomalyCondition(threshold = 2.0)  // Volume anomaly detected
volumeExtreme()                           // Extreme volume spike
volumeRatioAbove(ratio)                   // Volume ratio above threshold

// Volume Profile conditions
nearPoc(tolerance = 0.02)     // Price near Point of Control (2% default)
inValueArea()                 // Price within Value Area (VAL-VAH)
breakoutVah()                 // Price breaks above Value Area High
breakdownVal()                // Price breaks below Value Area Low
priceAbovePoc()               // Price above POC
priceBelowPoc()               // Price below POC

// Volume Trend conditions
volumeConfirmsTrend()                    // Volume confirms price trend
volumeDivergence()                       // Volume diverges from price
bullishVolumeDivergence()                // Bullish volume divergence
bearishVolumeDivergence()                // Bearish volume divergence
volumeTrendConfidence(minConfidence)     // Confidence above threshold

// CMF (Chaikin Money Flow) conditions
cmfAbove(threshold = 0, period = 20)     // CMF > threshold (buying pressure)
cmfBelow(threshold = 0, period = 20)     // CMF < threshold (selling pressure)

// OBV (On-Balance Volume) conditions
obvRising(period = 10)                   // OBV rising over N periods
obvFalling(period = 10)                  // OBV falling over N periods
obvCrossUp(shortPeriod = 5, longPeriod = 20)   // OBV short MA crosses above long MA
obvCrossDown(shortPeriod = 5, longPeriod = 20) // OBV short MA crosses below long MA
```

**CMF (Chaikin Money Flow) Conditions:**

CMF measures buying and selling pressure based on where price closes within the high-low range, weighted by volume. Values range from -1 to +1.

| Function | Description | Trading Use |
|----------|-------------|-------------|
| `cmfAbove(threshold, period)` | CMF above threshold | Accumulation phase, buying pressure |
| `cmfBelow(threshold, period)` | CMF below threshold | Distribution phase, selling pressure |

```typescript
// Detect accumulation phase
const entry = and(
  cmfAbove(0),           // Buying pressure dominant
  priceAboveSma(50),     // Uptrend
);

// Strong buying pressure (CMF > 0.1)
const strongBuy = cmfAbove(0.1, 20);
```

**OBV (On-Balance Volume) Conditions:**

OBV accumulates volume on up/down closes. Rising OBV = buyers in control, falling OBV = sellers in control.

| Function | Description | Trading Use |
|----------|-------------|-------------|
| `obvRising(period)` | OBV trending up over N periods | Accumulation signal |
| `obvFalling(period)` | OBV trending down over N periods | Distribution signal |
| `obvCrossUp(short, long)` | Short OBV MA crosses above long MA | Bullish momentum reversal |
| `obvCrossDown(short, long)` | Short OBV MA crosses below long MA | Bearish momentum reversal |

```typescript
// Confirm accumulation with multiple volume indicators
const entry = and(
  cmfAbove(0),         // CMF positive
  obvRising(10),       // OBV trending up
  volumeRatioAbove(1.2), // Volume above average
);

// OBV momentum turning bullish
const obvBullish = obvCrossUp(5, 20);
```

---

#### Multi-Timeframe (MTF) Conditions

MTF conditions allow you to filter trades based on higher timeframe indicators.

```typescript
// Weekly RSI conditions
weeklyRsiAbove(threshold, period = 14)   // Weekly RSI > threshold
weeklyRsiBelow(threshold, period = 14)   // Weekly RSI < threshold

// Monthly RSI conditions
monthlyRsiAbove(threshold, period = 14)  // Monthly RSI > threshold
monthlyRsiBelow(threshold, period = 14)  // Monthly RSI < threshold

// Generic MTF RSI
mtfRsiAbove(timeframe, threshold, period = 14)  // MTF RSI > threshold
mtfRsiBelow(timeframe, threshold, period = 14)  // MTF RSI < threshold

// Weekly SMA conditions
weeklyPriceAboveSma(period)   // Price > weekly SMA
weeklyPriceBelowSma(period)   // Price < weekly SMA

// Monthly SMA conditions
monthlyPriceAboveSma(period)  // Price > monthly SMA
monthlyPriceBelowSma(period)  // Price < monthly SMA

// Generic MTF SMA
mtfPriceAboveSma(timeframe, period)  // Price > MTF SMA
mtfPriceBelowSma(timeframe, period)  // Price < MTF SMA

// Weekly EMA conditions
weeklyPriceAboveEma(period)   // Price > weekly EMA
mtfPriceAboveEma(timeframe, period)  // Price > MTF EMA

// Trend conditions
weeklyUptrend(adxThreshold = 20)    // Weekly uptrend (DMI: +DI > -DI and ADX > threshold)
weeklyDowntrend(adxThreshold = 20)  // Weekly downtrend (DMI: -DI > +DI and ADX > threshold)
mtfUptrend(timeframe, adxThreshold = 20)    // MTF uptrend (DMI/ADX-based)
mtfDowntrend(timeframe, adxThreshold = 20)  // MTF downtrend (DMI/ADX-based)

// Strong trend (ADX-based)
weeklyTrendStrong(adxThreshold = 25)   // Weekly ADX > threshold
monthlyTrendStrong(adxThreshold = 25)  // Monthly ADX > threshold
mtfTrendStrong(timeframe, adxThreshold = 25)  // MTF ADX > threshold

// Custom MTF condition
mtfCondition(requiredTimeframes, name, evaluate)  // Custom condition on MTF data, e.g. mtfCondition(['weekly'], 'myCond', (mtf, indicators, candle, index, candles) => boolean)
```

**Usage with Fluent API:**

```typescript
import { TrendCraft, weeklyRsiAbove, goldenCrossCondition, deadCrossCondition, and } from 'trendcraft';

const result = TrendCraft.from(dailyCandles)
  .withMtf(['weekly'])  // Enable weekly timeframe
  .strategy()
    .entry(and(
      weeklyRsiAbove(50),        // Weekly RSI > 50
      goldenCrossCondition()     // Daily golden cross
    ))
    .exit(deadCrossCondition())
  .backtest({ capital: 1000000 });
```

---

#### Relative Strength (RS) Conditions

RS conditions compare stock performance against a benchmark. Pass the benchmark candles via the `benchmark` backtest option.

```typescript
import { rsAbove, rsRising, rsRatingAbove, and } from 'trendcraft';

const entry = and(
  rsAbove(1.0),       // Outperforming benchmark
  rsRising(),         // RS trending up
  rsRatingAbove(80),  // In top 20% historically
);

// Supply the benchmark via the `benchmark` option
runBacktest(candles, entry, exit, {
  capital: 1000000,
  benchmark: sp500Candles,
});
```

The benchmark is a per-run input, so pass it on every run that uses RS
conditions. When optimizing (sharing an `IndicatorCache` across runs with the
same candles and benchmark), the derived RS series is still cached and reused.

| Function | Description |
|----------|-------------|
| `rsAbove(threshold, options)` | RS ratio > threshold (>1.0 = outperforming) |
| `rsBelow(threshold, options)` | RS ratio < threshold |
| `rsRising(options)` | RS trending up |
| `rsFalling(options)` | RS trending down |
| `rsNewHigh(lookback, options)` | RS at N-period high |
| `rsNewLow(lookback, options)` | RS at N-period low |
| `rsRatingAbove(rating, options)` | RS Rating percentile > threshold |
| `rsRatingBelow(rating, options)` | RS Rating percentile < threshold |
| `mansfieldRSAbove(threshold, options)` | Mansfield RS > threshold |
| `mansfieldRSBelow(threshold, options)` | Mansfield RS < threshold |
| `outperformanceAbove(percent, options)` | Outperforming by > N% |
| `outperformanceBelow(percent, options)` | Outperforming by < N% |

---

#### Price Pattern Conditions

Use chart pattern detection as backtest conditions.

```typescript
import { patternDetected, anyBullishPattern, patternConfidenceAbove, and } from 'trendcraft';

// Exit on double top
const exit = patternDetected('double_top');

// Enter on any confirmed bullish pattern with high confidence
const entry = and(
  anyBullishPattern({ confirmedOnly: true }),
  patternConfidenceAbove('double_bottom', 70)
);

// Enter on cup with handle pattern within last 5 bars
const cupEntry = patternWithinBars('cup_handle', 5, { confirmedOnly: true });
```

| Function | Description |
|----------|-------------|
| `patternDetected(type, options)` | Pattern detected at current bar |
| `patternConfirmed(type, options)` | Confirmed pattern (breakout occurred) |
| `anyBullishPattern(options)` | Any bullish pattern |
| `anyBearishPattern(options)` | Any bearish pattern |
| `patternConfidenceAbove(type, min, options)` | Pattern confidence > threshold |
| `anyPatternConfidenceAbove(min, options)` | Any pattern with confidence > threshold |
| `patternWithinBars(type, lookback, options)` | Pattern detected within last N bars |
| `doubleTopDetected(options)` | Double Top pattern |
| `doubleBottomDetected(options)` | Double Bottom pattern |
| `headShouldersDetected(options)` | Head and Shoulders pattern |
| `inverseHeadShouldersDetected(options)` | Inverse H&S pattern |
| `cupHandleDetected(options)` | Cup with Handle pattern |
| `triangleDetected(subtype?, options)` | Triangle pattern (any or specific subtype) |
| `wedgeDetected(subtype?, options)` | Wedge pattern (any or specific subtype) |
| `channelDetected(subtype?, options)` | Channel pattern (any or specific subtype) |
| `flagDetected(subtype?, options)` | Flag/Pennant pattern (any or specific subtype) |
| `bullFlagDetected(options)` | Bull Flag pattern |
| `bearFlagDetected(options)` | Bear Flag pattern |

---

### Combining Conditions

Combine multiple conditions with logical operators.

```typescript
import { and, or, not, goldenCrossCondition, rsiBelow, rsiAbove, deadCrossCondition } from 'trendcraft';

// Entry: Golden Cross AND RSI < 30
const entry = and(goldenCrossCondition(), rsiBelow(30));

// Exit: Dead Cross OR RSI > 70
const exit = or(deadCrossCondition(), rsiAbove(70));

// Entry: NOT overbought
const notOverbought = not(rsiAbove(70));

// Complex condition
const complexEntry = and(
  goldenCrossCondition(),
  rsiBelow(40),
  not(rsiAbove(60))
);

const result = runBacktest(candles, entry, exit, { capital: 1000000 });
```

#### Custom Condition Function

```typescript
// Custom condition function
const customCondition = (
  indicators: Record<string, unknown>,
  candle: NormalizedCandle,
  index: number,
  candles: NormalizedCandle[]
) => {
  // Your custom logic here
  return candle.volume > 1000000 && candle.close > candle.open;
};

const result = runBacktest(candles, customCondition, deadCrossCondition(), { capital: 1000000 });
```

---

## Utilities

### Data Normalization

#### `normalizeCandles(candles)`

Convert candles with various date formats to normalized format.

```typescript
import { normalizeCandles } from 'trendcraft';

const normalized = normalizeCandles(candles);
// All timestamps converted to Unix milliseconds
```

Every candle must have a finite `time`, `open`, `high`, `low`, `close` and `volume`. A `NaN` or `±Infinity`, or a missing volume, throws, naming the bar and the field (`candle 12 has a non-finite close (NaN)`). Every public function that takes candles checks them the same way, already-normalized candles included, and so do the streaming inputs (pipeline, incremental indicators, resampler, aggregator, live candle). An array is scanned once; later calls check appended bars, and rescan the array if its first or last candle was replaced (a rolling window, or a new object for the forming bar). A candle modified in place, or replaced anywhere but the first or last position, is not re-checked. Candles are used in time order: an array out of time order is sorted into a copy for the calculation (the array passed in is not changed, and candles that share a time keep their order), and a result's `i`th value then belongs to the `i`th candle in time order; index arguments (`explainSignal`, `calculateScore`, …) and returned indices count in time order too. Data with no volume should use `0`; fractional volume is fine. `validateCandles` does not throw: it reports these values as findings, so use it to find and drop bad rows.

---

### Price Source Helpers

Pure helpers for extracting a specific price field from a normalized candle. Most indicators that accept a `source?: PriceSource` option call these internally; you only need them when feeding price data into a non-`source`-aware function (e.g. computing returns, plotting a derived series, or composing indicators yourself).

#### `getPrice(candle, source)`

Extract a single price value from one normalized candle.

```typescript
import { normalizeCandle, getPrice } from 'trendcraft';

const c = normalizeCandle({ time: '2024-01-01', open: 99, high: 102, low: 98, close: 101, volume: 1000 });
getPrice(c, 'close');  // 101
getPrice(c, 'hl2');    // 100        ((102 + 98) / 2)
getPrice(c, 'hlc3');   // 100.333... ((102 + 98 + 101) / 3)
getPrice(c, 'ohlc4');  // 100        ((99 + 102 + 98 + 101) / 4)
getPrice(c, 'volume'); // 1000
```

#### `getPriceSeries(candles, source)`

Extract a price series (`number[]`) from an array of normalized candles. Equivalent to `candles.map((c) => getPrice(c, source))`.

```typescript
import { normalizeCandles, getPriceSeries } from 'trendcraft';

const normalized = normalizeCandles(candles);
const closes = getPriceSeries(normalized, 'close');
const typical = getPriceSeries(normalized, 'hlc3');
```

**When to reach for these vs. `source` options:**
- Indicator with a `source` option → pass `source: 'hlc3'` directly. No need to pre-extract.
- Custom math on prices (returns, regressions, your own filters) → use `getPriceSeries` to get a clean `number[]`.
- One-off price extraction inside a callback → use `getPrice`.

For the streaming/incremental side, the equivalent helper is `incremental.getSourcePrice(candle, source)`, which is what `createSma`, `createRsi`, etc. call internally when their `source` option is set.

---

### Resampling

#### `resample(candles, timeframe, options?)`

Resample candles to different timeframe.

```typescript
import { resample } from 'trendcraft';

const weekly = resample(dailyCandles, 'weekly');
const monthly = resample(dailyCandles, 'monthly');
```

**Supported timeframes:** `'1m'`, `'5m'`, `'15m'`, `'30m'`, `'1h'`, `'4h'`, `'1d'`/`'daily'`, `'1w'`/`'weekly'`, `'1M'`/`'monthly'` — or a `{ value, unit }` Timeframe object.

Without a `session`, periods are cut in UTC: periods under a day count from each midnight, whole weeks start on Monday, and other periods over a day count from a fixed date in 1970, so they run across the turn of the year. Months are calendar months.

**Options:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `session` | `SessionDefinition` | - | Trading session to cut the periods by, in its own timezone |

With a `session`:

- Periods under a day count from its open, and again from the end of each break.
- Longer periods group trading days. A session with bars on both sides of midnight belongs to the day it ends on.
- Bars outside the session or in a break are left out.

```typescript
import { defineSession, resample } from 'trendcraft';

// 4-hour bars of US stocks start at 9:30 and 13:30 in New York, all year
const nyse = { ...defineSession('NYSE', 9, 30, 16, 0), timezone: 'America/New_York' };
const fourHour = resample(candles, '4h', { session: nyse }); // from 30-minute candles
```

Use source bars that fit the session: an hourly bar stamped 9:00 starts before a 9:30 open and is left out. So are daily bars stamped at midnight; those need no `session`. `TrendCraft.resample()`, `createMtfContext()`, `createCandleResampler()` and each timeframe of `createStreamingMtf()` take the same `session`; a backtest takes it as `mtfSession`, for its `mtfTimeframes`.

---

## Signal Scoring

Signal Scoring combines multiple technical signals with weighted importance to produce a composite score (0-100).

### ScoreBuilder

Fluent API for building scoring configurations.

```typescript
import { ScoreBuilder, calculateScore } from 'trendcraft';

const config = ScoreBuilder.create()
  .addPOConfirmation(3.0)      // weight: 3.0
  .addRsiOversold(30, 2.0)     // threshold: 30, weight: 2.0
  .addVolumeSpike(1.5, 1.5)    // threshold: 1.5x, weight: 1.5
  .addMacdBullish(1.5)
  .setThresholds(70, 50, 30)   // strong, moderate, weak
  .build();
```

**Builder Methods:**

| Category | Method | Parameters | Description |
|----------|--------|------------|-------------|
| **Momentum** | `addRsiOversold` | threshold?, weight?, period? | RSI below threshold |
| | `addRsiOverbought` | threshold?, weight?, period? | RSI above threshold |
| | `addMacdBullish` | weight? | MACD bullish crossover |
| | `addMacdBearish` | weight? | MACD bearish crossover |
| | `addStochOversold` | threshold?, weight? | Stochastics oversold |
| | `addStochBullishCross` | threshold?, weight? | Stoch %K crosses %D |
| **Trend** | `addPerfectOrderBullish` | weight? | Perfect Order bullish |
| | `addPOConfirmation` | weight? | PO+ confirmation signal |
| | `addPullbackEntry` | maPeriod?, weight? | Pullback to MA |
| | `addGoldenCross` | short?, long?, weight? | Golden cross signal |
| | `addPriceAboveEma` | period?, weight? | Price above EMA |
| **Volume** | `addVolumeSpike` | threshold?, weight? | Volume spike |
| | `addVolumeAnomaly` | zThreshold?, weight? | Statistical anomaly |
| | `addBullishVolumeTrend` | weight? | Volume confirms trend |
| | `addCmfPositive` | threshold?, weight? | CMF positive |
| **Config** | `setThresholds` | strong, moderate, weak | Score thresholds |
| | `addSignal` | SignalDefinition | Custom signal |
| | `addSignals` | SignalDefinition[] | Multiple signals |

Weights must be finite and at least 0; a weight of 0 switches a signal off. Thresholds must lie in [0, 100] with strong ≥ moderate ≥ weak. The builder checks both as you call it, and `calculateScore` checks a configuration built by hand.

---

### Calculating Scores

#### `calculateScore(candles, index, config, context?)`

Calculate composite score at a specific index.

```typescript
const result = calculateScore(candles, candles.length - 1, config);

console.log(result.normalizedScore);  // 0-100
console.log(result.strength);         // 'strong' | 'moderate' | 'weak' | 'none'
console.log(result.activeSignals);    // Number of active signals
```

**Returns:** `ScoreResult`

```typescript
interface ScoreResult {
  rawScore: number;         // Sum of weighted scores
  normalizedScore: number;  // 0-100 normalized score
  maxScore: number;         // Maximum possible score
  strength: 'strong' | 'moderate' | 'weak' | 'none';
  activeSignals: number;    // Count of signals > 0
  totalSignals: number;     // Total signal count
}
```

---

#### `calculateScoreBreakdown(candles, index, config, context?)`

Get detailed breakdown of each signal's contribution.

```typescript
const breakdown = calculateScoreBreakdown(candles, index, config);

for (const c of breakdown.contributions) {
  if (c.isActive) {
    console.log(`${c.displayName}: +${c.score.toFixed(1)}`);
  }
}
```

**Returns:** `ScoreBreakdown`

```typescript
interface ScoreBreakdown extends ScoreResult {
  contributions: SignalContribution[];
}

interface SignalContribution {
  name: string;
  displayName: string;
  rawValue: number;     // 0-1
  score: number;        // rawValue * weight
  weight: number;
  isActive: boolean;
  category?: string;
}
```

---

#### `calculateScoreSeries(candles, config, startIndex?, context?)`

Calculate scores for all candles (useful for charting).

```typescript
const series = calculateScoreSeries(candles, config);
// [{ time: 1234567890, score: ScoreResult }, ...]
```

---

### Presets

Pre-configured scoring strategies for common trading styles.

```typescript
import { getPreset, listPresets } from 'trendcraft';

const config = getPreset('trendFollowing');
const available = listPresets();  // ['momentum', 'meanReversion', 'trendFollowing', 'balanced', 'aggressive', 'conservative']
```

| Preset | Focus | Thresholds (S/M/W) | Description |
|--------|-------|-------------------|-------------|
| `momentum` | RSI, MACD, Stoch | 70/50/30 | Momentum-based entries |
| `meanReversion` | Oversold signals | 75/55/35 | Buy dips strategy |
| `trendFollowing` | PO, Volume | 70/50/30 | Trend continuation |
| `balanced` | Mixed | 70/50/30 | Balanced approach |

**Factory functions:**

```typescript
import {
  createMomentumPreset,
  createMeanReversionPreset,
  createTrendFollowingPreset,
  createBalancedPreset,
  createAggressivePreset,      // Lower thresholds: 60/40/25
  createConservativePreset,    // Higher thresholds: 80/60/40
} from 'trendcraft';
```

---

### Scoring Backtest Conditions

Use scores as entry/exit conditions in backtests.

```typescript
import { scoreAbove, scoreBelow, runBacktest } from 'trendcraft';

const entry = scoreAbove(70, config);  // or preset name: scoreAbove(70, 'trendFollowing')
const exit = scoreBelow(30, config);

const result = runBacktest(candles, entry, exit, { capital: 1000000 });
```

**Condition Functions:**

| Function | Parameters | Description |
|----------|------------|-------------|
| `scoreAbove` | threshold, config | Score >= threshold |
| `scoreBelow` | threshold, config | Score <= threshold |
| `scoreStrength` | 'strong'\|'moderate'\|'weak', config | Strength match |
| `minActiveSignals` | count, config | Minimum active signals |
| `scoreWithMinSignals` | threshold, minActive, config | Both conditions |
| `scoreIncreasing` | minIncrease, config | Score increased from previous bar |

---

## Position Sizing

Calculate optimal position sizes based on risk management rules.

### Risk-Based Sizing

Calculate position size from risk amount and stop distance.

```typescript
import { riskBasedSize } from 'trendcraft';

const result = riskBasedSize({
  accountSize: 100000,
  entryPrice: 50,
  stopLossPrice: 48,
  riskPercent: 1,           // Risk 1% of account
  maxPositionPercent: 25,   // Max 25% of account
  minShares: 1,
  roundShares: true,
  direction: 'long',        // 'long' | 'short'
});

// Result:
// {
//   shares: 500,
//   positionValue: 25000,
//   riskAmount: 1000,
//   riskPercent: 1,
//   stopPrice: 48,
//   method: 'risk-based'
// }
```

**Formula:** `shares = riskAmount / stopDistance`

---

### ATR-Based Sizing

Use ATR to dynamically set stop distance.

```typescript
import { atrBasedSize } from 'trendcraft';

const result = atrBasedSize({
  accountSize: 100000,
  entryPrice: 50,
  atrValue: 2.5,
  atrMultiplier: 2,     // Stop at 2x ATR
  riskPercent: 1,
  direction: 'long',
});

// stopPrice: 45 (50 - 2.5 * 2)
// shares: 200 (1000 / 5)
```

**Utility functions:**

```typescript
import { calculateAtrStopDistance, recommendedAtrMultiplier } from 'trendcraft';

const stopDistance = calculateAtrStopDistance(2.5, 2);  // 5
const multiplier = recommendedAtrMultiplier('conservative');  // 3
```

---

### Kelly Criterion

Optimal bet sizing based on win rate and payoff ratio.

```typescript
import { kellySize, calculateKellyPercent } from 'trendcraft';

// Calculate optimal Kelly percentage
const kellyPct = calculateKellyPercent(0.6, 1.5);  // 60% win rate, 1.5 win/loss ratio
// 33.3% (Kelly = winRate - (1 - winRate) / winLossRatio)

const result = kellySize({
  accountSize: 100000,
  entryPrice: 50,
  winRate: 0.6,
  winLossRatio: 1.5,
  kellyFraction: 0.5,     // Half-Kelly (safer)
  maxKellyPercent: 25,    // Cap at 25%
});
```

---

### Fixed Fractional

Simple fixed percentage allocation.

```typescript
import { fixedFractionalSize, maxPositions, fractionForPositionCount } from 'trendcraft';

const result = fixedFractionalSize({
  accountSize: 100000,
  entryPrice: 50,
  fractionPercent: 10,      // 10% per position
  maxPositionPercent: 20,   // Cap
});

// Utility functions
const positions = maxPositions(100000, 10);  // 10 positions at 10%
const fraction = fractionForPositionCount(5);  // 20% for 5 positions
```

---

## ATR Risk Management

Dynamic stop-loss and take-profit levels based on ATR.

### Chandelier Exit

Trailing stop indicator based on highest high minus ATR.

```typescript
import { chandelierExit } from 'trendcraft';

const result = chandelierExit(candles, {
  period: 22,
  multiplier: 3.0,
});

const latest = result[result.length - 1].value;
// {
//   longExit: 95.5,       // Stop for long positions
//   shortExit: 105.2,     // Stop for short positions
//   direction: 1,         // 1 = bullish, -1 = bearish
//   isCrossover: false,   // True on direction change
// }
```

**Options:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `22` | ATR and highest/lowest period |
| `multiplier` | `number` | `3.0` | ATR multiplier for stop distance |

---

### ATR Stops

Calculate stop and take-profit levels from ATR.

```typescript
import { atrStops } from 'trendcraft';

const stops = atrStops(candles, {
  period: 14,
  stopMultiplier: 2.5,
  takeProfitMultiplier: 4.0,
});

const latest = stops[stops.length - 1].value;
// {
//   atr: 2.5,
//   stopDistance: 6.25,           // 2.5 * 2.5
//   takeProfitDistance: 10,       // 2.5 * 4.0
//   longStopLevel: 93.75,         // close - stopDistance
//   longTakeProfitLevel: 110,     // close + takeProfitDistance
//   shortStopLevel: 106.25,       // close + stopDistance
//   shortTakeProfitLevel: 90,     // close - takeProfitDistance
// }
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `14` | ATR period |
| `stopMultiplier` | `number` | `2.0` | ATR multiplier for stop distance |
| `takeProfitMultiplier` | `number` | `3.0` | ATR multiplier for take-profit distance |

Each bar's levels come from that bar's close and ATR, so they move both ways: `longStopLevel` falls when price falls. For a trailing stop, keep the level from moving against the position yourself (for a long, the running maximum of `longStopLevel` since entry). [`chandelierExit()`](#chandelier-exit) measures the stop from the highest high instead of the close.

**Backtest integration:**

```typescript
const result = runBacktest(candles, entry, exit, {
  capital: 1000000,
  atrRisk: {
    atrPeriod: 14,
    atrStopMultiplier: 2.5,
    atrTakeProfitMultiplier: 4.0,
    atrTrailingMultiplier: 2.0,
    useEntryAtr: true,  // Use ATR at entry vs dynamic
  },
});
```

---

## Volatility Regime

#### `volatilityRegime(candles, options)`

Classify market volatility into regimes using ATR and Bollinger Bandwidth percentiles.

```typescript
const regimes = volatilityRegime(candles);
const currentRegime = regimes[regimes.length - 1].value.regime;

if (currentRegime === 'low') {
  // Consider range-bound strategies
} else if (currentRegime === 'high' || currentRegime === 'extreme') {
  // Consider wider stops, smaller position sizes
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `atrPeriod` | `number` | `14` | ATR period |
| `bbPeriod` | `number` | `20` | Bollinger Bands period |
| `lookbackPeriod` | `number` | `100` | Lookback for percentile calculation |
| `thresholds.low` | `number` | `25` | Low volatility threshold (percentile) |
| `thresholds.high` | `number` | `75` | High volatility threshold (percentile) |
| `thresholds.extreme` | `number` | `95` | Extreme volatility threshold (percentile) |

**Returns:** `Series<VolatilityRegimeValue>`

```typescript
type VolatilityRegime = 'low' | 'normal' | 'high' | 'extreme';

interface VolatilityRegimeValue {
  regime: VolatilityRegime;           // Current regime classification
  atrPercentile: number | null;       // ATR percentile (0-100)
  bandwidthPercentile: number | null; // Bollinger Bandwidth percentile (0-100)
  historicalVol: number | null;       // Annualized historical volatility (%)
  atr: number | null;                 // Current ATR value
  bandwidth: number | null;           // Current Bollinger Bandwidth
  confidence: number;                 // Confidence level (0-1)
}
```

---

### Volatility Regime Conditions

Use these conditions to filter trades by market volatility environment.

| Condition | Description |
|-----------|-------------|
| `regimeIs(regime)` | Current regime matches the specified regime |
| `regimeNot(regime)` | Current regime does NOT match the specified regime |
| `volatilityAbove(percentile)` | Average percentile >= threshold |
| `volatilityBelow(percentile)` | Average percentile <= threshold |
| `atrPercentileAbove(percentile)` | ATR percentile >= threshold |
| `atrPercentileBelow(percentile)` | ATR percentile <= threshold |
| `regimeConfidenceAbove(confidence)` | Regime classification confidence >= threshold |
| `volatilityExpanding(threshold, lookback)` | Volatility increasing from recent past |
| `volatilityContracting(threshold, lookback)` | Volatility decreasing from recent past |
| `atrPercentAbove(threshold)` | The current bar's ATR% (ATR / close × 100) >= threshold (default: 2.3). Not the screening `avgAtrPercent`, a 252-bar average: a bar's ATR% swings well above and below it |
| `atrPercentBelow(threshold)` | The current bar's ATR% <= threshold |

**Example:**

```typescript
import {
  regimeIs, regimeNot, atrPercentAbove, and,
  goldenCrossCondition, rsiBelow, perfectOrderBullish,
} from 'trendcraft';

// Only enter trades in low volatility environment
const lowVolEntry = and(
  regimeIs('low'),
  rsiBelow(30)
);

// Avoid extreme volatility
const calmEntry = and(
  regimeNot('extreme'),
  goldenCrossCondition()
);

// Filter by ATR% for trend-following (volatile stocks only)
const volatileEntry = and(
  atrPercentAbove(2.3), // this bar's ATR% >= 2.3%
  perfectOrderBullish()
);
```

---

## Optimization

### `gridSearch(candles, strategyFactory, paramRanges, options)`

Grid search for optimal strategy parameters.

```typescript
import { gridSearch, param, constraint, goldenCrossCondition, deadCrossCondition } from 'trendcraft';

const result = gridSearch(
  candles,
  (params) => ({
    entry: goldenCrossCondition(params.short, params.long),
    exit: deadCrossCondition(params.short, params.long),
  }),
  [
    param('short', 5, 20, 5),
    param('long', 25, 75, 25),
  ],
  {
    metric: 'sharpe',
    constraints: [
      constraint('winRate', '>=', 40),
      constraint('maxDrawdown', '<=', 30),
    ],
  }
);

// results[] is sorted best-first; take the top 10 with .slice(0, 10)
const top10 = result.results.slice(0, 10);
console.log('Best parameters:', result.results[0].params);
console.log('Sharpe ratio:', result.results[0].metrics.sharpe);
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `metric` | `OptimizationMetric` | `'sharpe'` | Target metric to optimize |
| `constraints` | `OptimizationConstraint[]` | `[]` | Constraints to filter results |
| `maxCombinations` | `number` | `10000` | Maximum parameter combinations to test |

**Metrics:** `'sharpe' | 'calmar' | 'mar' | 'profitFactor' | 'recoveryFactor' | 'returns' | 'winRate' | 'tradeCount' | 'maxDrawdown'`

`maxDrawdown` is minimized: the smallest drawdown ranks first. A run without trades has no drawdown, so with `maxDrawdown` it never becomes `bestParams`/`bestScore` and does not count in `validCombinations`; it is left out of `results`, or placed after every run that traded when `keepAllResults` is set; and `extractSensitivityData()` and `computeRecommendedParams()` ignore it. (`combinationSearch()` skips runs without trades for every metric.) Every other metric is maximized. Walk-forward analysis follows the same direction: its `stabilityRatio` for `maxDrawdown` is in-sample drawdown ÷ out-of-sample drawdown, each floored at 1 percentage point, capped at 1.

**Returns:** `GridSearchResult`

```typescript
interface GridSearchResult {
  results: OptimizationResultEntry[];
  totalCombinations: number;
  validCombinations: number;
  /** Best parameters found, or null if no combination passed constraints */
  bestParams: Record<string, number> | null;
  /** Best score achieved, or null if no combination passed constraints */
  bestScore: number | null;
  metric: OptimizationMetric;
}
```

---

### `walkForwardAnalysis(candles, strategyFactory, paramRanges, options)`

Walk-forward analysis for out-of-sample validation.

```typescript
import { walkForwardAnalysis, param } from 'trendcraft';

const result = walkForwardAnalysis(
  candles,
  strategyFactory,
  paramRanges,
  {
    windowSize: 252,   // training window (~1 year daily)
    stepSize: 63,      // roll forward ~1 quarter
    testSize: 63,      // out-of-sample test ~1 quarter
    metric: 'sharpe',
  }
);

// aggregateMetrics.avgOutOfSample is a per-metric record; periods[] holds each window
console.log('OOS Sharpe:', result.aggregateMetrics.avgOutOfSample.sharpe);
console.log('Stability:', result.aggregateMetrics.stabilityRatio);
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `windowSize` | `number` | `252` | Training window size in candles |
| `stepSize` | `number` | `63` | Step size in candles between windows |
| `testSize` | `number` | `63` | Out-of-sample test size in candles |
| `purgeBars` | `number` | `0` | Purge gap between training and test windows — the training window ends this many bars before the test window opens. Not needed for indicator lookback (see `warmupBars`); the purged bars still warm the test window. Also available on `anchoredWalkForwardAnalysis` |
| `warmupBars` | `number` | `Infinity` | Preceding candles fed to each training and test window as indicator warm-up (all available history by default). Warm-up bars are never traded, every window starts flat, and metrics cover the window alone. `0` reproduces the cold start of earlier versions. With the default, each window's indicators run over all history before it, so later periods cost more; capping it at the longest lookback the strategy uses is faster. A strategy factory must not set `options.warmupBars` itself (it throws). Also available on `anchoredWalkForwardAnalysis` |
| `metric` | `OptimizationMetric` | `'sharpe'` | Metric to optimize |

**Periods that select nothing:** a training window can fail to select parameters: every combination violated a constraint, had no score to rank by (`calmar` is `NaN` without a drawdown, and `maxDrawdown` does not rank a run without trades) or threw. Such a period is not tested. It is left out of `periods` and `aggregateMetrics`, and recorded in `skippedPeriods` with its window (`trainStart`, `trainEnd`, `testStart`, `testEnd`), `combinationsTested` and a `reason`. If no period selects anything, the call throws (`walkForwardAnalysisSafe` returns `OPTIMIZATION_FAILED`): relax the constraints, widen the ranges or lengthen the training window.

**How `recommendation` is decided:** the first row that applies.

| Condition | `useOptimizedParams` | `reason` starts with |
|---|---|---|
| Fewer than half of all periods traded, `skippedPeriods` included | `false` | `Not enough trades to judge` |
| Stability ratio ≥ 0.5, ≥ 60% of the periods profitable, average of the optimized metric above 0 out of sample (of the return for `maxDrawdown`) | `true` | `Strong out-of-sample performance` |
| Stability ratio ≥ 0.3, ≥ 50% profitable | `true` | `Moderate stability` |
| < 50% profitable | `false` | `Poor out-of-sample performance` |
| Otherwise | `false` | `Low stability` |

The profitable share counts only the periods that traded: a period without a trade is no evidence either way. It still enters the averages in `aggregateMetrics`, and through them the stability ratio.

---

### `pbo(returnsMatrix, options)`

Probability of Backtest Overfitting via Combinatorially Symmetric
Cross-Validation (CSCV). Answers: *when I pick the best parameter set
in-sample, how often does it rank below the median set out-of-sample?*
(the canonical λ < 0 criterion; tied OOS scores take the average rank, so
an exactly-median winner counts as neutral rather than overfit.)

```typescript
import { pbo } from 'trendcraft';

// comboReturns[t][n] = period-t return of the n-th parameter combination,
// e.g. per-bar or per-week returns collected for every grid-search combo
const result = pbo(comboReturns, { blocks: 10 });

console.log(`PBO: ${(result.pbo * 100).toFixed(1)}%`);   // ≥50% → selection is chance
console.log(`Splits evaluated: ${result.combinations}`);  // C(10, 5) = 252
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `blocks` | `number` | `10` | Even number of contiguous row blocks S; evaluates C(S, S/2) splits (S ≤ 20) |
| `metric` | `(returns: number[]) => number` | per-return Sharpe | Ranking metric per configuration |

The result includes the per-split OOS rank logits, so the full logit
distribution can be plotted. `pboSafe` returns a `Result` instead of
throwing. Use alongside `deflatedSharpe` (selection-bias-aware
significance) and `wfeRatio` (out-of-sample efficiency) — the three answer
different overfitting questions.

> **Note:** building the matrix is currently the caller's responsibility —
> every combination must be evaluated over the same period grid (e.g. run
> `runBacktest` per combination and derive aligned per-bar equity returns).
> An adapter that builds the matrix from grid-search results is planned.

---

### `minTrackRecordLength(observedSharpe, benchmarkSharpe?, confidence?, skewness?, kurtosis?)`

The exact inverse of `probabilisticSharpe`: the shortest number of return
observations before the observed Sharpe is statistically distinguishable
from the benchmark at the given confidence (default 0.95). Returns
`Infinity` when the Sharpe does not exceed the benchmark.

```typescript
import { minTrackRecordLength } from 'trendcraft';

// Per-return Sharpe 0.1 — how many bars until PSR(0) ≥ 95%?
const bars = Math.ceil(minTrackRecordLength(0.1)); // 273
```

---

### JSON-first optimization

Drive the same `gridSearch` / `walkForwardAnalysis` engines from a serialized `StrategyJSON` plus path-addressed parameter ranges, instead of a hand-written `strategyFactory`. Returned `bestParams` keys are paths (e.g. `entry.0.params.period`) so they can be plugged straight back into `applyParamOverrides`. Registered cross-parameter constraints are AND'd into the param filter, so structurally-invalid combinations are skipped before backtesting.

```typescript
import {
  gridSearchFromJSON,
  walkForwardAnalysisFromJSON,
  backtestRegistry,
  type PathParameterRange,
} from 'trendcraft';

const ranges: PathParameterRange[] = [
  { path: 'entry.0.params.period', min: 10, max: 30, step: 5 },
];

const grid = gridSearchFromJSON(candles, strategyJson, ranges, backtestRegistry, {
  metric: 'sharpe',
});

const wf = walkForwardAnalysisFromJSON(candles, strategyJson, ranges, backtestRegistry, {
  windowSize: 252,
  stepSize: 63,
  testSize: 63,
});
```

**Signatures:**

```typescript
function gridSearchFromJSON(
  candles: NormalizedCandle[],
  strategy: StrategyJSON,
  ranges: PathParameterRange[],
  registry: ConditionRegistry<Condition>,
  options?: GridSearchOptions,
): GridSearchResult;

function walkForwardAnalysisFromJSON(
  candles: NormalizedCandle[],
  strategy: StrategyJSON,
  ranges: PathParameterRange[],
  registry: ConditionRegistry<Condition>,
  options?: WalkForwardOptions,
): WalkForwardResult;
```

Both throw if any range path fails to resolve (malformed, out-of-range leaf, unknown or non-numeric param). The `gridSearchFromJSONSafe` / `walkForwardAnalysisFromJSONSafe` variants take the same arguments and return a `Result<…>` instead of throwing (validation → `INVALID_PARAMETER`, over-large grid → `TOO_MANY_COMBINATIONS`, too-short slice → `INSUFFICIENT_DATA`, otherwise `OPTIMIZATION_FAILED`).

---

### Walk-forward utilities

```typescript
import { wfeRatio, stitchOosEquity } from 'trendcraft';

// Average per-period walk-forward efficiency (OOS annualized / IS annualized).
// Periods with non-positive in-sample return are skipped; returns NaN when undefined.
const wfe = wfeRatio(wf);
if (Number.isFinite(wfe) && wfe >= 0.5) console.log(`Robust: WFE ${(wfe * 100).toFixed(0)}%`);

// Stitch every period's out-of-sample trades into one continuous equity curve,
// one point per trade (plus a leading anchor at the first period's testStart).
// Each trade moves the curve by its P&L over its period's account equity, so the
// curve follows the account for any position sizing.
const curve = stitchOosEquity(wf, 100_000); // -> Array<{ time: number; equity: number }>
```

`wfeRatio(result: WalkForwardResult): number` and `stitchOosEquity(result: WalkForwardResult, initialCapital = 100000)`.

---

### `combinationSearch(candles, entryPool, exitPool, options)`

Search for optimal entry/exit condition combinations.

```typescript
import {
  combinationSearch,
  createEntryConditionPool,
  createExitConditionPool
} from 'trendcraft';

const entryPool = createEntryConditionPool();  // Default entry conditions
const exitPool = createExitConditionPool();    // Default exit conditions

const result = combinationSearch(candles, entryPool, exitPool, {
  metric: 'sharpe',
});

// null when the search selected nothing at all
if (result.bestResult === null) {
  console.log('No combination was selected');
} else {
  console.log(result.bestResult.entryConditions, result.bestResult.metrics.sharpe);
}

// results[] is sorted best-first; take the top 20 with .slice(0, 20)
result.results.slice(0, 20).forEach((r) => {
  console.log(`Entry: ${r.entryConditions.join(' + ')}, Exit: ${r.exitConditions.join(' + ')}`);
  console.log(`Sharpe: ${r.metrics.sharpe}`);
});
```

`result.bestResult` is the winning entry, or `null` when the search selected nothing — every combination violated a constraint, produced no trades, or scored non-finitely (Calmar, MAR and Recovery are `NaN` when max drawdown is 0). It is the one unambiguous "did the search find anything" signal, and `bestEntry` / `bestExit` / `bestScore` are projections of it. Do not test `bestEntry.length === 0` instead: with `minEntryConditions: 0` (or required conditions already covering the minimum) an empty entry combination is a legitimate candidate that can win. Non-finite scores are excluded from `results` and from `validCombinations` unless `keepAllResults` is set, in which case they sort to the end.

---

### Optimization Metrics

```typescript
import {
  calculateSharpeRatio,
  calculateCalmarRatio,
  calculateRecoveryFactor,
  annualizeReturn,
  calculateAllMetrics,
  extractTradeReturns
} from 'trendcraft';

// Calculate individual metrics
const sharpe = calculateSharpeRatio(dailyReturns, riskFreeRate);
const calmar = calculateCalmarRatio(annualizedReturnPercent, maxDrawdownPercent);
const recovery = calculateRecoveryFactor(netProfit, maxDrawdown);

// Calculate all metrics at once (candles required for annualization)
const metrics = calculateAllMetrics(backtestResult, candles);

// Per-trade returns (decimals) from a backtest result
const tradeReturns = extractTradeReturns(backtestResult); // number[]
```

`extractTradeReturns(result: BacktestResult): number[]` maps each trade's `returnPercent` to a decimal.

---

### `deflatedSharpe(params)` / `deflatedSharpeFromReturns(returns, trialSharpes)`

Deflated Sharpe Ratio — the probability that the selected strategy's true Sharpe is positive after correcting for selection bias (N trials), non-normality, and sample length. Returns a probability in `[0, 1]`; values above ~0.95 indicate the Sharpe is unlikely to be a multiple-testing artifact. All Sharpe inputs must be in per-return (non-annualized) units.

```typescript
import { deflatedSharpe, deflatedSharpeFromReturns, extractTradeReturns } from 'trendcraft';

// Explicit-parameter form
const dsr = deflatedSharpe({
  observedSharpe: 0.12,       // per-return Sharpe of the selected strategy
  sampleSize: 500,            // number of return observations (T >= 2)
  trials: 50,                 // number of independent configurations evaluated (N)
  trialSharpeVariance: 0.0025,// variance of per-return Sharpe across the N trials
  skewness: 0,                // optional, default 0
  kurtosis: 3,                // optional, default 3 (non-excess)
});
console.log(dsr < 0.95 ? 'likely overfit' : 'credible edge');

// Convenience form: derives observedSharpe / sampleSize / skewness / kurtosis
// from `returns`, and trials / variance from `trialSharpes`. Both arrays must
// be in the same per-return units. Returns NaN when undefined (e.g. < 2 returns).
const returns = extractTradeReturns(bestResult);
const dsr2 = deflatedSharpeFromReturns(returns, trialSharpes);
```

---

### `runMonteCarloSimulation(result, options)`

Monte Carlo simulation that resamples the trade list to estimate how reliable a backtest's performance is.

```typescript
import { runMonteCarloSimulation, formatMonteCarloResult } from 'trendcraft';

const mcResult = runMonteCarloSimulation(backtestResult, {
  simulations: 1000,
  seed: 42,              // Optional: for reproducibility
  confidenceLevel: 0.95,
  method: 'bootstrap',   // default; or 'shuffle' for sequence-risk only
  ruinThreshold: 50,     // drawdown % treated as "ruin"
});

console.log(formatMonteCarloResult(mcResult));

// Check downside risk
console.log('Prob. of profit:', mcResult.downside.probProfit);
console.log('Risk of ruin:', mcResult.downside.riskOfRuin);
```

**How it works:**

Two resampling methods (`method` option):
1. `"bootstrap"` (default): draws N trades with replacement, so the same trade can repeat or be omitted. Total return, Sharpe, and profit factor all vary across simulations — the basis for outcome-uncertainty estimates (return distribution, probability of loss, risk of ruin).
2. `"shuffle"`: permutes the existing trades (no replacement). The multiset of returns is unchanged, so return / Sharpe / profit factor are identical across simulations and only the path-dependent max drawdown varies. Use this to study sequence risk specifically.

Each simulation rebuilds the equity curve from the resampled trades and recomputes Sharpe, max drawdown, total return, and profit factor. The result reports the distribution of these metrics plus a `downside` summary (probability of profit/loss, risk of ruin). There is no binary significance flag — the figures in `downside` are the verdict.

Each trade enters the resampler as its **return on account equity** — its dollar P&L divided by the realised equity before it — not as `Trade.returnPercent` (the return on the position's own cost), so fractional and risk-based sizing are simulated at their real scale. Compounding those returns assumes a position's size scales with equity, which is exact for `full-capital` and `fixed-fractional` sizing and an approximation for sizing that does not compound (a fixed share count, a fixed dollar amount). `Trade.return` carries every cost of the trade — commissions on both sides, tax and margin interest — so `"shuffle"` reproduces the engine's total return exactly.

Sharpe is computed from the per-trade returns and annualised by the observed trade frequency (trades per year over the original trade list's span), the same rule a backtest result uses for trade-based Sharpe — an approximation of `result.sharpeRatio`, which comes from bar-to-bar equity returns.

Max drawdown is likewise measured on the realized equity after each closed trade, so it is shallower than `result.maxDrawdown`, which marks open positions to market bar by bar. `originalResult.tradeMaxDrawdown` measures the original trade order the same way, and the `"shuffle"` verdict compares the resamples against it.

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `simulations` | `number` | `1000` | Number of simulations |
| `seed` | `number` | - | Random seed for reproducibility |
| `confidenceLevel` | `number` | `0.95` | Confidence level for intervals |
| `method` | `"bootstrap" \| "shuffle"` | `"bootstrap"` | Resampling method (see "How it works") |
| `ruinThreshold` | `number` | `50` | Drawdown level (positive percent) counted as "ruin" for `riskOfRuin` |
| `progressCallback` | `function` | - | Progress callback (current, total) |

**Returns:** `MonteCarloResult`

```typescript
interface MonteCarloResult {
  originalResult: {
    sharpe: number;
    maxDrawdown: number;        // backtest's bar-to-bar max drawdown
    tradeMaxDrawdown: number;   // same measure as statistics.maxDrawdown (realized equity after each closed trade)
    totalReturnPercent: number;
    profitFactor: number;
  };
  statistics: {
    sharpe: MetricStatistics;
    maxDrawdown: MetricStatistics;
    totalReturnPercent: MetricStatistics;
    profitFactor: MetricStatistics;
  };
  simulationCount: number;
  downside: {
    probProfit: number;    // fraction of simulations that ended profitable
    probLoss: number;      // fraction that lost money = 1 - probProfit
    riskOfRuin: number;    // fraction whose max drawdown reached ruinThreshold
    ruinThreshold: number; // drawdown % used as the ruin threshold
  };
  confidenceInterval: {
    sharpe: { lower: number; upper: number };
    returns: { lower: number; upper: number };
    maxDrawdown: { lower: number; upper: number };
  };
  assessment: {
    reason: string;          // method-aware, human-readable interpretation
    confidenceLevel: number;
  };
}

interface MetricStatistics {
  mean: number;
  median: number;
  stdDev: number;
  percentile5: number;
  percentile25: number;
  percentile75: number;
  percentile95: number;
  min: number;
  max: number;
}
```

**Helper functions:**

```typescript
import { summarizeMonteCarloResult, calculateStatistics } from 'trendcraft';

// Get summary
const summary = summarizeMonteCarloResult(mcResult);
console.log(summary.probProfit);   // 0.92  (fraction of profitable resamples)
console.log(summary.riskOfRuin);   // 0.03  (fraction reaching the ruin threshold)
console.log(summary.sharpe95CI);   // { lower: 0.4, upper: 1.8 }

// Calculate statistics for any array
const stats = calculateStatistics([1, 2, 3, 4, 5]);
console.log(stats.mean);    // 3
console.log(stats.median);  // 3

// Infinity (a profit factor with no losing trade) is a value:
// it ranks in the median and percentiles and carries through the mean
const pf = calculateStatistics([1, 2, 3, Infinity, Infinity]);
pf.median; // 3
pf.mean;   // Infinity (stdDev NaN)
```

---

### `anchoredWalkForwardAnalysis(candles, entryConditions, exitConditions, options)`

Anchored Walk-Forward (AWF) analysis for robust strategy validation. Unlike rolling walk-forward, AWF keeps the training start date fixed and progressively expands the training period.

```typescript
import { anchoredWalkForwardAnalysis, formatAWFResult } from 'trendcraft';

const awfResult = anchoredWalkForwardAnalysis(
  candles,
  entryConditions,
  exitConditions,
  {
    anchorDate: new Date('2015-01-01').getTime(),
    initialTrainSize: 504,   // ~2 years
    expansionStep: 252,      // Expand by 1 year
    testSize: 252,           // Test on 1 year
    metric: 'sharpe',
  }
);

console.log(formatAWFResult(awfResult));
```

**How it works:**

```
Period 1: Train 2015-01-01 ~ 2017-12-31 → Test 2018
Period 2: Train 2015-01-01 ~ 2018-12-31 → Test 2019
Period 3: Train 2015-01-01 ~ 2019-12-31 → Test 2020
...
```

Each period:
1. Runs `combinationSearch` on training data to find best conditions
2. Tests those conditions on out-of-sample data
3. Tracks which conditions appear consistently

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `anchorDate` | `number` | required | Fixed start date (epoch ms) |
| `initialTrainSize` | `number` | `504` | Initial training period (~2 years) |
| `expansionStep` | `number` | `252` | Training period expansion (~1 year) |
| `testSize` | `number` | `252` | Test period size (~1 year) |
| `purgeBars` | `number` | `0` | Purge gap between training and test windows (see `walkForwardAnalysis`) |
| `warmupBars` | `number` | `Infinity` | Preceding candles fed to each window as indicator warm-up (see `walkForwardAnalysis`). Includes candles before `anchorDate` |
| `metric` | `OptimizationMetric` | `'sharpe'` | Metric to optimize |
| `constraints` | `OptimizationConstraint[]` | `[]` | Constraints for optimization |
| `progressCallback` | `function` | - | Progress callback (period, total, phase) |

**Warm-up and `anchorDate`:** `anchorDate` fixes where the first training window *starts*, not which data the indicators may read. By default every window — the first training window included — is warmed on all candles in front of it, so candles before `anchorDate` feed the first window's indicators (never its trades or metrics). To keep earlier data out entirely, pass only the candles from `anchorDate` onward, or set `warmupBars: 0`. Set the warm-up here, not in `combinationOptions.backtestOptions`, which rejects it.

**Returns:** `AWFResult`

```typescript
interface AWFResult {
  periods: AWFPeriod[];              // Periods that selected a combination
  skippedPeriods: AWFSkippedPeriod[]; // Periods that selected nothing (never tested)
  aggregateMetrics: {
    avgInSample: Record<OptimizationMetric, number>;
    avgOutOfSample: Record<OptimizationMetric, number>;
    stabilityRatio: number;      // OOS / IS performance ratio, capped at 1 (IS / OOS for maxDrawdown)
    oosReturnStdDev: number;     // OOS return volatility
  };
  stabilityAnalysis: {
    conditionFrequency: Record<string, number>;  // Condition appearance %
    stableEntryConditions: string[];   // Appear in >50% of periods
    stableExitConditions: string[];
    consistencyScore: number;          // 0-100
  };
  recommendation: {
    useOptimized: boolean;
    entryConditions: string[];
    exitConditions: string[];
    reason: string;
  };
}

interface AWFPeriod {
  periodNumber: number;
  trainStart: number;
  trainEnd: number;
  trainCandleCount: number;
  testStart: number;
  testEnd: number;
  testCandleCount: number;
  bestEntryConditions: string[];
  bestExitConditions: string[];
  inSampleMetrics: Record<OptimizationMetric, number>;
  outOfSampleMetrics: Record<OptimizationMetric, number>;
  testBacktest: BacktestResult;
}

interface AWFSkippedPeriod {
  periodNumber: number;
  trainStart: number;
  trainEnd: number;
  trainCandleCount: number;
  testStart: number;
  testEnd: number;
  testCandleCount: number;
  combinationsTested: number;
  reason: string;
}
```

**Periods that select nothing:** a training window can fail to produce any combination — every candidate violated a constraint, made no trades, or scored non-finitely (Calmar and friends are `NaN` when max drawdown is 0). Such a period is recorded in `skippedPeriods` and is **not** backtested out of sample, so it contributes nothing to `aggregateMetrics` or `stabilityAnalysis`; `recommendation` counts it as a period without a trade. `periodNumber` is assigned across all boundaries, so `periods` has gaps whenever `skippedPeriods` is non-empty. If no period at all selects a combination, the call throws (`anchoredWalkForwardAnalysisSafe` returns `OPTIMIZATION_FAILED`).

**How `recommendation` is decided:** as in [`walkForwardAnalysis`](#walkforwardanalysiscandles-strategyfactory-paramranges-options), except that the strongest verdict asks for a `consistencyScore` of at least 40 in place of a positive out-of-sample metric, and its `reason` starts with `Strong stability`. When fewer than half of all periods traded, `skippedPeriods` included, `useOptimized` is `false` and `reason` says so.

**Helper functions:**

```typescript
import {
  generateAWFBoundaries,
  calculateAWFPeriodCount,
  summarizeAWFResult,
  getAWFEquityCurve
} from 'trendcraft';

// Calculate how many periods will be generated (positional args)
const anchorDate = new Date('2015-01-01').getTime();
const anchorIndex = candles.findIndex((c) => c.time >= anchorDate);
const count = calculateAWFPeriodCount(candles.length, anchorIndex, 504, 252, 252);
// From an options object instead: generateAWFBoundaries(candles, awfOptions).length

// Get boundaries without running full analysis
const boundaries = generateAWFBoundaries(candles, awfOptions);

// Get summary
const summary = summarizeAWFResult(awfResult);
console.log(summary.stabilityRatio);        // 0.72 (72% of IS performance)
console.log(summary.profitablePeriods);     // 4 (periods without a trade are not profitable)
console.log(summary.recommendedEntry);      // ['gc', 'stochUp']

// Get equity curve from OOS results
const curve = getAWFEquityCurve(awfResult, 1000000);
// [{ time: ..., equity: 1050000, periodNumber: 1 }, ...]
```

**Comparison with Rolling Walk-Forward:**

| Aspect | Rolling WF | Anchored WF |
|--------|------------|-------------|
| Training start | Slides forward | **Fixed** |
| Training end | Slides forward | **Expands** |
| Old data usage | Discarded | **Accumulated** |
| Best for | Short-term patterns | **Long-term robustness** |

---

## Scaled Entry

### `runBacktestScaled(candles, entry, exit, options)`

Backtest with split/scaled entry strategies. Instead of entering a full position at once, capital is divided into multiple tranches.

The result carries `equityCurve`, `maxDrawdown` and `drawdownPeriods` on the same mark-to-market basis as `runBacktest`; capital a position still reserves for tranches it has not entered counts as equity, not as a loss.

```typescript
import { runBacktestScaled, goldenCrossCondition, deadCrossCondition } from 'trendcraft';

const result = runBacktestScaled(candles, goldenCrossCondition(), deadCrossCondition(), {
  capital: 1000000,
  scaledEntry: {
    tranches: 3,
    strategy: 'pyramid',      // 50%, 33%, 17%
    intervalType: 'price',
    priceInterval: -2,        // Add on 2% dips
  },
});
```

**ScaledEntryConfig:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `tranches` | `number` | required | Number of entry tranches (2-10) |
| `strategy` | `'equal' \| 'pyramid' \| 'reverse-pyramid'` | required | Weight distribution strategy |
| `intervalType` | `'signal' \| 'price'` | required | How to trigger additional entries |
| `priceInterval` | `number` | `-2` | Price change % for next tranche (negative = against the position: a dip for a long, a rise for a short) |

**Strategies:**
| Strategy | Description | Example (3 tranches) |
|----------|-------------|---------------------|
| `equal` | Equal weight per tranche | 33%, 33%, 33% |
| `pyramid` | Larger weight for earlier tranches | 50%, 33%, 17% |
| `reverse-pyramid` | Larger weight for later tranches | 17%, 33%, 50% |

**Interval Types:**
| Type | Trigger |
|------|---------|
| `signal` | Add tranche on each entry signal |
| `price` | Add tranche each time price moves `priceInterval` % from first entry |

**Options not supported with 2+ tranches:**

The multi-tranche path is a separate engine from `runBacktest` and implements only part of its options. When `scaledEntry.tranches >= 2`, these throw rather than being silently ignored:

`atrTrailingStop`, `breakevenStop`, `scaleOut`, `timeExit`, `slippageModel`, `orderType`, `orderTTL`, `timeInForce`, `volumeConstraint`, `margin`, `sizing`, `fundamentals`, `validateData`, `warmupBars`

`direction: "short"` is supported: stop-loss, take-profit, trailing and ATR levels are measured from the average entry in the short's direction, and slippage and P&L follow `runBacktest`.

`ScaledBacktestOptions` still accepts them, because whether they are honored depends on `scaledEntry.tranches` — a value, not a type. To use them, call `runBacktest` directly, or run with `tranches: 1`, which delegates to `runBacktest` and honors all of them.


### `MarginConfig` — leverage and borrowing costs

```typescript
type MarginConfig = {
  leverage: number;                                 // 2.0 = 2x
  maintenanceMargin: number;                        // 0.25 = 25%
  marginCallAction: "liquidate" | "reduceToMaintenance";
  interestRate?: number;                            // 0.05 = 5% annual
};
```

`runBacktest` rejects a configuration it cannot honour: `leverage` must be at
least 1, `maintenanceMargin` a ratio in [0, 1) (`0.25`, not `25`; `0` means
no maintenance calls until equity turns negative), and `interestRate`, when
set, non-negative. A full-size entry opens at a margin ratio of
`1 / leverage`, so a `maintenanceMargin` above that calls on the entry bar.

`interestRate` is charged as **simple interest over elapsed holding time**: the
annual rate is divided by 365 and multiplied by the *fractional* days each loan
was outstanding, so a one-hour trade pays one hour of interest. The charge is
deducted in cash at exit, and a partial exit bills each tranche for the balance
outstanding while that tranche was open. It is part of that exit's
`Trade.return`. While the position is open, the interest owed so far already
counts against equity, so it shows in the equity curve day by day and counts
toward a margin call.

This is not how brokers bill. Fidelity, for example, charges daily on settled
debit balances ([margin rates](https://www.fidelity.com/trading/margin-loans/margin-rates)),
so a real intraday round trip pays nothing. With daily bars the two agree: a
position held from one bar to the next is charged the same number of days
either way. The
difference shows only for leveraged intraday trades, which pay a few hours of
interest here and none at a broker.

The elapsed-time model is kept on purpose. An overnight model needs a timezone
and a settlement cutoff, and set wrong they give plausible but wrong numbers.
Real billing also depends on settlement dates, the day-count basis and tiered
rates, so an overnight model would still be an approximation.

For a 360-day basis, pass `interestRate × 365 / 360`.

---

## Streaming

Real-time trading infrastructure for processing live market data through a layered pipeline. All components are **stateful**, **serializable** (via `getState()`), and **restorable** (via `fromState` parameter). Most objects expose `next()` to advance state and `peek()` to preview without side effects.

### Architecture

```
Layer 1 — Candle Aggregation
  Trade ticks  →  createCandleAggregator  →  NormalizedCandle
  Candles      →  createCandleResampler   →  Higher-TF Candle

Layer 2 — Signal Detectors
  CrossOver / CrossUnder / Threshold / Squeeze / Divergence

Layer 3 — Conditions
  and() / or() / not() combinators + preset conditions (rsiBelow, priceAbove, etc.)

Layer 4 — Pipeline & MTF
  createPipeline   →  indicators + conditions → entry/exit signals
  createStreamingMtf → multi-timeframe indicator snapshots

Layer 5 — Session & Guards
  createTradingSession  →  tick-to-signal (aggregator + pipeline)
  createGuardedSession  →  + risk guard (circuit breaker) + time guard

Layer 6 — Position Management
  createPositionTracker →  SL / TP / trailing stop / P&L
  createManagedSession  →  full end-to-end: tick → signal → position → P&L
```

---

### Layer 1: Candle Aggregation

#### `createCandleAggregator(options, fromState?)`

Converts a stream of trade ticks into OHLCV candles by grouping trades within fixed time intervals.

```typescript
import { streaming } from "trendcraft";
const { createCandleAggregator } = streaming;

const agg = createCandleAggregator({ intervalMs: 60_000 }); // 1-min candles

for (const tick of tickStream) {
  const candle = agg.addTrade(tick);
  if (candle) {
    console.log("Completed candle:", candle);
  }
}

// Flush the last partial candle at session end
const last = agg.flush();
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `intervalMs` | `number` | — (required) | Candle interval in milliseconds (e.g., `60000` for 1-min) |

**`Trade` type:**

| Field | Type | Description |
|-------|------|-------------|
| `time` | `number` | Epoch milliseconds timestamp |
| `price` | `number` | Execution price |
| `volume` | `number` | Trade volume (shares/contracts/units) |
| `side` | `'buy' \| 'sell'` | Trade side (optional, for order flow analysis) |

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `addTrade(trade)` | `NormalizedCandle \| null` | Process a trade; returns completed candle when period rolls over. A trade from a period already completed (by a later trade or by `flush()`) is ignored, and one older than the latest trade of the current period does not change its close. `getState().ignoredInputs` counts the ignored trades |
| `getCurrentCandle()` | `NormalizedCandle \| null` | Get the in-progress (unfinished) candle |
| `flush()` | `NormalizedCandle \| null` | Force-close the current candle |
| `getState()` | `CandleAggregatorState` | Serialize internal state for persistence |

---

#### `createCandleResampler(options, fromState?)`

Incrementally resamples lower-timeframe candles into higher-timeframe candles (e.g., 1-min → 5-min).

```typescript
import { streaming } from "trendcraft";
const { createCandleResampler } = streaming;

const resampler = createCandleResampler({ targetIntervalMs: 300_000 }); // 5-min

for (const candle1m of stream) {
  const candle5m = resampler.addCandle(candle1m);
  if (candle5m) {
    console.log("5-min candle:", candle5m);
  }
}
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `targetIntervalMs` | `number` | — (required) | Target higher-timeframe interval in milliseconds. Periods are cut as in `resample()`; 7 days start on Monday |
| `session` | `SessionDefinition` | - | Trading session to cut the periods by, as in `resample()`. A session's last period completes with the first candle of the next session |

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `addCandle(candle)` | `NormalizedCandle \| null` | Process a candle; returns completed higher-TF candle when period rolls over. A candle whose time is not later than the last one taken (a resend or a late candle), or of the period `flush()` returned, is ignored. `getState().ignoredInputs` counts them |
| `getCurrentCandle()` | `NormalizedCandle \| null` | Get the in-progress higher-TF candle |
| `flush()` | `NormalizedCandle \| null` | Force-close the current higher-TF candle |
| `getState()` | `CandleResamplerState` | Serialize internal state |

---

### Layer 2: Signal Detectors

Incremental signal detectors that process one data point at a time. Each detector follows the `next()` / `peek()` / `getState()` pattern.

#### `createCrossOverDetector(fromState?)`

Detects when valueA crosses from below/equal to above valueB.

```typescript
import { streaming } from "trendcraft";
const { createCrossOverDetector } = streaming;

const crossOver = createCrossOverDetector();
crossOver.next(10, 20); // false (first call, no previous)
crossOver.next(21, 20); // true  (crossed over)
crossOver.next(22, 20); // false (already above, no new cross)
```

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `next(valueA, valueB)` | `boolean` | Advance state and return whether a cross-over occurred |
| `peek(valueA, valueB)` | `boolean` | Preview without advancing state |
| `getState()` | `CrossDetectorState` | Serialize internal state |

---

#### `createCrossUnderDetector(fromState?)`

Detects when valueA crosses from above/equal to below valueB.

```typescript
import { streaming } from "trendcraft";
const { createCrossUnderDetector } = streaming;

const crossUnder = createCrossUnderDetector();
crossUnder.next(20, 10); // false (first call)
crossUnder.next(9, 10);  // true  (crossed under)
```

Same methods as `createCrossOverDetector`.

---

#### `createThresholdDetector(threshold, fromState?)`

Detects when a value crosses above or below a fixed threshold level.

```typescript
import { streaming } from "trendcraft";
const { createThresholdDetector } = streaming;

const detector = createThresholdDetector(70);
detector.next(65); // { crossAbove: false, crossBelow: false }
detector.next(72); // { crossAbove: true, crossBelow: false }
detector.next(68); // { crossAbove: false, crossBelow: true }
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `threshold` | `number` | The level to detect crosses against |

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `next(value)` | `{ crossAbove: boolean; crossBelow: boolean }` | Advance state and return cross events |
| `peek(value)` | `{ crossAbove: boolean; crossBelow: boolean }` | Preview without advancing state |
| `getState()` | `ThresholdDetectorState` | Serialize internal state |

---

#### `createSqueezeDetector(options?, fromState?)`

Detects Bollinger Band squeeze conditions (low volatility) and their release.

```typescript
import { streaming } from "trendcraft";
const { createSqueezeDetector } = streaming;

const squeeze = createSqueezeDetector({ bandwidthThreshold: 0.05 });
squeeze.next(0.08); // { squeezeStart: false, squeezeEnd: false, inSqueeze: false }
squeeze.next(0.04); // { squeezeStart: true, squeezeEnd: false, inSqueeze: true }
squeeze.next(0.06); // { squeezeStart: false, squeezeEnd: true, inSqueeze: false }
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `bandwidthThreshold` | `number` | `0.1` | Bandwidth threshold below which a squeeze is active |

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `next(bandwidth)` | `{ squeezeStart, squeezeEnd, inSqueeze }` | Advance state and return squeeze events |
| `peek(bandwidth)` | `{ squeezeStart, squeezeEnd, inSqueeze }` | Preview without advancing state |
| `getState()` | `SqueezeDetectorState` | Serialize internal state |

---

#### `createDivergenceDetector(options?, fromState?)`

Detects bullish/bearish divergences between price and an indicator by comparing recent highs/lows.

```typescript
import { streaming } from "trendcraft";
const { createDivergenceDetector } = streaming;

const divergence = createDivergenceDetector({ lookback: 14 });
for (const candle of stream) {
  const rsi = rsiIndicator.next(candle).value;
  const { bullish, bearish } = divergence.next(candle.close, rsi);
  if (bullish) console.log("Bullish divergence detected");
}
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `lookback` | `number` | `14` | Number of bars to look back for divergence detection |

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `next(price, indicatorValue)` | `{ bullish: boolean; bearish: boolean }` | Advance state and return divergence events |
| `peek(price, indicatorValue)` | `{ bullish: boolean; bearish: boolean }` | Preview without advancing state |
| `getState()` | `DivergenceDetectorState` | Serialize internal state |

---

### Layer 3: Conditions

Streaming condition system with combinators (`and`, `or`, `not`) and preset conditions. These take an `IndicatorSnapshot` (key-value map of indicator values) and a `NormalizedCandle`.

#### `and(...conditions)`

Combine conditions with AND logic (all must be true).

```typescript
import { streaming } from "trendcraft";
const { and, rsiBelow, smaGoldenCross } = streaming;

const entry = and(rsiBelow(30), smaGoldenCross());
```

---

#### `or(...conditions)`

Combine conditions with OR logic (any must be true).

```typescript
import { streaming } from "trendcraft";
const { or, rsiAbove, smaDeadCross } = streaming;

const exit = or(rsiAbove(70), smaDeadCross());
```

---

#### `not(condition)`

Negate a condition.

```typescript
import { streaming } from "trendcraft";
const { not, rsiAbove } = streaming;

const notOverbought = not(rsiAbove(70));
```

---

#### `evaluateStreamingCondition(condition, snapshot, candle, context?)`

Evaluate a streaming condition against a snapshot and candle.

```typescript
import { streaming } from "trendcraft";
const { evaluateStreamingCondition } = streaming;

const isEntry = evaluateStreamingCondition(entryCondition, snapshot, candle);
// A forming bar: stateful conditions answer without recording it
const preview = evaluateStreamingCondition(entryCondition, snapshot, candle, { mode: "peek" });
```

Conditions that compare with the previous bar (crosses, `*Rising` / `*Falling`, `obvUpTick` / `obvDownTick`, `*Flip`, `newHigh` / `newLow`, `priceDroppedAtr` / `priceGainedAtr`) keep that bar internally. `context.mode` decides whether this call may move it:

- `"next"` (the default): a confirmed bar. The condition records it as its new previous bar.
- `"peek"`: a forming bar that may still change. The condition answers but records nothing, so the next confirmed bar is still compared with the last confirmed one. `pipeline.peek()` passes this. A realtime bar's state is rolled back before each update and committed only when the bar closes.

`and`, `or` and `not` evaluate every child on every bar, so a stateful child behind a false `and` sibling still sees each bar.

---

#### Preset Conditions

| Function | Description | Default Key |
|----------|-------------|-------------|
| `rsiBelow(threshold, key?)` | RSI is below threshold | `"rsi"` |
| `rsiAbove(threshold, key?)` | RSI is above threshold | `"rsi"` |
| `smaGoldenCross(key?)` | Short SMA crossed above long SMA | `"goldenCross"` |
| `smaDeadCross(key?)` | Short SMA crossed below long SMA | `"deadCross"` |
| `macdPositive(key?)` | MACD histogram is positive | `"macd"` |
| `macdNegative(key?)` | MACD histogram is negative | `"macd"` |
| `priceAbove(indicatorKey)` | Price (close) is above the indicator value | — |
| `priceBelow(indicatorKey)` | Price (close) is below the indicator value | — |
| `indicatorAbove(key, threshold)` | Indicator value is above threshold | — |
| `indicatorBelow(key, threshold)` | Indicator value is below threshold | — |

Nine streaming conditions were renamed so that each name says what it tests. The backtest conditions with the old names follow a different rule. The old streaming names still work, as deprecated aliases: the factory functions are the same functions, and a strategy JSON leaf with an old name loads the renamed condition and logs a one-time warning.

| Old streaming name | New name | What it tests |
|---|---|---|
| `perfectOrderBullish` | `emaRibbonBullish` | The EMA ribbon is in bullish order on this bar (a state) |
| `perfectOrderBearish` | `emaRibbonBearish` | The EMA ribbon is in bearish order on this bar (a state) |
| `perfectOrderCollapsed` | `emaRibbonContracting` | The ribbon's spread is not expanding (it may still be in order) |
| `obvRising` / `obvFalling` | `obvUpTick` / `obvDownTick` | OBV is above / below the previous bar |
| `obvCrossUp` / `obvCrossDown` | `obvSignalCrossUp` / `obvSignalCrossDown` | OBV crosses its signal line |
| `volatilityExpanding` / `volatilityContracting` | `atrRising` / `atrFalling` | ATR is above / below the previous bar |

You can also pass a plain function as a condition:

```typescript
import { streaming } from "trendcraft";

// Snapshot values are `unknown` (keyed by each indicator's snapshot name), so
// narrow them before comparing.
const customCondition: streaming.StreamingConditionFn = (snapshot, candle) => {
  const rsi = snapshot.rsi as number | null;
  return candle.close > 100 && rsi !== null && rsi < 50;
};
```

A function condition that keeps state between bars should update it only when `context?.mode !== "peek"`:

```typescript
import { streaming } from "trendcraft";

let prevClose: number | null = null;
const closeRising: streaming.StreamingConditionFn = (_snapshot, candle, context) => {
  const rising = prevClose !== null && candle.close > prevClose;
  if (context?.mode !== "peek") prevClose = candle.close;
  return rising;
};
```

#### Unified conditions: `defineUnifiedCondition`, `unifiedAnd`, `unifiedOr`, `unifiedNot`

Define a condition once and convert it to a backtest condition (`toBacktestCondition()`) or a streaming one (`toStreamingCondition()`).

```typescript
import { defineUnifiedCondition, unifiedAnd } from "trendcraft";

const rsiOversold = defineUnifiedCondition({
  name: "rsiOversold",
  requires: ["rsi"],
  evaluate: (ind) => typeof ind.rsi === "number" && ind.rsi < 30,
});
const belowBand = defineUnifiedCondition({
  name: "belowBand",
  requires: ["bb"],
  evaluate: (ind, candle) => {
    const bb = ind.bb as { lower?: number } | undefined;
    return bb?.lower != null && candle.close < bb.lower;
  },
});
const entry = unifiedAnd(rsiOversold, belowBand);
const backtestEntry = entry.toBacktestCondition();
const streamingEntry = entry.toStreamingCondition();
```

- `evaluate(indicators, candle, context?)` receives the same `context` as a streaming condition. Update state kept between bars only when `context?.mode !== "peek"`.
- `unifiedAnd`, `unifiedOr` and `unifiedNot` evaluate every condition on every call, like the streaming combinators.
- State kept in a closure is reliable only in streaming. A backtest evaluates the entry condition only while flat and the exit condition only while a position is open, so a closure skips bars there.

---

### Layer 4: Pipeline & MTF

#### `createPipeline(options, fromState?)`

Combines incremental indicators with streaming conditions into a signal evaluation pipeline. Processes one candle at a time with O(1) per-candle cost. Feed each candle once, in time order: the pipeline does not check, and a repeated or earlier candle advances the indicators again (the candle aggregator and `createLiveCandle` ignore such input).

```typescript
import { streaming } from "trendcraft";
const { createPipeline, rsiBelow, rsiAbove } = streaming;
import { createRsi, createSma, restoreState } from "trendcraft/incremental";

const pipeline = createPipeline({
  indicators: [
    { name: "rsi", create: (s) => createRsi({ period: 14 }, restoreState(s)) },
    { name: "sma20", create: (s) => createSma({ period: 20 }, restoreState(s)) },
  ],
  entry: rsiBelow(30),
  exit: rsiAbove(70),
  signals: [
    { name: "oversold", condition: rsiBelow(20) },
  ],
});

for (const candle of stream) {
  const result = pipeline.next(candle);
  if (result.entrySignal) console.log("BUY", result.snapshot);
}
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `indicators` | `PipelineIndicatorConfig[]` | — (required) | Indicator definitions (`name` + `create` factory) |
| `entry` | `StreamingCondition` | — | Entry condition |
| `exit` | `StreamingCondition` | — | Exit condition |
| `signals` | `{ name, condition }[]` | — | Named signal detectors |

Each indicator's `create` receives that indicator's saved state when the pipeline is resumed from `fromState` (`undefined` otherwise), and must pass it on with `restoreState(s)` as above. A factory that ignores it, such as `create: () => createSma({ period: 20 })`, starts the indicator over after every restore. The same applies to `createStreamingMtf`, `createTradingSession` and the sessions built on it. `create` must have no side effects: `createStreamingMtf().peek()` also calls it for a throwaway copy.

**Returns `PipelineResult`:**

| Field | Type | Description |
|-------|------|-------------|
| `snapshot` | `IndicatorSnapshot` | Key-value map of current indicator values |
| `entrySignal` | `boolean` | Whether entry condition is met |
| `exitSignal` | `boolean` | Whether exit condition is met |
| `signals` | `string[]` | Names of triggered signal detectors |

---

#### `createStreamingMtf(options, fromState?)`

Multi-timeframe context that resamples a base-timeframe candle stream into multiple higher timeframes and runs indicators on each.

```typescript
import { streaming } from "trendcraft";
const { createStreamingMtf } = streaming;
import { createSma, createRsi, restoreState } from "trendcraft/incremental";

const mtf = createStreamingMtf({
  timeframes: [
    {
      intervalMs: 300_000, // 5-min
      indicators: [
        { name: "sma20", create: (s) => createSma({ period: 20 }, restoreState(s)) },
      ],
    },
    {
      intervalMs: 900_000, // 15-min
      indicators: [
        { name: "rsi14", create: (s) => createRsi({ period: 14 }, restoreState(s)) },
      ],
    },
  ],
});

// Feed 1-min candles
for (const candle of stream) {
  const snapshot = mtf.next(candle);
  console.log(snapshot["5m"].sma20, snapshot["15m"].rsi14);
}
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `timeframes` | `StreamingMtfTimeframeConfig[]` | — (required) | Higher-timeframe definitions |

Each `StreamingMtfTimeframeConfig`:

| Field | Type | Description |
|-------|------|-------------|
| `intervalMs` | `number` | Timeframe interval in milliseconds, different for each timeframe |
| `session` | `SessionDefinition` | Trading session to cut the periods by, as in `resample()` (optional) |
| `indicators` | `PipelineIndicatorConfig[]` | Indicator definitions for this timeframe |

**Returns `MtfSnapshot`:** Object keyed by auto-generated timeframe label (e.g., `"5m"`, `"15m"`, `"1h"`), each containing an `IndicatorSnapshot`. A value is `null` until the timeframe has its first candle, which with a `session` is the first candle inside it.

---

### Layer 5: Session & Guards

#### `createTradingSession(options, fromState?)`

End-to-end pipeline: tick → candle → indicator → signal → event. Combines `CandleAggregator` and `StreamingPipeline` into a single entry point.

```typescript
import { streaming } from "trendcraft";
const { createTradingSession, rsiBelow, rsiAbove } = streaming;
import { createRsi, restoreState } from "trendcraft/incremental";

const session = createTradingSession({
  intervalMs: 60_000,
  pipeline: {
    indicators: [
      { name: "rsi", create: (s) => createRsi({ period: 14 }, restoreState(s)) },
    ],
    entry: rsiBelow(30),
    exit: rsiAbove(70),
  },
  warmUp: historicalCandles, // optional: warm up indicators
});

ws.on("trade", (data) => {
  const events = session.onTrade({
    time: data.timestamp,
    price: data.price,
    volume: data.quantity,
  });
  for (const event of events) {
    if (event.type === "entry") placeOrder(event);
  }
});

// At session end
const closeEvents = session.close();
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `intervalMs` | `number` | — (required) | Candle interval in milliseconds |
| `pipeline` | `PipelineOptions` | — (required) | Pipeline configuration (indicators + conditions) |
| `emitPartial` | `boolean` | `false` | Emit partial (unfinished candle) events on each trade |
| `warmUp` | `NormalizedCandle[]` | — | Historical candles for warming up indicators |

**`SessionEvent` types:**

| Type | Description | Key Fields |
|------|-------------|------------|
| `candle` | A candle was completed | `candle` |
| `signal` | A named signal triggered | `name`, `candle` |
| `entry` | Entry condition met | `snapshot`, `candle` |
| `exit` | Exit condition met | `snapshot`, `candle` |
| `partial` | Partial candle update (if `emitPartial`) | `candle`, `snapshot` |
| `blocked` | Entry blocked by a guard | `reason`, `candle` |
| `force-close` | Force-close triggered by time guard | `reason`, `candle`, `snapshot` |

---

#### `createRiskGuard(options, fromState?)`

Circuit breaker that enforces daily loss limits, trade count limits, and consecutive loss cooldowns.

```typescript
import { streaming } from "trendcraft";
const { createRiskGuard } = streaming;

const guard = createRiskGuard({
  maxDailyLoss: -50000,
  maxDailyTrades: 20,
  maxConsecutiveLosses: 3,
  cooldownMs: 30 * 60_000,
});

const { allowed, reason } = guard.check(Date.now());
if (!allowed) console.log("Blocked:", reason);

// Report trade results
guard.reportTrade(-200, Date.now()); // in a replay, the time in the data
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `maxDailyLoss` | `number` | — | Maximum daily loss (e.g., `-50000`). Trading blocked when `dailyPnl <= this` |
| `maxDailyTrades` | `number` | — | Maximum number of trades per day |
| `maxConsecutiveLosses` | `number` | — | Maximum consecutive losing trades before blocking. The streak ends with a winning trade, and with the cooldown if `cooldownMs` is set, otherwise with the day: on daily candles a limit above 1 needs `cooldownMs` |
| `cooldownMs` | `number` | — | Cooldown period in ms after hitting consecutive loss limit. It starts with the loss that reaches the limit (in a managed session, when the candle that closed the position completes), and carries over into the next day |
| `resetTimeOffsetMs` | `number` | `0` | Daily reset time as offset from UTC midnight in ms |
| `maxDrawdownPercent` | `number` | — | Block new trades once equity is this % below its peak. Applies only after `updateEquity` has reported equity, and at any equity from then on (a wiped-out account reads 100% or more) |
| `maxPositionPercent` | `number` | — | Max single position size as % of equity, checked by `checkPositionSize`. `createManagedSession()` blocks an entry above it; its default `full-capital` sizing uses 100%, so a lower limit needs a smaller `sizing`. Applies only after `updateEquity` has reported equity; with none left, every position is refused |

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `check(time, candleTime?)` | `{ allowed, reason? }` | Check if trading is currently allowed. For an entry signal, also pass the start time of its candle: the daily limits then count that candle's day |
| `reportTrade(pnl, time, candleTime?)` | `void` | Report a completed trade result. For a trade that a candle closed, also pass the candle's start time: the daily limits then count that day, while a cooldown starts at `time`. Do not pass the candle's start as `time`: a cooldown no longer than the candle would be over before the candle is. Pass times in order: a trade of a day before the latest one the guard has seen does not count toward the daily limits. Give the time of your data: when you replay old candles, `Date.now()` is a later day that the guard then stays on, and a cooldown from it outlasts the replay |
| `updateEquity(equity, time)` | `void` | Report current account equity (feeds `maxDrawdownPercent` and `maxPositionPercent`) |
| `checkPositionSize(positionValue)` | `{ allowed, reason? }` | Check a position's value against `maxPositionPercent` |
| `reset()` | `void` | Reset all counters |
| `getState()` | `RiskGuardState` | Serialize internal state |

---

#### `createPortfolioGuard(options, fromState?)`

Cross-symbol risk limits for a portfolio: total, per-symbol and correlated-group exposure (as % of equity), the number of open positions, and a portfolio drawdown halt. You report equity and position opens/closes; the guard does not track prices.

```typescript
import { streaming } from "trendcraft";
const { createPortfolioGuard } = streaming;

const guard = createPortfolioGuard({
  maxTotalExposure: 200, // max 2x leverage
  maxSymbolExposure: 25,
  maxOpenPositions: 10,
  maxPortfolioDrawdown: 15,
  maxCorrelatedExposure: 50,
  correlationGroups: [["AAPL", "MSFT", "GOOGL"]],
});

guard.updateEquity(100_000);

const check = guard.canOpenPosition("AAPL", 20_000);
if (check.allowed) {
  guard.reportPositionOpen("AAPL", 20_000);
} else {
  console.log("Blocked:", check.reason);
}

// On close: notional released, P&L added to equity
guard.reportPositionClose("AAPL", 20_000, 500);
const { totalPercent, bySymbol, openPositions } = guard.getExposure();
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `maxTotalExposure` | `number` | — | Max total notional as % of equity (e.g. `200` = 2x leverage) |
| `maxSymbolExposure` | `number` | — | Max notional in one symbol as % of equity |
| `maxCorrelatedExposure` | `number` | — | Max combined notional of a correlation group as % of equity. Needs `correlationGroups` |
| `correlationGroups` | `string[][]` | — | Groups of symbols treated as one exposure for `maxCorrelatedExposure` |
| `maxOpenPositions` | `number` | — | Max concurrent open positions |
| `maxPortfolioDrawdown` | `number` | — | Refuse new positions once equity is this % below its peak. Applies once a positive equity has been seen, at any equity from then on (a wiped-out account reads 100% or more) |

The exposure limits apply once a positive equity has been seen: through `updateEquity`, or through a close's P&L, which before any `updateEquity` becomes the equity on its own. Until then they have nothing to measure against and pass. After that, an equity at or below zero refuses every new position while any exposure limit is set.

The guard is standalone: `createGuardedSession` takes only a risk guard and a time guard, so call `canOpenPosition` yourself before acting on an entry.

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `canOpenPosition(symbol, notional)` | `{ allowed, reason? }` | Check a new position against every limit. An object, not a boolean: read `.allowed` |
| `reportPositionOpen(symbol, notional)` | `void` | Record an opened position's notional |
| `reportPositionClose(symbol, notional, pnl)` | `void` | Release the notional and add `pnl` to equity |
| `updateEquity(equity)` | `void` | Report current total equity (also updates the peak) |
| `getExposure()` | `{ totalPercent, bySymbol, openPositions }` | Current exposure as % of equity, total and per symbol |
| `reset()` | `void` | Clear all exposure, equity and counters |
| `getState()` | `PortfolioGuardState` | Serialize internal state (pass back as `fromState`) |

---

#### `createTimeGuard(options, fromState?)`

Enforces trading windows, force-close timing, and blackout periods.

```typescript
import { streaming } from "trendcraft";
const { createTimeGuard } = streaming;

const guard = createTimeGuard({
  tradingWindows: [
    { startMs: 9 * 3600_000, endMs: 11.5 * 3600_000 },   // 9:00-11:30
    { startMs: 12.5 * 3600_000, endMs: 15 * 3600_000 },   // 12:30-15:00
  ],
  timezoneOffsetMs: 9 * 3600_000, // JST
  forceCloseBeforeEndMs: 5 * 60_000,
});

const result = guard.check(Date.now());
if (!result.allowed) console.log("Outside trading hours:", result.reason);
if (result.shouldForceClose) closeAllPositions();

// Dynamically add a blackout period
guard.addBlackout({
  startTime: Date.parse("2024-01-31T19:00:00Z"),
  endTime: Date.parse("2024-01-31T19:30:00Z"),
  reason: "FOMC announcement",
});
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `tradingWindows` | `TradingWindow[]` | — (required) | Trading time windows (`{ startMs, endMs }` offsets from local midnight). When windows overlap, `check()` uses the first window that contains the time, while the force-close a guarded session raises between trades looks at every window's force-close zone, so the two can differ. |
| `forceCloseBeforeEndMs` | `number` | `0` | Force-close positions N ms before each window ends |
| `timezoneOffsetMs` | `number` | `0` | Timezone offset from UTC in ms (e.g., JST = `9 * 3600_000`) |
| `blackoutPeriods` | `BlackoutPeriod[]` | `[]` | Absolute blackout periods (e.g., economic announcements) |

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `check(time)` | `{ allowed, shouldForceClose, reason? }` | Check if trading is allowed at the given time |
| `addBlackout(period)` | `void` | Add a blackout period dynamically |
| `getState()` | `TimeGuardState` | Serialize internal state |

---

#### `createGuardedSession(sessionOptions, guardOptions, fromState?)`

Wraps a `TradingSession` with risk and time guards. Entry signals are checked against guards before being emitted; force-close events are injected when trading windows are about to end.

A `force-close` event comes with every candle that completes in a force-close zone (the last `forceCloseBeforeEndMs` of a window) or a blackout, and also on the first trade after such a zone begins when no candle completes: a candle longer than the zone, such as an hourly candle with a 5-minute zone, may never complete inside it. If the trades skip a zone or a blackout entirely, the first trade after it gets the event (reason `"Trading window ended"`, or `"Blackout passed: <reason>"`). Without a completed candle, the event carries the forming one; otherwise it follows the `candle` event of the completed one. A late trade (older than the latest one) is judged at the latest trade time, so it does not bring a force-close for a zone that has already passed.

```typescript
import { streaming } from "trendcraft";
const { createGuardedSession, rsiBelow, rsiAbove } = streaming;
import { createRsi, restoreState } from "trendcraft/incremental";

const session = createGuardedSession(
  {
    intervalMs: 60_000,
    pipeline: {
      indicators: [
        { name: "rsi", create: (s) => createRsi({ period: 14 }, restoreState(s)) },
      ],
      entry: rsiBelow(30),
      exit: rsiAbove(70),
    },
  },
  {
    riskGuard: { maxDailyLoss: -50000, maxDailyTrades: 20 },
    timeGuard: {
      tradingWindows: [{ startMs: 9 * 3600_000, endMs: 15 * 3600_000 }],
      timezoneOffsetMs: 9 * 3600_000,
      forceCloseBeforeEndMs: 5 * 60_000,
    },
  },
);

const events = session.onTrade({ time: Date.now(), price: 100, volume: 10 });
for (const e of events) {
  if (e.type === "blocked") console.log("Blocked:", e.reason);
  if (e.type === "force-close") closeAllPositions();
}

// Report trade results for risk tracking
session.riskGuard?.reportTrade(-200, Date.now()); // in a replay, the time in the data
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `sessionOptions` | `SessionOptions` | Standard session configuration |
| `guardOptions` | `GuardedSessionOptions` | Guard configuration |
| `guardOptions.riskGuard` | `RiskGuardOptions` | Risk guard config (omit to disable) |
| `guardOptions.timeGuard` | `TimeGuardOptions` | Time guard config (omit to disable) |

**Additional properties on returned session:**

| Property | Type | Description |
|----------|------|-------------|
| `riskGuard` | `RiskGuard \| null` | RiskGuard instance (null if not configured) |
| `timeGuard` | `TimeGuard \| null` | TimeGuard instance (null if not configured) |

`close()` flushes the forming candle and passes its events through the guards as `onTrade()` does, judged at the candle's end (`candle.time + intervalMs`, or the next UTC midnight if that comes first): an entry there that a later trade would have had blocked is blocked.

The risk guard judges an entry when the event is created, so it does not know of a trade you close while handling the same batch of events. After reporting that trade, call `riskGuard.check(time, event.candle.time)` again, with the time of the trade you passed in, before you act on the entry. `createManagedSession()` does this for you: when a stop, target or forced exit closed the position on a candle, an entry on that candle is judged with the result. The daily limits count a candle's trades toward the day the candle started, and judge an entry on that candle by the same day, so they also work on daily candles. With `createGuardedSession()`, call `riskGuard.reportTrade(pnl, time, event.candle.time)` so that the daily limits count your trades the same way.

---

### Layer 6: Position Management

#### `createPositionTracker(options, fromState?)`

Stateful position and account management with SL/TP/trailing stop detection and P&L calculation.

```typescript
import { streaming } from "trendcraft";
const { createPositionTracker } = streaming;

const tracker = createPositionTracker({
  capital: 1_000_000,
  stopLoss: 2,
  takeProfit: 6,
  trailingStop: 3,
  commissionRate: 0.1,
  slippage: 0.05,
});

// Open a position
const pos = tracker.openPosition(100, 50, Date.now());

// Check SL/TP/trailing on each candle
const { triggered } = tracker.updatePrice(candle);
if (triggered) {
  console.log(`${triggered.reason} triggered @ ${triggered.price}`);
}

// Manual close
const { trade } = tracker.closePosition(105, Date.now(), "exit-signal");
console.log("P&L:", trade.return);
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `capital` | `number` | — (required) | Initial capital |
| `stopLoss` | `number` | `0` | Stop loss in percent (e.g., `2` = exit at -2%) |
| `takeProfit` | `number` | `0` | Take profit in percent (e.g., `6` = exit at +6%) |
| `trailingStop` | `number` | `0` | Trailing stop in percent (e.g., `3` = exit if price drops 3% from peak) |
| `commission` | `number` | `0` | Fixed commission per trade in currency |
| `commissionRate` | `number` | `0` | Commission rate in percent (e.g., `0.1` = 0.1%) |
| `taxRate` | `number` | `0` | Tax rate in percent on the tax year's net realized gain; see [Tax](#tax) |
| `taxYearStart` | `{ month, day }` | `{ month: 1, day: 1 }` | First day of the tax year |
| `taxTimezoneOffsetMs` | `number` | `0` | UTC offset (ms) of the clock that decides the tax year |
| `lossCarryforwardYears` | `number` | `Infinity` | Later tax years a net loss can offset |
| `slippage` | `number` | `0` | Slippage in percent |
| `maxTradeHistory` | `number` | `1000` | Maximum number of closed trades to keep in memory |
| `partialTakeProfit` | `{ threshold, sellPercent }` | — | Sell `sellPercent`% of the position once, at +`threshold`% |
| `breakevenStop` | `{ threshold, buffer? }` | — | After +`threshold`%, stop at the entry price plus `buffer`% (default `0`) |

**Methods:**

| Method | Returns | Description |
|--------|---------|-------------|
| `openPosition(price, shares, time, opts?)` | `ManagedPosition` | Open a new position (optional SL/TP override via `opts`) |
| `updatePrice(candle)` | `{ position, triggered, partialFills }` | Check a completed bar against the stops and targets, and fill the ones it reached |
| `closePosition(price, time, reason)` | `{ trade, fill }` | Close the current position |
| `getPosition()` | `ManagedPosition \| null` | Get the current open position |
| `getAccount()` | `AccountState` | Get current account state |
| `getTrades()` | `Trade[]` | Get all closed trade records |
| `updateStopLoss(price)` | `void` | Update stop loss price for current position |
| `updateTakeProfit(price)` | `void` | Update take profit price for current position |
| `getState()` | `PositionTrackerState` | Serialize internal state. With a `taxRate` it includes `taxState`, the current tax year and carried losses; a state without it loads and starts a fresh tax year |

**Fill rules:** `updatePrice()` and `createManagedSession()` fill stops, targets
and partial take profits by the same rules as a backtest with
[`slTpMode: 'intraday'`](#look-ahead-bias-prevention): a stop the bar gapped
through fills at the open, and a trailing or breakeven stop moved by a bar is
first tested on the next one. Pass each completed bar once; a bar still forming
would be tested against its own earlier high and low.

On a `force-close` event a managed session first fills the stops and targets that
the event's candle reached, also when that candle is still forming, and closes
what is left at the candle's close.

On a managed session, `updateStopLoss()` and `updateTakeProfit()` change a level from
now on. The forming bar so far is tested against the levels it traded under, and the
rest of it against the new ones. The call returns the exits the bar had already
reached, so handle its events like those of `onTrade()`; if they closed the position,
the change is dropped. A bar completes with the first trade of the next one, so a
change made on a `candle` event already splits that next bar. The call also marks the
equity at the latest price, which counts toward `maxDrawdownPercent`. The high and low before the change count as those
of an earlier bar: a trailing stop then hangs from that high (for a short, that low),
and a breakeven stop it armed is active. A call from an entry or exit condition takes
effect at the end of the running `onTrade()`, which returns the events instead. A
position tracker used on its own only sees whole bars, and tests each one against the
levels set when `updatePrice()` is called.
`closePosition()` closes at the price it is given and tests nothing.

---

#### `createManagedSession(sessionOptions, guardOptions, positionOptions, fromState?)`

Full end-to-end managed trading session: tick → candle → indicator → signal → position → P&L. Wraps `GuardedSession` with automatic position management, including sizing, SL/TP/trailing, and auto-reporting to RiskGuard.

```typescript
import { streaming } from "trendcraft";
const { createManagedSession, rsiBelow, rsiAbove } = streaming;
import { createRsi, createAtr, restoreState } from "trendcraft/incremental";

const session = createManagedSession(
  {
    intervalMs: 60_000,
    pipeline: {
      indicators: [
        { name: "rsi", create: (s) => createRsi({ period: 14 }, restoreState(s)) },
        { name: "atr14", create: (s) => createAtr({ period: 14 }, restoreState(s)) },
      ],
      entry: rsiBelow(30),
      exit: rsiAbove(70),
    },
  },
  {
    riskGuard: { maxDailyLoss: -50000, maxDailyTrades: 20 },
    timeGuard: {
      tradingWindows: [{ startMs: 9 * 3600_000, endMs: 15 * 3600_000 }],
      timezoneOffsetMs: 9 * 3600_000,
      forceCloseBeforeEndMs: 5 * 60_000,
    },
  },
  {
    capital: 1_000_000,
    sizing: { method: "risk-based", riskPercent: 1 },
    stopLoss: 2,
    takeProfit: 6,
    trailingStop: 3,
    commissionRate: 0.1,
    slippage: 0.05,
  },
);

ws.on("trade", (data) => {
  const events = session.onTrade({
    time: data.timestamp,
    price: data.price,
    volume: data.quantity,
  });
  for (const e of events) {
    if (e.type === "position-opened") console.log("Opened:", e.position.shares);
    if (e.type === "position-closed") console.log("P&L:", e.trade.return);
    if (e.type === "position-update") console.log("Equity:", e.equity);
  }
});
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `sessionOptions` | `SessionOptions` | Standard session configuration |
| `guardOptions` | `GuardedSessionOptions` | Guard configuration (risk and/or time) |
| `positionOptions` | `PositionManagerOptions` | Position management configuration (see below) |

**`PositionManagerOptions`:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `capital` | `number` | — (required) | Initial capital |
| `sizing` | `PositionSizingConfig` | `{ method: 'full-capital' }` | Position sizing method |
| `stopLoss` | `number` | `0` | Stop loss in percent |
| `takeProfit` | `number` | `0` | Take profit in percent |
| `trailingStop` | `number` | `0` | Trailing stop in percent |
| `commission` | `number` | `0` | Fixed commission per trade |
| `commissionRate` | `number` | `0` | Commission rate in percent |
| `taxRate` | `number` | `0` | Tax rate in percent on the tax year's net realized gain; see [Tax](#tax) |
| `taxYearStart` | `{ month, day }` | `{ month: 1, day: 1 }` | First day of the tax year |
| `taxTimezoneOffsetMs` | `number` | `0` | UTC offset (ms) of the clock that decides the tax year |
| `lossCarryforwardYears` | `number` | `Infinity` | Later tax years a net loss can offset |
| `slippage` | `number` | `0` | Slippage in percent |
| `maxTradeHistory` | `number` | `1000` | Maximum trade history to keep |
| `partialTakeProfit` | `{ threshold, sellPercent }` | — | Sell `sellPercent`% of the position once, at +`threshold`% |
| `breakevenStop` | `{ threshold, buffer? }` | — | After +`threshold`%, stop at the entry price plus `buffer`% (default `0`) |

**`PositionSizingConfig` variants:**

| Method | Fields | Description |
|--------|--------|-------------|
| `full-capital` | — | Use all available equity |
| `fixed-fractional` | `fractionPercent` | Invest a fixed percentage of equity |
| `risk-based` | `riskPercent` | Risk a percentage of equity per trade (requires `stopLoss`) |
| `atr-based` | `riskPercent`, `atrKey`, `atrMultiplier?` | ATR-based sizing (default multiplier: `2`) |

**`ManagedEvent` types** (in addition to all `SessionEvent` types):

| Type | Description | Key Fields |
|------|-------------|------------|
| `position-opened` | A position was opened | `position`, `fill`, `candle` |
| `position-partial-close` | A partial take profit filled | `trade`, `fill`, `remainingPosition` (right after the fill), `account` (after the bar), `candle` |
| `position-closed` | A position was closed | `trade`, `fill`, `account`, `candle` |
| `position-update` | Position P&L update | `unrealizedPnl`, `equity`, `candle` |

**Additional methods on `ManagedSession`:**

| Method | Returns | Description |
|--------|---------|-------------|
| `getPosition()` | `ManagedPosition \| null` | Get current open position |
| `getAccount()` | `AccountState` | Get current account state |
| `getTrades()` | `Trade[]` | Get all closed trade records |
| `closePosition(time, price)` | `ManagedEvent[]` | Manually close current position. `time` is when it closed, not the start of a candle: a cooldown starts at that time |
| `updateStopLoss(price)` | `ManagedEvent[]` | Change the stop loss price from now on. Returns the exits the forming bar had already reached (see the fill rules above) |
| `updateTakeProfit(price)` | `ManagedEvent[]` | Change the take profit price from now on, in the same way |

`close()` flushes the forming candle and closes a position still open at that candle's close (`force-close`). An `entry` event from that last candle is returned but opens no position, since it would open and close on the same candle.

---

## Trade Signals

Unified trade signal format for consumption by automated trading scripts.

### TradeSignal Type

```typescript
type TradeSignal = {
  id: string;              // Unique signal identifier
  time: number;            // Signal timestamp (epoch ms)
  action: TradeAction;     // "BUY" | "SELL" | "CLOSE"
  direction: TradeDirection; // "LONG" | "SHORT"
  confidence: number;      // 0-100
  prices?: PriceLevels;    // { entry, stopLoss?, takeProfit? }
  reasons: SignalReason[];  // [{ source, name, detail? }]
  timeframe?: string;      // e.g., "1d", "4h"
  metadata?: Record<string, unknown>;
};
```

### Signal Converters

Convert existing TrendCraft signal types into the unified `TradeSignal` format.

#### `fromCrossSignal(signal, entryPrice?)`

```typescript
import { fromCrossSignal } from 'trendcraft';

const signals = validateCrossSignals(candles);
const tradeSignals = signals.map(s => fromCrossSignal(s, candles.find(c => c.time === s.time)?.close));
// or simply signals.map(s => fromCrossSignal(s)) since entryPrice is optional
// { action: "BUY", direction: "LONG", confidence: 55, ... } — confidence is the
// signal's realtimeScore: the trade signal is stamped at the cross bar, so it
// carries no field that reads the bars after it
```

#### `fromDivergenceSignal(signal, entryPrice?)`

```typescript
import { fromDivergenceSignal } from 'trendcraft';

const divSignals = rsiDivergence(candles);
// Stamped at `confirmedAt` (the bar the divergence becomes knowable), so the
// entry price comes from that bar rather than from the pivot.
const tradeSignals = divSignals.map(s => fromDivergenceSignal(s, candles[s.confirmedIdx].close));
```

#### `fromSqueezeSignal(signal, direction?, entryPrice?)`

```typescript
import { fromSqueezeSignal } from 'trendcraft';

const squeezes = bollingerSqueeze(candles);
const tradeSignals = squeezes.map(s => fromSqueezeSignal(s, "LONG", candles.find(c => c.time === s.time)?.close));
// or simply squeezes.map(s => fromSqueezeSignal(s))
```

#### `fromPatternSignal(signal, entryPrice?)`

Maps pattern `target` and `stopLoss` to `TradeSignal.prices`. The signal is
stamped at the bar where the pattern becomes actionable (`confirmTime` when
confirmed, otherwise `detectableTime`), not at the pivot bar `PatternSignal.time`
anchors; the pivot time is kept in `metadata.patternTime`.

Direction comes from `resolvePatternDirection`: the confirmed breakout direction
when the detector recorded one (`PatternSignal.breakoutDirection`), otherwise the
shape's `PATTERN_BIAS`. A `channel_ascending` that broke down is a SELL, matching
the `target`/`stopLoss` the detector measured. Returns `null` only when neither
settles the direction — a `"neutral"` shape that has not broken out yet. Those
are `triangle_symmetrical` and the whole channel family (`channel_ascending`,
`channel_descending`, `channel_horizontal`): a channel is a range to trade both
sides of, so its slope is not a directional call.

```typescript
import { fromPatternSignal, type TradeSignal } from 'trendcraft';

const patterns = doubleBottom(candles);
const tradeSignals = patterns
  .map(p => fromPatternSignal(p, 100))
  .filter((s): s is TradeSignal => s !== null);
// { prices: { entry: 100, takeProfit: 120, stopLoss: 90 }, ... }
```

#### `fromScoreResult(score, time, options?)`

Converts a `ScoreBreakdown` to a `TradeSignal`. Returns `null` if below threshold.

```typescript
import { fromScoreResult } from 'trendcraft';

const breakdown = calculateScoreBreakdown(candles, candles.length - 1, config); // config: ScoringConfig, e.g. { signals: [...] }
const signal = fromScoreResult(breakdown, candle.time, { minScore: 50, entryPrice: 100 });
```

**Options:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `minScore` | `number` | `0` | Minimum score threshold |
| `direction` | `'LONG' \| 'SHORT'` | `'LONG'` | Position direction |
| `entryPrice` | `number` | - | Entry price |

#### `fromPipelineResult(result, time, entryPrice?)`

Converts a streaming `PipelineResult` to a `TradeSignal`. Returns `null` when no signal is detected.

```typescript
import { fromPipelineResult } from 'trendcraft';

const result = pipeline.next(candle);
const signal = fromPipelineResult(result, candle.time, candle.close);
```

### Signal Emitter

Wraps a streaming pipeline to automatically emit `TradeSignal` events.

#### `createSignalEmitter(options)`

```typescript
import { streaming } from 'trendcraft';
import { createRsi, restoreState } from 'trendcraft/incremental';

const { createSignalEmitter, rsiBelow, rsiAbove } = streaming;

const emitter = createSignalEmitter({
  intervalMs: 60000,
  pipeline: {
    indicators: [{ name: 'rsi14', create: (s) => createRsi({ period: 14 }, restoreState(s)) }],
    entry: rsiBelow(30),
    exit: rsiAbove(70),
  },
  onSignal: (signal) => {
    console.log(`${signal.action} at confidence ${signal.confidence}`);
  },
});

for (const trade of trades) {
  emitter.onTrade(trade);
}
emitter.close();
```

**Options:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `intervalMs` | `number` | required | Candle interval in milliseconds |
| `pipeline` | `PipelineOptions` | required | Pipeline configuration |
| `onSignal` | `(signal: TradeSignal) => void` | required | Callback for generated signals |
| `emitPartial` | `boolean` | `false` | Emit partial candle events |
| `warmUp` | `NormalizedCandle[]` | - | Historical candles for indicator warm-up |

---

## Signal Lifecycle

Deduplication and lifecycle management for trade signals.

### SignalManager

#### `createSignalManager(options?, state?)`

Creates a signal manager that filters incoming signals through cooldown, debounce, and expiry rules.

```typescript
import { createSignalManager } from 'trendcraft';

const manager = createSignalManager({
  cooldown: { bars: 5 },    // Suppress duplicates for 5 bars
  debounce: { bars: 3 },    // Require 3 consecutive bars
  expiry: { bars: 10 },     // Expire after 10 bars
});

// Process signals bar by bar
const activated = manager.onBar(incomingSignals, barTime);
// Only newly activated signals are returned

// Mark signals as filled or cancelled
manager.fill(signal.id);
manager.cancel(signal.id);

// Query state
manager.getActiveCount();        // Number of active signals
manager.getSignals('FILLED');    // Get filled signals
manager.getState();              // Serialize for persistence
```

**Options:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `cooldown` | `CooldownConfig` | - | Suppress duplicates for N bars or ms |
| `debounce` | `DebounceConfig` | - | Require N consecutive bars to activate |
| `expiry` | `ExpiryConfig` | - | Auto-expire active signals after TTL |
| `signalKey` | `SignalKeyFn` | default | Custom function for signal identity |

**CooldownConfig:** `{ bars?: number; ms?: number }`
**DebounceConfig:** `{ bars: number }`
**ExpiryConfig:** `{ bars?: number; ms?: number }`

**Signal states:** `PENDING` → `ACTIVE` → `EXPIRED` / `FILLED` / `CANCELLED`

**State restoration:**

```typescript
const state = manager.getState();
// Persist state (e.g., to disk)
const restored = createSignalManager(options, state);
```

### Batch Processing

#### `processSignalsBatch(signals, options?, bars?)`

Applies lifecycle rules to an array of signals at once. Useful for backtest post-processing.

Pass the candles the signals came from as `bars`. The manager then steps through every bar, including bars without a signal, so `cooldown.bars` and `debounce.bars` count bars of the data, the same as calling `onBar()` on every bar. A signal whose time is not a bar time is counted at the last bar at or before it (a signal before the first bar, at the first bar; every signal after the last bar, at the last bar). A bar passes on at most one signal per signal key, the first in input order, so two signals on the same bar count once toward `debounce.bars`. Without `bars`, only the distinct signal times make up the timeline, so the `bars` settings count signal occurrences. The `ms` settings are measured in time either way. `expiry` does not change the result: a signal is returned on the bar it activates, and expiry only changes its state afterwards.

```typescript
import { processSignalsBatch, type TradeSignal } from 'trendcraft';

const allSignals: TradeSignal[] = [/* signals from backtest */];
const filtered = processSignalsBatch(allSignals, { cooldown: { bars: 3 } }, candles);
// Drops a repeat of the same signal within 3 candles of the last one
```

---

## Short Selling

TrendCraft supports short selling in both backtest and streaming modes. All short-related fields are optional — omitting `direction` defaults to `"long"` for full backward compatibility.

### Backtest Short Selling

Pass `direction: "short"` in backtest options to simulate short positions.

```typescript
import { runBacktest, deadCrossCondition, goldenCrossCondition } from 'trendcraft';

const result = runBacktest(
  candles,
  deadCrossCondition(5, 25),     // Entry: Dead Cross (short entry)
  goldenCrossCondition(5, 25),   // Exit: Golden Cross (short exit)
  {
    capital: 1000000,
    direction: 'short',  // Enable short selling
    stopLoss: 5,         // Triggers at entry * 1.05 (price rises)
    takeProfit: 5,       // Triggers at entry * 0.95 (price drops)
    trailingStop: 3,     // Trails from lowest price (trough)
  }
);

// Short P&L is direction-aware
console.log(result.totalReturnPercent); // Positive when price drops
console.log(result.trades[0].direction); // "short"
```

**Short position behavior:**

| Feature | Long (default) | Short |
|---------|---------------|-------|
| Profit | Price rises | Price drops |
| Stop Loss | `entry * (1 - sl%)` | `entry * (1 + sl%)` |
| Take Profit | `entry * (1 + tp%)` | `entry * (1 - tp%)` |
| Trailing Stop | Tracks peak price, triggers on drop | Tracks trough price, triggers on rise |
| MFE | Max unrealized profit from price rise | Max unrealized profit from price drop |
| MAE | Max unrealized loss from price drop | Max unrealized loss from price rise |

### Streaming Short Selling

The position tracker also supports short positions.

```typescript
import { streaming } from 'trendcraft';

const tracker = streaming.createPositionTracker({
  capital: 100000,
  direction: 'short',
  stopLoss: 5,        // SL at entry * 1.05
  takeProfit: 10,     // TP at entry * 0.90
  trailingStop: 3,    // Trail from trough
});

tracker.openPosition(100, 1000, currentTime);

// Unrealized P&L is direction-aware
const account = tracker.getAccount();
console.log(account.unrealizedPnl); // Positive when price < entry

// Auto-triggers: SL on price rise, TP on price drop
const result = tracker.updatePrice(candle);
if (result.triggered) {
  console.log(result.triggered.reason); // "stop-loss" | "take-profit" | "trailing-stop"
}
```

### Portfolio / Batch Short Selling

Both `batchBacktest()` and `portfolioBacktest()` support short selling through the same `direction` option.

```typescript
import { batchBacktest, portfolioBacktest, deadCrossCondition, goldenCrossCondition } from 'trendcraft';

// Batch backtest: direction is passed directly in options
const batchResult = batchBacktest(datasets, deadCrossCondition(5, 25), goldenCrossCondition(5, 25), {
  capital: 3_000_000,
  direction: 'short',
  stopLoss: 5,
  takeProfit: 10,
});

// Portfolio backtest: direction goes inside tradeOptions
const portfolioResult = portfolioBacktest(datasets, deadCrossCondition(5, 25), goldenCrossCondition(5, 25), {
  capital: 3_000_000,
  allocation: { type: 'equal' },
  tradeOptions: {
    direction: 'short',
    stopLoss: 5,
    takeProfit: 10,
  },
});
```

`portfolioBacktest` backtests each symbol independently against a fixed allocation, unless you set `maxPositions` (below); nothing rebalances.

### One Account for All Symbols (`maxPositions`)

With `maxPositions`, `portfolioBacktest` trades all symbols from one account and holds at most that many positions at once.

```typescript
import { portfolioBacktest, deadCrossCondition, goldenCrossCondition } from 'trendcraft';

const result = portfolioBacktest(datasets, goldenCrossCondition(5, 25), deadCrossCondition(5, 25), {
  capital: 3_000_000,
  allocation: { type: 'equal' },
  maxPositions: 5,
  // Prefer the symbol that gained most over the last 20 bars
  rank: (_indicators, candle, index, candles) =>
    index >= 20 ? candle.close / candles[index - 20].close : null,
  tradeOptions: { stopLoss: 5, taxRate: 20 },
});

console.log(result.peakConcurrentPositions); // at most 5
console.log(result.skippedEntries?.length);  // signals without a slot or cash
```

| | Without `maxPositions` | With `maxPositions` |
|---|---|---|
| Cash | Each symbol trades its own share of the capital | All symbols trade from the same cash |
| Size of an entry | The symbol's capital | The account's current equity ÷ `maxPositions`, or × the symbol's weight with a `fixed` allocation |
| `maxSymbolExposure` | Caps a symbol's starting capital | Caps each entry, in percent of the account's current equity |
| Tax | Netted per symbol | Netted across all symbols |
| `symbols[].result` | The symbol's own backtest | The account's capital plus the symbol's P&L, so the symbols' returns add up to the portfolio's |

- **The account's current equity** is its cash plus every open position at its last close. For entries at the open, the exits at that open are already in the cash.
- **Cash runs short** when open positions have grown, so that a share of the equity is more than the cash. The entry then gets what is left (counted in `resizedEntryCount`). It is skipped when that is less than 1% of its amount or does not cover the commission.
- **`sizing`** works from the account's equity, up to the amount above. A `custom` sizing gets the closed trades of all symbols.
- **More signals than slots:** `rank` scores each signal on the bar it appears, and the highest score is filled first; `null` and `NaN` come last. Without `rank`, the order of `datasets` decides.
- **The order of `datasets` can change the result a lot.** On 70 US stocks over ten years, a 5/25 moving average cross with `maxPositions: 3` returned between about 200% and 790%, depending only on the order. Set `rank`, or run the datasets in several orders to see the spread.
- **`skippedEntries`** lists the signals the account had no slot or cash for: `symbol`, `time` (the bar it would have filled on), `signalTime` and `reason` (`"noSlot"`, `"insufficientCash"`, or `"drawdown"` for a [halt](#halting-on-drawdown-maxportfoliodrawdown)). An entry that `sizing` or `volumeConstraint` turns down is not listed. A condition that stays true signals again on the next bar.
- **Order within one timestamp:** exits signalled on the bar before, at the open; entries at the open; stops and targets during the bar (also when the open gaps through them) and exits at the close; entries at the close; and last, positions whose data ends. An exit frees its cash and slot for the entries after it, not for those before.
- **Different calendars:** a symbol without a bar at some time does not trade then, and counts at its last close. An open position is closed on its symbol's last bar, and the cash is free again.
- **Not supported:** `tradeOptions.margin` and limit or stop orders (`tradeOptions.orderType`) throw.

#### Halting on Drawdown (`maxPortfolioDrawdown`)

With `maxPortfolioDrawdown: 15`, the account makes no new entry while its current equity is 15% or more below its peak: the starting capital, or the highest point of the equity curve so far. Entries resume once the drawdown is below the limit again, which is also the rule of `createPortfolioGuard` in live trading. It needs `maxPositions`. The signals left out are in `skippedEntries` with the reason `"drawdown"`, also when no slot was free.

The drawdown is checked before the entries at the open, before the entries at the close, and at the end of the bar. Entries at the same moment share one check: the cost of the first does not halt the second.

- **It does not cap the drawdown.** Open positions are kept and exit by their own rules, so losses can grow past the limit. Use `stopLoss` to limit those.
- **A halt often lasts to the end.** Once every position is closed, the equity no longer moves and cannot recover. `haltedSince` is the time the last halt began, and is unset when the run did not end halted. Check it before comparing returns: such a run opened nothing from then on.

On 12 random sets of 20 US stocks over ten years (`maxPositions: 5`, limits of 10% and 20%, three strategies), 63 of 72 runs ended halted with nothing open. With an RSI 30/60 strategy and a 10% limit, the median maximum drawdown was still 38%.

### Short Strategy Recipes

Common short strategy patterns using built-in conditions:

```typescript
import {
  and, rsiAbove, rsiBelow, bollingerTouch, deadCrossCondition, goldenCrossCondition,
  dmiBearish, anyBearishPattern, stochAbove, stochBelow, runBacktest,
} from 'trendcraft';

// Mean reversion short: overbought reversal
const mrEntry = and(rsiAbove(70), bollingerTouch('upper'));
const mrExit  = rsiBelow(50);

// Trend-following short: confirmed downtrend
const tfEntry = and(deadCrossCondition(5, 25), dmiBearish());
const tfExit  = goldenCrossCondition(5, 25);

// Pattern-based short: bearish pattern + overbought stochastic
const ptEntry = and(anyBearishPattern(), stochAbove(80));
const ptExit  = stochBelow(20);

const result = runBacktest(candles, tfEntry, tfExit, {
  capital: 1_000_000,
  direction: 'short',
  stopLoss: 5,
  takeProfit: 15,
});
```

---

## Trade Analysis

### `analyzeDrawdowns(periods)`

Analyze drawdown periods from backtest results to produce summary statistics.

```typescript
import { runBacktest, analyzeDrawdowns } from 'trendcraft';

const result = runBacktest(candles, entry, exit, { capital: 1_000_000 });
const summary = analyzeDrawdowns(result.drawdownPeriods);

console.log(`Drawdown count: ${summary.count}`);
console.log(`Worst drawdown: ${summary.maxDepth}%`);
console.log(`Avg recovery: ${summary.avgRecoveryBars} bars`);
console.log(`Recovery rate: ${summary.recoveryRate}%`);
```

**Returns:** `DrawdownSummary`

| Property | Type | Description |
|----------|------|-------------|
| `count` | `number` | Total number of drawdown periods |
| `avgDepth` | `number` | Average drawdown depth (%) |
| `maxDepth` | `number` | Maximum drawdown depth (%) |
| `avgDurationBars` | `number` | Average drawdown duration in bars |
| `maxDurationBars` | `number` | Maximum drawdown duration in bars |
| `avgRecoveryBars` | `number` | Average recovery time in bars |
| `maxRecoveryBars` | `number` | Maximum recovery time in bars |
| `recoveryRate` | `number` | Percentage of drawdowns that recovered |
| `worstDrawdown` | `DrawdownPeriod \| null` | The deepest drawdown period |
| `longestRecovery` | `DrawdownPeriod \| null` | The longest recovery period |

---

### Pattern Projection

Analyze price behavior after pattern/event occurrences to project future returns with statistical confidence bounds.

#### `projectPatternOutcome(candles, events, extractor, options?)`

Generic projection function for any event type.

```typescript
import { projectPatternOutcome, doubleBottom } from 'trendcraft';

const patterns = doubleBottom(candles);
const projection = projectPatternOutcome(
  candles,
  patterns,
  (p) => ({ time: p.time, direction: 'bullish' }),
  { horizon: 30, confidenceLevel: 0.95, thresholds: [1, 2, 5, 10] },
);

console.log(`Valid events: ${projection.validCount}`);
console.log(`Avg return after 10 bars: ${projection.avgReturnByBar[9]}%`);
console.log(`5% hit rate: ${projection.hitRates.find(h => h.threshold === 5)?.rate}%`);
```

**Options:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `horizon` | `number` | `20` | Number of bars to project forward |
| `confidenceLevel` | `number` | `0.95` | Confidence level for upper/lower bounds |
| `thresholds` | `number[]` | `[1,2,5,10]` | Return thresholds for hit rate calculation |

**Returns:** `PatternProjection`

| Property | Type | Description |
|----------|------|-------------|
| `patternCount` | `number` | Total events found |
| `validCount` | `number` | Events with sufficient forward data |
| `avgReturnByBar` | `number[]` | Average return at each bar offset |
| `medianReturnByBar` | `number[]` | Median return at each bar offset |
| `upperBound` | `number[]` | Upper confidence bound |
| `lowerBound` | `number[]` | Lower confidence bound |
| `hitRates` | `HitRate[]` | Hit rates for each threshold |

#### `projectFromPatterns(candles, signals, options?)`

Convenience wrapper for `PatternSignal[]`. Direction comes from
`resolvePatternDirection`, so a pattern that broke against its own shape is
measured the way it actually resolved. Signals with no direction yet are excluded
from the projection rather than scored in an arbitrary direction.

```typescript
import { projectFromPatterns, doubleTop } from 'trendcraft';

const tops = doubleTop(candles);
const projection = projectFromPatterns(candles, tops); // measured downward
```

#### `projectFromSeries(candles, series, options?)`

Project outcomes from any `Series<T>` where truthy values are events.

```typescript
import { projectFromSeries, crossOver, sma } from 'trendcraft';

const crosses = crossOver(sma(candles, { period: 5 }), sma(candles, { period: 25 }));
const projection = projectFromSeries(candles, crosses, { horizon: 20 });
```

---

## Data Validation

Validate candle data quality before running indicators or backtests.

### `validateCandles(candles, options?)`

Runs all enabled validation checks and returns a unified result.

```typescript
import { validateCandles } from 'trendcraft';

const result = validateCandles(candles);

if (!result.valid) {
  console.log('Errors:', result.errors);
}
console.log('Warnings:', result.warnings);
console.log('Info:', result.info);
```

**Options:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `gaps` | `boolean \| GapDetectionOptions` | `true` | Detect time gaps |
| `duplicates` | `boolean` | `true` | Detect duplicate timestamps |
| `order` | `boolean` | `true` | Report candles earlier than the one before them (epoch-millisecond input; other input is sorted when parsed) |
| `ohlc` | `boolean` | `true` | Check OHLC consistency |
| `spikes` | `boolean \| SpikeDetectionOptions` | `true` | Detect price spikes |
| `volumeAnomalies` | `boolean \| VolumeAnomalyOptions` | `true` | Detect volume anomalies |
| `stale` | `boolean \| StaleDetectionOptions` | `true` | Detect stale/frozen data |
| `splits` | `boolean` | `false` | Detect stock split hints |
| `autoClean` | `boolean` | `false` | Return cleaned candles (deduped, sorted) |

**Detection options:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `GapDetectionOptions.maxGapMultiplier` | `number` | `3` | Max gap as multiple of expected interval |
| `GapDetectionOptions.skipWeekends` | `boolean` | `true` | Skip weekends in gap calculation (ignored when `calendar` is given) |
| `GapDetectionOptions.calendar` | `{ isTradingDay(date): boolean }` | — | Measure gaps in trading time: closed days between two bars, and the usual break between sessions, are taken off before `maxGapMultiplier` is applied. Overnight, weekend and holiday breaks are not reported; a hole running into them, or a missing trading day, is once the missing time is over the threshold. `isTradingDay` receives 00:00 UTC of each date (read it with `getUTC*`). No session hours: a lunch break is still a gap, and for sessions across 00:00 UTC (FX, Sydney) weekends are reported, so leave it out there. Throws without `isTradingDay` |
| `SpikeDetectionOptions.maxPriceChangePercent` | `number` | `20` | Max single-bar price change (%) |
| `VolumeAnomalyOptions.zScoreThreshold` | `number` | `4` | Z-score threshold |
| `VolumeAnomalyOptions.lookback` | `number` | `20` | Lookback period for mean/std |
| `StaleDetectionOptions.minConsecutive` | `number` | `5` | Min consecutive bars with same close |

**Validation findings:**

| Category | Severity | Description |
|----------|----------|-------------|
| `duplicate` | error | Duplicate timestamps |
| `ohlc` | error | A non-finite `time`, price or `volume`, or an OHLC inconsistency (e.g., high < low) |
| `gap` | warning | Time gaps exceeding threshold |
| `spike` | warning | Single-bar price change exceeding threshold |
| `volume` | warning | Volume z-score exceeding threshold |
| `stale` | warning | Consecutive identical close prices |
| `split` | info | Price ratio matches common split ratios (1:2, 1:3, etc.) |

A finding's `index` is the row's position in the input when the times are already epoch milliseconds (judged from the first row with a finite numeric time). When the times need parsing (seconds, ISO strings), the rows are sorted by time first, with rows whose time is bad last, and `index` is the position in that sorted order.

**Auto-clean example:**

```typescript
const result = validateCandles(candles, { autoClean: true });
if (result.cleanedCandles) {
  // Use cleaned data (duplicates removed, sorted by time)
  const indicators = sma(result.cleanedCandles, { period: 20 });
}
```

### `normalizeAndValidate(candles, validation?)`

Convenience wrapper that normalizes and validates in one step.

```typescript
import { normalizeAndValidate } from 'trendcraft';

const { candles: normalized, validation } = normalizeAndValidate(rawCandles, {
  gaps: true,
  duplicates: true,
  autoClean: true,
});

if (validation && !validation.valid) {
  console.warn('Data quality issues:', validation.errors);
}
```

### Individual Detectors

Each validation check is also available as a standalone function:

```typescript
import {
  detectGaps,
  detectDuplicates,
  removeDuplicates,
  detectOhlcErrors,
  detectPriceSpikes,
  detectVolumeAnomalies,
  detectStaleData,
  detectSplitHints,
} from 'trendcraft';

const gaps = detectGaps(candles, { maxGapMultiplier: 5 });
const dupes = detectDuplicates(candles);
const cleaned = removeDuplicates(candles); // Returns deduped array
const ohlcErrors = detectOhlcErrors(candles);
const spikes = detectPriceSpikes(candles, { maxPriceChangePercent: 15 });
const volumeIssues = detectVolumeAnomalies(candles, { zScoreThreshold: 3 });
const stale = detectStaleData(candles, { minConsecutive: 10 });
const splits = detectSplitHints(candles);
```

---

## Custom Indicators (Plugin System)

Create custom indicators as plugins and add them to the TrendCraft fluent API pipeline.

### When to Use Custom Indicators

Use the plugin system when:
- **Proprietary indicators**: You have custom formulas not included in the 130+ built-in indicators
- **Composite indicators**: Combine multiple built-in indicators into a single series (e.g., SMA spread, multi-factor score)
- **Dynamic pipelines**: Build indicator sets from configuration files or user input at runtime

For most use cases, the built-in shorthand methods (`.sma()`, `.rsi()`, etc.) are sufficient.

### defineIndicator

Helper function to define a type-safe indicator plugin.

```typescript
import { defineIndicator, sma } from "trendcraft";
import type { IndicatorPlugin } from "trendcraft";

const customSma = defineIndicator({
  name: "customSma" as const,
  compute: (candles, opts) => sma(candles, { period: opts.period, source: opts.source }),
  defaultOptions: { period: 20, source: "close" as const },
  buildKey: (opts) => `customSma_${opts.period}`,
});
```

**Plugin interface:**

| Property | Type | Description |
|----------|------|-------------|
| `name` | `string` (const) | Unique name used as cache key prefix |
| `compute` | `(candles, options) => Series<T>` | Compute function |
| `defaultOptions` | `TOptions` | Default option values |
| `buildKey` | `(options) => string` (optional) | Custom cache key generator. Falls back to `name_JSON(options)` |

### TrendCraft.use()

Add a plugin to the computation pipeline.

```typescript
import { defineIndicator, TrendCraft, sma, ema } from "trendcraft";

// Define a custom spread indicator
const spread = defineIndicator({
  name: "spread" as const,
  compute: (candles, opts) => {
    const fast = sma(candles, { period: opts.fastPeriod });
    const slow = sma(candles, { period: opts.slowPeriod });
    return fast.map((f, i) => ({
      time: f.time,
      value:
        f.value != null && slow[i].value != null
          ? f.value - slow[i].value
          : null,
    }));
  },
  defaultOptions: { fastPeriod: 5, slowPeriod: 20 },
  buildKey: (opts) => `spread_${opts.fastPeriod}_${opts.slowPeriod}`,
});

// Use in the fluent API
const result = TrendCraft.from(candles)
  .sma(20)                                 // built-in shorthand
  .use(spread, { fastPeriod: 10 })         // custom plugin (slowPeriod defaults to 20)
  .rsi(14)                                 // built-in shorthand
  .compute();

console.log(result.indicators.sma20);
console.log(result.indicators.spread_10_20);
console.log(result.indicators.rsi14);
```

**Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `plugin` | `IndicatorPlugin<K, O, V>` | Plugin definition |
| `options` | `Partial<O>` (optional) | Partial options merged with defaults |

**Returns:** `TrendCraft` (chainable)

### Built-in Plugins

All built-in shorthand methods (`.sma()`, `.rsi()`, etc.) are backed by plugins.
You can use them directly with `.use()` for programmatic or dynamic usage:

```typescript
import { TrendCraft, plugins } from "trendcraft";

// Equivalent to .sma(50)
TrendCraft.from(candles).use(plugins.sma, { period: 50 });

// Dynamic plugin selection — each step closes over its own plugin so the
// per-plugin option types stay checked across a heterogeneous list
const steps = [
  (t: TrendCraft) => t.use(plugins.sma),
  (t: TrendCraft) => t.use(plugins.rsi),
];
let tc: TrendCraft = TrendCraft.from(candles);
for (const step of steps) {
  tc = step(tc);
}
const result = tc.compute();
```

**Available built-in plugins:**

| Plugin | Shorthand | Default Options |
|--------|-----------|-----------------|
| `plugins.sma` | `.sma()` | `{ period: 20, source: "close" }` |
| `plugins.ema` | `.ema()` | `{ period: 20, source: "close" }` |
| `plugins.rsi` | `.rsi()` | `{ period: 14 }` |
| `plugins.macd` | `.macd()` | `{ fast: 12, slow: 26, signal: 9 }` |
| `plugins.bollingerBands` | `.bollingerBands()` | `{ period: 20, stdDev: 2, source: "close" }` |
| `plugins.atr` | `.atr()` | `{ period: 14 }` |
| `plugins.volumeMa` | `.volumeMa()` | `{ period: 20, maType: "sma" }` |
| `plugins.highest` | `.highest()` | `{ period: 20 }` |
| `plugins.lowest` | `.lowest()` | `{ period: 20 }` |
| `plugins.returns` | `.returns()` | `{ period: 1, returnType: "simple" }` |
| `plugins.parabolicSar` | `.parabolicSar()` | `{ step: 0.02, max: 0.2 }` |
| `plugins.keltnerChannel` | `.keltnerChannel()` | `{ emaPeriod: 20, atrPeriod: 10, multiplier: 2 }` |
| `plugins.cmf` | `.cmf()` | `{ period: 20 }` |
| `plugins.volumeAnomaly` | `.volumeAnomalyIndicator()` | `{ period: 20, highThreshold: 2.0 }` |
| `plugins.volumeProfileSeries` | `.volumeProfileIndicator()` | `{ period: 20 }` |
| `plugins.volumeTrend` | `.volumeTrendIndicator()` | `{ pricePeriod: 10, volumePeriod: 10 }` |

---

## Signal Explainability

Traces why a signal fired, which indicators contributed, their values,
which conditions passed/failed, with human-readable narrative.

### `explainSignal(candles, index, entryCondition, exitCondition, options?, mtfContext?)`

Explain a signal evaluation at a specific candle index. Traces both entry and exit conditions.

```typescript
import { explainSignal, rsiBelow, rsiAbove, and, goldenCrossCondition } from "trendcraft";

const entry = and(goldenCrossCondition(), rsiBelow(40));
const exit = rsiAbove(70);

const explanation = explainSignal(candles, 50, entry, exit);
console.log(explanation.fired);          // true/false
console.log(explanation.signalType);     // "entry" | "exit"
console.log(explanation.narrative);      // Human-readable text
console.log(explanation.contributions);  // Leaf condition details
console.log(explanation.trace);          // Full condition tree
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `includeValues` | `boolean` | `true` | Include indicator values in trace |
| `maxDepth` | `number` | `10` | Maximum trace recursion depth |
| `language` | `'en' \| 'ja'` | `'en'` | Narrative output language |

**Returns:** `SignalExplanation` with `signalType`, `fired`, `time`, `candle`, `trace`, `contributions`, `narrative`.

### `explainCondition(candles, index, condition, options?, mtfContext?)`

Trace a single condition evaluation at a specific candle index.

```typescript
import { explainCondition, rsiBelow } from "trendcraft";

const trace = explainCondition(candles, 50, rsiBelow(30));
console.log(trace.passed);          // true/false
console.log(trace.indicatorValues); // { rsi14: 28.5 }
```

**Returns:** `ConditionTrace` with `name`, `passed`, `indicatorValues`, `reason`, `type`, `children?`.

### `traceCondition(condition, indicators, candle, index, candles, mtfContext?, options?, depth?)`

Low-level condition tracing. Recursively traces combined conditions (and/or/not) and captures indicator cache state.

### `generateNarrative(trace, signalType, fired, candle, language?)`

Generate a human-readable narrative string from a condition trace.

```typescript
const narrative = generateNarrative(trace, "entry", true, candle, "ja");
// => "エントリーシグナルは終値=150で発火しました。rsiBelow(30): 成立 (rsi14 = 28.5)"
```

---

## Composable Indicator Algebra

Provides `pipe()`, `compose()`, and adapter functions for chaining indicator calculations. Bridges indicators that accept `Candle[]` and those that return `Series<T>`.

### `pipe(source, ...transforms)`

Pipe a value through a series of transform functions.

```typescript
import { pipe, through, extractField, rsi, ema, macd, bollingerBands } from "trendcraft";

// EMA of RSI
const smoothedRsi = pipe(
  candles,
  c => rsi(c, { period: 14 }),
  through(ema, { period: 9 }),
);

// Bollinger Bands of MACD histogram
const bbOfHist = pipe(
  candles,
  c => macd(c),
  s => extractField(s, "histogram"),
  through(bollingerBands, { period: 20 }),
);
```

### `compose(...fns)`

Compose multiple transforms into a single function (right-to-left).

```typescript
import { compose, applyIndicator, rsi, ema } from "trendcraft";

const smoothedRsi = compose(
  (s: Series<number|null>) => applyIndicator(s, ema, { period: 9 }),
  (c: NormalizedCandle[]) => rsi(c, { period: 14 }),
);
const result = smoothedRsi(candles);
```

### `through(indicator, options?)`

Create an indicator step for use in `pipe()` that converts Series to candles and applies an indicator.

### `applyIndicator(series, indicator, options?)`

Apply an indicator function that expects candles to a `Series<number|null>`. Bars where the input is `null`, such as the previous indicator's warm-up, are left out of the calculation: the indicator starts at the first value and its own warm-up counts from there. Those bars stay in the output with no value (`null`, or for an indicator with several fields an object whose fields are `null` and whose lists are empty), even where the indicator's own type has no `null`. An indicator that reads only the time, such as `killZones`, is better run on the candles. Positions in the output that count bars, such as `startIndex`, count the bars with a value. An indicator that does not return one entry per bar has its output returned as is.

### `seriesToCandles(series, options?)`

Convert a `Series<number|null>` to pseudo `NormalizedCandle[]` for use as input to indicators. Non-null values become OHLC (all the same value); `null` values get 0 for all prices, which an indicator reads as a real price of 0, so use `applyIndicator()` or `through()` to chain indicators. Options: `fillMode` — what to fill open/high/low with: the series value (`"value"`, default) or 0 (`"zero"`); `close` always carries the series value.

### `extractField(series, field)`

Extract a numeric field from a complex series to create a `Series<number|null>`.

```typescript
const histogram = extractField(macd(candles), "histogram");
```

### `mapValues(series, fn)`

Map series values through a transform function.

```typescript
const normalized = mapValues(rsiSeries, v => v !== null ? v / 100 : null);
```

### `combineSeries(a, b, fn)`

Combine two series point-by-point (aligned by index).

```typescript
const spread = combineSeries(seriesA, seriesB, (a, b) =>
  a !== null && b !== null ? a - b : null
);
```

---

## Alpha Decay Monitor

Tracks whether a strategy's predictive power degrades over time using rolling Information Coefficient (IC), hit rate, and CUSUM structural break detection.

### `analyzeAlphaDecay(observations, options?)`

Analyze alpha decay from a sequence of signal/return observations.

```typescript
import { analyzeAlphaDecay, createObservationsFromTrades } from "trendcraft";

const observations = createObservationsFromTrades(result.trades);
const decay = analyzeAlphaDecay(observations);

console.log(decay.assessment.status);      // "healthy" | "warning" | "degraded" | "critical"
console.log(decay.assessment.reason);      // Human-readable assessment
console.log(decay.assessment.currentIC);   // Current Information Coefficient
console.log(decay.assessment.halfLife);     // Estimated half-life in bars (or null)
console.log(decay.rollingIC);              // Rolling IC series
console.log(decay.rollingHitRate);         // Rolling hit rate series
console.log(decay.breaks);                 // CUSUM structural break points
```

**CUSUM:** runs on the IC of non-overlapping blocks of `window` observations, ending at the latest observation (a partial block at the start is left out; blocks without an IC are skipped). The reference is the mean IC of the first two blocks, each block adds (IC − reference) / SE with SE = 1/√(window − 1), and the allowance is k = 0.5. The lower sum raises a degradation break below `−cusumThreshold`, the upper sum an improvement break above it, and each sum restarts at 0 after its break. A degradation break in either of the last two blocks makes the status `degraded` (after a break the sum restarts, so a lasting drop breaks again only every block or two); `assessment.breaks` holds those, while `breaks` lists every break in both directions. `cusumSeries` has one point per block (the lower sum, timed at the block's last observation) and `breaks[].index` indexes into it. With fewer than three blocks that have an IC (so always with less than `3 × window` observations) there is no CUSUM: `cusumSeries` and `breaks` are empty.

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `window` | `number` | `60` | Rolling window size |
| `cusumThreshold` | `number` | `4.0` | CUSUM detection threshold, in standard errors of a block's IC |
| `minObservations` | `number` | `30` | Minimum observations required |

### `createObservationsFromTrades(trades)`

Convert backtest trades into decay observations. Give each trade a `signal` (the strength of its entry signal, such as the score) to measure the Information Coefficient. Take the score of the bar the entry was decided on: under the default `fillMode: "next-bar-open"` that is the bar before `entryTime`, since the fill bar's own score uses a later close. Without signals every trade gets signal 1. Either every trade has a signal or none has: a mix (such as a score lookup that missed) throws.

When every signal in a window is equal (or every return is), the IC is undefined: that window's `ic` and `pValue` are `null`, and with no IC in the latest window `assessment.currentIC` is `null` and the status rests on the hit rate (here the win rate): `critical` below 45%, `degraded` below 50% or after a CUSUM degradation break in the block before, otherwise `healthy`.

```typescript
// Win rate only
const decay = analyzeAlphaDecay(createObservationsFromTrades(result.trades));

// With the score of the bar the entry was decided on: under the default
// fillMode "next-bar-open", the bar before entryTime (the fill bar)
const scoreByTime = new Map(scoreSeries.map((s) => [s.time, s.score]));
const decidedScore = new Map<number, number | undefined>();
for (let i = 1; i < candles.length; i++) {
  decidedScore.set(candles[i].time, scoreByTime.get(candles[i - 1].time));
}
const scored = createObservationsFromTrades(
  result.trades.map((t) => ({ ...t, signal: decidedScore.get(t.entryTime) })),
);
```

### `createObservationsFromScores(scores, candles, forwardBars?)`

Pair signal scores with actual forward returns from candle data.

```typescript
const observations = createObservationsFromScores(scoreSeries, candles, 5);
const decay = analyzeAlphaDecay(observations);
```

### `spearmanCorrelation(x, y)`

Spearman rank correlation coefficient with p-value. Throws if `x` and `y` differ in length.

**Returns:** `{ rho: number, pValue: number }`

---

## Adaptive Indicators

Indicators whose parameters dynamically adjust based on market conditions (volatility, trend strength).

### `adaptiveRsi(candles, options?)`

RSI whose period adapts based on market volatility. High volatility uses a shorter period (faster response), low volatility uses a longer period (smoother).

```typescript
import { adaptiveRsi } from "trendcraft";

const result = adaptiveRsi(candles, { basePeriod: 14, minPeriod: 6, maxPeriod: 28 });
result.forEach(p => console.log(`RSI: ${p.value.rsi}, Period: ${p.value.effectivePeriod}`));
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `basePeriod` | `number` | `14` | Base RSI period |
| `minPeriod` | `number` | `6` | Minimum period (high volatility) |
| `maxPeriod` | `number` | `28` | Maximum period (low volatility) |
| `atrPeriod` | `number` | `14` | ATR period for volatility measurement |
| `volLookback` | `number` | `100` | Volatility lookback for normalization |

**Returns:** `Series<{ rsi: number | null, effectivePeriod: number, volatilityPercentile: number | null }>`

### `adaptiveBollinger(candles, options?)`

Bollinger Bands where the standard deviation multiplier adapts based on rolling kurtosis. Fat tails (high kurtosis) produce wider bands.

```typescript
const result = adaptiveBollinger(candles, { period: 20, baseStdDev: 2 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `period` | `number` | `20` | SMA period |
| `baseStdDev` | `number` | `2` | Base standard deviation multiplier |
| `kurtosisLookback` | `number` | `100` | Lookback for kurtosis calculation |
| `minMultiplier` | `number` | `1.5` | Minimum band multiplier |
| `maxMultiplier` | `number` | `3.0` | Maximum band multiplier |

**Returns:** `Series<{ upper, middle, lower, bandwidth, effectiveMultiplier, kurtosis }>`

### `adaptiveMa(candles, options?)`

Kaufman's adaptive moving average: it adjusts smoothing speed based on the Efficiency Ratio (ER). Trending markets get fast smoothing; choppy markets get slow smoothing. With the default constants the line is the same as `kama` with `period: erPeriod`; this function also returns the ER and smoothing constant of each bar. The series label is `KAMA + ER(erPeriod)`, so it is not taken for plain `kama`, which is `KAMA(period)`.

```typescript
const result = adaptiveMa(candles, { erPeriod: 10 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `erPeriod` | `number` | `10` | Efficiency ratio lookback period |
| `fastConstant` | `number` | `0.6667` | Fast smoothing constant |
| `slowConstant` | `number` | `0.0645` | Slow smoothing constant |

**Returns:** `Series<{ value: number | null, efficiencyRatio: number | null, smoothingConstant: number | null }>`

### `adaptiveStochastics(candles, options?)`

Stochastic oscillator whose lookback period adapts based on ADX trend strength. Strong trends use longer periods to avoid whipsaws; weak trends use shorter periods for responsiveness.

```typescript
const result = adaptiveStochastics(candles, { basePeriod: 14, adxThreshold: 40 });
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `basePeriod` | `number` | `14` | Base stochastic lookback |
| `minPeriod` | `number` | `5` | Minimum period (low ADX) |
| `maxPeriod` | `number` | `21` | Maximum period (high ADX) |
| `adxPeriod` | `number` | `14` | ADX period |
| `adxThreshold` | `number` | `40` | ADX threshold for full adaptation |
| `kSmoothing` | `number` | `3` | K line smoothing period |
| `dSmoothing` | `number` | `3` | D line smoothing period |

**Returns:** `Series<{ k: number | null, d: number | null, effectivePeriod: number, adx: number | null }>`

---

## Strategy Robustness Score

Composite robustness grading (A+ to F) for backtest strategies. Evaluates Monte Carlo survival, trade consistency, drawdown resilience, parameter sensitivity, walk-forward efficiency, and regime consistency.

### `quickRobustnessScore(result, options?)`

Quick robustness assessment from a single backtest result. No re-running of backtests needed.

```typescript
import { quickRobustnessScore } from "trendcraft";

const robustness = quickRobustnessScore(result);
console.log(`Grade: ${robustness.grade} (${robustness.compositeScore}/100)`);
console.log(robustness.assessment);
console.log(robustness.recommendations);
console.log(robustness.dimensions); // { monteCarlo, tradeConsistency, drawdownResilience }
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `monteCarloSimulations` | `number` | `300` | Number of Monte Carlo simulations |
| `seed` | `number` | - | Random seed for reproducibility |

**Returns:** `QuickRobustnessResult` with `compositeScore` (0-100), `grade` (A+ to F), `dimensions`, `assessment`, `recommendations`.

### `calculateRobustnessScore(candles, originalResult, createStrategy, parameterRanges, options?)`

Full robustness analysis. Requires candles, strategy definition, and parameter ranges. Evaluates all four dimensions: Monte Carlo, parameter sensitivity, walk-forward efficiency, and regime consistency.

```typescript
import { calculateRobustnessScore } from "trendcraft";

const robustness = calculateRobustnessScore(
  candles,
  result,
  (params) => ({
    entry: and(rsiBelow(params.rsiThreshold), goldenCrossCondition(params.shortMA, params.longMA)),
    exit: rsiAbove(70),
    options: { capital: 1_000_000 },
  }),
  [
    { name: "rsiThreshold", min: 20, max: 40, step: 5 },
    { name: "shortMA", min: 3, max: 10, step: 1 },
    { name: "longMA", min: 20, max: 40, step: 5 },
  ],
);
console.log(`Grade: ${robustness.grade}`);
```

**Returns:** `RobustnessResult` with `compositeScore`, `grade`, `dimensions` (monteCarlo, parameterSensitivity, walkForward, regimeConsistency), `assessment`, `recommendations`.

### `scoreToGrade(score)`

Convert a numeric score (0-100) to a letter grade.

```typescript
scoreToGrade(92); // "A+"
scoreToGrade(75); // "B+"
scoreToGrade(30); // "D"
```

Grade scale: A+ (90+), A (80+), B+ (70+), B (60+), C+ (50+), C (40+), D (25+), F (<25).

---

## Pairs Trading

Statistical arbitrage tools for pairs trading. Includes cointegration testing (Engle-Granger method), spread calculation, mean reversion analysis, and signal generation.

**Series alignment.** `analyzePair` joins its two `{ time, value }` series on `time` and uses only the timestamps present in both. `calculateSpread` and `olsRegression` take arrays already paired bar by bar, and throw if their lengths differ (including `times`).

### `analyzePair(seriesA, seriesB, options?)`

Full pairs trading analysis between two instruments.

```typescript
import { analyzePair } from "trendcraft";

const result = analyzePair(
  candlesGOOG.map(c => ({ time: c.time, value: c.close })),
  candlesMSFT.map(c => ({ time: c.time, value: c.close })),
);

if (result.cointegration.isCointegrated) {
  console.log(`Hedge ratio: ${result.cointegration.hedgeRatio}`);
  console.log(`Half-life: ${result.meanReversion.halfLife} bars`);
  console.log(`Viable: ${result.assessment.isViable}`);
}
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `significanceLevel` | `number` | `0.05` | Significance level for the Engle-Granger cointegration test |
| `entryThreshold` | `number` | `2.0` | Z-score threshold for signal entry (signals need `hedgeRatioWindow`) |
| `exitThreshold` | `number` | `0.5` | Z-score threshold for signal exit (signals need `hedgeRatioWindow`) |
| `maxHalfLife` | `number` | `100` | Maximum half-life to consider mean-reverting |
| `rollingWindow` | `number` | `0` | Rolling window for z-score. 0 = the full sample without `hedgeRatioWindow`, the hedge window with it; `null` until the window is full. A non-negative integer, else `RangeError` |
| `hedgeRatioWindow` | `number` | `0` | Bars used to re-estimate the hedge ratio and intercept on every bar for `spreadSeries` and `signals` (0 = one full-sample fit, and no signals). No default window: choose one for your data. The z-score window is `rollingWindow`, or this window when `rollingWindow` is 0. An integer from 3 up to the number of joined bars, else `RangeError` |

**Returns:** `PairsAnalysisResult` with `cointegration`, `meanReversion`, `spreadSeries`, `signals`, `assessment`.

**Signals need `hedgeRatioWindow`.** By default the spread and z-scores come from one fit over the whole sample, so every bar's value also depends on later bars: they describe the sample and are not a backtest, and `signals` is empty. Only with `hedgeRatioWindow` (and optionally `rollingWindow`) does `analyzePair` produce signals: each bar's spread, z-score and signal then use only that bar and the ones before it, and are `null` (no signal) until their windows are full, so appending later bars does not change earlier signals. `cointegration` and `meanReversion` always use the full-sample fit.

```typescript
const live = analyzePair(
  candlesGOOG.map(c => ({ time: c.time, value: c.close })),
  candlesMSFT.map(c => ({ time: c.time, value: c.close })),
  { hedgeRatioWindow: 60, rollingWindow: 20, entryThreshold: 2.0, exitThreshold: 0.5 },
);
live.signals; // open_long / open_short / close, each using only the data up to its bar
```

**Cointegration test.** `cointegration.adfStatistic` is the ADF statistic of the regression residuals. Because the hedge ratio is estimated from the same data, it is compared against the two-variable Engle-Granger critical values for the sample size (MacKinnon's response surface; about −3.94 / −3.36 / −3.06 at 1% / 5% / 10% for 250 bars), not the one-variable ADF values, and `pValue` comes from the matching distribution. Two independent random walks are flagged as cointegrated about 5% of the time at `significanceLevel: 0.05`.

### `adfTest(series, maxLag?)`

Augmented Dickey-Fuller test for stationarity of a single observed series. Its critical values and p-value are the one-variable ones; for residuals of an estimated regression (a cointegration test), use `analyzePair`, which applies the Engle-Granger values.

```typescript
const result = adfTest(residuals);
if (result.adfStatistic < result.criticalValues["5%"]) {
  console.log("Series is stationary at 5% significance");
}
```

**Returns:** `{ adfStatistic, pValue, criticalValues: { "1%", "5%", "10%" }, lag }`

### `calculateSpread(seriesY, seriesX, hedgeRatio, intercept, times, options?)`

Calculate spread and z-scores between two price series given a hedge ratio. With `rollingWindow`, `zScore`, `mean` and `stdDev` are `null` until the window is full.

**Returns:** `SpreadPoint[]` with `time`, `spread`, `zScore`, `mean`, `stdDev`.

### `blendCandles(parts, options?)`

Build candles of a ratio, a spread or a basket from the candles of its parts.

**Use it only for parts that trade at the same hours.** Otherwise the range comes out wrong, and nothing in the input shows it. The ratio of a Tokyo and a New York stock that move alike is the worst case: its candles are far too narrow.

```typescript
import { atr, blendCandles } from "trendcraft";

// Ratio: one part divided by the other
const ratio = blendCandles([
  { candles: nasdaqCandles, weight: 1 },
  { candles: sp500Candles, weight: -1 },
]);
atr(ratio, { period: 14 });

// Spread with a hedge ratio, in price units
const spread = blendCandles(
  [
    { candles: brentCandles, weight: 1 },
    { candles: wtiCandles, weight: -0.9 },
  ],
  { mode: "sum" },
);
```

| Parameter | Type | Default | Description |
|--------|------|---------|-------------|
| `parts` | `BlendPart[]` | | Two or more `{ candles, weight }`. In `"product"` the weight is an exponent (`1` and `-1` for a ratio), in `"sum"` a multiplier (`1` and `-hedgeRatio` for a spread). Not 0 |
| `mode` | `"product" \| "sum"` | `"product"` | Multiply the parts, or add them. `"product"` throws on a price of 0 or below |

**Returns:** `BlendCandle[]`, a candle with one more field, `highLow`. It can go to `chart.setCandles` and to any indicator that takes candles.

- **Open and close are calculated, high and low are estimates.** The parts do not reach their highs at the same moment, so the high of a ratio cannot be calculated from two bars. Dividing high by high makes the range too narrow for a ratio and too wide for a product. `blendCandles` estimates the range from the ranges of the parts and how closely they moved together over the last 40 bars. On daily candles of 32 ratios, spreads and currency crosses whose real candles were known, ATR(14) was 4 to 7% off on average, and 3 to 14% for a single one; it is least exact when the parts move almost alike. Single stocks and crypto were not measured.
- **High and low differ from a chart that divides high by high.** Open and close are the same.
- **Do not read from them whether a price was reached on one bar.** In a backtest, fixed stops and targets of the default `slTpMode: "close-only"` do not use them. Trailing stops, ATR stops, MFE/MAE, limit and stop orders and `slTpMode: "intraday"` do. `runBacktest` does not open a trade at a price of 0 or below, so do not backtest a spread that crosses zero.
- `highLow` is `"estimated"`, or `"body"` on the first five candles, where high and low only span open and close. `resample` drops the field.
- `volume` is always 0, so volume indicators say nothing here. `mfi` reads 50.
- The parts are joined on `time`, and only bars present in all of them are used. Daily bars stamped at different times of day share none, and the result is empty.
- A wrong high or low in a part widens that one bar; a wrong close also changes the 40 bars after it. `validateCandles` does not report a wick that is too long, so check the parts for one first.
- **Finer bars give closer candles.** With 15-minute or hourly bars of the parts, blend those and pass the result to `resample`.
- For live candles, compute the blended price on every tick and pass it to `createCandleAggregator` with a volume of 0. Estimating a bar that is still forming gives a high that can come down again.

### `analyzeMeanReversion(spreads, maxHalfLife?)`

Analyze mean reversion properties using the AR(1) half-life and the Hurst exponent of the spread.

- `halfLife` is the number of bars for a deviation's size to halve: `-ln(2) / ln|lambda|` for `0 < |lambda| < 1` (a negative `lambda` flips the sign every bar, and the size still halves at that rate: about 6.6 bars at `lambda = -0.9`), `0` for `lambda = 0` and `Infinity` for `|lambda| >= 1`. `isMeanReverting` is `-1 < lambda < 1` with `halfLife < maxHalfLife`.
- `hurstExponent` comes from how the size of the series' changes grows with the horizon (root mean square of `x[t+τ] − x[t]` ∝ `τ^H`, τ = 2…20, fewer for short series): about 0 for a white-noise spread, below 0.5 for a mean-reverting one, about 0.5 for a random walk. Averaged over 500 random walks it is 0.50 at 500 bars, 0.49 at 250, 0.47 at 100 and 0.455 at 60, so short samples read slightly low.

**Returns:** `{ halfLife, lambda, isMeanReverting, hurstExponent }`

### `olsRegression(x, y)`

Ordinary Least Squares regression.

**Returns:** `{ beta, intercept, rSquared, residuals }`

---

## Cross-Asset Correlation

Analyzes correlation dynamics between two assets, including rolling correlation, regime detection, lead-lag relationships, and intermarket divergence.

**Series alignment.** `analyzeCorrelation` joins its two `{ time, value }` series on `time` and uses only the timestamps present in both. `rollingCorrelation`, `pearsonCorrelation`, `spearmanRankCorrelation` and `detectIntermarketDivergence` take arrays already paired bar by bar, and throw if their lengths differ (including `times`). `analyzeLeadLag` takes bare return arrays: when their lengths differ it compares their common trailing window, assuming both share a cadence and end on the same bar.

### `analyzeCorrelation(seriesA, seriesB, options?)`

Full cross-asset correlation analysis.

```typescript
import { analyzeCorrelation } from "trendcraft";

const analysis = analyzeCorrelation(
  candlesSPY.map(c => ({ time: c.time, value: c.close })),
  candlesQQQ.map(c => ({ time: c.time, value: c.close })),
  { window: 60 },
);
console.log(`Average correlation: ${analysis.summary.avgCorrelation}`);
console.log(`Current regime: ${analysis.summary.currentRegime}`);
console.log(`Lead-lag: ${analysis.leadLag.assessment}`);
console.log(`Divergences: ${analysis.divergences.length}`);
```

**Options:**
| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `window` | `number` | `60` | Rolling correlation window |
| `maxLag` | `number` | `10` | Maximum lag for lead-lag analysis |
| `regimeThresholds` | `object` | - | Custom regime thresholds (strongPositive, positive, negative, strongNegative) |
| `divergenceLookback` | `number` | `20` | Lookback for divergence detection |
| `divergenceThreshold` | `number` | `2.0` | Z-score threshold for divergence |

**Returns:** `CorrelationAnalysisResult` with `rollingCorrelation`, `regimes`, `leadLag`, `divergences`, `summary`.

### `rollingCorrelation(returnsA, returnsB, times, window?)`

Calculate rolling Pearson and Spearman correlation between two return series.

**Returns:** `CorrelationPoint[]` with `time`, `pearson`, `spearman`.

### `pearsonCorrelation(x, y)`

Pearson correlation coefficient between two arrays.

**Returns:** `number` (-1 to 1)

### `spearmanRankCorrelation(x, y)`

Spearman rank correlation coefficient between two arrays.

**Returns:** `number` (-1 to 1)

### `detectCorrelationRegimes(correlationSeries, options?)`

Classify each point in a rolling correlation series into regimes: `strong_positive`, `positive`, `neutral`, `negative`, `strong_negative`.

**Returns:** `CorrelationRegimePoint[]` with `time`, `regime`, `correlation`, `regimeDuration`.

### `analyzeLeadLag(returnsA, returnsB, options?)`

Analyze lead-lag relationship using cross-correlation at various lags. Positive optimal lag means A leads B; negative means B leads A.

```typescript
const result = analyzeLeadLag(returnsA, returnsB, { maxLag: 5 });
console.log(`Optimal lag: ${result.optimalLag}`);
```

**Returns:** `LeadLagResult` with `optimalLag`, `crossCorrelation`, `maxCorrelation`, `assessment`.

### `detectIntermarketDivergence(pricesA, pricesB, times, options?)`

Detect intermarket divergences where one asset moves up while a correlated asset moves down. Uses z-score of the rolling return spread.

**Returns:** `DivergencePoint[]` with `time`, `type` (`'bullish'` | `'bearish'`), `returnA`, `returnB`, `returnSpread`, `significance`.

---

## Live Streaming & Series Metadata

Infrastructure for real-time candle/indicator processing and for attaching domain metadata to indicator output. All symbols are optional — the library works end-to-end without touching them.

### `createLiveCandle(options, fromState?)`

Unified tick/candle aggregator with pluggable incremental indicators and an event bus. Supports both **tick mode** (aggregates raw trades) and **candle mode** (accepts pre-formed candles). State is fully serializable via `getState()` / `fromState`.

```typescript
import { createLiveCandle, incremental } from "trendcraft";

const live = createLiveCandle({
  intervalMs: 60_000,
  indicators: [
    { name: "sma20", create: (s) => incremental.createSma({ period: 20 }, incremental.restoreState(s)) },
    { name: "rsi14", create: (s) => incremental.createRsi({ period: 14 }, incremental.restoreState(s)) },
  ],
  history: historicalCandles,
  maxHistory: 500,
});

live.on("tick", ({ candle, snapshot, isNewCandle }) => updateChart(candle, snapshot));
live.on("candleComplete", ({ candle, snapshot }) => {
  console.log("Closed:", candle.close, "SMA20:", snapshot.sma20);
});

// Tick mode
ws.on("trade", (t) => live.addTick(t));

// Candle mode
live.addCandle(formedCandle);
live.addCandle(partialCandle, { partial: true });
```

**Options:**

| Option | Type | Description |
|---|---|---|
| `intervalMs` | `number?` | Candle interval in ms. Required for tick mode; omit for candle mode. |
| `indicators` | `{ name: string; create: LiveIndicatorFactory; state?: unknown }[]?` | Initial indicators to register (can also add dynamically via `addIndicator`). |
| `history` | `NormalizedCandle[]?` | Historical candles used only for context (not emitted). A new indicator is warmed up with them and the completed candles; its factory is called as `create(undefined, candles)` first, so an indicator can settle a setting from them (Pivot Points' `period: 'auto'`). |
| `maxHistory` | `number?` | Cap on the number of completed candles kept in memory. Once older ones are dropped, an indicator added later with `addIndicator` warms up from the kept candles only, without `history`: a cumulative indicator such as OBV starts from there, and one whose lookback is longer than `maxHistory` gives `null` until enough new candles arrive. |

**Methods:**

| Method | Description |
|---|---|
| `addTick(trade)` | Feed a trade tick (tick mode). A trade from a period already completed (including the period of the last `history` candle) is ignored. |
| `addCandle(candle, opts?)` | Feed a candle. `opts.partial = true` for forming candles. A candle whose time is not later than the last completed one (or the last `history` candle) is ignored, so a resent candle does not advance the indicators twice, and so is a partial candle earlier than the forming one. `getState().ignoredInputs` counts the ignored candles and trades. The last `history` candle counts as completed: if it is still forming, pass `history` without it, or its later updates (partial or confirmed) are ignored. |
| `addIndicator(name, create, state?)` | Register an indicator factory after construction. |
| `removeIndicator(name)` | Remove an indicator. |
| `getIndicator(name)` | Latest value for a single named indicator. |
| `snapshot` | Readonly getter — snapshot of all indicator latest values (keyed by registered name). |
| `completedCandles` | Readonly array of closed candles since start. |
| `candle` | Readonly — the in-progress (forming) candle, or `null`. |
| `on(event, handler)` | Subscribe to events (`tick`, `candleComplete`). Returns an unsubscribe function (there is no separate `off`). |
| `flush()` | Force-complete the forming candle (tick mode); returns it or `null`. |
| `getState()` | Serialize state (aggregator + indicators + completed candles). |
| `dispose()` | Clear all listeners and internal references. |

### `livePresets`

A registry of 84 incremental indicator presets bundling factory + metadata + default params + snapshot-name convention. Usable by any consumer that wants to register indicators by string id with zero config (UI forms, renderers, screeners, etc.).

```typescript
import { livePresets } from "trendcraft";

const sma = livePresets.sma;
// {
//   meta: { kind: 'sma', label: 'SMA', overlay: true, ... },
//   defaultParams: { period: 20 },
//   snapshotName: (p) => `sma_${p.source ?? "close"}_${p.period ?? 20}`,  // → "sma_close_20"
//   createFactory: (params) => (fromState) => IncrementalIndicator,
// }

// Instantiate an indicator from the registry
const factory = sma.createFactory({ period: 50 });
const rsiIndicator = factory(undefined); // no prior state
```

**Entry shape (`LivePreset`):**

| Field | Type | Description |
|---|---|---|
| `meta` | `SeriesMeta` | Rendering metadata (kind, label, overlay, yRange, referenceLines). |
| `defaultParams` | `Record<string, unknown>` | Default parameters when user passes `{}`. |
| `snapshotName` | `string \| (params) => string` | Snapshot key (fixed string or derived from params; e.g. sma → `"sma_close_20"`, ema → `"ema20"`). |
| `createFactory` | `(params) => LiveIndicatorFactory` | Build the incremental factory closed over the given params. |

### `indicatorPresets`

Extends `livePresets` with batch `compute(candles, params)` functions, giving a single registry that supports both static (snapshot-at-a-time) and streaming (bar-by-bar) modes. 105 entries.

```typescript
import { indicatorPresets } from "trendcraft";

const rsi = indicatorPresets.rsi;

// Static mode — one-shot computation. `compute` is optional in the entry
// type; every built-in entry defines it.
const series = rsi.compute!(candles, { period: 14 });

// Streaming mode — `createFactory` is absent on batch-only entries, so use
// an optional call (or check for its presence first).
const factory = rsi.createFactory?.({ period: 14 });
```

**Entry shape (`IndicatorPreset` extends `LivePreset`):**

| Field | Type | Description |
|---|---|---|
| ...all `LivePreset` fields | — | — |
| `compute?` | `(candles, params) => Series<T>` | Batch compute for static mode (optional). |
| `createFactory?` | `(params) => LiveIndicatorFactory` | Incremental factory for streaming mode (optional). |
| `category` | `IndicatorCategory?` | Grouping hint for UI. Values are capitalized: `"Moving Averages"`, `"Momentum"`, `"Volatility"`, `"Trend"`, `"Volume"`, `"Price"`, `"Wyckoff"`, `"Adaptive"`, `"Session"`, `"SMC"`, `"Filter"`. |
| `paramSchema` | `ParamSchema[]?` | Array of per-parameter schemas for automatic UI form generation. |

At least one of `compute` or `createFactory` is always defined. All 105 entries have `compute`; 26 batch-only entries (e.g. `zigzag`, `heikinAshi`, `swingPoints`, `orderBlock`, `dpo`, `adaptiveRsi`) have no `createFactory` — check for its presence before using streaming mode.

### `tagSeries` / `SeriesMeta`

Attach domain metadata to any `Series<T>` via a `__meta` property. Every built-in indicator already tags its output. Use `tagSeries` on your own indicators if you want downstream consumers (renderers, UI generators, etc.) to pick up the same conventions.

```typescript
import { tagSeries, rsi, type SeriesMeta, type TaggedSeries } from "trendcraft";

const r = rsi(candles, { period: 14 });
// Indicator signatures are typed as Series<T>; cast to TaggedSeries<T> to read
// the runtime-attached metadata.
(r as TaggedSeries<number | null>).__meta;
// {
//   kind: "rsi",
//   label: "RSI(14)",
//   overlay: false,
//   yRange: [0, 100],
//   referenceLines: [30, 70],
// }

const myCustom = tagSeries(myData, {
  label: "Custom Score",
  overlay: false,
  yRange: [0, 1],
  referenceLines: [0.5],
});
```

**`SeriesMeta` fields:**

| Field | Type | Description |
|---|---|---|
| `kind` | `string?` | Parameter-independent identifier (e.g. `"sma"`, `"rsi"`, `"macd"`). Matches `indicatorPresets` keys. Use for identity matching. |
| `label` | `string` | Display label, typically parameterized (e.g. `"SMA(20)"`, `"MACD(12, 26, 9)"`). Changes with parameter values. |
| `overlay` | `boolean` | `true` = share the price scale (overlay on main pane). `false` = needs its own scale (sub-pane). |
| `yRange` | `[min, max]?` | Fixed Y-axis range (e.g. `[0, 100]` for oscillators). |
| `referenceLines` | `number[]?` | Horizontal reference line values (e.g. `[30, 70]` for RSI). |
| `lineLabels` | `string[]?` | Names of the lines of a value that is a list of lines, in the list's order (EMA Ribbon: `["EMA 8", "EMA 13", ...]`). |

A renderer may translate `overlay` to pane placement and `yRange` to an axis config; non-rendering consumers can ignore the metadata entirely.

---

## Types

### Candle Types

```typescript
// Input candle (flexible)
interface Candle {
  time: number | string;  // epoch seconds/ms/µs number, or ISO date string
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

// Normalized candle
interface NormalizedCandle {
  time: number;  // Unix timestamp (ms)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}
```

### Indicator Types

```typescript
interface IndicatorValue<T> {
  time: number;
  value: T;
}

type Series<T> = IndicatorValue<T>[];

type PriceSource = 'open' | 'high' | 'low' | 'close' | 'hl2' | 'hlc3' | 'ohlc4' | 'volume';
```

### Signal Types

```typescript
type SignalType = 'buy' | 'sell' | 'hold';

interface Signal {
  time: number;
  type: SignalType;
  name: string;
  confidence?: number;
  metadata?: Record<string, unknown>;
}
```

---

## Error Handling Guide

TrendCraft provides two approaches for error handling:

### Throw Version (Default)

All indicator functions throw on invalid parameters. Use `try/catch` for error handling:

```typescript
import { rsi, sma } from "trendcraft";

try {
  const result = rsi(candles, { period: 14 });
} catch (error) {
  // `error` is `unknown` under strict settings — narrow before use
  console.error((error as Error).message);
}
```

Best for: Internal calculations, performance-critical paths, scripts.

### Safe Version (Result-returning)

Every indicator has a Safe counterpart accessible via the `safe` namespace.
These return `Result<T>` instead of throwing:

```typescript
import { safe } from "trendcraft";

const result = safe.rsiSafe(candles, { period: 14 });
if (result.ok) {
  console.log(result.value); // Series<number | null>
} else {
  console.error(result.error.code);    // "INDICATOR_ERROR"
  console.error(result.error.message); // Human-readable message
}
```

Best for: User-facing applications, pipelines with fallback logic, batch processing.

### toResult Utility

Wrap any throwing function into a Result:

```typescript
import { toResult } from "trendcraft";

const result = toResult(() => someThrowingFunction(), "INDICATOR_ERROR");
```

### Error Codes

| Code | Description |
|------|-------------|
| `INDICATOR_ERROR` | Indicator computation failure (invalid parameters, etc.) |
| `INVALID_PARAMETER` | Invalid parameter value |
| `INSUFFICIENT_DATA` | Not enough data points |
| `NO_DATA` | Empty input data |
| `COMPUTATION_FAILED` | General computation failure |
| `OPTIMIZATION_FAILED` | Optimization process failure |
| `BACKTEST_FAILED` | Backtest execution failure |
| `SCREENING_FAILED` | Screening process failure |

### Recommendation

- **Library consumers**: Prefer Safe versions for robustness

---

## Wyckoff Analysis (VSA + Phase Detection)

### `vsa(candles, options?)`

Volume Spread Analysis — classifies each bar by the relationship between volume, spread, and close position.

```typescript
import { vsa } from "trendcraft";

const vsaBars = vsa(candles, { volumeMaPeriod: 20, atrPeriod: 14 });
const last = vsaBars[vsaBars.length - 1].value;
// last.barType: 'noSupply' | 'noDemand' | 'stoppingVolume' | 'climacticAction'
//             | 'test' | 'upthrust' | 'spring' | 'absorption'
//             | 'effortUp' | 'effortDown' | 'normal'
// last.spreadRelative: number (1.0 = average)
// last.closePosition: number (0 = low, 1 = high)
// last.volumeRelative: number (1.0 = average)
// last.isEffortDivergence: boolean
```

| Option | Default | Description |
|--------|---------|-------------|
| `volumeMaPeriod` | `20` | Volume MA period |
| `atrPeriod` | `14` | ATR period for spread normalization |
| `highVolumeThreshold` | `1.5` | Relative volume threshold for "high" |
| `lowVolumeThreshold` | `0.7` | Relative volume threshold for "low" |
| `wideSpreadThreshold` | `1.2` | Relative spread threshold for "wide" |
| `narrowSpreadThreshold` | `0.7` | Relative spread threshold for "narrow" |

### `wyckoffPhases(candles, options?)`

Wyckoff Phase Detection — identifies accumulation/distribution phases and schematic events using a state machine driven by VSA, swing points, and BOS/CHoCH.

```typescript
import { wyckoffPhases } from "trendcraft";

const phases = wyckoffPhases(candles, { swingPeriod: 5, minRangeBars: 20 });
const last = phases[phases.length - 1].value;
// last.phase: 'accumulation' | 'markup' | 'distribution' | 'markdown' | 'unknown'
// last.event: 'PS' | 'SC' | 'AR' | 'ST' | 'spring' | 'SOS' | 'LPS' | ... | null
// last.confidence: 0-100
// last.eventsDetected: WyckoffEvent[]
// last.rangeHigh / last.rangeLow: range boundaries
```

| Option | Default | Description |
|--------|---------|-------------|
| `swingPeriod` | `5` | Swing point detection period |
| `minRangeBars` | `20` | Minimum bars for a trading range |
| `atrPeriod` | `14` | ATR period |
| `rangeBreakBars` | `5` | Consecutive closes outside the range that end it |
| `volumeMaPeriod` | `20` | Volume MA period |
| `rangeTolerance` | `0.5` | ATR multiplier for range boundary tolerance |

---

## Meta-Strategy

Equity curve trading and strategy rotation.

### `applyEquityCurveFilter(result, options?)`

Filters a backtest result by analyzing the equity curve health. Skips or reduces trades when the equity is below its MA, in excessive drawdown, or has low win rate.

```typescript
import { runBacktest, applyEquityCurveFilter } from "trendcraft";

const result = runBacktest(candles, entry, exit, { capital: 100000 });
const analysis = applyEquityCurveFilter(result, {
  type: 'ma',
  maPeriod: 10,
  filteredSizeFactor: 0, // 0 = skip, 0.5 = half size
});
console.log(analysis.tradesSkipped);
console.log(analysis.improvement.maxDrawdown); // positive = improvement
```

| Option | Default | Description |
|--------|---------|-------------|
| `type` | `'ma'` | Filter type: `'ma'`, `'drawdown'`, `'winRate'`, `'combined'` |
| `maPeriod` | `20` | MA period (in trades) |
| `maType` | `'sma'` | `'sma'` or `'ema'` |
| `maxDrawdown` | `15` | Max drawdown threshold (percent, 15 = 15%) for pause |
| `winRateWindow` | `20` | Rolling window for win rate |
| `minWinRate` | `40` | Minimum win rate (percent, 40 = 40%) to continue |
| `filteredSizeFactor` | `0` | Size factor when filtered (0 = skip) |

`analysis.filtered` is rebuilt from the kept trades and has no bar timeline. Its `maxDrawdown`, `sharpeRatio`, `sortinoRatio` and `calmarRatio` are therefore measured trade by trade, while `result` measures them from per-bar equity. Its `drawdownPeriods` is empty and `equityCurve` is absent. Do not compare those fields with `result` / `analysis.original` directly. Use `analysis.improvement`, which measures both sides trade by trade (positive = better on every field), so a filter that skips nothing shows 0 throughout.

The health checks read the strategy's own equity curve — every trade at full size, including the ones the filter declines, reconstructed from `result.trades` (one point per trade; the mark-to-market `result.equityCurve` is not used) — never the filtered curve. A drawdown or MA pause therefore ends as soon as the strategy itself recovers, and `filteredSizeFactor` only changes the size of a filtered trade, not which trades are filtered.

### `equityCurveHealth(result, options?)`

Assess the current health of a strategy's equity curve.

```typescript
import { equityCurveHealth } from "trendcraft";

const health = equityCurveHealth(result, { maPeriod: 10 });
// health.aboveMa: boolean
// health.currentDrawdown: 0-100 (percent, matching BacktestResult.maxDrawdown)
// health.rollingWinRate: 0-100 (percent, matching BacktestResult.winRate)
// health.healthScore: 0-100
```

### `rotateStrategies(results, options?)`

Rank multiple strategies by recent performance and allocate capital.

```typescript
import { rotateStrategies } from "trendcraft";

const rotation = rotateStrategies([resultA, resultB, resultC], {
  lookbackTrades: 20,
  rankingMetric: 'returnPercent',
  allocationMethod: 'proportional',
});
// rotation.allocations: [{ strategyIndex, weight, metricValue }]
// rotation.rankings: [bestIdx, ..., worstIdx]
```

| Option | Default | Description |
|--------|---------|-------------|
| `lookbackTrades` | `20` | Recent trades for ranking (positive integer) |
| `rankingMetric` | `'returnPercent'` | `'returnPercent'`, `'sharpeRatio'`, `'profitFactor'`, `'winRate'` |
| `maxActiveStrategies` | all | Max strategies to allocate to (positive integer) |
| `minAllocation` | `0.05` | Minimum allocation per strategy, in `[0, 1]` |
| `allocationMethod` | `'proportional'` | `'equal'`, `'proportional'`, `'topN'` |

Weights are always finite, within `[0, 1]`, and sum to 1. A value outside the ranges above throws. A `profitFactor` with no losing trade in the lookback is `Infinity`; under `'proportional'` such a strategy takes the whole allocation (several share it equally) and its `metricValue` is reported as `Infinity`, which JSON serializes as `null`. Every strategy within `maxActiveStrategies` keeps a row in `allocations`, at `weight: 0` when it receives nothing; `activeCount` counts the rows with `weight > 0`.

---

## Risk Analytics

VaR / CVaR, risk parity, correlation-adjusted sizing, and drawdown analysis.

### `calculateVaR(returns, options?)`

Calculate Value at Risk and Conditional VaR (Expected Shortfall).

```typescript
import { calculateVaR } from "trendcraft";

const result = calculateVaR(dailyReturns, {
  confidence: 0.95,
  method: 'historical', // 'historical' | 'parametric' | 'cornishFisher'
});
// result.var: 0.025 (2.5% potential loss)
// result.cvar: 0.035 (3.5% average loss beyond VaR)
// result.skewness, result.kurtosis
```

| Option | Default | Description |
|--------|---------|-------------|
| `confidence` | `0.95` | Confidence level |
| `method` | `'historical'` | `'historical'`, `'parametric'`, `'cornishFisher'` |

### `rollingVaR(returns, options?)`

Rolling window VaR/CVaR calculation.

```typescript
import { rollingVaR } from "trendcraft";

const rolling = rollingVaR(dailyReturns, { window: 60, confidence: 0.95 });
// rolling[i]: { var: number, cvar: number }
```

### `riskParityAllocation(returnsSeries, options?)`

Calculate risk parity allocation weights that equalize risk contribution across assets.

Return series must be oldest-first, at the same cadence, and end at the same time.
Assets with different history lengths are aligned on their common **trailing**
(most recent) window. That window is set by the shortest history and applies to
every pair, so one asset with a short history shortens the estimate for all of
them. Throws if the shared window is shorter than two observations, or if the
covariance matrix comes out non-finite; an empty `returnsSeries` yields an empty
allocation.

```typescript
import { riskParityAllocation } from "trendcraft";

const result = riskParityAllocation({
  SPY: spyReturns,
  TLT: tltReturns,
  GLD: gldReturns,
});
// result.weights: { SPY: 0.20, TLT: 0.45, GLD: 0.35 }
// result.riskContributions: approximately equal
// result.portfolioVolatility: number
// result.correlationMatrix: number[][]
```

### `correlationAdjustedSize(currentReturns, portfolioReturns, options)`

Adjust position size based on correlation with existing portfolio holdings.

Return series must be oldest-first, at the same cadence, and end at the same time.
Each holding is compared with the asset being sized over the **trailing** window
the two share; holdings whose shared window is shorter than two observations are
left out of the average rather than counted as uncorrelated. Unlike
`riskParityAllocation` the window is per-pair, so a thin holding does not shorten
the others.

```typescript
import { correlationAdjustedSize } from "trendcraft";

const result = correlationAdjustedSize(stockReturns, [pos1Returns, pos2Returns], {
  baseSize: 10000,
  lowCorrelationThreshold: 0.3,
  highCorrelationThreshold: 0.7,
  minSizeFactor: 0.25,
});
// result.adjustedSize: 7500
// result.sizeFactor: 0.75
// result.averageCorrelation: 0.5
```

---

### `drawdownDistribution(drawdownDepths, numBins?)`

Histogram of drawdown depths you have already measured (positive percentages, e.g. from an equity curve) in `numBins` equal-width bins (default `10`), with the median and the 95th / 99th percentiles. Empty input gives no bins and zero statistics. When every depth is the same, the bins are all the zero-width range at that depth, with every count in the first. `numBins` must be a positive integer and every depth a finite number; it throws otherwise.

```typescript
import { drawdownDistribution } from "trendcraft";

const dist = drawdownDistribution([2, 5, 8, 3, 12, 1, 7, 4, 15, 6], 5);
// dist.bins: [{ rangeStart, rangeEnd, count, frequency }, ...] (5 equal-width bins)
// dist.median, dist.percentile95, dist.percentile99
```

### `conditionalDrawdown(returns, drawdownDepths, volatilities)`

Drawdown depth split by market condition at each bar: high vs low volatility (against the median volatility) and trending vs ranging (absolute return against its median). Both medians are taken over all bars; bars with a depth of `0` are then left out of the statistics. The three arrays are matched by index and must have the same length; it throws otherwise.

```typescript
import { conditionalDrawdown } from "trendcraft";

const returns = [0.01, -0.02, 0.005, -0.015, 0.02];
const depths = [0, 2, 1.5, 3, 0];
const vols = [0.01, 0.02, 0.015, 0.025, 0.012];
const result = conditionalDrawdown(returns, depths, vols);
// result.highVolatility: { avgDepth, count, maxDepth }
// result.lowVolatility, result.trending, result.ranging: same shape
```

### `estimateRecoveryTime(currentDrawdown, historicalDrawdowns)`

Estimate how many bars a drawdown of `currentDrawdown` % takes to recover, from past drawdowns and their recovery times. Past drawdowns within ±50% of the current depth are averaged, with confidence growing to `1` at five matches; with no match, all of them are averaged and scaled by depth, at half the confidence. A `currentDrawdown` of `0` or less, or an empty history, gives `{ estimatedBars: 0, confidence: 0, historicalRecoveries: [] }`.

```typescript
import { estimateRecoveryTime } from "trendcraft";

const est = estimateRecoveryTime(11, [
  { depth: 10, recoveryBars: 20 },
  { depth: 12, recoveryBars: 25 },
  { depth: 8, recoveryBars: 15 },
]);
// est.estimatedBars: 20, est.confidence: 0.6, est.historicalRecoveries: [20, 25, 15]
```

### `ulcerPerformanceIndex(equityCurve, riskFreeRate?, annualizationOpts?)`

Annualized excess return per unit of the Ulcer Index, the root mean square of the percentage drawdowns from the running peak. It penalizes deep or long drawdowns, not volatility as a whole. `riskFreeRate` is annual (default `0`); the return is annualized with `annualizationOpts` (see [Trading Calendar](#trading-calendar); 252 bars per year by default). Returns `0` for fewer than two points or a curve with no drawdown. `riskFreeRate` must be a finite number greater than -1 and the annualization a finite positive number; it throws otherwise, even for those inputs.

```typescript
import { ulcerPerformanceIndex } from "trendcraft";

const upi = ulcerPerformanceIndex([100, 102, 99, 101, 105, 103, 108], 0.02);
// With a non-daily bar frequency, pass how many bars make a year
const upiHourly = ulcerPerformanceIndex([100, 102, 99, 101, 105, 103, 108], 0.02, {
  periodsPerYear: 252 * 7,
});
```

---

## Wyckoff / VSA

### `vsa(candles, options?)`

Volume Spread Analysis — classifies each bar based on the relationship between spread (range), close position within the bar, and relative volume.

```typescript
import { vsa } from "trendcraft";

const result = vsa(candles, {
  volumeMaPeriod: 20,
  atrPeriod: 14,
  highVolumeThreshold: 1.5,
  lowVolumeThreshold: 0.7,
  wideSpreadThreshold: 1.2,
  narrowSpreadThreshold: 0.7,
});
// result[]: { time, value: { barType, spreadRelative, closePosition, volumeRelative, isEffortDivergence } }
```

| Option | Default | Description |
|--------|---------|-------------|
| `volumeMaPeriod` | `20` | Period for volume moving average |
| `atrPeriod` | `14` | Period for ATR (spread normalization) |
| `highVolumeThreshold` | `1.5` | Volume ratio above this = high volume |
| `lowVolumeThreshold` | `0.7` | Volume ratio below this = low volume |
| `wideSpreadThreshold` | `1.2` | Spread ratio above this = wide spread |
| `narrowSpreadThreshold` | `0.7` | Spread ratio below this = narrow spread |

**Bar types:** `noSupply`, `noDemand`, `stoppingVolume`, `climacticAction`, `test`, `upthrust`, `spring`, `absorption`, `effortUp`, `effortDown`, `normal`.

Returns `Series<VsaValue>`.

### `wyckoffPhases(candles, options?)`

Wyckoff Phase Detection — identifies market phases and key events within accumulation/distribution cycles.

```typescript
import { wyckoffPhases } from "trendcraft";

const phases = wyckoffPhases(candles, {
  swingPeriod: 5,
  minRangeBars: 20,
  atrPeriod: 14,
  volumeMaPeriod: 20,
  rangeTolerance: 0.5,
});
// phases[]: { time, value: { phase, subPhase, event, confidence, rangeHigh, rangeLow, eventsDetected } }
```

| Option | Default | Description |
|--------|---------|-------------|
| `swingPeriod` | `5` | Swing point detection lookback |
| `minRangeBars` | `20` | Minimum bars for range detection |
| `atrPeriod` | `14` | ATR period for range tolerance |
| `volumeMaPeriod` | `20` | Volume MA period |
| `rangeTolerance` | `0.5` | Range boundary tolerance (ATR multiplier) |
| `rangeBreakBars` | `5` | Consecutive closes outside an accumulation or distribution range that end it |

**Phases:** `accumulation`, `markup`, `distribution`, `markdown`, `unknown`.

**Events:** `PS` (Preliminary Supply/Support), `SC` (Selling Climax), `AR` (Automatic Rally), `ST` (Secondary Test), `spring`, `test`, `SOS` (Sign of Strength), `LPS` (Last Point of Support), `BU` (Back-Up), `PSY` (Preliminary Supply), `BC` (Buying Climax), `SOW` (Sign of Weakness), `LPSY`, `UT` (Upthrust), `UTAD`.

A `test` can come after a `spring`: once price has rallied off the spring (a close above the spring bar's high), a later bar that returns toward the range low, holds above the spring low and trades less volume than the spring. A `UTAD` can be followed by a `test` in the same way: once price has declined off it (a close below the UTAD bar's low), a later bar that returns toward the range high, stays below the UTAD high and trades less volume than the UTAD. A spring comes back into the range quickly; when price instead closes below an accumulation range (or above a distribution range) for `rangeBreakBars` bars in a row, the range is treated as broken and the phase returns to `unknown`.

Returns `Series<WyckoffValue>`.

---

## Harmonic Pattern Detection

### `detectHarmonicPatterns(candles, options?)`

Detects XABCD harmonic patterns using Fibonacci ratio validation. Supports Gartley, Butterfly, Bat, Crab, and Shark patterns in both bullish and bearish variants.

```typescript
import { detectHarmonicPatterns } from "trendcraft";

const patterns = detectHarmonicPatterns(candles, {
  swingLookback: 5,
  tolerance: 0.05,
  minSwingPoints: 50,
  patterns: ["gartley", "butterfly", "bat", "crab", "shark"],
});
// patterns[]: PatternSignal with type, confidence, pattern.keyPoints (X, A, B, C, D), target, stopLoss
```

| Option | Default | Description |
|--------|---------|-------------|
| `swingLookback` | `5` | Swing point detection period |
| `tolerance` | `0.05` | Fibonacci ratio matching tolerance (5%) |
| `minSwingPoints` | `50` | Minimum number of swing points to scan for XABCD windows |
| `patterns` | all | Pattern types to detect |

**Pattern types:** `gartley_bullish`, `gartley_bearish`, `butterfly_bullish`, `butterfly_bearish`, `bat_bullish`, `bat_bearish`, `crab_bullish`, `crab_bearish`, `shark_bullish`, `shark_bearish`.

Returns `PatternSignal[]` with `confidence` (0-100), `confirmed`, `pattern.target`, `pattern.stopLoss`, `pattern.keyPoints` (X, A, B, C, D points).

---

## GARCH Volatility

### `garch(returns, options?)`

GARCH(1,1) volatility model — estimates conditional variance time series via Maximum Likelihood Estimation. Useful for volatility forecasting and risk management.

```typescript
import { garch, returns } from "trendcraft";

const dailyReturns = returns(candles).map((s) => s.value ?? 0);
const result = garch(dailyReturns, {
  p: 1,
  q: 1,
  maxIterations: 100,
  tolerance: 1e-6,
});
// result.volatilityForecast — next period annualized volatility (%)
// result.conditionalVariance — Series<number> time series
// result.params — { omega, alpha, beta }
// result.logLikelihood — model fit quality
// result.converged — whether optimization converged
```

| Option | Default | Description |
|--------|---------|-------------|
| `p` | `1` | GARCH lag order — reserved for future use; only `1` is currently supported (any other value throws) |
| `q` | `1` | ARCH lag order — reserved for future use; only `1` is currently supported (any other value throws) |
| `maxIterations` | `100` | Max MLE iterations |
| `tolerance` | `1e-6` | Convergence tolerance |

Returns `GarchResult`.

### `ewmaVolatility(returns, options?)`

EWMA (Exponentially Weighted Moving Average) volatility — RiskMetrics standard method for real-time volatility estimation.

```typescript
import { ewmaVolatility } from "trendcraft";

const vol = ewmaVolatility(dailyReturns, { lambda: 0.94 });
// vol: Series<number> (annualized volatility %, one point per return)
```

| Option | Default | Description |
|--------|---------|-------------|
| `lambda` | `0.94` | Decay factor (RiskMetrics standard) |
| `calendar` | `US_EQUITY_CALENDAR` | Trading calendar preset for annualization |
| `periodsPerYear` | `252` | Override annualization (used only when `calendar` is not provided; `calendar` wins if both are set) |

Returns `Series<number>` (annualized volatility, percent).

### `ewmaVolatilityFromCandles(candles, options?)`

Candle-shaped wrapper around `ewmaVolatility`. Computes log returns internally and aligns each output point to a candle's `time`, so the result composes with other candle-based indicators on the same timeline. The first candle has no preceding return and is omitted from the output (length is `candles.length - 1`).

```typescript
import { ewmaVolatilityFromCandles, JPX_CALENDAR } from "trendcraft";

const vol = ewmaVolatilityFromCandles(candles, {
  lambda: 0.94,
  source: "close",
  calendar: JPX_CALENDAR,
});
// vol[i].time === candles[i + 1].time
```

| Option | Default | Description |
|--------|---------|-------------|
| `lambda` | `0.94` | Decay factor (RiskMetrics standard) |
| `source` | `"close"` | Price source for log returns (`"close" \| "hl2" \| "hlc3" \| "ohlc4"` etc.) |
| `calendar` | `US_EQUITY_CALENDAR` | Trading calendar preset for annualization |
| `periodsPerYear` | `252` | Override annualization |

Returns `Series<number>` (annualized volatility, percent), aligned to candle times.

---

## Trading Calendar

Market-specific annualization helpers. Calendar presets carry only `name` and `tradingDaysPerYear`; they do not ship holiday tables. If you need bar-level holiday gap detection, attach your own `isTradingDay(date)` predicate.

```typescript
import {
  US_EQUITY_CALENDAR, // 252
  JPX_CALENDAR,        // 245
  HKEX_CALENDAR,       // 247
  CRYPTO_CALENDAR,     // 365
  FX_CALENDAR,         // 260
  annualizationFactor,
  stressTest,
  PRESET_SCENARIOS,
} from "trendcraft";

// Sharpe on a Japanese-equity strategy uses 245 bars/year
const result = stressTest(dailyReturns, PRESET_SCENARIOS.covidCrash2020, 100_000, {
  calendar: JPX_CALENDAR,
});

// Single source of truth — sqrt(N) for vol, N for return-exponent
const N = annualizationFactor({ calendar: JPX_CALENDAR }); // 245
```

The `AnnualizationOptions` bag (`{ calendar?, periodsPerYear? }`) is accepted by:
`calculateMetricsFromReturns`, `stressTest`, `runAllStressTests`, `ulcerPerformanceIndex`, `garch`, `ewmaVolatility`, `ewmaVolatilityFromCandles`, `volatilityRegime`. Defaults are unchanged from prior versions.

`calculateRuntimeMetrics` accepts `calendar` but not `periodsPerYear`; use its legacy `annualizationFactor: number` field for a raw bars-per-year override (`calendar` wins when both are set).

---

## Pareto Multi-Objective Optimization (NSGA-II)

### `paretoOptimization(candles, strategyFactory, paramRanges, options)`

NSGA-II multi-objective optimization — finds Pareto-optimal parameter sets that balance competing objectives (e.g., maximize Sharpe ratio while minimizing drawdown). Uses fast non-dominated sorting and crowding distance for diversity.

```typescript
import { paretoOptimization, param, constraint, summarizeParetoResult, goldenCrossCondition, deadCrossCondition } from "trendcraft";

const result = paretoOptimization(
  candles,
  (params) => ({
    entry: goldenCrossCondition(params.short, params.long),
    exit: deadCrossCondition(params.short, params.long),
  }),
  [param("short", 5, 20, 5), param("long", 25, 100, 25)],
  {
    objectives: [
      { metric: "sharpe", direction: "maximize" },
      { metric: "maxDrawdown", direction: "minimize" },
    ],
    constraints: [constraint("winRate", ">=", 35)],
    maxCombinations: 10000,
  },
);
// result.paretoFront — non-dominated solutions on the efficient frontier
// result.allResults — all evaluated combinations
// result.totalCombinations, result.validCombinations

console.log(summarizeParetoResult(result));
```

| Option | Default | Description |
|--------|---------|-------------|
| `objectives` | required | 2-4 objectives with metric and direction |
| `constraints` | `[]` | Metric constraints |
| `maxCombinations` | `10000` | Maximum parameter combinations to evaluate |
| `progressCallback` | - | Progress reporting callback |

**Available metrics:** `sharpe`, `calmar`, `mar`, `profitFactor`, `recoveryFactor`, `returns`, `winRate`, `tradeCount`, `maxDrawdown`.

Returns `ParetoResult` with `paretoFront: ParetoResultEntry[]` (each with `frontIndex`, `crowdingDistance`).

**Helper functions:**
- `fastNonDominatedSort(entries, objectives)` — NSGA-II non-dominated sorting
- `crowdingDistance(entries, frontIndices, objectives)` — Crowding distance calculation
- `summarizeParetoResult(result)` — Human-readable summary string

---

## Backtest Realism

### `calculateDynamicSlippage(model, candle, atr?)`

Calculate context-aware slippage based on market conditions. Supports multiple models for realistic backtest simulation.

```typescript
import { runBacktest, calculateDynamicSlippage } from "trendcraft";

// Use in backtest options
const result = runBacktest(candles, entry, exit, {
  capital: 1000000,
  slippageModel: {
    type: "composite",
    atrMultiplier: 0.1,
    impactCoeff: 0.1,
    volatilityWeight: 0.7,
  },
});

// Standalone usage
const slippage = calculateDynamicSlippage(
  { type: "volatility", atrMultiplier: 0.1 },
  candle,
  atrValue,
);
```

**Slippage model types:**

| Type | Parameters | Description |
|------|-----------|-------------|
| `fixed` | `percent` | Fixed percentage slippage |
| `volatility` | `atrMultiplier` | ATR-proportional slippage (wider in volatile markets) |
| `volume` | `impactCoeff` | Market impact based on volume |
| `composite` | `atrMultiplier`, `impactCoeff`, `volatilityWeight?` | Combined volatility + volume model |

`runBacktest()` takes the volatility from the bar before the fill (its ATR divided by its close), since a fill at the open or within the bar cannot know that bar's range; a fill at the close follows the same rule. The volume is that of the fill bar. Without an ATR yet, the volatility part is 0. The ATR period is 14, or that of `atrRisk` or `atrTrailingStop` when set.

### `resolveSlippageModel(slippage?, model?)`

Resolves a `SlippageModel` from either a fixed percentage or a model config. Returns `SlippageModel | undefined`.

---

## Stress Testing

### `stressTest(returns, scenario, initialCapital?, annualizationOpts?)`

Test strategy resilience against a single stress scenario. Applies synthetic shocks to the return series and measures impact on key metrics.

```typescript
import { stressTest, runAllStressTests, PRESET_SCENARIOS } from "trendcraft";

const result = stressTest(dailyReturns, PRESET_SCENARIOS.lehman2008, 1_000_000);
// result.scenario — scenario name
// result.originalMetrics — { totalReturn, maxDrawdown, sharpe }
// result.stressedMetrics — { totalReturn, maxDrawdown, sharpe }
// result.worstCase — { drawdown, duration, recoveryDays, recovered }
//   recoveryDays — bars from the trough back to the peak that drawdown started
//   from. When `recovered` is false the curve never regained that level and
//   recoveryDays is the bars from the trough to the end of the sample.
//   Drawdowns of equal depth are reported earliest-first, and bars spent flat
//   at the trough count toward recoveryDays.
// result.survivalRate — 1.0 if stressed equity never falls to/below zero, 0.0 otherwise (binary survive/ruin flag)
// result.capitalAtRisk — capital at risk amount
// result.stressedVaR, result.stressedCVaR
```

### `runAllStressTests(returns, initialCapital?, annualizationOpts?)`

Run all preset stress scenarios at once.

```typescript
const summary = runAllStressTests(dailyReturns, 1_000_000);
// summary.results — StressTestResult[] for each scenario
// summary.worstScenario — name of the worst-performing scenario
// summary.overallSurvivalRate — proportion of scenarios that survived (mean of the binary per-scenario survivalRate values)
// summary.maxStressedDrawdown — maximum drawdown across all scenarios
```

### `generateShockedReturns(baseReturns, shock)`

Generate a stressed return series by applying a shock.

**Shock types:**

| Type | Parameters | Description |
|------|-----------|-------------|
| `drawdown` | `magnitude`, `days`, `recoveryDays` | Simulated drawdown event |
| `volatilitySpike` | `multiplier`, `days` | Volatility multiplier |
| `correlationBreakdown` | `targetCorrelation` | Correlation regime shift |
| `absolute` | `returns` | Inject a specific return sequence |

**Preset scenarios:** `lehman2008`, `covidCrash2020`, `flashCrash2010`, `volmageddon2018`, `blackMonday1987`, `svbCrisis2023`.

### `calculateMetricsFromReturns(returns, annualizationOpts?)`

Calculate basic performance metrics from a return series. Returns `{ totalReturn, maxDrawdown, sharpe }`.

---

## Strategy JSON Serialization

Declarative JSON representation for strategies, enabling save/share/version control of trading strategies.

### Concepts

- **`ConditionSpec`** — JSON-safe condition representation (`{ name, params }` or `{ op: "and"|"or"|"not", conditions }`)
- **`ConditionRegistry`** — Maps condition names to factory functions + parameter schemas
- **`StrategyJSON`** — Version-stamped strategy schema with entry/exit specs and backtest config

### Pre-built Registries

Two pre-built registries are available:

- **`backtestRegistry`** — 116+ backtest conditions (trend, momentum, volume, volatility, pattern, smc, range, fundamental)
- **`streamingRegistry`** — 60+ streaming conditions (momentum, trend, volatility, volume; adapted for real-time snapshots)

### `backtestRegistry` / `streamingRegistry`

```typescript
import { backtestRegistry, streamingRegistry } from "trendcraft";

// List all conditions
const all = backtestRegistry.list();

// Filter by category
const trendConditions = backtestRegistry.list("trend");

// Check if condition exists
backtestRegistry.has("goldenCross"); // true

// Get entry with param schema (for UI generation)
const entry = backtestRegistry.get("rsiBelow");
// entry.params = { threshold: { type: "number", default: 30, min: 0, max: 100 }, ... }
```

**Categories:** `trend`, `momentum`, `volume`, `volatility`, `pattern`, `smc`, `range`, `fundamental`

### `ConditionRegistry`

```typescript
import { ConditionRegistry } from "trendcraft";

const registry = new ConditionRegistry<Condition>();
registry.register({
  name: "myCondition",
  displayName: "My Condition",
  category: "trend",
  params: {
    period: { type: "number", default: 14, min: 1, max: 200 },
  },
  create: (p) => myConditionFactory((p.period as number) ?? 14),
});
```

**Methods:**
- `register(entry)` — Register a condition (throws on duplicate name)
- `get(name)` → `ConditionRegistryEntry | undefined`
- `has(name)` → `boolean`
- `list(category?)` → `ConditionRegistryEntry[]`
- `names()` → `string[]`
- `size` → `number`
- `hydrate(spec, combinators)` → `T` — Resolve ConditionSpec to executable condition

### `serializeStrategy(strategy)` / `parseStrategy(json)`

```typescript
import { serializeStrategy, parseStrategy } from "trendcraft";
import type { StrategyJSON } from "trendcraft";

const strategy: StrategyJSON = {
  $schema: "trendcraft/strategy",
  version: 1,
  id: "golden-cross-rsi",
  name: "Golden Cross + RSI",
  entry: {
    op: "and",
    conditions: [
      { name: "goldenCross", params: { shortPeriod: 5, longPeriod: 25 } },
      { name: "rsiBelow", params: { threshold: 30 } },
    ],
  },
  exit: { name: "rsiAbove", params: { threshold: 70 } },
  backtest: { capital: 1_000_000, stopLoss: 5, fillMode: "next-bar-open" },
};

// Serialize to JSON string
const jsonString = serializeStrategy(strategy);

// Parse back
const restored = parseStrategy(jsonString);
```

`parseStrategy` validates `$schema` and `version` fields, throwing on mismatch.

### `hydrateCondition(spec, registry)` / `loadStrategy(json, registry)`

```typescript
import { hydrateCondition, loadStrategy, backtestRegistry, runBacktest } from "trendcraft";

// Hydrate a single condition
const condition = hydrateCondition(
  { name: "goldenCross", params: { shortPeriod: 10 } },
  backtestRegistry,
);

// Load a full strategy → executable entry/exit + options
const { entry, exit, backtestOptions } = loadStrategy(strategyJson, backtestRegistry);
const result = runBacktest(candles, entry, exit, { capital: 1_000_000, ...backtestOptions });
```

### `validateConditionSpec(spec, registry)` / `validateStrategyJSON(json)`

```typescript
import { validateConditionSpec, validateStrategyJSON, backtestRegistry } from "trendcraft";

// Validate condition spec against registry (type/range/enum/required checks)
const result = validateConditionSpec(
  { name: "rsiBelow", params: { threshold: "not-a-number" } },
  backtestRegistry,
);
// { valid: false, errors: ["rsiBelow.threshold: expected number, got string"] }

// Validate strategy JSON structure
const structResult = validateStrategyJSON(strategyJson);
// { valid: boolean, errors: string[] }
```

A `ParamDef` with `array: true` takes a list of its `type`, and `min` / `max` /
`enum` then apply per element. Element errors are reported at their index, and
`minItems` / `maxItems` bound the length:

```typescript
validateConditionSpec(
  { name: "perfectOrderBullish", params: { periods: [5, "25", 75] } },
  backtestRegistry,
);
// { valid: false, errors: ["perfectOrderBullish.periods[1]: expected number, got string"] }
```

`minItems` / `maxItems` bound the length and `minDistinct` bounds the number of
distinct values — a factory may de-duplicate before it counts. `integer: true`
is enforced, per element for an array param. `params` itself must be an object
when present.

A combinator child that is not an object is reported rather than thrown, so
`parseStrategySafe` keeps its `Result` contract for a malformed strategy —
`{ "op": "and", "conditions": ["goldenCross"] }`, a bare condition name where
an object belonged, yields `and[0]: expected condition object, got string`
instead of a `TypeError`.

`hydrate` rejects a parameter the entry does not declare instead of dropping
it, so tuning written against one registry cannot be silently discarded by
another.

### StrategyJSON Schema

```typescript
type StrategyJSON = {
  $schema: "trendcraft/strategy";
  version: 1;
  id: string;
  name: string;
  description?: string;
  tags?: string[];
  entry: ConditionSpec;
  exit: ConditionSpec;
  backtest?: {
    capital?: number;
    direction?: "long" | "short";
    stopLoss?: number;
    takeProfit?: number;
    trailingStop?: number;
    commission?: number;
    commissionRate?: number;
    slippage?: number;
    fillMode?: "same-bar-close" | "next-bar-open";
    sizing?: BacktestSizingConfigJSON;
  };
  metadata?: Record<string, unknown>;
};
```

### ConditionSpec

```typescript
// Leaf condition
type ConditionSpec =
  | { name: string; params?: Record<string, unknown> }
  | { op: "and" | "or" | "not"; conditions: ConditionSpec[] };

// Example: and(goldenCrossCondition(5,25), rsiBelow(30))
const example: ConditionSpec = {
  "op": "and",
  "conditions": [
    { "name": "goldenCross", "params": { "shortPeriod": 5, "longPeriod": 25 } },
    { "name": "rsiBelow", "params": { "threshold": 30 } }
  ]
};
```

### Types

`ConditionSpec`, `StrategyJSON`, `ParamDef`, `ConditionParamSchema`, `ConditionCategory`, `ConditionRegistryEntry`, `StrategyValidationResult`
