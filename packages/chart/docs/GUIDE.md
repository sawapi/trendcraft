# @trendcraft/chart — Guide

A conceptual walkthrough of `@trendcraft/chart`. If you just want to get pixels on screen, the README's Quick Start is the place to start. This guide is for when you need to understand _why_ the chart behaves the way it does, or you're reaching for a less-common feature.

![NVDA daily with a 5/20/60 SMA ribbon, RSI, and MACD](./assets/hero-candle.png)

## Table of Contents

- [What this library is (and isn't)](#what-this-library-is-and-isnt)
- [Data model](#data-model)
- [Coordinate system and scales](#coordinate-system-and-scales)
- [Render loop](#render-loop)
- [Panes and layout](#panes-and-layout)
- [Auto-detection from `__meta`](#auto-detection-from-__meta)
- [Adding indicators: which API?](#adding-indicators-which-api)
- [Extra visualization layers](#extra-visualization-layers)
- [Theming](#theming)
- [Viewport and navigation](#viewport-and-navigation)
- [Events](#events)
- [Live data](#live-data)
- [Performance](#performance)
- [SSR and non-browser environments](#ssr-and-non-browser-environments)
- [Accessibility](#accessibility)
- [Cleanup and lifecycle](#cleanup-and-lifecycle)

---

## What this library is (and isn't)

`@trendcraft/chart` is a Canvas-based charting library built specifically for financial time series. It optimizes for three things:

1. **Indicator auto-detection** — pass a `trendcraft` indicator output and the chart figures out where it belongs, what scale it needs, and what reference lines to draw.
2. **A small, focused runtime** — no runtime dependencies, ~43 kB main bundle (brotli, size-limit enforced), one canvas per chart, no virtual DOM.
3. **Extensibility as a plugin system, not a configuration tree** — custom series types and overlays ship as plain functions you register.

What it's **not**:

- Not a general-purpose plotting library. There's no stacked-bar, no 3D, no pie chart. Financial primitives only.
- Not a drop-in replacement for TradingView Lightweight Charts, though the surface is similar. Type names and auto-detection conventions differ.
- Not tied to `trendcraft`. The core accepts `{ time, value }[]` arrays from any source; the `trendcraft` peer just adds nicer defaults.

## Data model

Everything the chart draws is either:

| Kind | Shape | Example |
|---|---|---|
| **Candles** | `{ time, open, high, low, close, volume }[]` | Price data fed via `setCandles()`. Closes alone can be `{ time, value }[]`: see [Close-only data](./API.md#close-only-data) |
| **Series** | `{ time, value }[]` where `value` is a number, `null`, or an object | Indicators fed via `addIndicator()` |
| **Drawings** | Discriminated union (`hline`, `trendline`, etc.) | User-drawn annotations via `addDrawing()` |
| **Overlays** | Framework-provided helpers (`addSignals`, `addTrades`, `addBacktest`, `addPatterns`, `addScores`) | Pre-baked visualizations of higher-level trading concepts |

Drawings and overlays are optional features: register them from `@trendcraft/chart/features` (`registerDrawingTools`, `registerMarkers`, `registerBacktest`, `registerScores`, or `registerAll`). A chart that never uses them does not ship their code. See [API.md#optional-features](./API.md#optional-features).

`time` is always epoch milliseconds (the chart's `TimeValue` type — the same epoch-ms `time` carried by `trendcraft`'s normalized candles). `value` shape varies — see [Auto-detection from `__meta`](#auto-detection-from-__meta).

### Compound values

`trendcraft` indicators often return compound objects:

```typescript
rsi(candles)             // [{ time, value: number | null }]
bollingerBands(candles)  // [{ time, value: { upper, middle, lower, percentB, bandwidth } }]
ichimoku(candles)        // [{ time, value: { tenkan, kijun, senkouA, senkouB, chikou } }]
macd(candles)            // [{ time, value: { macd, signal, histogram } }]
```

The chart introspects the first non-null value to pick a series type and pane. You never have to split a compound object into separate line series yourself.

## Coordinate system and scales

Internally, every point goes through two scales:

- **TimeScale** — maps candle **index** (not timestamp) to pixel X. Indices are used so that zooming and panning stay snappy even when timestamps are irregular (weekends, market holidays).
- **PriceScale** — maps price to pixel Y. One price scale per pane, plus an optional left scale for dual-scale panes.

`DrawHelper` (exposed to plugins) wraps these with `draw.x(index)` and `draw.y(price)`.

Event data is expressed in candle terms — the snapped index and its OHLCV — not pixels:

```typescript
chart.on('crosshairMove', (data) => {
  // `on` handlers receive `unknown` — narrow to the event's payload type
  const move = data as CrosshairMoveData;
  move.time;   // epoch ms of the snapped candle (null over the empty margin or when leaving the plot area)
  move.index;  // candle index (null as for time)
  move.ohlcv;  // { open, high, low, close, volume } (null as for time)
  move.paneId; // pane under the pointer (null when leaving the plot area, or over no pane with a candle snapped)
});
```

## Render loop

The chart uses a single `requestAnimationFrame` loop. Mutations (`setCandles`, `addIndicator`, viewport changes, etc.) mark the chart dirty; the next frame consumes the dirty state and repaints. You never call `render()` yourself.

Consequences:

- Calling 100 `updateCandle()` in a tight loop costs roughly 1 paint, not 100.
- If you're doing bulk mutations from a batch of WebSocket messages, use `batchUpdates()` to make the dirty-flag bookkeeping explicit:

  ```typescript
  chart.batchUpdates(() => {
    for (const tick of ticks) chart.updateCandle(tick);
    chart.addDrawing(myDrawing);
  });
  ```

- The loop is auto-suspended when the chart is destroyed. `destroy()` is idempotent.

## Panes and layout

A "pane" is a horizontal row with its own price scale. By default the chart has one pane (price) plus an auto-managed volume pane. Indicators with `overlay: false` each get their own pane below.

You rarely configure panes directly. When you do, it looks like this:

```typescript
chart.setLayout({
  panes: [
    { id: 'main', flex: 3 },                          // price pane
    { id: 'volume', flex: 1 },                        // volume pane
    { id: 'rsi', flex: 1, yRange: [0, 100], referenceLines: [30, 70] },
    { id: 'macd', flex: 1 },
  ],
  gap: 4,
  scrollbar: true,
});
```

Panes auto-remove when their last series is removed (except `main` and `volume`, which are sticky).

A series can also be drawn over the volume bars, on the volume scale, with `pane: 'volume'`. With `registerTrendCraftPresets(chart)`, Volume MA goes there, so each bar can be read against its average:

```typescript
conn.add('volumeMa', { period: 20 }); // a line over the volume bars
chart.addIndicator(mySeries, { pane: 'volume' }); // any series on the volume scale
```

On a chart created with `volume: false`, such a series gets a pane of its own instead. Hiding volume later (`setShowVolume(false)`) hides the series with the bars, and showing volume brings both back.

For dual-scale panes (overlaying two series with incompatible ranges in the same pane), set `leftScale`:

```typescript
chart.setLayout({
  panes: [{
    id: 'main',
    flex: 3,
    leftScale: { mode: 'linear' },  // enables dual-scale
  }],
});
chart.addIndicator(mySecondarySeries, { pane: 'main', scaleId: 'left' });
```

## Auto-detection from `__meta`

![Five indicators auto-placed from their metadata — SMA, Bollinger Bands, RSI, Stochastics, MACD](./assets/auto-detection.png)

When you pass an indicator series to `addIndicator()`, the chart does two things:

1. **Reads `__meta`** if present. `trendcraft` indicators attach a `__meta: SeriesMeta` property describing the indicator's domain characteristics (label, overlay vs. sub-pane, Y-range, reference lines). The chart translates these to pane placement.
2. **Falls back to shape introspection.** For untagged data, the chart inspects the first non-null value. A `number` becomes a line, `{ upper, middle, lower }` becomes a band, etc.

This is why you can write `chart.addIndicator(sma(candles))` without passing a pane id — `trendcraft`'s `sma` sets `overlay: true` in its `__meta`, the chart puts it on the price pane, and reads the label for the legend.

### Bypassing auto-detection

Pass a `SeriesConfig` to override:

```typescript
chart.addIndicator(mySeries, {
  pane: 'sub',                   // auto-generate a fresh sub-pane
  type: 'histogram',             // force a specific renderer
  color: '#FF9800',
  label: 'My Indicator',
  yRange: [0, 1],
});
```

With `type: 'histogram'`, a `color` fills every bar. Leave it out and `histogramColorBy` picks each bar's colour:

- `'candle'` (default): the candle's direction, in the theme's volume colours.
- `'sign'`: up at or above zero, down below it, in the theme's candle colours.
- `'change'`: up when the value is higher than the previous bar's, down when lower, in the theme's candle colours. An equal value keeps the previous bar's colour.

The legend swatch takes the up colour the bars are drawn in. The value range always includes zero, because the bars stand on it.

A multi-line series shows one legend swatch, the colour of its first line. To name each line in the legend, pass `channelLabels`, keyed like `channelColors`:

```typescript
import { highestLowest } from 'trendcraft';

chart.addIndicator(highestLowest(candles, { period: 20 }), {
  label: 'Range 20',
  channelColors: { highest: '@profit', lowest: '@loss' },
  channelLabels: { highest: 'High', lowest: 'Low' },
});
```

The legend then reads `Range 20 ● High ● Low`, each swatch in its line's colour, and the crosshair readout shows `High:` and `Low:` in place of the data keys. The ATR Stops preset names its four lines this way. A series can also name its lines in `__meta.lineLabels`, which the chart reads when no `channelLabels` is given: `emaRibbon()` does, so a ribbon reads `EMA Ribbon(8, 13, 21, 34, 55) ● EMA 8 ● EMA 13 …` without any options.

The keys must be ones the series is drawn with: here those of the `{ highest, lowest }` shape the chart recognises. For a shape of your own, register a rule first (see [Custom introspection rules](#custom-introspection-rules)).

`'sub'` mints a new auto-generated sub-pane on every call; any other string is a literal pane id — indicators passing the same id share that pane.

### Custom introspection rules

If you have custom indicators with a non-standard compound shape, register a rule:

```typescript
chart.addRule({
  name: 'myCustomShape',
  test: (value) => typeof value === 'object' && value !== null && 'score' in value,
  seriesType: 'line',
  defaultPane: 'sub',
  decompose: (value) => ({ score: value.score }),
});
```

`chart.addRule` delegates to the shared default registry. In headless code, import `defaultRegistry` from `@trendcraft/chart/headless` and call `defaultRegistry.addRule(rule)`.

Custom rules are consulted most-recently-registered first, with built-in rules last — when two custom rules match the same shape, the later-registered rule wins. Useful when you want to share conventions across a team without each caller configuring the chart.

## Adding indicators: which API?

The chart exposes two APIs that both attach indicator data to a chart. They are not redundant — they target different workflows.

| API | Use it when |
|---|---|
| `chart.addIndicator(series, config?)` | You have one or two indicators, you compute them yourself, and you want imperative add/remove. Returns a `SeriesHandle` for `update`/`setData`/`setVisible`/`remove`. |
| `connectIndicators(chart, opts)` | You want preset-driven setup (parameter schemas, palette, default panes), bulk add via id, and/or live-mode wiring through `createLiveCandle`. |

Decision flow:

```
                     Are you adding indicators by preset id ("sma", "rsi", …)?
                              │                            │
                            yes                           no
                              ▼                            ▼
                  connectIndicators(chart, …)     chart.addIndicator(series)
                              │
                  ── live feed?  yes ──► pass `{ live }`. The connection
                  │                       advances on `tick` /
                  │                       `candleComplete`.
                  └── static? pass `{ candles }`. Indicators are
                              computed once.
```

`connectIndicators` is implemented on top of `addIndicator` — the two are layered, not exclusive. You can call `addIndicator` for ad-hoc series alongside an active connection (for example, a custom signal overlay) without conflict.

### Glossary — series terminology

These three terms appear throughout the API and look similar; they describe different stages of the same pipeline.

| Term | Meaning |
|---|---|
| `Series<T>` | The input. A plain array `{ time: number, value: T }[]` returned by every `trendcraft` indicator, optionally tagged with a `__meta` property. |
| `ResolvedSeries` | An intermediate step. After introspection (auto-detection or your `SeriesConfig` overrides), the chart knows which pane, color, type, and channel layout to use. Exported as a type from `@trendcraft/chart/headless` (the computed series rendering info). |
| `SeriesHandle` | The output of `addIndicator`. The handle you keep to mutate or remove the series later. Stable across `update()` calls; invalidated by `remove()`. |

### Validation behavior

Public-API methods (`addIndicator`, `addSignals`, `addTrades`, `addBacktest`, `setCandles`, `updateCandle`) **do not throw** on bad input. They log via `console.warn` and emit a typed `error` event with a stable {@link ChartErrorCode}:

```typescript
chart.on('error', (data) => {
  const { code, message, detail } = data as ChartErrorPayload;
  if (code === 'INVALID_SHAPE') { /* … */ }
});
```

Top-level rejections (`INVALID_INPUT`) cause the call to be a no-op. So does calling an overlay or drawing method whose feature is not registered (`FEATURE_NOT_REGISTERED`, warned once per feature). A backtest result whose `equityCurve` is missing or does not line up with the candles is drawn without its equity curve (`NO_EQUITY_CURVE`, warned once per result). Per-element rejections (`INVALID_SHAPE`) drop the offending entries and accept the rest, so a single bad row does not blank a whole signal overlay.

## Extra visualization layers

Some indicators produce output that doesn't fit the `Series<T>` line/band model — S/R zones, regime backgrounds, Andrew's Pitchforks, volume-by-price histograms, structural breaks. These ship as **primitive plugins** instead of presets, and stay tree-shakeable.

```typescript
import {
  connectRegimeHeatmap,
  connectSmcLayer,
  connectWyckoffPhase,
  connectSrConfluence,
  connectTradeAnalysis,
  connectSessionZones,
  connectAndrewsPitchfork,
  connectVolumeProfile,
} from '@trendcraft/chart';
```

See [API.md#built-in-plugins](./API.md#built-in-plugins) for the full list. Each `connect*` returns an update handle (`update()`, `remove()`) so the layer can refresh when new data arrives.

Four indicators (`autoTrendLine`, `channelLine`, `fibonacciRetracement`, `fibonacciExtension`) have an even lighter delivery: their shape maps directly to the chart's built-in drawing types, so small helpers (`addAutoFibRetracement` etc.) convert swing anchors into `Drawing` objects you manage via `chart.addDrawing` / `removeDrawing`. See [API.md#drawing-auto-injection-helpers](./API.md#drawing-auto-injection-helpers).

## Theming

The chart ships with `DARK_THEME` and `LIGHT_THEME`. Both are plain `ThemeColors` objects you can fork:

```typescript
import { createChart, DARK_THEME } from '@trendcraft/chart';

const chart = createChart(container, {
  theme: {
    ...DARK_THEME,
    background: '#0a0e1a',
    upColor: '#00c853',
    downColor: '#d50000',
  },
});

chart.setTheme('light'); // runtime swap
```

`upColor` and `downColor` colour more than the candles: buy and sell signals, winning and losing trades, stop-loss and take-profit exits, drawdown shading, chart patterns, order blocks, trend regimes, and the up and down lines of the built-in indicator presets use them too. Give them as hex or `rgb()` colours: zones and regimes in a colour the chart cannot read (`green`, `hsl()`) keep the built-in green and red.

### Blue and orange themes

Green and red look alike with red-green colour blindness. `BLUE_ORANGE_DARK_THEME` and `BLUE_ORANGE_LIGHT_THEME` use blue for up and orange for down. Their line palette, their profit and loss colours and the lines drawn over candle colours (MACD, ADX, the Ichimoku cloud) are chosen to stay apart from those two:

```typescript
import { createChart } from '@trendcraft/chart';
import { BLUE_ORANGE_DARK_THEME } from '@trendcraft/chart/themes';

const chart = createChart(container, { theme: BLUE_ORANGE_DARK_THEME });
```

They do not change the score heatmap and the Wyckoff phases, which use their own green and red, or an indicator with a fixed colour of its own.

### Palette and colour names

A series with no `color` of its own takes the next free colour of the theme's palette. Each built-in theme has its own palette: every colour has at least 3:1 contrast with that theme's background and stays clear of the candle colours. Switching the theme recolours these series.

A colour can also name a theme colour instead of giving one. `color` and `channelColors` accept these tokens, resolved against the current theme each time the chart draws:

| Token | Colour |
|---|---|
| `'@up'`, `'@down'` | The theme's `upColor` / `downColor`, for lines and marks that mean what the candles mean (the MACD histogram, +DI and -DI, Supertrend, the Fractals triangles) |
| `'@profit'`, `'@profitSoft'`, `'@loss'`, `'@lossSoft'` | Profit-side and loss-side lines (take-profit and stop levels); the soft shade is a second line of the same meaning |
| `'@neutral'` | A state that is neither (a sideways regime) |
| `'@accent'`, `'@accentAlt'` | The main line of an indicator with several lines (the MACD line, %K), and the line beside it (a signal line, %D, ADX) or marks drawn over the candles (Parabolic SAR, ZigZag). `'@accent'` also marks the entry of a trade |
| `'@cloudUp'`, `'@cloudDown'` | The Ichimoku cloud, by which Senkou span is on top. Give them as hex or `rgb()`: in another form the cloud has edges but no fill |
| `'@palette.N'` | Entry `N` of the theme palette, wrapping at its length |

Profit and loss are their own colours, apart from the candle colours: a stop line never reads as a candle, even after you change `upColor` / `downColor`. A custom theme can set its own palette and semantic colours:

```typescript
chart.setTheme({
  ...DARK_THEME,
  palette: ['#4fc3f7', '#ffb74d', '#ba68c8', '#aed581', '#f06292'],
  semantic: { loss: '#ff7043' }, // the others keep the built-in values
});
```

When `palette` or `semantic` is left out, the built-in colours for the theme's `mode` (`'dark'` or `'light'`) are used. Without a `mode`, the chart reads it from `background`, so `{ ...DARK_THEME, background: '#ffffff' }` gets the light colours. A background it cannot read as an opaque colour (`transparent`, a colour with alpha, a CSS variable) counts as dark, with a warning; set `mode` to choose.

A hex `color` stays as given. See [API.md#theme-colours](./API.md#theme-colours) for how palette slots behave when the palette length changes.

## Viewport and navigation

The time axis has four navigational modes:

| Method | Use case |
|---|---|
| `setVisibleRange(start, end)` | Absolute control — show this time window |
| `setVisibleRangeByDuration('1M')` | Relative — show the last month |
| `setVisibleLogicalRange(from, to)` | Bar-index control — fractional, may extend beyond the data (the way to express empty space past the last candle). Read back with `getVisibleLogicalRange()` |
| `fitContent()` | Reset to show everything (data fills the full plot width, plus `timeScale.rightOffset` bar-slots of right padding — default 0, flush) |

`fitContent()` locks pan when all data is visible. Once the user zooms back in, pan re-engages.

To keep a permanent margin between the last candle and the price axis, set
`timeScale.rightOffset` (bar-slots, fractional allowed). The margin is
maintained while following the live edge and honored by `scrollToEnd`-style
navigation (keyboard End included), `fitContent()`, and duration presets. It
can be changed at runtime via `applyOptions({ timeScale: { rightOffset } })`.
A visible Ichimoku series widens the margin to the 26 bars its cloud reaches
ahead of the last candle.

### Keyboard

The chart captures keyboard when its canvas has focus (click it, or see [Accessibility](#accessibility)):

| Key | Action |
|---|---|
| ← → | Pan (Shift = 10 bars) |
| + / - | Zoom |
| Home / End | Jump to first / last bar |
| F | Fit content |

### Touch

On touch devices: single-finger pan, two-finger pinch-zoom, double-tap to fit content, and long-press to lock the crosshair. Drawing tools place points with discrete taps (two-tap tools show a preview between the first and second tap).

### Charts inside a scrolling page

By default the chart takes every wheel turn and swipe over it, which suits an app but stops a reader who scrolls down an article. For a chart embedded in a long page, leave vertical scrolling to the page:

```typescript
createChart(container, { interaction: { pageScroll: true } });
```

| Gesture | Default | `pageScroll: true` |
|---|---|---|
| Vertical wheel or trackpad scroll | Zooms | Scrolls the page |
| Vertical one-finger swipe | Kept by the chart | Scrolls the page |
| Sideways wheel, trackpad or one-finger swipe | Pans | Pans |
| Two fingers, trackpad pinch, Ctrl + wheel | Zooms | Zooms |
| ⌘ + wheel | Zooms | Zooms |
| Long press, then move | Moves the crosshair | Moves the crosshair |

Mouse drags, the scrollbar, taps and the keyboard work the same either way. A mouse user without a modifier key can still zoom with + and - once the chart has focus. `applyOptions({ interaction: { pageScroll } })` switches it at any time, for example when the chart goes full screen. Pass `false` to turn it off: leaving the option out keeps the current setting.

## Events

Subscribe via `chart.on(event, handler)`. Unsubscribe via `chart.off`. The handler receives its event's payload type (`ChartEventMap[event]`), so no cast is needed:

```typescript
chart.on("click", (data) => {
  // data: ChartClickData
  if (data.time !== null) console.log(data.time, data.shiftKey);
});
```

| Event | Payload |
|---|---|
| `crosshairMove` | `CrosshairMoveData` — time, index, ohlcv, paneId |
| `visibleRangeChange` | `VisibleRangeChangeData` — startTime, endTime, startIndex, endIndex (clamped to the data), plus `logicalRange: { from, to }` with the unclamped fractional window edges (a right-edge margin is only visible here) |
| `click` | `ChartClickData` — x, y, index, time, shiftKey, altKey, metaKey, ctrlKey; fires on pointer up |
| `doubleClick` | `ChartClickData` — same fields; fires on a double-click or double-tap |
| `resize` | `ChartResizeData` — `{ width, height }` |
| `paneResize` | `PaneResizeData` — `{ paneId, height }`; fires when the user drags a pane divider |
| `seriesAdded` | `SeriesAddedData` — `{ id, label }` |
| `seriesRemoved` | `SeriesRemovedData` — `{ id }` |
| `seriesEditRequest` / `seriesRemoveRequest` | `SeriesActionData` — `{ seriesId, anchorEl }`; the legend's ⚙ / ✕ was clicked (shown only while subscribed) |
| `dataFiltered` | `DataFilteredData` — `{ total, valid, removed }`; fires when invalid candles are dropped (`removed` = count) |
| `drawingComplete` | `Drawing` — fires after a click-to-place drawing finishes |
| `drawingToolChanged` | `DrawingToolChangedData` — `{ tool }`, the armed tool or `null` |
| `error` | `ChartErrorPayload` — `{ message, code?, detail? }`, non-fatal runtime warnings, and series renderers or primitives that throw while drawing (`code: "RENDER_ERROR"`, on every frame; the console warns once per series or primitive) |

## Live data

For live feeds, combine `trendcraft`'s `createLiveCandle` with `connectIndicators`. Full walkthrough in [LIVE.md](./LIVE.md).

At a glance:

```typescript
import { createChart, connectIndicators } from '@trendcraft/chart';
import { registerTrendCraftPresets } from '@trendcraft/chart/presets';
import { createLiveCandle, indicatorPresets } from 'trendcraft';

const chart = createChart(el, { theme: 'dark' });
registerTrendCraftPresets(chart); // teaches the chart TrendCraft-specific shapes
const live = createLiveCandle({ intervalMs: 60_000, history: candles });
const conn = connectIndicators(chart, {
  presets: indicatorPresets,
  candles,
  live,
});
conn.add('rsi');
ws.on('trade', (t) => live.addTick(t));
```

The chart's responsibility is only rendering; the candle aggregation and incremental indicator state live in `trendcraft`.

## Performance

These mechanisms keep large datasets (10K+ candles) responsive:

- **LTTB decimation.** Above a threshold, line series are downsampled using [Largest-Triangle-Three-Buckets](https://github.com/sveinn-steinarsson/flot-downsample) to roughly one point per pixel column. Gaps (null values) wide enough to see at that density stay gaps: the stretches between them are downsampled separately. Candlesticks are decimated by aggregation (OHLC reduction).
- **Incremental repaints.** Only dirty frames repaint. Crosshair moves repaint a single overlay, not the series layer.
- **Cached tick computation.** Axis labels, pane layouts, and pixel-snapped coordinates are memoized across frames where possible.
- **No per-frame allocation on the hot path.** `DrawHelper` is reused across frames; data points are read via index, not spread.

### Tips for large datasets

- Prefer `updateCandle()` over `setCandles()` for streaming — `setCandles` rebuilds internal caches, `updateCandle` patches them.
- If you're driving from React, pass indicators as stable references (don't recompute every render). The React wrapper compares arrays by reference.
- Use `chart.setVisibleRange()` to constrain rendering to a window when panning backlogs would trigger a full decimation pass.
- For historical backfill with millions of bars, consider feeding only the visible range on `visibleRangeChange` and paging the rest.

## SSR and non-browser environments

The main entry (`@trendcraft/chart`) throws a clear error if called without `document` — `createChart()` refuses to run server-side.

For SSR setups (Next.js, Remix, Astro, Nuxt), use `@trendcraft/chart/headless` on the server and `@trendcraft/chart` on the client. The headless entry exposes:

```typescript
import {
  DataLayer, TimeScale, PriceScale, LayoutEngine,
  introspect, autoFormatPrice, lttb,
} from '@trendcraft/chart/headless';
```

These are the same classes the browser chart uses internally — you can build server-side analytics, static previews, or tests without loading the canvas code.

For Next.js specifically, import `@trendcraft/chart` in a `useEffect` or a dynamic import with `ssr: false`. The React wrapper (`@trendcraft/chart/react`) handles this for you: it mounts in `useEffect`, which does not run during server rendering.

## Accessibility

Each chart mounts an `aria-live` region (`ChartAria`) that announces the OHLCV of the candle under the crosshair, with the labels from the chart's `locale` (`O`, `H`, `L`, `C`, `V` by default):

> "O 142.30, H 144.10, L 141.80, C 143.55, V 1,204,000"

Prices go through the chart's `priceFormatter`, and the volume is in the browser's number format (`1.204.000` in German). Indicator values and the bar's date are not announced. Announcements are debounced by 300 ms (the announcement fires 300 ms after the crosshair settles) so screen readers don't get spammed. There is no option to turn the region off yet.

Keyboard navigation works as documented in [Viewport and navigation](#viewport-and-navigation). The focusable element is the chart's canvas (`tabindex="0"`), not the container you passed to `createChart`; arrow keys pan only while it has focus. To focus it from code, call `container.querySelector("canvas")?.focus()`.

## Cleanup and lifecycle

Always call `destroy()` when unmounting. It:

- Stops the render loop
- Removes all event listeners (including global `resize` / `visibilitychange`)
- Calls `destroy()` on every registered plugin
- Releases the canvas and container references

`destroy()` is idempotent — calling it twice is safe but wastes a function call.

The React and Vue wrappers call `destroy()` automatically on unmount.

For imperative code:

```typescript
const chart = createChart(container, options);
try {
  chart.setCandles(candles);
  // ... use chart ...
} finally {
  chart.destroy();
}
```

Or if you're driving the chart from a longer-lived parent component, keep the instance in a ref and destroy it in the cleanup phase of your framework's lifecycle hook.
