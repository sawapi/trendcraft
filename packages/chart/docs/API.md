# @trendcraft/chart — API Reference

Complete API surface for `@trendcraft/chart`. This is the reference; for conceptual material see [GUIDE.md](./GUIDE.md). For live streaming patterns see [LIVE.md](./LIVE.md). For extending the chart see [PLUGINS.md](./PLUGINS.md).

## Entry Points

| Import from | Contents | Environment |
|---|---|---|
| `@trendcraft/chart` | `createChart`, `connectIndicators`, `connectLivePrimitives`, plugin helpers, plugins, all types | Browser only — throws in SSR |
| `@trendcraft/chart/headless` | `DataLayer`, `TimeScale`, `PriceScale`, `LayoutEngine`, `introspect`, `lttb`, formatters | Any (Node / SSR / tests) |
| `@trendcraft/chart/presets` | `registerTrendCraftPresets` — opt-in introspection rules + visual presets for TrendCraft-specific indicator shapes | Browser only |
| `@trendcraft/chart/themes` | `BLUE_ORANGE_DARK_THEME`, `BLUE_ORANGE_LIGHT_THEME` — themes that stay readable with red-green colour blindness | Any (Node / SSR / tests) |
| `@trendcraft/chart/sparkline` | `createSparkline`, `createSparklineGroup`, line/candle mini-chart renderers | Browser only |
| `@trendcraft/chart/replay` | `createLiveSimulator` — replay historical candles as a live feed | Any (Node / SSR / tests) |
| `@trendcraft/chart/features` | `registerDrawingTools`, `registerBacktest`, `registerMarkers`, `registerScores`, `registerAll` — optional features (see [Optional features](#optional-features)) | Browser only |
| `@trendcraft/chart/react` | `TrendChart` component, `useTrendChart` hook | React 18+, browser only |
| `@trendcraft/chart/react/sparkline` | `Sparkline`, `SparklineList` React components | React 18+, browser only |
| `@trendcraft/chart/vue` | `TrendChart` component, `useTrendChart` composable | Vue 3.3+, browser only |
| `@trendcraft/chart/vue/sparkline` | `Sparkline`, `SparklineList` Vue components | Vue 3.3+, browser only |

## Table of Contents

- [`createChart(container, options?)`](#createchartcontainer-options)
- [`ChartOptions`](#chartoptions)
- [`ChartInstance`](#chartinstance)
  - [Data methods](#data-methods)
  - [Indicator methods](#indicator-methods)
  - [Overlay methods](#overlay-methods)
  - [Drawing methods](#drawing-methods)
  - [Optional features](#optional-features)
  - [Viewport methods](#viewport-methods)
  - [Event methods](#event-methods)
  - [Theme and options methods](#theme-and-options-methods)
  - [Plugin methods](#plugin-methods)
  - [Export and lifecycle](#export-and-lifecycle)
- [`SeriesConfig`](#seriesconfig)
- [`SeriesHandle`](#serieshandle)
- [`Drawing` types](#drawing-types)
- [Event payloads](#event-payloads)
- [Connection APIs](#connection-apis)
  - [`connectIndicators`](#connectindicatorschart-options)
  - [`defineIndicator`](#defineindicatorpresetid-options)
  - [`connectLivePrimitives`](#connectliveprimitivessource-specs)
- [Drawing auto-injection helpers](#drawing-auto-injection-helpers)
- [Plugin helpers](#plugin-helpers)
- [Built-in plugins](#built-in-plugins)
- [Framework wrappers](#framework-wrappers)
  - [React](#react)
  - [Vue](#vue)
- [Headless API](#headless-api)
- [Introspection and presets](#introspection-and-presets)

---

## `createChart(container, options?)`

Creates a chart instance attached to a DOM element.

```typescript
function createChart(container: HTMLElement, options?: ChartOptions): ChartInstance
```

Throws in non-browser environments. For SSR setups, import from `@trendcraft/chart/headless` on the server and `@trendcraft/chart` on the client.

## `ChartOptions`

All fields optional.

| Option | Type | Default | Description |
|---|---|---|---|
| `width` | `number` | container width | Chart width (px) |
| `height` | `number` | `400` | Chart height (px) |
| `theme` | `'dark' \| 'light' \| ThemeColors` | `'dark'` | Color theme |
| `pixelRatio` | `number` | `window.devicePixelRatio` | Canvas backing-store ratio (one-time) |
| `priceAxisWidth` | `number` | `60` | Right axis width (px) |
| `timeAxisHeight` | `number` | `32` | Bottom axis height (px) |
| `fontFamily` | `string` | system UI stack | Font family for canvas axis/crosshair/overlay text and DOM legend/info overlays. Runtime-updatable via `applyOptions` |
| `fontSize` | `number` | `11` | Font size (px). Runtime-updatable via `applyOptions` |
| `priceFormatter` | `(price: number) => string` | auto-precision | Custom price formatter. When omitted, the price-axis tick labels share one number of decimals taken from the tick step, and other price labels use `autoFormatPrice` |
| `timeFormatter` | `(time: number) => string` | smart date/time | Custom time-axis label formatter (receives epoch ms; does its own zone handling) |
| `timeZone` | `string` | `"UTC"` | IANA zone (`"America/New_York"`, `"UTC"`) the time axis, its day boundaries and the crosshair time label read the clock in. `""` returns to the UTC default via `applyOptions` (also from the React/Vue wrappers: pass `""`, not `undefined`); an unknown name is ignored with an `INVALID_OPTION` warning. Runtime-updatable. For the viewer's own zone pass `Intl.DateTimeFormat().resolvedOptions().timeZone`; for bars stamped at an exchange's local midnight, pass that exchange's zone ([Time zones](#time-zones)) |
| `watermark` | `string` | — | Background watermark text |
| `legend` | `boolean` | `true` | Show series legend |
| `infoOverlay` | `boolean` | `true` | Show the crosshair readout: O/H/L/C, volume and indicator values at the top left, and the values next to the other panes' titles. `false` hides them and keeps those titles; the crosshair's price and time labels and `crosshairMove` events stay. Runtime-updatable via `applyOptions` |
| `volume` | `boolean` | `true` | Show volume pane |
| `scrollSensitivity` | `number` | `0.3` | Scroll/pan sensitivity multiplier (clamped to a minimum of 0.1). Runtime-updatable via `applyOptions`; applies from the next gesture |
| `chartType` | `'candlestick' \| 'line' \| 'mountain' \| 'ohlc' \| 'heikinAshi'` | `'candlestick'` | Base chart type. Runtime-updatable (`setChartType`). See [Heikin-Ashi](#heikin-ashi) |
| `formatInfoOverlay` | `(data: InfoOverlayData) => string \| null` | — | Custom main-pane info text (one-time). The string is shown as plain text: markup is displayed literally, not interpreted. Return `null` to use default. Not called with `infoOverlay: false`. `data.candle` is the bar as drawn: the Heikin-Ashi bar with `chartType: 'heikinAshi'`. |
| `animationDuration` | `number` | `300` | Range transition duration (ms). `0` disables |
| `locale` | `Partial<ChartLocale>` | — | i18n string overrides (one-time) |
| `maxCandles` | `number` | — | Cap on retained candles in live mode. The series lose their points from before the first candle kept; points after the last candle stay for the bars still to come |
| `crosshair` | `CrosshairOptions` | `{ mode: 'normal' }` | Crosshair snap behavior — see [Crosshair](#crosshair) |
| `hotkeys` | `HotkeyMap \| false` | built-in defaults | Keyboard shortcut bindings — see [Hotkeys](#hotkeys). Pass `false` to disable **all** keyboard handling (including viewport nav keys). Runtime-updatable via `applyOptions` |
| `interaction` | `{ wheelInertia?: boolean; pageScroll?: boolean }` | `{ wheelInertia: true, pageScroll: false }` | `pageScroll: true` leaves vertical scrolling to the page — see [Charts inside a scrolling page](./GUIDE.md#charts-inside-a-scrolling-page). `wheelInertia` is the trackpad/wheel inertia for pan + zoom. Disable it to stop the synthetic deceleration tail (macOS OS-level momentum is independent and always processed). Runtime-updatable via `applyOptions`; applies from the next gesture (a tail already running is not interrupted) |
| `showSeriesBadges` | `boolean` | `false` | Render a colored pill on the right price axis for each labeled series, mirroring the candle current-price badge. Multi-channel series get one pill per channel. |
| `seriesBadgeMode` | `'absolute' \| 'visible'` | `'absolute'` | `'absolute'` shows the latest non-null value in the data array (live "current" value). `'visible'` shows the latest non-null value within the current visible range. |
| `timeScale` | `TimeScaleOptions` | — | Time-scale behavior — see [Time scale](#time-scale). Runtime-updatable via `applyOptions` |

Options marked "one-time" (`pixelRatio`, `formatInfoOverlay`, `locale`) cannot be changed via `applyOptions()`. Passing one is compared against the value in effect: a different value emits a warning via the `error` event and is ignored; the same value is silent, so re-passing a whole options object is safe. Every other option, including `crosshair.lockOnLongPress`, applies at runtime.

### Time scale

```typescript
type TimeScaleOptions = {
  sessionGaps?: boolean | SessionGapsOptions;
  rightOffset?: number;
};
```

`sessionGaps` inserts visual gaps between trading sessions (overnight breaks,
weekends) in intraday data instead of compressing non-trading hours to a
zero-width seam. `true` auto-detects gaps from the median bar interval; the
object form gives fine-grained control (`mode: 'timeGap' | 'dayBoundary' |
'off'`, `gapThresholdMs`, `intradayThresholdMs`, `sizeBars`, `timeZone`).
`'dayBoundary'` puts a gap at each midnight in `sessionGaps.timeZone`, which
defaults to the chart's [`timeZone`](#time-zones), so the gaps match the date
row of the axis. To show one zone but split at another, set both: for example
`timeZone: 'Asia/Tokyo'` with `sessionGaps: { mode: 'dayBoundary', timeZone:
'America/New_York' }` shows US stocks in Tokyo time, split at New York
midnight.

`rightOffset` (default `0`) reserves that many bar-slots of empty space
between the last candle and the price axis, so the forming candle isn't drawn
flush against the right edge. Units are bar-slots (fractional allowed), so
the margin scales with zoom. The margin is maintained while following the
live edge and honored by `scrollToEnd`-style navigation (keyboard End
included), `fitContent()`, and duration presets. Values that would leave
fewer than 2 bars visible are capped; negative or non-finite values are
rejected with a warning.

While an Ichimoku series is on the chart, the empty space is the larger of
`rightOffset` and the number of bars its cloud reaches ahead (26 by default;
see [Ichimoku cloud ahead](#ichimoku-cloud-ahead)). Hiding or removing the
series goes back to `rightOffset`.

### Time zones

The time axis and the crosshair label read each bar's wall clock in
`timeZone`, UTC by default, so every viewer sees the same labels whatever zone
their browser is in. Daily and coarser bars show the date alone: their hour is
only the zone's offset from the timestamp, not a time of day.

Labels and vertical grid lines sit on calendar and clock boundaries in that
zone: the first bar of a year, month or day, then for intraday bars 12, 6, 3 and
1 hours, then 30, 15, 5 and 1 minutes (and the same in seconds), as far as
there is room. A bar gets the
label of the boundary it is the first to reach, so 09:30, 10:30, … bars read
12:30, not 12:00. The first bar of a day shows the date alone.
With `timeScale.sessionGaps`, the grid lines follow this rule and the two-row
labels stay at even steps of time.

Which date a daily bar belongs to depends on how the data was recorded, and a
Unix timestamp cannot tell the chart. Check how your data provider stamps its
daily bars, then:

- **Daily bars stamped at 00:00 UTC**: keep the default.
- **Bars stamped at local midnight of a US exchange** (e.g. Alpaca's daily
  bars, at 04:00 or 05:00 UTC): the default works too, since the stamp falls
  on the same UTC date.
- **Bars stamped at local midnight of an exchange east of UTC**: set
  `timeZone` to the exchange's zone (e.g. `"Asia/Tokyo"`). Midnight in Tokyo
  is 15:00 UTC the previous day, so in UTC such a bar is labelled one day
  early.
- **Intraday bars in the viewer's own time**: pass
  `timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone`.

`timeZone` also sets where `'YTD'` in `setVisibleRangeByDuration` starts
(January 1 in that zone) and, unless `sessionGaps.timeZone` is set, where
`'dayBoundary'` session gaps go (see [Time scale](#time-scale)).

UTC is the default because the core library's resampling (`resample`) groups
bars by UTC days, weeks and months, so the chart's day boundaries match it.

### Crosshair

```typescript
type CrosshairOptions = {
  mode?: 'normal' | 'magnet' | 'magnetOHLC';
  snapThreshold?: number; // px, default 12, only used by 'magnetOHLC'
  lockOnLongPress?: boolean; // long-press crosshair lock on touch devices, default true
};
```

| Mode | Behavior |
|---|---|
| `'normal'` | Snaps to the bar time-index only; y follows the pointer. |
| `'magnet'` | y also snaps to the active bar's `close`. |
| `'magnetOHLC'` | y snaps to the nearest of `O`/`H`/`L`/`C` within `snapThreshold` pixels; otherwise y follows the pointer. |

The price/time label text color is chosen via WCAG relative luminance of the crosshair background, so custom themes remain legible.

### Hotkeys

```typescript
type HotkeyAction = DrawingType | 'cancel' | 'toggleOverlays';
// Keyed by KeyboardEvent.code combos; value = action.
type HotkeyMap = Partial<Record<string, HotkeyAction>>;
// Defaults: {
//   'Alt+KeyH': 'hline', 'Alt+KeyV': 'vline', 'Alt+KeyT': 'trendline',
//   'Alt+KeyF': 'fibRetracement', 'Alt+KeyC': 'channel',
//   'Ctrl+Alt+KeyH': 'toggleOverlays', 'Escape': 'cancel',
// }
```

Matching uses `KeyboardEvent.code`, so Option+letter on macOS resolves correctly despite the altered character output. `Alt` is treated the same as `Option`; `Ctrl` and `Cmd` are interchangeable. Pass `hotkeys: false` to disable every keyboard shortcut, including the pre-existing viewport nav keys (arrows / `+` / `-` / `Home` / `End` / `F`).

## `ChartInstance`

### Data methods

```typescript
setCandles(candles: CandleData[] | DataPoint<number>[]): void
```
Replace all price data: candles, or `{ time, value }` points (see [Close-only data](#close-only-data)). Rebuilds internal caches. Primitives are kept; when the new data is unrelated (another symbol or timeframe), call `removeAllPrimitives()` first (see [Recipe 14](./COOKBOOK.md#recipe-14-swapping-the-candle-dataset-symbol--timeframe-change)). That also removes the primitive `registerTrendCraftPresets` adds, so call it again afterwards if you use it.

```typescript
updateCandle(candle: CandleData | DataPoint<number>): void
```
Append a new candle or patch the last one (matched by `time`). Use for streaming updates. Pass the kind of data the chart holds.

```typescript
batchUpdates(fn: () => void): void
```
Defer rendering until `fn` returns. All mutations inside are coalesced into a single frame.

### Indicator methods

```typescript
addIndicator<T>(series: DataPoint<T>[], config?: SeriesConfig): SeriesHandle
```
Add an indicator series. Auto-detects pane, type, and rendering style from `__meta` or value shape. Returns a `SeriesHandle` for later manipulation.

#### Ichimoku cloud ahead

An `ichimoku()` result carries `future`: the Senkou spans of the 26 bars
after the last candle (`displacement` bars), which the last candles already
fix. The cloud series draws them in the empty slots after the last bar,
one per bar slot, and keeps room for them: the space after the last bar is
the larger of `timeScale.rightOffset` and their count while the series is
on the chart and visible. The price
range includes the part of that cloud in view. The Chikou span stays drawn
26 bars back, as before.

The time axis and the vertical grid lines run on under the cloud ahead.
The times of those slots are projected from the candles, stepping in the
chart's `timeZone` at the last bar's wall-clock time. The bar type is read
from the typical gap of the last 32 bars, so a holiday week or a weekend
does not change it:

- Daily bars step to the next weekday with at least half the bars of the
  most common weekday in the last 250 bars. A stock's slots skip weekends,
  even after a one-off weekend session. Holidays are not known, so a slot
  past one reads a day early.
- Weekly and multi-week bars step whole weeks and land on the weekday most
  recent bars fall on, so a week dated a day off by a holiday does not move
  the slots. They step from the bar before the last, so a last bar for a
  week still in progress takes its own week, and the first slot is the
  week after it.
- Bars with a constant 28-day gap are 4-week bars and step 28 days.
- Monthly and coarser bars step calendar months.
- Intraday bars step their interval only when the last 7 days or more of
  data have no bar missing, which shows the market never closes.

Any other bars, intraday data of a market that closes or of less than a
week, and the two-row intraday axis of `sessionGaps` leave those slots
unlabelled.

A series array of your own can carry the same: `future`, a list of
`{ senkouA, senkouB }`, entry `k` for the bar `k + 1` bars after the
series' last point. `setData` reads it again. When streaming, pass the
values ahead with each point, `update(point, { future })` (from a streaming
`createIchimoku()`: `future()` after a completed bar, `future(candle)` for a
bar still forming), and the cloud ahead stays whole; `connectIndicators`
does this in live mode. An `update()` with a new bar and no `future` drops
the first entry, which that bar now holds. Only the cloud series draws
values ahead.

```typescript
getAllSeries(): SeriesInfo[]
```
Summary info for every registered series: `{ id, paneId, type, label, visible }`.

### Overlay methods

These methods need a feature from `@trendcraft/chart/features`: `addSignals` / `addTrades` need `registerMarkers`, `addBacktest` / `addPatterns` need `registerBacktest`, and `addScores` needs `registerScores`. Without it, the call warns once (`FEATURE_NOT_REGISTERED`) and does nothing. See [Optional features](#optional-features).

Each add method replaces what its previous call drew. The matching remove method clears it: `removeSignals()`, `removeTrades()`, `removeBacktest()`, `removePatterns()` and `removeScores()`. A remove method does nothing when nothing is drawn, and needs no feature registered.

```typescript
addSignals(signals: SignalMarker[]): void
```
Draw buy/sell markers. `SignalMarker = { time, type: 'buy' | 'sell', label? }`.

```typescript
addTrades(trades: TradeMarker[]): void
```
Draw entry/exit markers with holding-period shading. `TradeMarker = { entryTime, entryPrice, exitTime, exitPrice, direction?, returnPercent?, exitReason? }`.

```typescript
addBacktest(result: BacktestResultData): void
```
Visualize a `trendcraft` `BacktestResult` — trade markers + equity curve sub-pane + summary bar. Pass the `runBacktest` result as it is. `removeBacktest()` clears all three and drops the equity pane, unless a series has been placed in it or your layout declared it.

- **Equity curve:** the result's own `equityCurve` (mark-to-market equity per candle), placed on the candles from `firstBarTime`. The chart never rebuilds a curve from trade returns, which is wrong once positions are sized or partly closed. If the result has no `equityCurve` with a `firstBarTime`, or the curve does not line up with the loaded candles, no curve is drawn, and the chart warns once per result (`NO_EQUITY_CURVE`). The trades and summary are still drawn.
- **Drawdown shading** follows the drawn curve: from the bar that set a peak until the curve is back at it. `drawdownPeriods` is not read.
- **Loaded part way** (a replay, or candles that end before the run): trades, the curve and the shading stop at the last loaded candle. The summary shows figures as of that candle: return and max drawdown from the curve so far, trades and win rate from the trades closed by then. Sharpe and profit factor describe the whole run, so they are left out until the run is loaded.

```typescript
addPatterns(patterns: ChartPatternSignal[]): void
```
Draw pattern outlines (double top, head & shoulders, etc.) from `trendcraft`'s `PatternSignal[]`.

```typescript
addScores(scores: DataPoint<number | null>[]): void
```
Per-bar score heatmap (0 = red, 50 = yellow, 100 = green). Background-shaded onto the main pane.

### Drawing methods

```typescript
addDrawing(drawing: Drawing): void
removeDrawing(id: string): void
getDrawings(): Drawing[]
setDrawingTool(tool: DrawingType | null): void
```

`setDrawingTool(tool)` puts the chart into interactive-drawing mode — the next user click places a drawing of that type. `setDrawingTool(null)` exits.

Drawings and the drawing tools (including the drawing hotkeys, `Alt+H` / `Alt+V` / `Alt+T` / `Alt+F` / `Alt+C` by default) need `registerDrawingTools` from `@trendcraft/chart/features`. Without it, `addDrawing` and `setDrawingTool` warn once (`FEATURE_NOT_REGISTERED`) and do nothing; `getDrawings` returns `[]`. A drawing hotkey pressed on such a chart is ignored silently and left to the page: the keystroke is the user's, not a mistake in the app.

### Optional features

Drawing tools, backtest and pattern display, signal and trade markers, and the score heatmap are not in the core bundle. Register the ones a chart uses; the others stay out of your bundle.

```typescript
import { createChart } from '@trendcraft/chart';
import { registerBacktest, registerMarkers } from '@trendcraft/chart/features';

const chart = createChart(container);
registerBacktest(chart);
registerMarkers(chart);
chart.addBacktest(backtestResult);
```

| Register function | Enables | Adds to a bundle (brotli) |
|---|---|---|
| `registerDrawingTools(chart)` | `addDrawing`, `setDrawingTool`, drawing hotkeys, the drawing auto-injection helpers | 2.0 kB |
| `registerBacktest(chart)` | `addBacktest`, `addPatterns` | 2.3 kB |
| `registerMarkers(chart)` | `addSignals`, `addTrades` | 0.7 kB |
| `registerScores(chart)` | `addScores` | 0.2 kB |
| `registerAll(chart)` | all of the above | 4.9 kB |

Sizes are the increase over a bundle of everything `@trendcraft/chart` exports (48.1 kB), measured with esbuild (minified, brotli level 11).

Registering twice is harmless. In React and Vue, pass the functions as the `features` prop (see [Framework wrappers](#framework-wrappers)).

### Viewport methods

```typescript
setVisibleRange(start: TimeValue, end: TimeValue): void
setVisibleRangeByDuration(duration: RangeDuration): void
setVisibleLogicalRange(from: number, to: number): void
getVisibleLogicalRange(): LogicalRange | null
fitContent(): void
getVisibleRange(): VisibleRangeChangeData | null
setLayout(config: LayoutConfig): void
```

`setLayout` copies the config. The chart mutates panes in place as they are
added, removed and resized, so it never adopts the object you pass — later
edits to your object have no effect, and a shared config (including the
exported `DEFAULT_LAYOUT`) is safe to hand to more than one chart.

`RangeDuration = '1D' | '1W' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | 'ALL'`

`setVisibleLogicalRange(from, to)` sets the viewport in logical (bar-index)
units — `LogicalRange = { from, to }`. Values are fractional and may extend
beyond the data on either side, which is the one way to express empty space
past the last candle (times after the last bar all resolve to it, so
`setVisibleRange` cannot). While the last bar is visible, live updates
preserve the window's distance from the live edge — custom margins included.
The requested span is exact down to the render floor (0.1px per bar).

Logical indices address the *current* candle array: they are shifted by
`maxCandles` trimming and invalidated by `setCandles`. Read-modify-set
synchronously (pair with `getVisibleLogicalRange()`); never persist them.

```typescript
setCrosshair(time: number | null): void
```

Programmatic crosshair control. Pass an epoch-ms time to drive the crosshair from outside (e.g. multi-chart sync); pass `null` to clear.

### Multi-timeframe methods

```typescript
addTimeframe(overlay: TimeframeOverlay): void
removeTimeframe(id: string): void
```

Draws higher-timeframe candles as a semi-transparent overlay on the main pane. Each candle spans the chart bars of its period, from the first bar at or after its `time` to the bar before the next candle starts. The last candle's period is taken to be as long as the one before it, so it ends at the last bar while that period is running, and stops at the end of its period when the overlay data ends before the chart. The overlay moves with the visible range.

### Event methods

```typescript
on<E extends ChartEvent>(event: E, handler: (data: ChartEventMap[E]) => void): void
off<E extends ChartEvent>(event: E, handler: (data: ChartEventMap[E]) => void): void
```

The handler receives its event's payload type; see [Event payloads](#event-payloads). `ChartEventMap` maps each event name to its payload, and `ChartEventHandler<E>` is the handler type for event `E`.

### Theme and options methods

```typescript
setTheme(theme: 'dark' | 'light' | ThemeColors): void
setChartType(type: ChartType): void
setShowVolume(show: boolean): void
applyOptions(options: Partial<ChartOptions>): void
```

`setShowVolume(false)` also hides the series drawn over the volume bars (`pane: 'volume'`, such as Volume MA); `setShowVolume(true)` brings them back with the bars.

`applyOptions()` is the runtime equivalent of re-passing options to `createChart`. Fields that can't be changed after construction (see the option table above) are ignored, and a warning fires via the `error` event when the value you pass differs from the one in effect.

#### Close-only data

When all you have is a price per time (a fund's value, an index level, a rate), pass `{ time, value }` points in place of candles:

```typescript
const points = [
  { time: 1717200000000, value: 101.2 },
  { time: 1717286400000, value: 101.9 },
];
chart.setCandles(points);
chart.updateCandle({ time: 1717372800000, value: 101.5 });
```

- They draw as a line, or filled with `chartType: 'mountain'`. Any other `chartType` is kept and applies once candles replace the points.
- The readout and the screen-reader text give the close alone. The current-price label, and histograms coloured by the candle's direction, compare with the previous close.
- The default volume pane is left out, unless a series is placed in it (`pane: 'volume'`). Asking for it with `volume: true`, `setShowVolume(true)` or a `setLayout` that lists it also keeps it. It has no bars of its own.
- One dataset is one kind: the first entry decides, and entries of the other kind are dropped like invalid ones (`dataFiltered` from `setCandles`, `BAD_CANDLE` from `updateCandle`). `setCandles` can change the kind at any time.
- The `ohlcv` of `crosshairMove` and the `candle` of `formatInfoOverlay` keep their shape: the four prices are the value, and the volume is 0.

TrendCraft's indicator functions and `connectIndicators` take candles, not points. Make flat candles for them; the chart can keep the points:

```typescript
import { rsi } from "trendcraft";

const points = [{ time: 1717200000000, value: 101.2 } /* … */];
const flat = points.map(({ time, value }) => ({
  time, open: value, high: value, low: value, close: value, volume: 0,
}));
chart.addIndicator(rsi(flat));
```

Indicators of the close (SMA, RSI, MACD) are right on flat candles. Those that also read the high, low or volume (ATR, Stochastics, VWAP) are not meaningful on them.

Closes with a volume are not close-only data: pass candles with the four prices set to the close, and `chartType: 'line'`.

#### Heikin-Ashi

`chartType: 'heikinAshi'` (or `setChartType('heikinAshi')`) draws Heikin-Ashi bars in place of the candles. Each bar is computed from the candles: close = (O + H + L + C) / 4, open = the average of the previous bar's open and close ((O + C) / 2 for the first bar), high and low = the extremes of the candle's high or low and the bar's open and close. The chart keeps them in step with `updateCandle`, so a forming bar is recomputed from the finished bar before it, and the values match TrendCraft's `heikinAshi()` on the candles the chart holds. The first held candle seeds the series, so the bars do not depend on when the chart type was switched on; when `maxCandles` drops the oldest candles, every bar is recomputed from the candles kept, and the oldest bars shift slightly as the seed moves.

- The info overlay, the crosshair magnet and the price range use the Heikin-Ashi bars, and signal arrows sit at a bar's Heikin-Ashi low (buy) or high (sell).
- The price scale shows two labels, both on the axis: the real close (filled, with the dashed line) and the Heikin-Ashi close (outlined, coloured by the bar's direction), moved above or below the real label where the two would overlap. A Heikin-Ashi close is an average, not a price that traded.
- Indicators, trade markers (at their fill prices), the volume pane and the `crosshairMove` / `click` events keep the real candles.

`heikinAshi()` output passed to `addIndicator` is not drawn; with `registerTrendCraftPresets` the console says so once. The overlay that used to draw it was removed in 0.9.0.

#### Theme colours

`ThemeColors` has three optional fields besides its colours:

| Field | Type | Description |
|---|---|---|
| `mode` | `'dark' \| 'light'` | Picks the built-in palette and semantic colours when `palette` or `semantic` is left out. Read from `background` when omitted; a background that is not an opaque colour counts as dark, with a warning. |
| `palette` | `readonly string[]` | Colours handed out to series without a colour of their own. |
| `semantic` | `Partial<SemanticColors>` | `profit`, `profitSoft`, `loss`, `lossSoft`, `neutral`, `accent`, `accentAlt`, `cloudUp`, `cloudDown`. A name left out takes the built-in colour. |

`SeriesConfig.color` and `channelColors` accept a `ThemeColorToken` in place of a CSS colour: `'@up'`, `'@down'`, `'@profit'`, `'@profitSoft'`, `'@loss'`, `'@lossSoft'`, `'@neutral'`, `'@accent'`, `'@accentAlt'`, `'@cloudUp'`, `'@cloudDown'` or `'@palette.N'`. Tokens are resolved against the current theme each time the chart draws, so `setTheme()` recolours them. An unknown token is drawn in the theme's text colour, with a warning. `resolveThemeColor(color, theme)` returns the CSS colour a token stands for (a CSS colour comes back as it is), for a renderer plugin's own colour options.

A series added without a colour gets `'@palette.N'`, the lowest slot no other series has. When `setTheme()` switches to a palette of another length, two slots can land on one colour (`N % length`); the series that would share a colour with an earlier one moves to the lowest free slot, and the others keep theirs. This holds for every `'@palette.N'` series, including one re-added with `IndicatorHandle.colorSpec`. Limits:

- With more such series than palette colours, some share a colour.
- Switching back to the earlier palette does not restore the earlier slots, and `colorSpec` reports the new slot.
- The two built-in palettes have the same length, so switching between dark and light never moves a slot.

### Plugin methods

```typescript
registerRenderer<TConfig>(plugin: SeriesRendererPlugin<TConfig>): void
unregisterRenderer(type: string, plugin?: SeriesRendererPlugin): void
registerPrimitive<TState>(plugin: PrimitivePlugin<TState>): void
removePrimitive(name: string): void
addRule(rule: IntrospectionRule): void
addPreset(name: string, preset: IndicatorPreset): void
```

Registering the same renderer object again does nothing; a different renderer for a registered `type` replaces it with a warning, after running the old one's `destroy`. `unregisterRenderer(type)` runs the renderer's `destroy` and removes it, the counterpart of `removePrimitive`; with `plugin`, it removes the renderer only if that plugin still holds the type. The React and Vue wrappers' `plugins` prop applies changes this way, and the prop wins: while a renderer is listed, the wrapper re-applies it whenever `plugins` changes, replacing one registered for that type elsewhere. A renderer it registered that is dropped from the list, or replaced by another object of its type, is unregistered, unless other code has registered that type since; that renderer is left alone. List one renderer per type; for a type listed twice the last one is used.

See [PLUGINS.md](./PLUGINS.md) for plugin authoring details.

### Export and lifecycle

```typescript
toImage(type?: string, quality?: number, timeoutMs?: number): Promise<Blob>
resize(width: number, height: number): void
destroy(): void
```

`destroy()` is idempotent.

## `SeriesConfig`

| Field | Type | Description |
|---|---|---|
| `pane` | `'main' \| string` | Target pane id. Omit for auto-detection via `__meta`. Pass `'sub'` to auto-create a new sub-pane; any other custom string creates (or reuses) a pane with that id. `'volume'` draws the series over the volume bars, and the volume scale takes in its values; on a chart with no volume pane when the series is added, it gets a pane of its own instead. While volume is hidden later (`setShowVolume(false)`), the series is hidden with it, legend row included, and it comes back when volume is shown again. |
| `scaleId` | `'left' \| 'right'` | Which scale to bind to (only relevant for dual-scale panes). Default `'right'`. |
| `type` | `SeriesType` | Override the auto-detected series type. |
| `color` | `string` | Primary color for the series: a CSS colour or a theme colour token such as `'@palette.2'` or `'@loss'` (see [Theme colours](#theme-colours)). Omitted, the series takes the next free palette slot. |
| `lineWidth` | `number` | Line width in pixels (default 1.5). |
| `label` | `string` | Legend label. Overrides `__meta.label`. |
| `visible` | `boolean` | Initial visibility (default `true`). |
| `maxHeightRatio` | `number` (0–1) | Cap series to this fraction of pane height. Useful for volume overlay. |
| `yRange` | `[number, number]` | Fixed Y-axis range (e.g. `[0, 100]`). Applied when a new pane is created. |
| `referenceLines` | `number[]` | Horizontal reference lines. Applied when a new pane is created. The pane's auto-scaled range always includes them, except a line at or below zero on a log scale. |
| `channelColors` | `Record<string, string>` | Per-channel colors for multi-channel series (`{ upper, middle, lower }`, etc.). |
| `channelLabels` | `Record<string, string>` | Legend names for the lines of a multi-channel series, keyed like `channelColors` (`{ longStop: 'Long stop' }`). When set, the legend lists each named line with a swatch in the colour the line is drawn in, in this order, after the series label, and the crosshair readout shows these names in place of the keys; without it the series shows one swatch, the colour of its first line. |
| `histogramColorBy` | `'candle' \| 'sign' \| 'change'` | How a `type: 'histogram'` scalar series colours its bars. `'candle'` (default) follows each candle's direction in the theme's volume colours. `'sign'` is up at or above zero and down below it. `'change'` is up when the value is higher than the previous bar's and down when lower; an equal value keeps the previous colour. `'sign'` and `'change'` use the theme's candle colours. A `color` fills every bar and overrides this. |

## `SeriesHandle`

Returned by `addIndicator`. Keep the reference if you need to manipulate the series later.

```typescript
type SeriesHandle = {
  readonly id: string;
  readonly config: Readonly<SeriesConfig>;        // resolved config (read back auto-assigned color etc.)
  update(point: DataPoint<unknown>, options?: SeriesUpdateOptions): void; // streaming update — goes to the bar with its time
  setData<T>(data: DataPoint<T>[]): void;         // replace all data; points go to the candle with their time
  setVisible(visible: boolean): void;
  remove(): void;                                  // idempotent
};

type SeriesUpdateOptions = {
  future?: readonly unknown[];  // values for the bar slots after this point (the Ichimoku cloud ahead)
};
```

`update(point)` places the point by its `time`: it replaces the point the series has at that time, or follows the last point when newer. A candle the series skipped is left empty, so the point lands on the candle with its time. A point after the last candle waits for its bar, and a newer one after the last candle takes its place, so a series holds at most one such point; when the next candle arrives with another time, the waiting point is dropped. A point at an earlier time the series has no point for, or at a time between two candles, is ignored.

`setVisible(false)`, like a click on the legend row, hides the series but keeps its place: a pane whose every series is hidden keeps its height and its title, dimmed, and shows no scale, reference lines or crosshair value. The price and volume panes, the equity pane of a backtest and a pane that a primitive names as its own (not `pane: "all"`) keep their scale. Use `remove()` to take the pane away with its last series.

## `Drawing` types

`Drawing` is a discriminated union. Every drawing has `id`, `type`, and optional `color` / `lineWidth`.

| Type | Extra fields |
|---|---|
| `hline` | `price` |
| `trendline` | `startTime`, `startPrice`, `endTime`, `endPrice` |
| `ray` | same as trendline |
| `hray` | `time`, `price` |
| `vline` | `time` |
| `rectangle` | `startTime`, `startPrice`, `endTime`, `endPrice`, `fillColor?` |
| `channel` | `startTime`, `startPrice`, `endTime`, `endPrice`, `channelWidth`, `fillColor?` |
| `fibRetracement` | `startTime`, `startPrice`, `endTime`, `endPrice`, `levels?` |
| `fibExtension` | `startTime`, `startPrice` (A), `endTime`, `endPrice` (B), `pointCTime?`, `pointCPrice?` (C, defaults to A), `levels?` (defaults to `DEFAULT_FIB_EXTENSION_LEVELS`). Each level is drawn at `C + ratio × (B − A)`, from C to the right edge |
| `textLabel` | `time`, `price`, `text`, `fontSize?`, `backgroundColor?` |
| `arrow` | `startTime`, `startPrice`, `endTime`, `endPrice` |

All time values are epoch milliseconds.

## Event payloads

| Event | Payload shape |
|---|---|
| `crosshairMove` | `CrosshairMoveData = { time, index, ohlcv, paneId }` |
| `click` / `doubleClick` | `ChartClickData = { x, y, index, time, shiftKey, altKey, metaKey, ctrlKey }` |
| `visibleRangeChange` | `VisibleRangeChangeData = { startTime, endTime, startIndex, endIndex, logicalRange? }` — time/index fields are clamped to the data; `logicalRange: { from, to }` carries the unclamped fractional window edges (always populated; a right-edge margin is only visible here) |
| `resize` | `ChartResizeData = { width: number, height: number }` |
| `paneResize` | `PaneResizeData = { paneId: string, height: number }` |
| `seriesAdded` | `SeriesAddedData = { id: string, label: string }` |
| `seriesRemoved` | `SeriesRemovedData = { id: string }` |
| `seriesEditRequest` / `seriesRemoveRequest` | `SeriesActionData = { seriesId: string, anchorEl: HTMLElement }` |
| `dataFiltered` | `DataFilteredData = { total: number, valid: number, removed: number }` |
| `drawingComplete` | `Drawing` |
| `drawingToolChanged` | `DrawingToolChangedData = { tool: DrawingType \| null }` |
| `error` | `ChartErrorPayload = { message: string, code?: ChartErrorCode, detail?: unknown }` |

## Connection APIs

### `connectIndicators(chart, options)`

```typescript
function connectIndicators(
  chart: ChartInstance,
  options: ConnectIndicatorsOptions,
): IndicatorConnection
```

Unified indicator wiring for both static and live modes. See [LIVE.md](./LIVE.md#connectindicators--one-api-for-static-and-live) for the full walkthrough.

`ConnectIndicatorsOptions`:

| Option | Type | Default | Description |
|---|---|---|---|
| `presets` | `Record<string, IndicatorPresetEntry>` | `{}` | Indicator preset registry (duck-typed; compatible with `trendcraft`'s `indicatorPresets`). |
| `candles` | `readonly SourceCandle[]` | `[]` | Historical candles for backfill / static compute. |
| `live` | `LiveSource` | — | Live data source; enables streaming mode. |
| `initHistory` | `boolean` | `true` | Prime the chart with `live.completedCandles` on connect. |

`IndicatorConnection`:

| Method / Property | Description |
|---|---|
| `add(presetId, options?)` | Add by preset id. Returns `IndicatorHandle`. |
| `add(spec)` | Add using an `IndicatorSpec` from `defineIndicator()`. |
| `remove(target)` | Remove by snapshot name, preset id, or handle. |
| `list()` | All active handles. |
| `listByPreset(id)` | Handles for a given preset. |
| `get(snapshotName)` | Look up a single handle. |
| `recompute(candles)` | Re-run all indicators with new candle data. |
| `disconnect()` | Unsubscribe events and remove all indicators. Idempotent. |
| `connected` (readonly) | `true` until disconnected. |
| `mode` (readonly) | `'static'` or `'live'`. |

`IndicatorHandle`:

| Member | Description |
|---|---|
| `snapshotName` | Unique key for this instance. |
| `presetId` | Preset id used. |
| `params` | Effective parameters (defaults merged). |
| `color` | The line colour as a CSS colour for the chart's current theme; follows a theme switch. `undefined` for a multi-channel series. |
| `colorSpec` | The line colour as the series holds it: a CSS colour or a theme colour token. Pass it as `series.color` to keep the colour across a remove + add (a params change); passing `color` instead fixes the line to that CSS colour. |
| `series` | Underlying `SeriesHandle`. |
| `removed` | `true` once removed. |
| `setVisible(visible)` | Toggle visibility. |
| `remove()` | Remove this instance. Idempotent. |

### `defineIndicator(presetId, options?)`

Pre-define a reusable indicator spec:

```typescript
const sma5 = defineIndicator('sma', { period: 5 });
conn.add(sma5);
```

Useful when you want to pass indicator configurations around your app without coupling to a specific chart connection.

### `connectLivePrimitives(source, specs)`

```typescript
function connectLivePrimitives(
  source: LiveSource,
  specs: readonly LivePrimitiveSpec<any>[], // `any`, not `unknown`: per-spec T varies across the array, and `unknown` would force every handle.update to accept unknown, rejecting strongly-typed plugin handles like connectSrConfluence's
): LivePrimitivesConnection
```

Keep primitive plugins (S/R Zones, SMC, Wyckoff, Kill Zones, Regime Heatmap, etc.) in sync with a live feed. Primitives register via `chart.registerPrimitive()` rather than `addIndicator()`, so they are invisible to `connectIndicators`' live event loop. This helper recomputes each spec on `candleComplete` and pushes the result to the plugin handle's `update()` method (batch recompute — O(N) per completed candle).

```typescript
import { connectIndicators, connectLivePrimitives, connectSrConfluence } from '@trendcraft/chart';
import { srZones } from 'trendcraft';

const conn = connectIndicators(chart, { presets, candles, live: source });
// completedCandles is readonly — copy before passing to trendcraft's mutable-array APIs
const sr = connectSrConfluence(chart, srZones([...source.completedCandles]).zones);

const liveSr = connectLivePrimitives(source, [
  { recompute: (candles) => srZones([...candles]).zones, handle: sr, name: 'sr' },
]);

// later
liveSr.disconnect();
conn.disconnect();
```

`LivePrimitiveSpec`:

| Field | Type | Description |
|---|---|---|
| `recompute` | `(candles: readonly SourceCandle[]) => T` | Recompute the primitive's data from the current candle history. |
| `handle` | `LivePrimitiveHandle<T>` | Plugin handle (e.g. from `connectSrConfluence`) whose `update(data)` is called with the recomputed result. |
| `name` | `string` (optional) | Name used in error logs to identify which spec failed. |

`LivePrimitivesConnection`:

| Method | Description |
|---|---|
| `disconnect()` | Unsubscribe from `candleComplete` events. Idempotent. |
| `recomputeAll()` | Manually trigger a recompute of all specs — useful to seed handles right after construction. No-op once disconnected. |

## Drawing auto-injection helpers

Four TrendCraft indicators (`autoTrendLine`, `channelLine`, `fibonacciRetracement`, `fibonacciExtension`) produce shape data the chart already renders via its built-in drawing types. These helpers convert raw swing anchors into `Drawing` objects and attach them — no primitive plugin required.

The chart needs the drawing feature (`registerDrawingTools`, see [Optional features](#optional-features)). Every helper takes pre-computed **swing anchors**, so the chart package stays runtime-free of `trendcraft`. Compose with `getAlternatingSwingPoints` (or any equivalent) on the caller side:

```typescript
import { getAlternatingSwingPoints } from 'trendcraft';
import {
  addAutoFibRetracement,
  addAutoFibExtension,
  addAutoTrendLine,
  addAutoChannelLine,
  type SwingAnchor,
} from '@trendcraft/chart';
import { registerDrawingTools } from '@trendcraft/chart/features';

registerDrawingTools(chart);

// getAlternatingSwingPoints returns the SwingAnchor shape directly.
const anchors: SwingAnchor[] = getAlternatingSwingPoints(
  candles,
  10,  // last N alternating swings
  { leftBars: 10, rightBars: 10 },
);

addAutoFibRetracement(chart, anchors);              // picks latest high + latest low
addAutoFibExtension(chart, anchors);                // picks the last three alternating
addAutoTrendLine(chart, anchors, { line: 'resistance' });
addAutoTrendLine(chart, anchors, { line: 'support', extendToTime: nowMs });
addAutoChannelLine(chart, anchors, { extendToTime: nowMs });
```

| Helper | Drawing emitted | Anchors consumed |
|---|---|---|
| `addAutoFibRetracement` | `fibRetracement` | latest swing high + latest swing low |
| `addAutoFibExtension` | `fibExtension` | last three alternating swings as A, B and C (levels measured from C by the A→B move) |
| `addAutoTrendLine` | `trendline` | last two same-type swings (highs → resistance, lows → support) |
| `addAutoChannelLine` | `channel` | last three alternating swings (two same-type as base, opposite for width) |

All helpers return the drawing id (so you can later `chart.removeDrawing(id)`), or `null` if insufficient anchors were supplied or the drawing feature is not registered. `extendToTime` projects the line endpoint forward using the slope of the two base anchors.

Exported constants: `DEFAULT_FIB_RETRACEMENT_LEVELS`, `DEFAULT_FIB_EXTENSION_LEVELS`. The extension levels are the same as the default `levels` of `fibonacciExtension` in `trendcraft`, and are what a `fibExtension` drawing without `levels` draws.

## Plugin helpers

```typescript
defineSeriesRenderer<TConfig>(plugin: SeriesRendererPlugin<TConfig>): SeriesRendererPlugin<TConfig>
definePrimitive<TState>(plugin: PrimitivePlugin<TState>): PrimitivePlugin<TState>
```

Identity functions that give you type inference. See [PLUGINS.md](./PLUGINS.md).

```typescript
declare class DrawHelper {
  x(index: number): number;
  y(price: number): number;
  readonly startIndex: number;
  readonly endIndex: number;
  readonly barSpacing: number;

  line(values: readonly (number | null)[], style: StrokeStyle): void;
  hline(price: number, style: StrokeStyle): void;
  rect(index: number, priceTop: number, widthBars: number, priceBottom: number,
       fill: FillStyle, stroke?: StrokeStyle): void;
  fillBetween(upper: readonly (number | null)[], lower: readonly (number | null)[],
              fill: FillStyle): void;
  circle(index: number, price: number, radius: number, fill: FillStyle): void;
  text(label: string, index: number, price: number,
       options?: { color?: string; font?: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline }): void;
  scope(fn: (ctx: CanvasRenderingContext2D) => void): void;
}
```

## Built-in plugins

Tree-shakeable visualization primitives bundled with the library:

| Function | Description |
|---|---|
| `createRegimeHeatmap` / `connectRegimeHeatmap` | Background heatmap for market regimes (`trending`, `volatile`, etc.). The shading draws under the candles and the regime badge over them |
| `createSmcLayer` / `connectSmcLayer` | Smart Money Concepts: order blocks, FVG, liquidity sweeps, BOS, CHoCH. The zones draw under the candles; their labels, the BOS/CHoCH levels and the sweep markers over them, each sweep with a dotted line at the level it took, from the swing bar that set it (needs `sweptLevelIndex`, which `liquiditySweep` / `createLiquiditySweep` set). Options (last argument, `SmcLayerOptions`): `showFvgMidline` draws each FVG's 50% line (default `false`); `showSweepLevels` draws the swept-level lines (default `true`); `labels` picks the labels: `"auto"` (default) draws those that fit without covering a candle, a BOS / CHoCH or swept-level line, a sweep marker or another label, the most important first, `"all"` draws every one at its usual place, and `"none"` draws none. A BOS that is also a CHoCH draws as the CHoCH. To drop thin gaps, build the FVGs with `fairValueGap(candles, { minGapAtr })` |
| `createWyckoffPhase` / `connectWyckoffPhase` | Wyckoff phase bands (accumulation, markup, etc.) |
| `createSrConfluence` / `connectSrConfluence` | Support/resistance confluence zones. The bands draw under the candles and their strength labels over them |
| `createTradeAnalysis` / `connectTradeAnalysis` | The trades of a backtest: a line from entry to exit with the P&L percentage, and dashed lines at the best (MFE) and worst (MAE) price reached in between. A trade without a `direction` is taken as long |
| `createSessionZones` / `connectSessionZones` | Session backgrounds (Asian/London/NY). The shading draws under the candles and the zone labels over them |
| `createAndrewsPitchfork` / `connectAndrewsPitchfork` | Andrew's Pitchfork — median line + upper/lower handles from three swing anchors, extending forward |
| `createVolumeProfile` / `connectVolumeProfile` | Horizontal volume-by-price histogram along the right edge, with highlighted Value Area. The bars draw under the candles and the dashed POC / VAH / VAL lines and labels over them |
| `createMarketProfile` / `connectMarketProfile` | TPO (Time Price Opportunity) market profile — one time-at-price histogram per session, drawn over that session's bars, with Value Area and POC. The rows draw under the candles and the POC / VAH / VAL lines and labels over them |
| `createPricePatterns` / `connectPricePatterns` | Chart pattern outlines (double top/bottom, head & shoulders, triangles, etc.). A head-and-shoulders neckline runs through its two troughs (peaks, for the inverse) to the breakout bar; a pattern with `confirmed: false` is drawn faded. `filterPricePatterns` narrows a `PricePatternSignal[]` set before connecting |
| `createSqueezeDots` / `connectSqueezeDots` | Squeeze dots along the pane baseline: red on squeeze bars, green on the bar the squeeze releases (the theme's `downColor` and `upColor`). Takes a per-bar state (`{ time, value: boolean }`, e.g. Bollinger Bands inside Keltner) or squeeze events such as `bollingerSqueeze()` output, which get no release dots (see `SqueezeDotsInput`) |

Each `create*` returns a `PrimitivePlugin`; each `connect*` registers it and returns an update handle.

The per-bar primitives (regime heatmap, session zones, Wyckoff phase, squeeze dots) draw each entry at the chart candle with its `time`, so data computed on part of the candles, such as a live history with `maxHistory`, lines up with its own bars. Market Profile draws each session over the chart candles with its bars' times. Trade analysis places each trade at the chart candles whose periods hold its entry and exit times (the candle at or before the time; after the last candle, only within one bar's spacing). The SMC layer, Andrew's Pitchfork and price patterns place a bar given by index at the candle with its time when it has one (`startTime` / `endTime` / `time` / `levelTime` on the SMC items, `time` on a pitchfork anchor or a pattern key point; TrendCraft's results carry them), so they line up even when computed on a longer history than the chart's. Entries whose time matches no candle on the chart are not drawn.

## Framework wrappers

### React

```typescript
import { TrendChart, useTrendChart } from '@trendcraft/chart/react';
```

**Component** — declarative API for typical use:

```tsx
<TrendChart
  candles={candles}
  indicators={[sma(candles, { period: 20 }), rsi(candles)]}
  backtest={backtestResult}
  features={[registerBacktest]}
  theme="dark"
  onCrosshairMove={(data) => {}}
/>
```

Props mirror the `useTrendChart` options: `candles`, `indicators`, `signals`, `trades`, `drawings`, `timeframes`, `backtest`, `patterns`, `scores`, `features`, `plugins`, `chartType`, `layout`, `theme`, `fitOnLoad`, one event handler per chart event (`onClick`, `onDoubleClick`, `onCrosshairMove`, `onVisibleRangeChange`, `onResize`, `onPaneResize`, `onSeriesAdded`, `onSeriesRemoved`, `onSeriesEditRequest`, `onSeriesRemoveRequest`, `onDataFiltered`, `onDrawingComplete`, `onDrawingToolChanged`, `onError`), an `options` prop carrying the remaining `ChartOptions`, plus `style` / `className`. Expose the underlying `ChartInstance` via ref.

Each handler receives its event's payload, `ChartEventMap[event]` (see [Event payloads](#event-payloads)). `onSeriesEditRequest` / `onSeriesRemoveRequest` are subscribed only while given, because the legend shows its ⚙ / ✕ only while someone listens. Handlers may be inline arrows; the subscription is held for the life of the chart and dispatches to the callbacks of the latest committed render. `options` is diffed against what was previously passed through the wrapper, so only fields whose value changed reach `applyOptions` — passing a creation-only field such as `locale` at mount does not warn, and dropping a field then re-supplying it unchanged does not either. Plain objects and arrays are compared structurally; function-valued options (`priceFormatter`, `timeFormatter`, `formatInfoOverlay`) by identity, so memoize them (`useCallback` / a module-level function) rather than passing a new arrow each render — `formatInfoOverlay` is creation-only and warns on every new identity. The diff is not against the chart's live state: an imperative call on the instance (`setChartType`, a container resize) is not undone by an unchanged `options` prop.

**Hook** — imperative access to `ChartInstance` for drawing tools, live feeds, custom plugins:

```tsx
function MyChart({ candles }: { candles: CandleData[] }) {
  const { containerRef, chart } = useTrendChart({
    candles,
    theme: 'dark',
    features: [registerDrawingTools],
  });
  useEffect(() => {
    if (!chart) return;
    chart.setDrawingTool('hline');
  }, [chart]);
  return <div ref={containerRef} style={{ width: '100%', height: 400 }} />;
}
```

`chart` is `null` before mount, the live instance after — drops into `useEffect` deps cleanly.

`features` takes register functions from `@trendcraft/chart/features`. The `signals`, `trades`, `drawings`, `backtest`, `patterns` and `scores` props need their feature. Features are attached when the chart is created; changing the array later has no effect.

In both the React and Vue wrappers, setting `signals`, `trades`, `backtest`, `patterns` or `scores` back to `undefined` clears that overlay with its remove method. A prop that was never set does not clear anything, so an overlay added through the chart instance stays.

`indicators` entries are matched by object identity. An entry still in the list keeps its series, with its legend visibility and pane position; pass the same object for an indicator that has not changed (memoised, or built once). A new entry in the place of one that left (a recomputed indicator, `[sma, rsi]` → `[sma2, rsi]`) takes over that entry's place: its position among the series and in the legend and, when both have a pane of their own, that pane's position and height. Any other new entry is added after the existing ones, so inserting one mid-list does not reorder panes.

### Vue

```typescript
import { TrendChart, useTrendChart } from '@trendcraft/chart/vue';
```

**Component** — same prop surface as React; every chart event is re-emitted under its own name (`click`, `visibleRangeChange`, `crosshairMove`, …) with the chart's payload. `@click` is therefore the chart's `ChartClickData`, not the DOM `MouseEvent`; to handle the raw DOM click, listen on an element wrapping the component. `seriesEditRequest` / `seriesRemoveRequest` are subscribed only when the parent listens to them at mount, because the legend shows its ⚙ / ✕ only while someone listens — a listener added after mount (a conditional binding) does not subscribe them:

```vue
<TrendChart
  :candles="candles"
  :indicators="[sma(candles, { period: 20 }), rsi(candles)]"
  :backtest="backtestResult"
  :features="[registerBacktest]"
  theme="dark"
  @click="(data) => data.time !== null && showBar(data.index)"
  @crosshairMove="onCrosshairMove"
  @series-edit-request="openSettings"
/>
```

**Composable** — takes the same `on*` handlers as the React hook; they are read when an event fires, except `onSeriesEditRequest` / `onSeriesRemoveRequest`, which must be in the options at mount to be subscribed:

```vue
<script setup>
const { containerRef, chart } = useTrendChart({
  candles: () => props.candles,
  theme: 'dark',
  onClick: (data) => console.log(data.time),
});
</script>
```

`chart` is a `ShallowRef<ChartInstance | null>`. **Do not** wrap it in `ref()` — Vue's deep reactivity proxy corrupts the chart's internal state. Option values accept plain values, refs, or getters (use a getter to make a prop reactive).

## Headless API

Available from `@trendcraft/chart/headless` — no DOM or Canvas dependency. Suitable for Node, SSR, tests, and custom renderers.

```typescript
import {
  DataLayer, TimeScale, PriceScale, LayoutEngine, Viewport,
  SeriesRegistry, RendererRegistry,
  DrawHelper,
  introspect, type IndicatorPreset, INDICATOR_PRESETS,
  lttb, decimateCandles, getDecimationTarget,
  autoFormatPrice, autoFormatTime, formatCrosshairTime, formatVolume,
  detectPrecision, fixedPriceFormatter,
  DARK_THEME, LIGHT_THEME,
  defineSeriesRenderer, definePrimitive,
} from '@trendcraft/chart/headless';
```

`connectIndicators` is **not** available in the headless entry — it orchestrates a live chart instance, which requires DOM.

### Key headless classes

| Class | Purpose |
|---|---|
| `DataLayer` | Holds candles + series. Internal mutation API. |
| `TimeScale` | Index ↔ pixel X conversion. Manages pan / zoom. Its `timeZone` field (IANA name, `undefined` = UTC) sets the zone `getDateTicks` finds day boundaries in. |
| `PriceScale` | Price ↔ pixel Y. One per pane. |
| `LayoutEngine` | Computes pane rectangles from `LayoutConfig` + canvas size. |
| `Viewport` | Combines TimeScale / PriceScale / input handling. |
| `SeriesRegistry` | Introspection rules registry. Exported singleton `defaultRegistry`. |
| `RendererRegistry` | Custom series renderer registry (per chart instance in the DOM chart). |

### Introspection

```typescript
const result = introspect(myIndicatorData);
// {
//   seriesType: 'band',         // resolved visual type
//   rule: IntrospectionRule,    // matched rule (or null)
//   preset: IndicatorPreset,    // matched preset (or null)
//   pane: 'main' | 'sub' (or custom pane id),  // resolved pane hint
//   config: SeriesConfig,       // merged config
//   yRange?: [number, number],  // from __meta
//   referenceLines?: number[],  // from __meta
// }
```

Use `introspect()` to replicate the chart's auto-detection in custom code (e.g. building a legend UI or a server-side chart image renderer).

### Decimation

```typescript
lttb(data: readonly DataPoint<number | null>[], targetCount: number, indexOffset?: number): DecimatedPoints<number | null>
// Largest-Triangle-Three-Buckets downsampling. targetCount = target point count.
// Gaps (nulls) at least 2 * data.length / targetCount points wide split the data
// into stretches downsampled separately, with one null kept between them, so
// those gaps stay gaps. At most targetCount + 1 points.

decimateCandles(candles: readonly CandleData[], startIndex: number, endIndex: number, maxBars: number): DecimatedCandles
// OHLC aggregation for candles.

getDecimationTarget(dataCount: number, pixelWidth: number, minPixelsPerPoint?: number): number
// Heuristic: one point per pixel column, with a floor.
```

### Formatters

```typescript
autoFormatPrice(price: number): string
autoFormatTime(time: number, prevTime: number | null, intervalMs?: number, timeZone?: string): string
formatCrosshairTime(time: number, timeZone?: string, intervalMs?: number): string
// intervalMs: bar interval; at one day or more the label is the date alone.
// timeZone: IANA name the wall clock is read in; UTC when omitted.
formatVolume(vol: number): string
detectPrecision(values: number[]): number
fixedPriceFormatter(precision: number): (price: number) => string
```

## Introspection and presets

The chart uses a three-tier resolution path when deciding how to render a series:

1. **`__meta`** — if present, its `overlay`, `label`, `yRange`, `referenceLines` are authoritative. When the series is added to a chart, its `lineLabels` (EMA Ribbon's `["EMA 8", ...]`) become the series' `channelLabels`, keyed by the lines the value splits into in order, when the series and its preset give none and the names and lines are as many. The headless `introspect()` leaves them out.
2. **`SeriesRegistry` rules** — pattern-match the first non-null value shape to a series type (`line`, `band`, `cloud`, etc.).
3. **Indicator presets** — per-rule defaults for color, lineWidth, etc. Presets keyed by preset name.

### Adding custom rules

```typescript
chart.addRule({
  name: 'myShape',
  test: (value) => typeof value === 'object' && value !== null && 'a' in value && 'b' in value,
  seriesType: 'line',
  defaultPane: 'sub',
  decompose: (value) => ({ a: value.a, b: value.b }),
});
```

### Adding custom presets

```typescript
chart.addPreset('myShape', {
  color: '#FF9800',
  lineWidth: 2,
  pane: 'sub',
});
```

Presets override built-ins for the same name. Use this to re-skin built-in indicators without forking.

A preset's `pane` is `'main'`, `'sub'` or `'volume'`. On a preset keyed by an indicator id, `pane: 'volume'` places that indicator over the volume bars when it is added through `connectIndicators` (see `SeriesConfig.pane`); the bundled Volume MA preset does this.

### TrendCraft preset bundle (`@trendcraft/chart/presets`)

```typescript
import { registerTrendCraftPresets } from '@trendcraft/chart/presets';

registerTrendCraftPresets(chart);
```

`registerTrendCraftPresets(chart)` is an opt-in helper that registers introspection rules **and** visual presets for TrendCraft-specific indicator output shapes — e.g. `klinger` `{ kvo, signal, histogram }`, `connorsRsi` `{ crsi, ... }`, `adaptiveRsi` `{ rsi, effectivePeriod, volatilityPercentile }`, `vsa`, `emaRibbon`, `fairValueGap` / `orderBlock` box zones, `fractals`, and more. It also registers the custom renderers those shapes need (FVG / order-block zones and fractal markers).

Four of these indicators report a state for each bar, and the bundle draws the state, not only a number:

| Indicator | Drawn as | `channelColors` keys |
|---|---|---|
| `volumeAnomaly` | Volume over its average as bars, a line at 2 (the default `highThreshold`). A flagged bar takes the colour of its level; the rest are faint. A bar can also be flagged by its z-score below the line. The warm-up bars are left out. | `high`, `extreme`, `normal` |
| `volumeTrend` | Confidence as bars, above zero in a price uptrend and below it in a downtrend, from -100 to 100. Confirmed bars take the up / down colour, divergent ones their own. Bars with no reading are left out. | `up`, `down`, `divergence` |
| `vsa` | Volume over its average as bars coloured by the side the bar type points to (strength: no supply, stopping volume, test, spring, effort up; weakness: no demand, upthrust, effort down; climax: climactic action, absorption), with spread over ATR as a line. A line at 1 marks both averages. The warm-up bars, before the volume average and ATR exist, are left out. | `spread`, `strength`, `weakness`, `climax`, `normal` |
| `volatilityRegime` | The percentile the regime is classified by (the average of the ATR and bandwidth percentiles) as a line from 0 to 100, over a background shaded by regime (`normal` is left clear), with lines at the default thresholds 25, 75 and 95. | `percentile`, `low`, `high`, `extreme` |

The legend names the states, and the crosshair readout gives the bar's state with its value (`1.85× average · z 2.40 · high`, `down · divergence · 32`, `stopping volume · spread 0.82 · volume 1.90`, `high · 81.5`). `normal` colours the bars in no state of note, which are otherwise drawn in the theme's secondary text colour at 40% opacity. A key a series' `channelColors` leaves out keeps its default colour, so `{ divergence: '#ffffff' }` recolours only the divergent bars.

It also registers a primitive named `gapAnalysisZones` that draws the gaps of every visible Gap Analysis series on the price chart: each gap's price range, from the close before it to the open of the gap bar, as a zone that runs right until the gap is filled (to the right edge while it is still open). Only gaps that cross the visible bars are drawn, and of the open ones only the latest 20. Gaps up take the theme's `upColor` and gaps down its `downColor`, fainter once filled. A Gap Analysis series with no gap shows "No gaps found" in its pane. `chart.removeAllPrimitives()` removes this primitive too; call `registerTrendCraftPresets(chart)` again to bring it back.

Generic shapes (band, MACD-like oscillators, plain numbers, etc.) are handled by the chart core, so this call is only needed when you feed it TrendCraft-specific indicator output. Without it those shapes fall through to generic rendering and may show no visible series. Call it once, right after `createChart`, before adding the affected indicators.
