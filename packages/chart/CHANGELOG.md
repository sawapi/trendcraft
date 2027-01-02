# Changelog

All notable changes to `@trendcraft/chart` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed — the cursor did not show that a drawing tool was chosen

Choosing a drawing tool changes the cursor, but the first mouse move changed it
back. It now stays until the drawing is placed or the tool is put away, and
changes back right then instead of on the next mouse move.

### Fixed — a refused indicator stayed on the live source

With `connectIndicators({ live })`, an `add()` that threw because of its
parameters, such as a MACD whose fast period is not below its slow one, left the
indicator on the live source. It was computed on every bar without being drawn,
and adding it again under the same name threw `already registered`. Nothing is
left behind now.

### Fixed — destroying the chart inside an event listener

`chart.destroy()` can now be called from a listener of any event. Before:

- From `drawingComplete` or `drawingToolChanged`, when a click had just placed
  the drawing, it threw a `TypeError`.
- From `error`, when a plugin threw while drawing, it left the pane titles in the
  page. When `applyOptions` refused one option and turned the legend on in the
  same call, it left the legend.
- From `crosshairMove`, while a fling was running, the fling's animation frames
  went on for up to about half a second.

### Fixed — labels that lines ran through

- Fibonacci retracement and extension: each label now sits on its level line.
  The line used to run through the middle of the text. At the top edge of the
  pane the label goes under the line.
- Backtest: the equity curve stays below the summary figures at the top of its
  pane, which its peak could cover. The pane's scale leaves room for the lines
  the summary takes, up to half the pane. A pane with a fixed `yRange` keeps its
  range.
- Backtest: a result whose `sharpeRatio` is `null`, as JSON writes a `NaN`, no
  longer throws while drawing. The ratio is shown as "—".
- The titles and values of the panes below the price pane have a faint
  background, so they can be read over lines and bars, on screen and in an image
  from `toImage()`. On screen, a long title now ends at the price axis and no
  longer covers its labels.
- Wyckoff: the badge shows the confidence as a percentage,
  `Accumulation (65%)`, and leaves it out when it is 0, as it is for an unknown
  phase.

### Fixed — blurred bars and lines at 125% and 150% display scaling

At a pixel ratio that is not a whole number, such as 1.25 and 1.5 (common on
Windows, and with browser zoom):

- The edges of candles, volume and histogram bars, and the grid, crosshair and
  level lines fell inside a pixel and were drawn in a mixed colour. Their widths
  and positions are now whole device pixels, so a bar can be up to about two
  device pixels narrower than before.
- At some chart widths the whole picture, text included, was stretched by a
  pixel and blurred.

Bars and lines are the same as before at a pixel ratio of 1, 2 or 3.

### Fixed — zooming out stopped before all the bars were in view

Zooming out with the wheel, a pinch or the `-` key stopped at one pixel per bar.
With more bars than the chart has pixels, such as 1,000 bars on a 940 px chart,
the first and last ones could not be brought back. It now goes on until every bar
is in view, as `fitContent()` shows them, down to 0.1 px per bar.

Small zoom steps were dropped, so a slow trackpad scroll or pinch stopped even
earlier, and the wheel could not zoom in from a fitted view of several thousand
bars. Every step now counts.

Zooming in with the wheel after zooming out to the limit now zooms around the
cursor, not around the place where the zoom out began.

### Added — blue and orange themes for red-green colour blindness

`BLUE_ORANGE_DARK_THEME` and `BLUE_ORANGE_LIGHT_THEME`, from the new entry
`@trendcraft/chart/themes`, draw up in blue and down in orange. The two stay apart
with protanopia and deuteranopia, where green and red look alike:

```ts
import { BLUE_ORANGE_DARK_THEME } from "@trendcraft/chart/themes";

chart.setTheme(BLUE_ORANGE_DARK_THEME);
```

The score heatmap and the Wyckoff phases keep their own green and red.

A theme's `semantic` has four new optional names, which any theme can set and any
series can use as a colour:

- `accent` and `accentAlt`: the two lines of MACD, PPO, TRIX, TSI, KST, Klinger,
  Stochastics and CVD with a signal line. `accent` is also the volume average,
  the VSA spread and the entry mark of a trade; `accentAlt` the ADX, Parabolic
  SAR, ZigZag, the short Force Index, chart patterns of no direction and
  trailing-stop exits.
- `cloudUp` and `cloudDown`: the Ichimoku cloud.

Their built-in colours are the ones these had, so the built-in themes look the
same.

### Changed — marks for up and down follow the theme's candle colours

A theme with its own `upColor` and `downColor` recoloured the candles and left
the marks around them green and red. These now take the theme's colours:

- buy and sell signals, trades, and the trades, stop-loss and take-profit exits
  and drawdown shading of a backtest;
- chart patterns, `connectPricePatterns`, `connectTradeAnalysis`, the order
  blocks, sweeps and structure breaks of `connectSmcLayer`, and the trending
  regimes of `connectRegimeHeatmap`;
- the dots of `connectSqueezeDots` (down colour while the squeeze is on, up
  colour on its release);
- the up and down lines and bars of the MACD, PPO, Klinger, DMI, Vortex, Aroon,
  Supertrend, Swing Points, Session Breakout, Highest and Lowest presets, and
  the zones of the FVG and Order Block presets.

Nothing changes with the built-in themes, except for an indicator whose own
`color` you set to exactly their green or red. Two lines of one indicator still
never get the same colour: a DMI line that would match the ADX takes a palette
colour instead. To keep the green and red of an
indicator under your own theme, pass them as its `channelColors` or `color`.
If you draw with `@trendcraft/chart/headless` yourself: the `channelColors` of
MACD, DMI, Stochastics, Ichimoku, Aroon and Supertrend, and the `color` of
Parabolic SAR, from `INDICATOR_PRESETS` and `introspect` now hold tokens such as
`"@up"` and `"@accent"`, as the Pivot Points ones already did.
`resolveThemeColor` from `@trendcraft/chart` turns them into colours.

### Changed — smaller files

Internal property names, the ones with a leading underscore, are shortened in the
published files. The main entry is about 0.9 kB smaller (minified and brotli),
and so are the React and Vue wrappers. The names on the exported
`InternalSeries` type, such as `_dataVersion`, are unchanged. Code that reached
into other underscore properties of a chart, which was never supported, no longer
finds them.

## [0.12.1] - 2026-12-31

This release fixes the best and worst price lines that `connectTradeAnalysis`
draws for losing long trades, which were swapped, and adds the descriptions that
editors were missing for 25 functions. No code needs to change, unless you pass
your own short trades without a `direction`.

### Fixed — MFE and MAE were swapped on losing long trades

`connectTradeAnalysis` and `createTradeAnalysis` guessed the side of a trade
without a `direction` from its result, so a losing long was drawn as a short:
its best price in red and its worst in green. `runBacktest` leaves `direction`
out for longs, so this affected every losing long of a backtest. Such a trade is
now taken as long. If you pass your own short trades, give them
`direction: "short"`.

### Fixed — functions without a description in editors

25 exported functions and components had no description where editors look for
one, among them `useTrendChart` and `TrendChart` for React and Vue, and the
`create*` / `connect*` pairs of seven plugins. Hovering over them now shows what
they do.

## [0.12.0] - 2026-12-31

This release makes the SMC layer readable when it is crowded: its labels no
longer cover each other or the candles. Charts without the SMC layer do not
change, and no code needs to.

### Changed — SMC labels no longer cover each other or the candles

With all its sources connected, the SMC layer wrote most of its labels over one
another once more than a few months were in view, and many over the candles. It
now draws a label only where it covers no candle, no BOS / CHoCH or swept-level
line, no sweep marker and no other label. A label moves to another corner or
along its edge to fit, and stays there while the chart pans. When there is no
room for all, unused order blocks come first, then BOS / CHoCH, sweeps, open
FVGs, used order blocks and filled FVGs; zooming in brings back the rest. The
zones, lines and markers all draw as before.

`connectSmcLayer(chart, sources, { labels: "all" })` (and the same option of
`createSmcLayer`) draws every label at its usual place again, and
`labels: "none"` draws none.

### Fixed — "BOS" and "CHoCH" written over each other

Every change of character is also a break of structure, so with both `bos` and
`choch` given, the same line was drawn twice with one label on top of the other.
It is now drawn once, as "CHoCH".

## [0.11.0] - 2026-12-30

This release makes the chart easier to embed: a page can scroll past it, it
takes plain `{ time, value }` data, and its crosshair readout can be hidden. It
also fixes zooming with Ctrl and a mouse wheel, and quick swipes that reset the
zoom. The time axis labels of intraday charts look different. Existing
JavaScript needs no change; for TypeScript, see the note on `candles` under
[price data](#added--price-data-as--time-value--points).

### Added — `interaction.pageScroll` leaves vertical scrolling to the page

The chart takes every wheel turn and swipe over it, so a reader scrolling down a
long page stopped at an embedded chart. With
`interaction: { pageScroll: true }`, vertical wheel turns and one-finger swipes
scroll the page, sideways ones pan the chart, and two fingers, a trackpad pinch
or Ctrl / ⌘ with the wheel zoom it. The default does not change. See "Charts
inside a scrolling page" in the guide.

### Changed — bundle size limits

The budget for 0.11.0: the main entry goes from 52 kB to 53 kB, and the
headless entry from 14 kB to 14.5 kB, as it includes the wheel and touch
handling. The other entries keep their limits.

### Added — price data as `{ time, value }` points

`setCandles` and `updateCandle`, and the `candles` prop of the React and Vue
wrappers, now also take `{ time, value }` points, for data with a price per time
and no open, high, low or volume. The chart draws them as a line (or
`"mountain"`), the readout shows the close alone, and there is no empty volume
pane. Until now such data had to be padded into candles, and the readout showed
the same number four times and a volume of 0. See "Close-only data" in the API
docs.

For TypeScript: `candles` in `UseTrendChartOptions` and `TrendChartProps` is now
`CandleData[] | DataPoint<number>[]`. Passing candles needs no change; code that
reads a candle's fields back from those types needs its own `CandleData[]`.

### Changed — intraday time axis labels sit on round times

On intraday bars the time axis labelled every Nth bar, so hourly labels read
"Mar 19 02:00", "Mar 20 05:00", "Mar 21 08:00". Labels, and the vertical grid
lines with them, now sit on the first bar of a day and then on 12, 6, 3 and 1
hours, 30, 15, 5 and 1 minutes and the same in seconds, in the chart's
`timeZone`, as daily and coarser bars already sat on years, months and days. The
first bar of a day shows its date alone (or the month or year that starts with
it), and the date is not repeated on that day's other labels. The two-row axis of
`timeScale.sessionGaps` keeps its own labels; its grid lines move.

### Fixed — Ctrl with a mouse wheel zoomed to the limit

One notch of a mouse wheel with Ctrl held zoomed all the way in or out, because
browsers report a trackpad pinch the same way and the notch was read as a huge
pinch. A usual notch (a `deltaY` of 30 or more; most mice send 100 or 120) now
zooms as far as one without Ctrl. Smaller steps are still read as a pinch, so a
wheel that reports fine steps, such as a slowly turned one on macOS, zooms
faster with Ctrl than without.

### Fixed — two quick swipes reset the zoom

A second touch within 0.3 seconds of the first counted as a double tap even when
the first had been a swipe or part of a pinch, so flicking the chart twice in a
row went back to all the data. Only a touch that stays in place now counts as a
tap.

### Fixed — a channel drawn over flat bars had no width

The channel tool sizes a new channel from the average high-low range of the
visible bars. With a range of 0 both lines fell on each other; the width now
comes from the drawn line's height instead.

### Added — `infoOverlay: false` hides the crosshair readout

The O/H/L/C, volume and indicator values at the top left of the chart, and the
values next to the titles of the other panes, had no switch to hide them.
`createChart(el, { infoOverlay: false })` now does it, for example when your
page shows the values itself from `crosshairMove`. The titles stay.
`applyOptions({ infoOverlay })` switches it at any time.

## [0.10.0] - 2026-12-30

This release fixes how the chart looks and responds: mouse drags, the legend on
a phone, panes with a hidden indicator, Volume Profile colours and the
sparkline tooltip. No code needs to change. Volume Profile looks different: its
bars are now under the candles.

### Changed — bundle size limits

The budget for 0.10.0: the main entry goes from 50 kB to 52 kB, the React
and Vue wrappers, which include main, from 42 kB to 44 kB, and the headless
entry from 13.5 kB to 14 kB. At 0.9.0 main and headless were each within
0.1 kB of their limits. The other entries keep their limits.

### Fixed — a drag stopped when the pointer crossed the legend

Dragging the chart, its scrollbar or a pane divider with the mouse ended as
soon as the pointer passed over the legend or left the chart. The drag now
goes on until the button is released, wherever the pointer is.

A pane divider dragged past the smallest pane height stays at that limit until
the pointer comes back to it. Before, it moved back as soon as the pointer
turned around, and one large move could squeeze a pane below the limit.

### Fixed — a pane with its indicator hidden kept a scale for nothing

Hiding the only indicator of a pane, from the legend or with `setVisible()`,
left reference lines and a made-up 0–100 scale in a pane without a title. The
pane now keeps its place and its title, dimmed, and shows no scale, reference
lines or crosshair value until an indicator in it is shown again. A pane that a
primitive names as its own keeps its scale.

### Fixed — the legend covered the time axis on a narrow screen

On a screen of 480 px or less the legend sat at the bottom of the chart, over
the dates and the scrollbar. It is now one row at the top, as on a wider
screen, that scrolls sideways when it does not fit. While the crosshair readout
takes several lines, the legend moves below it.

### Fixed — Volume Profile bars tinted the candles

`connectVolumeProfile()` and `createVolumeProfile()` drew their
semi-transparent bars over the candles and the indicator lines, which muddied
their colours. The bars now draw under them. The POC / VAH / VAL lines and
labels stay on top. To keep the old look, pass
`{ ...createVolumeProfile(profile, options), zOrder: "above" }` to
`chart.registerPrimitive()` in place of `connectVolumeProfile()`, and again
for each new profile.

### Fixed — the sparkline tooltip was cut off, or showed an old value

Near the left, right or top edge of the window, part of the tooltip was
outside it. The tooltip now stays inside, and goes below the pointer when there
is no room above.

Scrolling the page or a table with the pointer at rest left the tooltip with
the value of a sparkline that had moved away. It now goes away when a scroll
moves its sparkline, and comes back with the next pointer move.

## [0.9.1] - 2026-12-28

This release fixes custom renderers and primitives: a renderer's `priceRange`
now sets the scale, as documented, and a plugin that throws no longer disturbs
or stops the rest of the chart. Without plugins of your own, the main change you
can see is that the VSA pane starts at zero.

### Fixed — a custom renderer's `priceRange` was never called

The `priceRange` of a `defineSeriesRenderer()` plugin had no effect: the pane
was scaled from the series' values, and to 0–100 when the chart could not read
them. It now sets the range, as documented, so a chart with such a renderer
can show a different price range than before. `end` is one past the last
visible bar, so loop with `i < end`; the example in the plugin guide wrongly
used `i <= end`. If you relied on the old scaling, remove `priceRange`.

The built-in VSA renderer has one too: the VSA pane now starts at zero, where
its bars stand, instead of at the smallest visible value.

### Fixed — plugin state and errors

- **A primitive whose `defaultState` is an array drew nothing.** The array was
  copied into a plain object, so looping over it threw. Arrays are now copied
  as arrays. A `Map`, a `Set` or a class instance, which lost its contents or
  methods the same way, is passed as it is, not copied: a change an `update`
  hook makes in it is made in your object.
- **A plugin that throws no longer disturbs the rest of the chart.** One that
  threw after `ctx.save()` could shift or hide the volume bars and the axis
  labels; what a renderer or primitive leaves set on the canvas is now undone.
  The rounded line ends of an indicator line no longer carry over either, so
  the dashes some built-in overlays draw can look slightly shorter.
- **An `update` hook that throws no longer stops the chart.** It is reported
  as an `error` event, and the primitive keeps its last state.
- **Errors of a renderer or primitive are shown in the console**, once each.
  Before, only an `error` listener could tell that something was wrong.

## [0.9.0] - 2026-12-26

This release keeps what the chart draws on the right bars: series updates,
overlays and pattern drawings are placed by time, also with `maxCandles`, live
data and indicators computed on a longer history. The time axis runs on under
the Ichimoku cloud ahead. The package is now ESM only and needs Node.js 22.12
or later, and the deprecated Heikin-Ashi overlay is gone.

**Most likely to affect you**

| What | Was | Now |
| --- | --- | --- |
| `require("@trendcraft/chart")` from Jest, or from TypeScript with `module: node16` | Loaded the CommonJS build | Needs a change to the Jest or TypeScript config ([details](#breaking--esm-only-and-nodejs-2212-or-later)) |
| `heikinAshi()` output added as a series | Half-transparent candles over the real ones | Not drawn; use `chartType: "heikinAshi"` ([details](#breaking--the-heikin-ashi-overlay-is-removed)) |
| Data whose times match no candle, such as seconds for candles in milliseconds | Drawn from the first bar | Not drawn; `setData` warns once ([details](#fixed)) |

### Breaking — ESM only, and Node.js 22.12 or later

The CommonJS build (the `.cjs` files and their `.d.cts` types) is gone, as
announced, and `engines.node` is now `>=22.12.0` (was `>=22.0.0`).

`import` works as before. So does `require("@trendcraft/chart")` in Node.js:
from 22.12 it loads ES modules without a flag. What it returns is now
read-only, so a test that replaces an export on it (`t.sma = fake`) no
longer can. Two setups need a change:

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

### Breaking — the Heikin-Ashi overlay is removed

`registerTrendCraftPresets` no longer draws `heikinAshi()` output over the
candles, as announced in 0.8.0. Adding it draws nothing and logs a console
warning once.

Migration: use the chart type, which draws the bars in place of the candles:
`chartType: "heikinAshi"` or `chart.setChartType("heikinAshi")`.

### Fixed

- **The Wyckoff `test` label sits above the bar in a distribution range.**
  There the test is of resistance, after a UTAD; the label was always below.
- **The remaining overlays and series updates place data by time.**
  Several places still drew data by array position, which is right only
  when the data was computed on exactly the chart's candles. With data
  computed on a longer history than the chart shows (five bars more, in
  the tests):
  - Market Profile put each session at its position in the series, so the
    later session started five bars to the right, here past the last bar.
    Each session now spans the chart candles with its bars' times.
  - Trade analysis looked up the entry and exit times in the candles passed
    to it and used those positions on the chart. It now uses the chart's
    candles at those times; the candles passed in still give the MFE / MAE
    range. A time inside a bar's period goes to that bar (the candle at or
    before it, where it went to the next candle before), and a time in the
    last bar's period is no longer dropped. A trade with a time outside the
    chart's candles is not drawn.
  - The SMC layer, Andrew's Pitchfork and price patterns used the bar
    indices of the result as chart indices. A bar with a time now goes to
    the chart candle with that time: `SmcZone` / `SmcLevel` take
    `startTime` / `endTime` and `SmcMarker` takes `time` / `levelTime`
    (`connectSmcLayer` fills them from TrendCraft's results),
    `PitchforkAnchor` takes `time` (pass the swings of
    `getAlternatingSwingPoints` as they are), and pattern key points use the
    `time` they carry. Without a time the index is used as before.
  Entries whose time matches no chart candle are not drawn, as with the
  per-bar primitives.
- **`SeriesHandle.update` places the point by time.** It appended every
  point that was not at the last point's time. A series that ended before
  the last candle (one computed on the first 7 of 10 candles) took the
  next point at the 11th slot, past the last candle, instead of at its own
  bar; a point after a skipped bar landed one bar early; an earlier point
  was added at the end. A point now replaces the point the series has at
  its time or, when newer, goes to the candle with its time, leaving
  skipped bars empty. A point after the last candle waits for its bar, and
  a newer one there takes its place; it is dropped when the next candle
  has another time. Before, a series fed 60 updates a bar (one a second
  on minute bars) kept every one of them, 6000 points for 100 bars, laid
  on 6000 bar slots; it now keeps one point a bar. A
  point at an earlier time the series has no point for, or at a time
  between two candles, is ignored.
- **`maxCandles` no longer shifts a series that runs ahead of the
  candles.** A series cut to the newest `maxCandles` points lost its first
  point when it held a point for a bar not yet on the chart (an indicator
  update before its candle), so it was drawn one bar to the left until the
  candle arrived. A series now loses its points from before the first
  candle kept, and drops them when `updateCandle` trims the candles, so it
  stays on its bars.
- **Indicators added while streaming continue the drawn line.**
  `connectIndicators` drew an added indicator's history from its own
  untrimmed history, but the live values came from an instance the live
  source warmed up on the bars it still held. With `maxHistory`, those can
  be far fewer, so the two did not meet: with 120 bars of history and
  `maxHistory: 40`, OBV was 3846 on the last history bar and 2220 on the
  first live bar, where the full history gives 4886. An indicator whose
  lookback is longer than `maxHistory` (SMA 60 there) drew `null` on the
  live bars until the instance had seen 60 bars. `conn.add()` now warms up the instance on the connection's
  history and passes its state to `live.addIndicator(name, factory, state)`,
  so the live values continue from the same bars (every streaming preset
  in `trendcraft`'s `indicatorPresets` restores from its state). A custom
  `createFactory` that ignores the state gets an instance warmed up on the
  same bars instead. When the live source has no bar yet, it warms the
  instance up itself as before, so a source that lags behind the chart's
  candles (`initHistory: false`) does not take in bars it has not reached.
- **Published files no longer refer to missing source maps.** The
  JavaScript and declaration files ended in `//# sourceMappingURL=*.map`
  comments (302 of the 330 files in the package), but no `.map` file is
  published. The build no longer emits source maps or declaration maps. It
  also no longer writes declarations for the test files into `dist`; they
  were already left out of the package.
- **Downsampled lines no longer bridge gaps.** When a line series had more
  points than the pane is wide, `lttb` dropped the null values before
  downsampling, so the drawn line joined the last point before a gap to the
  first point after it. The same series drawn without downsampling broke at
  the gap, so the picture depended on the zoom. For 2000 points with a
  100-point gap, downsampled to 200, no null remained and two neighbouring
  output points jumped from index 599 to 700. `lttb` now keeps every gap at
  least about two output points wide (`2 * length / target` points): the
  stretches either side are downsampled on their own, with a share of the
  target proportional to their length, and one null stays between them, so
  the line breaks at the gap at every zoom. Narrower gaps cannot show at
  that density and are joined as before. The output stays within one point
  of the target. Data whose only nulls are the warm-up at the start gives
  the same points as before.
- **`addTimeframe` overlays follow the time axis.** The higher-timeframe
  candles were placed at fixed fractions of the pane width (bar index over
  bar count) instead of through the time scale, so they stayed put when
  the chart was scrolled or zoomed, and sat in the wrong place whenever the
  view did not show exactly all bars. The last candle was drawn as if its
  period ran 7 days past its start; with empty space after the last bar
  (`rightOffset`) it reached the pane's right edge. Each candle now spans
  the bars of its period, and the overlay pans and zooms with the chart.
  The last candle's period is taken to be as long as the one before it, so
  it ends at the last bar while its period is still running, and at the
  end of its period when the overlay data stops before the chart does.
  Finding each candle's next neighbour no longer scans the whole overlay,
  so drawing is no longer quadratic in the number of overlay candles.
- **`setData` and the per-bar primitives place data by time.**
  `SeriesHandle.setData` laid the new points on the candles by array
  position, and so did the regime heatmap, session zones, Wyckoff phase
  and squeeze dots, so data that did not start at the chart's first candle
  was drawn shifted to the left. A series recomputed on the last 5 of 10
  candles (`connectIndicators`' `recompute(candles.slice(5))`, for one)
  drew over bars 0–4, and with `connectLivePrimitives` on a live source
  with `maxHistory`, the shading moved left by as many bars as the source
  had dropped. Each point now goes to the candle with its time: points
  with no such candle are left out, and for `setData`, points after the
  last candle are kept for the bars still to come, as before. Squeeze dots
  still use the `candles` you pass to decide which bar follows a squeeze.
  One case that used to draw no longer does: a `setData` series whose times
  match no candle, such as times in seconds for candles in milliseconds,
  was drawn bar by bar from the first candle; now none of its points is
  drawn, and the chart warns once per series (`setData: none of the N
  points has the time of a candle`). Give the points the candles' times.
- **A recomputed indicator keeps its place in the React and Vue wrappers.**
  Since 0.8.0 the wrappers match `indicators` entries by identity and add
  new ones at the end. A recomputed entry is a new array, so going from
  `[sma, rsi, macd]` to `[sma2, rsi, macd]` moved the SMA after MACD, in
  the series order and in the legend, and recomputing the RSI moved its
  pane, at its default height, below the MACD pane. A new entry in the
  place of one that left now takes over that entry's place: its position
  among the series and in the legend and, when both have a pane of their
  own, that pane's position and height. Other entries, inserted ones and
  series added through the chart do not move.
- **The time axis runs on under the Ichimoku cloud ahead.** The cloud is
  drawn 26 bars past the last candle, but the time axis and the vertical
  grid lines stopped at the last candle, so it could not be read when the
  cloud ends. Those slots now get marks and labels like the bars, from
  times projected from the candles, stepping in the chart's `timeZone` at
  the last bar's wall-clock time and read from the typical gap of the last
  32 bars. Daily bars step to the next weekday with at least half the
  bars of the most common weekday in the last 250 bars, so a one-off
  weekend session adds no weekend slots (holidays are not known, so a slot
  past one reads a day early). Weekly and multi-week bars step whole weeks
  and land on the weekday most recent bars fall on: weekly bars from
  `resample(daily, "weekly")` ending Tuesday 2024-09-03, after Labor Day,
  continue Monday 2024-09-09, 09-16, …; a last bar for a week still in
  progress keeps its week, and the first slot is the week after it. Bars
  with a constant 28-day gap are 4-week bars and step 28 days. Monthly and
  coarser bars step calendar months. Intraday bars step their interval only when the last 7 days or
  more have no bar missing, which shows a market that never closes. For a
  stock's daily bars ending on Friday 2024-05-31, the first slot ahead
  reads "Jun" (Monday June 3). Any other bars, including intraday data of
  a market that closes or of less than a week, and the two-row axis of
  `sessionGaps` leave those slots unlabelled.
- **The cloud ahead no longer depends on which part of a frame reads the
  series first.** The last-value badges decomposed a series into lines
  with a cache of their own that left out the values ahead, and the cloud
  then reused it. Nothing reached that order before, since the price range
  always read the series first, but the cloud ahead would have vanished
  from a frame that did. The badges now use the same cache, and the cache
  is rebuilt when the values ahead change.
- **The legend is no longer rebuilt on every frame.** The legend built its
  rows' HTML again on every frame, crosshair moves included, and worked out
  each multi-line series' line colours for it, with a new Map and Set per
  series. It is now updated only when the series change (data, visibility,
  added or removed), the volume pane is shown or hidden, or the theme
  changes. In a micro-benchmark of a legend with 10 rows (one with three
  named lines), an update cost about 5 µs and 28 minor garbage collections
  per 5,000 frames; frames that change nothing now skip it. What is drawn
  does not change.

### Changed — size limits for the next release

The budget for 0.9.0: the main entry goes from 48 kB to 50 kB, the React
and Vue wrappers, which include main, from 40 kB to 42 kB, the headless
entry from 13 kB to 13.5 kB and the optional features from 6.25 kB to
6.5 kB. At 0.8.0 main, headless and the features were each within 0.3 kB
of their limits, and the wrappers grow with main. The other entries keep
their limits.

## [0.8.0] - 2026-12-13

This release draws TrendCraft indicators the way they are read: the
Ichimoku cloud ahead of the last bar, pivot levels per period, flat levels
for ORB and swing points, the states of the volume and volatility
indicators, Volume MA over the volume bars and a Heikin-Ashi chart type.
Each built-in theme gets its own palette, and colours can name theme
tokens. Six Breaking changes, and a few changed defaults, need a change on
your side to keep the old result. The cloud ahead, period pivots, named EMA
Ribbon lines and swept levels come from `trendcraft` 0.7.0; with an older
`trendcraft` the chart draws without them. The CommonJS build is still shipped; its removal moves to 0.9.0.

**Most likely to affect you**

| What | Was | Now |
| --- | --- | --- |
| Series without a colour | A hex from one list for both themes; `SeriesHandle.config.color` a hex | A palette per theme; `config.color` is the token `'@palette.N'` ([details](#breaking--auto-assigned-colours-follow-the-theme)) |
| Volatility Regime with `registerTrendCraftPresets()` | The ATR percentile under the key `value` | The average of the ATR and bandwidth percentiles under the key `percentile` ([details](#breaking--volatility-regime-plots-the-percentile-its-regime-is-classified-by)) |
| Squeeze events passed to `connectSqueezeDots()` | Red and green dots | Red dots only; pass a per-bar `{ time, value }` state for the green release dot ([details](#breaking--squeeze-dots-draw-a-release-only-from-a-per-bar-state)) |
| `zOrder: "below"` primitives | Drawn over the candles | Drawn under the candles; use `"above"` or `renderAbove` to draw over them ([details](#breaking--zorder-below-primitives-are-drawn-under-the-candles)) |
| `fibExtension` drawings without `levels` | Eleven levels across the pane | Seven levels from point C; give `levels` to keep the others ([details](#breaking--fibonacci-extension-lines-start-at-c-with-fewer-default-levels)) |
| Market Profile `widthFraction` | A share of the pane, default 0.15 | A share of each session, default 0.7 ([details](#breaking--market-profile-widthfraction-is-a-share-of-the-sessions-width)) |
| Volume MA with `registerTrendCraftPresets()` | A pane of its own | Over the volume bars; pass `series: { pane: 'sub' }` to keep its own pane ([details](#changed--volume-ma-draws-over-the-volume-bars)) |

### Deprecated — the CommonJS build's removal moves to 0.9.0

0.7.0 announced that the CommonJS build (the `.cjs` files and their
`.d.cts` types) would be removed in 0.8.0. It is still shipped in 0.8.0
and will be removed in 0.9.0, which will require Node.js 22.12 or later.
The steps in the
[0.7.0 entry](#deprecated--the-commonjs-build-to-be-removed-in-080) still
apply. Nothing changes in this release.

### Fixed — the crosshair label on the volume pane gave the raw number

On the volume pane the crosshair's price-axis label read `4626173` while the
axis beside it reads `5.0M`. The label now uses the axis's K/M/B notation.

### Fixed — the Wyckoff sub-phase chip showed the raw value

The chip next to the Wyckoff phase badge printed the sub-phase as the core
reports it, `phase_C`. It now reads `Phase C`. Sub-phase text in any other
form is shown as it is.

### Fixed — a backtest trade's signal exit looked like its entry

`addBacktest()` drew an exit by signal, the default exit reason, in the
same blue as the entry marker, so the two ends of a trade could not be told
apart. A signal exit is now magenta (`#e040fb`), and every exit marker is
a diamond, so an exit differs from the round entry marker in shape as well
as in colour. The other exit reasons keep their colours.

### Breaking — Volatility Regime plots the percentile its regime is classified by

With `registerTrendCraftPresets()`, Volatility Regime was drawn as its ATR
percentile, which often disagreed with the regime on the same bar: the
regime is classified by the average of the ATR and Bollinger bandwidth
percentiles. The line is now that average, so its value differs from
before on most bars. Its channel key is `percentile` (it was `value`), and
the crosshair readout gives the regime with it, `high · 81.5` in place of
`value: 0.5000`. The legend names the line `Percentile`.

### Fixed — Volume Anomaly, Volume Trend, VSA and Volatility Regime hid their states

With `registerTrendCraftPresets()`, these four indicators were each drawn as
one or two plain lines, and the state they report for each bar was not
shown: a bar flagged as an anomaly looked like any other, a confirmed trend
like a divergent one, and a VSA bar type or a volatility regime appeared
nowhere. Each now shows its state on the bar.

- **Volume Anomaly** draws volume over its average as bars. A flagged bar
  takes the colour of its level (amber for `high`, crimson for `extreme`)
  and the rest are faint, with a line at 2, the default `highThreshold`.
  The warm-up bars, which reported a ratio of 1 that was never measured,
  are left out.
- **Volume Trend** draws its confidence as bars above zero in a price
  uptrend and below zero in a downtrend, from -100 to 100: in the candle
  colours where volume confirms the trend, in the neutral colour where it
  diverges. Two opposite states no longer look alike.
- **VSA** draws volume over its average as bars coloured by the side the
  bar type points to (strength, weakness, or a climax or absorption), with
  the spread as a line over them; the legend names the spread line and the
  three sides, each in its own colour. The warm-up bars, which reported a
  volume and spread of 1 that were never measured, are left out.
- **Volatility Regime** shades the background by regime: blue for `low`,
  amber for `high`, crimson for `extreme`, clear for `normal`, under its
  line from 0 to 100 with lines at the thresholds 25, 75 and 95.

The crosshair readout gives each bar's state with its value, for example
`1.85× average · z 2.40 · high` or `high · 81.5`. The colours are channel
colours that a series' `channelColors` can override; see the API docs for
the keys. A key the series' `channelColors` leaves out keeps its default
colour, so a partial map recolours only the states it names.

### Fixed — a renderer found by rule name now gives the crosshair readout

A custom series renderer registered under the name of an introspection rule
drew the series and gave its price range, but the crosshair readout looked
the renderer up by the series' `type` only, so its `formatValue` was never
called. The readout now finds the renderer the same way the drawing does.

### Added — SMC layer: the FVG 50% line and the level each liquidity sweep took

- **Swept level.** A sweep was a triangle on the wick that raided a level,
  but the level itself, the swing high or low where the stops sat, was not
  drawn, so it was hard to tell what had been swept. `connectSmcLayer` now
  draws a dotted line at that level, from the swing bar that set it to the
  sweep bar. Both come from `liquiditySweep()` / `createLiquiditySweep()`
  (`sweptLevel` and the new `sweptLevelIndex`) and are passed on as the new
  optional `SmcMarker.level` and `SmcMarker.levelIndex`; a marker without
  them draws as before. `showSweepLevels: false` turns the lines off.
- **FVG 50% line.** `connectSmcLayer(chart, sources, { showFvgMidline: true })`
  (and `createSmcLayer(state, { showFvgMidline: true })`) draws a dashed line
  through the middle of each fair value gap, its 50% level ("consequent
  encroachment"), which traders watch as the gap's fair price. Off by
  default. The options are kept across `update()`. New type:
  `SmcLayerOptions`.
- To keep thin gaps (and their stacked "FVG ✕" labels) off the chart, pass
  `fairValueGap(candles, { minGapAtr })` from `trendcraft`, which now sizes
  gaps against ATR.

### Fixed — Gap Analysis did not show its gaps on the price chart

Gap Analysis plotted each gap's size in its own pane only, so a gap could
not be seen against the candles it opened between, nor whether price had
come back to close it. With `registerTrendCraftPresets(chart)`, each gap is
now also drawn on the price chart, under the candles: a zone over the price
range from the close before the gap to the open of the gap bar, starting at
the bar before the gap and running right until the gap is filled (by the
same rule as `gapAnalysis`: a low back at that close for a gap up, a high
for a gap down), or to the right edge while it is still open. Gaps up take
the theme's `upColor`, gaps down its `downColor`, and filled gaps are
fainter than open ones. Only gaps that cross the visible bars are drawn,
and of the open ones only the latest 20, so that on data where nearly every
bar gaps they do not pile up at the right edge. The zones follow live
updates and the series' visibility; they are found in one pass over the
candles and kept between updates, so a live tick only takes in the new
bars. A Gap Analysis series that finds no gap, as on data without
overnight gaps, now shows "No gaps found" in its pane instead of a flat line
with nothing to explain it. The zones are drawn by a primitive named
`gapAnalysisZones`, so `chart.removeAllPrimitives()` removes them as well
(as before a `setCandles` with unrelated data); call
`registerTrendCraftPresets(chart)` again to bring them back.

### Breaking — Market Profile `widthFraction` is a share of the session's width

`connectMarketProfile` now draws one profile per session (see the Fixed entry
below), so `widthFraction` sizes each profile against its own session: a
fraction (0-1) is the longest row's share of the session's width, default
`0.7`; a width in px (above 1) is capped at the session's width. It was a
share of the pane's width, default `0.15`.

What to do:

- **No `widthFraction` set**: nothing.
- **A fraction set**: it now reads against the session, not the pane, so the
  same value draws a much narrower profile. Drop it to take the default
  `0.7`, or set a width in px.
- **A width in px set**: nothing, unless it is wider than a session; it is
  then cut to the session's width.

### Fixed — Market Profile drew only the latest session, at the left edge

`connectMarketProfile` drew one profile, the latest session's in view, and
pinned it to the left edge of the pane, so on an intraday chart the last
day's profile sat over the first day's bars and every other session had
none. It now draws one profile for each session in view, starting at that
session's first bar and spanning its bars, so a profile sits over the price
action it was built from. The sessions are the ones in the
`marketProfile()` output: each UTC day by default, or every N bars with a
numeric `sessionResetPeriod`. A session whose bars share no price row, such
as one whose second bar gaps away from the first or a run of dojis, stays
one session.

- To keep the developing session updating, refresh the profile with
  `handle.update(marketProfile(candles))`, as `connectLivePrimitives` does on
  each completed candle. With the automatic tick size, a recomputed series
  can use a different tick size, so pass the whole new series rather than
  pushing its bars onto the old one. With a fixed `tickSize`, bars pushed
  onto the array passed to `connectMarketProfile`, or its last bar replaced
  in place, are also drawn on the next frame.
- A profile whose rows all have the same count, such as a one-bar session on
  a daily chart, is drawn in one colour with no POC, VAH or VAL line, since
  no row stands out.
- The rows draw under the candles, so the POC row no longer hides the
  candle bodies. The POC, VAH and VAL lines span their session and draw
  over the candles, with their labels at the session's right end where the
  session is at least 80 px wide.
- The default fills and VAH/VAL colour are stronger, so the outer rows and
  the VAH/VAL lines and labels read on the dark theme: `barColor`
  `rgba(33,150,243,0.16)` (was `0.07`), `valueAreaColor`
  `rgba(33,150,243,0.32)` (was `0.22`), `vaEdgeColor`
  `rgba(255,152,0,0.7)` (was `0.4`).

### Fixed — Weis Wave and Gap Analysis had a faint legend and faint bars

Weis Wave and Gap Analysis are read by the colour of their bars: a wave's
direction, a gap's side. Their bars were drawn in the theme's volume
colours, which are faint and look like the volume bars in the pane above,
and their legend swatch, pane label and crosshair readout were in the faint
up-volume colour, hard to read. The bars now take the theme's up and down
candle colours (`upColor`, `downColor`), and the legend, pane label and
readout take the up colour, so they match the bars. A `color` given to the
series still fills every bar and colours its legend. Plain
`type: "histogram"` series, such as volume, and one-channel histograms
drawn by rules added with `chart.addRule` keep the volume colours.

### Added — `renderAbove`: a primitive can draw part of itself over the candles

A primitive drew in one pass, either under the candles (`zOrder: "below"`)
or over them (`"above"`). A background such as the S/R Confluence zones
then had its labels under the candles too, and the latest bars hid the
labels of the levels nearest the current price. A primitive can now also
have `renderAbove(context, state)`, called with the `"above"` primitives
after the series, whatever its `zOrder` is. Its `update` hook still runs
only before `render`, once per frame for each pane the primitive draws in
(each pane, for `pane: "all"`), not again before `renderAbove`. A throw in
`render` or `renderAbove` is reported on its own and skips neither the
other call nor any other primitive.

- **S/R Confluence** draws its bands under the candles and its strength
  labels (`S80 · ×3`) over them.
- **SMC** draws its order block and fair value gap fills under the candles,
  and their labels, the BOS/CHoCH levels and the liquidity sweep markers
  over them.
- **Regime Heatmap** draws its shading under the candles and its regime
  badge over them, where a bar reaching the top of the pane hid it.
- **Session Zones** draws its shading under the candles and the zone labels
  (`Asia`, `LON`, `NY`, `Close`) over them.

### Changed — ORB, Session Breakout and Swing Points are drawn as flat levels

With `registerTrendCraftPresets()`, the Opening Range Breakout's high and
low, the Session Breakout's range high and low (the previous session's), and
the Swing Points' last confirmed swing high and low were drawn as a line
through every bar. Each of them holds one level for a run of bars and then
jumps to the next, so the line joined one session's range, or one swing's
level, to the next with a slanted stroke: a price the indicator never
held. Each run of one level is now one flat segment across the slots of its
bars, with a break where the level changes, as Pivot Points are drawn. While
the opening range is still forming, each bar that widens it starts a new
segment. The values, the legend and the crosshair readout are unchanged.

### Fixed — head-and-shoulders necklines missed the troughs, and unconfirmed patterns looked confirmed

`connectPricePatterns()` drew a head-and-shoulders neckline from the left
shoulder to the right shoulder at the two trough prices, so with a sloped
neckline one trough sat above the line and the other below it. The neckline
now runs through the two troughs (the two peaks, for the inverse pattern),
from the left shoulder to the right shoulder, and on to the breakout bar
once price has broken it; such a pattern stays drawn while only that
extension is in view. The measured-move projector starts on the
neckline, at the breakout bar or under the right shoulder, where it used to
start from the right shoulder's peak, and the body shading closes along the
neckline instead of along a flat line at its last price.

A pattern whose `confirmed` is `false` is now drawn with its lines and
shading at half opacity; its labels stay at full strength, and its zigzag
stays solid so it is not mistaken for the dashed neckline.
`PricePatternSignal` takes the detector's `confirmed` and `breakoutTime`,
both optional; a signal without `confirmed` is drawn as confirmed, as
before. Double tops and bottoms are drawn as before, apart from that fading.

`chart.addPatterns()` drew a sloped neckline from the pattern's start price
at its first bar to its end price ten bars past its last, so it missed the
troughs it was measured from. It now follows the neckline's slope through
them, from the first bar to ten bars past the last.

### Added — EMA Ribbon lines are named after their periods

The EMA Ribbon showed one legend swatch under `EMA Ribbon`, and the
crosshair readout listed its lines as `ema1` … `ema5`, so a reader could not
tell which line had which period. A series' `__meta.lineLabels` now become
its line names (`channelLabels`) when it is added to a chart, if neither the
series nor its preset gives any and there are as many names as lines
(`introspect()` in `@trendcraft/chart/headless` does not read them). `emaRibbon()` names its
lines after its periods, so the legend reads
`EMA Ribbon(8, 13, 21, 34, 55) ● EMA 8 ● EMA 13 …`, each swatch in its
line's colour, and the readout shows `EMA 8:` and so on. Periods edited in
the preset's new fields are named the same way.

### Changed — size limits for the next release

The main entry's budget goes from 46 kB to 48 kB, and the React and Vue
wrappers, which include main, from 38 kB to 40 kB. The indicator display
fixes in this release (the cloud ahead, period pivots, named lines and the
fixes still to come) need the room. The other entries keep their limits.

### Changed — Volume MA draws over the volume bars

Volume MA used to get a pane of its own, with its own scale, so a bar could
not be read against its average. A series can now be placed in the volume
pane with `pane: 'volume'` (on `SeriesConfig`, or on an `IndicatorPreset`
for `connectIndicators`), and `registerTrendCraftPresets()` places the
`volumeMa` indicator there. Such a series is drawn over the bars, and the
volume scale takes in its values. The volume pane's title and crosshair
readout list it after the volume, in the same K/M/B notation. Its preset
colour changes from `#26a69a` to blue `#2196F3`: the old colour was the
up-volume bars' own, so the line was lost among them.

- On a chart with no volume pane when the series is added
  (`volume: false`), it gets a pane of its own, as before; the volume bars
  are not turned on for it.
- While volume is hidden later (`setShowVolume(false)` or
  `applyOptions({ volume: false })`), the series is hidden with the bars and
  left out of the legend; it keeps its own visibility and comes back when
  volume is shown again.
- Removing the last series from the volume pane no longer removes the
  volume pane.

To keep Volume MA in a pane of its own, pass `series: { pane: 'sub' }` to
`conn.add('volumeMa', ...)`.

### Added — a colour for the Linear Regression Channel

`registerTrendCraftPresets()` gives the new `linearRegressionChannel`
indicator preset a fixed blue, `#2962FF`, for its three lines and fill,
instead of the next palette colour. The channel is often drawn beside the
Linear Regression Band (`linearRegression`, orange), and a palette colour
could land close to it; the blue stays apart from the band and from the
candle colours, with 3:1 contrast with the background in both built-in
themes. In live mode the channel is recomputed on each completed bar, so it
moves onto the latest bars as they arrive.

### Added — `channelLabels` names the lines of a multi-line series

A multi-line series showed one legend swatch, the colour of its first line,
so the legend could not say which line was which. `SeriesConfig` and
`IndicatorPreset` take `channelLabels`, keyed like `channelColors`
(`{ longStop: 'Long stop', ... }`). When it is set, the legend lists each
named line with a swatch in the colour the line is drawn in, after the
series label, and the row's accessible name includes the line names. The
crosshair readout shows each value under its line name in place of the
data key. Clicking the row still shows or hides the whole series.

### Fixed — Fractals pointed the wrong way, in swapped colours

`registerTrendCraftPresets()` drew an up fractal (a swing high) as a red
down-pointing triangle above the bar and a down fractal (a swing low) as a
teal up-pointing triangle below it, so the shape read as the opposite
swing. An up fractal is now an up-pointing triangle above the bar's high
in the up-candle colour (`'@up'`) and a down fractal a down-pointing
triangle below its low in the down-candle colour (`'@down'`): shape, place
and colour all point the same way, and the triangles follow a theme's own
`upColor` / `downColor`. They take the series' `channelColors` (`upPrice`,
`downPrice`), which they used to ignore, and the legend names both, "Up
fractal" and "Down fractal", each with its own swatch, where it showed one
colour.

### Breaking — squeeze dots draw a release only from a per-bar state

Callers that pass squeeze events (`{ time, type: "squeeze" }`, such as
`bollingerSqueeze()` output) to `connectSqueezeDots()` /
`createSqueezeDots()` no longer get release dots: each event gets a red dot
and nothing else. To get the green release dot, pass the per-bar state
instead, `{ time, value: boolean }` (`true` while the squeeze is on): red
dots mark the bars that are on and a green dot the first bar that is off
after them, the bar the squeeze fires. The new `SqueezeDotsInput` type
describes both kinds of entry.

Before, a green release dot was drawn on every bar after an event that had
no event of its own. `bollingerSqueeze()` reports a squeeze once and then
again every few bars while it lasts, so that put release dots in the middle
of a squeeze, and a long squeeze looked mostly green. An event says nothing
about the bars after it, so release dots now come only from the state.

The indicator showcase's Bollinger Squeeze signal now uses the TTM
definition, Bollinger Bands (20, 2) inside the Keltner Channel (20,
1.5 × ATR), as a per-bar state.

### Fixed — ATR Stops lines looked like the candles and read the wrong way

The ATR Stops preset drew the long stop in the down-candle red and the
short stop in the up-candle teal, so each stop matched a candle colour and
the buy-side stop looked like the bearish line. Stops now take the theme's
loss colours and targets its profit colours, on both sides of the trade:
the long stop `'@loss'`, the short stop `'@lossSoft'`, the long target
`'@profit'` and the short target `'@profitSoft'`. They follow the theme,
stay clear of the candle colours and have 3:1 contrast with the background
in both built-in themes. The legend names all four lines. The levels
themselves are unchanged.

### Added — the Ichimoku cloud ahead of the last bar

The cloud and every Ichimoku line stopped at the last bar, while the cloud
the last candles fix for the next 26 bars (the support and resistance to
come) is what the indicator is most read for. An `ichimoku()` result from
`trendcraft` now carries those values in `future`, and the chart draws them
in the slots after the last bar, placed by bar index. While Ichimoku is on
the chart, the space after the last bar is the larger of
`timeScale.rightOffset` and the bars ahead (26 by default), and the price
range includes the part of the cloud ahead in view. Hiding or removing the
series goes back to `rightOffset`. A series of your own can carry `future`
too (see `addIndicator` in the API docs).

`TimeScale.slotEndIndex` is new: one past the last bar slot in view,
counting the empty slots after the last bar, where `endIndex` stops at the
last bar. In the headless entry, `DataLayer.addSeries()` takes the values
ahead as an optional fourth argument, and `DataLayer.futureSlots()` gives
how many slots ahead the visible series need. `DataLayer.hasSeriesInPane()`
is new too (whether a pane still holds a series), and
`DataLayer.setBacktestResult()` takes `null` to clear the backtest.

In live mode the cloud ahead stays whole: `connectIndicators` passes the
streaming Ichimoku's `future()` with each update, so the 26 bars ahead
follow the bar still forming and match `ichimoku(candles).future` for the
same candles. `SeriesHandle.update()` takes the values ahead as
`update(point, { future })` (new type `SeriesUpdateOptions`); an update of
a new bar without them drops the first value ahead, which that bar now
holds.

### Changed — Ichimoku Kijun colour and label

The Kijun line (`#991515`) had 2.1:1 contrast with the dark background and
was hard to tell from the Senkou B line. It is now `#d81b60`, with at least
3:1 contrast on both built-in themes. The legend reads
`Ichimoku(9, 26, 52)` with the periods used, from the series' own label,
and names a displacement other than 26: `Ichimoku(9, 26, 52, 22)`.

### Changed — Pivot Points are drawn as flat levels per period

Pivot levels hold for a whole period, so each period's level is now drawn
as one flat segment, with no line joining it to the next period's level.
A series with `period: "bar"`, whose levels change every bar, is drawn the
same way: each bar gets a short flat tick across its own slot instead of a
line through the bars. R3 and S3 are drawn too. The preset colours the resistances in the theme's
`@loss` colour, the supports in `@profit` and the pivot in `@neutral`: the
red and green it used before were close to the candle colours, and the
pivot's orange and the supports' green had less than 3:1 contrast on the
light theme. With the `trendcraft` presets the levels default to one
period of a day, week or month picked from the bar spacing, and the legend
names it, e.g. "Pivot(monthly)". The back-fill a factory-only preset gets
(`livePresets`) shows the factory the candles before feeding them, so
`'auto'` picks the same period there as the batch function and the live
stream.

### Added — the `heikinAshi` chart type

`chartType: "heikinAshi"` (or `setChartType("heikinAshi")`) draws
Heikin-Ashi bars in place of the candles, computed from them with the same
formula as TrendCraft's `heikinAshi()`. `updateCandle` keeps them in step: a
forming bar is recomputed from the finished bar before it, and a new bar
continues from the last one. The bars are always those of the candles the
chart holds, the first one seeding the series, so they do not depend on when
the chart type was switched on; when `maxCandles` drops the oldest candles,
the bars are recomputed from the ones kept.

- The info overlay shows the Heikin-Ashi open, high, low and close, and
  `formatInfoOverlay` receives the Heikin-Ashi bar. The crosshair magnet and
  the price range follow the bars on screen.
- The price scale shows the real close, filled and with the dashed line as
  before, and the Heikin-Ashi close in an outlined label at its own price,
  moved above or below the real one where they would overlap. Both stay on
  the price axis.
- Signal arrows sit at the Heikin-Ashi bar's low or high.
- Indicators, trade markers (at their fill prices), the volume pane and the
  `crosshairMove` / `click` events keep the real candles.

The indicator showcase's chart-type button includes Heikin-Ashi, and its
indicator list no longer offers the overlay.

### Deprecated — the Heikin-Ashi overlay, to be removed in 0.9.0

`registerTrendCraftPresets` draws `heikinAshi()` output as half-transparent
candles over the real ones. Where the two overlap their colours mix, the
hover readout shows only the real prices, and the legend has one colour for
both directions. Use the chart type instead. The overlay still works in
this release and logs a console warning the first time it is drawn.

### Added — theme palettes and theme colour tokens

`ThemeColors` takes three optional fields: `palette` (the colours handed
out to series without a colour of their own), `semantic` (`profit`,
`profitSoft`, `loss`, `lossSoft`, `neutral`) and `mode` (`'dark'` or
`'light'`). A series `color` or `channelColors` entry can name a theme
colour instead of giving one: `'@up'`, `'@down'`, `'@profit'`, `'@loss'`,
`'@palette.2'` and so on. Tokens are resolved each time the chart draws,
so `setTheme()` recolours them. `resolveThemeColor(color, theme)` returns
the colour a token stands for, for renderer plugins. The types are
exported as `SemanticColors` (the `semantic` field) and `ThemeColorToken`
(the token strings).

`IndicatorHandle.colorSpec` is new: the colour as the series holds it. Pass
it as `series.color` to keep an instance's colour across a remove + add.

### Breaking — auto-assigned colours follow the theme

A series without a colour used to get a hex from one 12-colour list for
both themes. Two of those colours were the candle colours, one was close
to the dark theme's crosshair, and several had less than 3:1 contrast
with the background. Each built-in theme now has its own 12-colour palette
whose colours all have 3:1 contrast with its background and stay clear of
the candle, crosshair and text colours. A series gets the token
`'@palette.N'`, so it changes colour with the theme; the default look of
auto-coloured lines changes.

- `SeriesHandle.config.color` now holds that token, not a hex.
- `IndicatorHandle.color` is the CSS colour for the current theme, read
  each time, not a snapshot from when the instance was added. Passing it
  back as `series.color` fixes the line to that colour; pass `colorSpec`
  to keep it following the theme.
- Spare colours for the extra lines of a plain multi-line series (ORB,
  VWAP bands) come from the theme palette.
- The `number` preset no longer carries its own copy of the palette.
- A custom theme without `palette` or `semantic` gets the built-in colours
  for its `mode`, read from its background when omitted.

### Changed — reference lines stay in view

A pane's auto-scaled range now includes its reference lines. Before, a
line outside the values in view was off screen: Mass Index's 27 and 26.5
sat above its values. For a zero line, the range now reaches zero even when
every value in view is on one side of it, and CCI's pane always shows ±100.
A fixed `yRange` is unchanged, and on a log scale a line at or below zero
is left out of the range. The Connors RSI preset's lines are 10 and 90,
matching the indicator's own.

### Added — `histogramColorBy` for scalar histograms

A `Series<number>` drawn with `type: "histogram"` could only colour its
bars by the direction of each candle. `histogramColorBy` adds two more
ways, both in the theme's candle colours:

- `"sign"`: up at or above zero, down below it.
- `"change"`: up when the value is higher than the previous bar's, down
  when it is lower. An equal value keeps the previous bar's colour.

The default, `"candle"`, keeps the old behaviour. A `color` still fills
every bar with that one colour. Chart presets (`IndicatorPreset`) take the
same field.

The Awesome Oscillator preset now draws AO as bars coloured by
`"change"`, which is how AO is read. Before, it was a single cyan line.
The legend swatch takes the up colour of the bars. A scalar histogram's
value range now always includes zero, as Weis Wave's and Gap Analysis'
already did, so bars that are all positive (AO in an uptrend) keep
heights that compare. To keep the old line,
pass `{ type: "line", color: "#00bcd4" }` when adding it.

### Added — remove methods for overlays

`removeBacktest()`, `removePatterns()`, `removeScores()`, `removeSignals()`
and `removeTrades()` clear what the matching add method drew. Before, an
overlay could be replaced but not taken off the chart. `removeBacktest()`
also drops the equity pane that `addBacktest()` added, unless a series has
been placed in it or the app's layout declared it. Calling one when nothing
is drawn does nothing, and none of them needs its feature registered.

The React and Vue wrappers call them when the `backtest`, `patterns`,
`scores`, `signals` or `trades` prop goes from a value back to `undefined`,
so turning an overlay off in the app now clears it. A prop that was never
set leaves alone anything the app added through the chart instance.

### Added — sparkline tooltip colours from CSS custom properties

The `createSparklineGroup` hover tooltip took a fixed dark style, so it stayed
dark on a light page. Its background, text colour and border now come from
`--tc-sparkline-tooltip-bg`, `--tc-sparkline-tooltip-color` and
`--tc-sparkline-tooltip-border`. Set them on `:root` in a stylesheet (the
tooltip is a child of `body`, so variables scoped to a container do not
reach it); a theme switch
that changes them restyles the tooltip with no call into the group. Unset,
the tooltip looks as before.

### Fixed — Fibonacci extensions ignored point C

`addAutoFibExtension` took the last three alternating swings but kept only
A and B, and the `fibExtension` drawing measured every level from A, so the
projected targets sat where the retracement levels would be. The drawing now
takes an optional point C (`pointCTime`, `pointCPrice`; A when not given) and
puts each level at `C + ratio × (B − A)`, and `addAutoFibExtension` sets C to
the third swing. A thin dashed path joins A, B and C, in the drawing's
`color` when it has one. A two-point drawing keeps its level prices.

### Breaking — Fibonacci extension lines start at C, with fewer default levels

These change how existing `fibExtension` drawings look, saved ones included:

- The level lines, their shading and their labels start at C (at A for a
  two-point drawing) and run to the right edge, instead of spanning the whole
  pane. A label that would run into the price axis moves left to stay inside
  the pane.
- A drawing without `levels`, such as one placed with the drawing tool or
  saved before this release, now draws `DEFAULT_FIB_EXTENSION_LEVELS`
  (`[0, 0.618, 1, 1.272, 1.618, 2, 2.618]`) instead of eleven levels, so it
  loses its 23.6%, 38.2%, 50% and 78.6% lines. Give it `levels` to keep them.
- `DEFAULT_FIB_EXTENSION_LEVELS` was `[0, 0.618, 1, 1.618, 2.618]`; it is now
  the list above, the same as the default `levels` of `fibonacciExtension` in
  `trendcraft`, so `addAutoFibExtension` also draws 127.2% and 200%.
- Each of 0, 23.6, 38.2, 50, 61.8, 78.6, 100, 127.2, 161.8, 200 and
  261.8% always gets the same colour whatever other levels are drawn, and any
  other ratio takes a colour that no other level of the drawing uses while
  one is left.

### Fixed — PPO, Klinger, Weis Wave and Gap Analysis drew lines instead of bars

Only MACD's histogram was drawn as bars. PPO's and Klinger's histograms came
out as a third line next to their two lines, and Weis Wave and Gap Analysis,
both histograms, were drawn as lines. Now:

- **PPO and Klinger** draw their histogram as bars behind the two lines,
  like MACD, in the preset's up and down colours.
- **Weis Wave** draws a bar per bar of each wave, in the theme's up or down
  candle colour by the wave's direction.
- **Gap Analysis** draws gap-ups above zero and gap-downs below it, in the
  theme's up and down candle colours, so the two directions read apart. The
  info overlay shows a gap-down as negative.
- Both keep zero in their pane's range, so the bars stand on it and their
  heights can be compared.

### Breaking — `zOrder: "below"` primitives are drawn under the candles

A `"below"` primitive ran after the candles and before the series, so a
translucent background (S/R Confluence zones, the regime heatmap, session
zones) tinted every candle it covered. It now runs before the candles, and
in the volume pane before the volume bars, so a background stays behind the
price. The Andrews Pitchfork primitive, lines and labels the candles would
now hide, is `"above"` instead, drawn after the series.

A custom `"below"` primitive that meant to draw over the candles but under
the series should move to `"above"`, or draw those parts in `renderAbove`
(see above), which runs after the series.

### Fixed — a chart preset's reference lines were never drawn

`connectIndicators` took a pane's reference lines and y range from the
indicator's own meta only, so the ones a chart preset declares were
dropped: Roofing Filter's and Returns' zero lines never appeared. They now
fill in where the indicator's meta has none. Meta that declares its own
lines still wins.

### Fixed — a stray date among month labels on the time axis

On daily and coarser data, the time axis could show one date among month
labels, for example "Jun · Sep 15 · 2023" across a few years of daily bars.
When there was room for only some month starts, a day mark could still fit in
a gap where months had been left out. A date is now added only in a gap
where no month or year start was left out, so that axis reads in months and
years only. A short month elsewhere in the data, such as one cut off by a
trading halt, does not affect the rest of the axis.

### Fixed — background shading came out nearly opaque when zoomed out

The regime heatmap, the score heatmap (`addScores`), session kill zones and
the Wyckoff phase bar draw one translucent fill per bar, at least a pixel
wide. With less than a pixel per bar, for example a few years of daily data
on a phone, the fills overlapped and their alpha compounded: at 0.3 px per
bar each pixel was painted about three times, and the regime heatmap hid the
candles. Below a pixel per bar these fills are now drawn once per pixel
column. The regime heatmap is also lighter (alpha 0.06 to 0.16 by
confidence, was 0.15 to 0.40), so the candles stay readable over it.

### Fixed — the equity pane vanished with its last series while a backtest was shown

With a backtest drawn, removing the last series placed in the `equity` pane
dropped the whole pane, so the equity curve disappeared. The pane now stays
while a backtest is shown, and `removeBacktest()` drops it once nothing else
uses it.

### Fixed — a histogram's `color` was ignored and its legend swatch did not match

A series added with `type: "histogram"` and a `color` drew its bars in the
theme's up / down volume colours, while its legend swatch showed the given
colour. The `color` now fills every bar. Without a `color`, bars still
follow the candle's direction in the volume colours, and the swatch takes
the up colour instead of a palette colour that matched no bar.
Multi-channel series typed as a histogram, such as MACD, keep their first
channel colour for the swatch.

### Fixed — the current-price tag was drawn over the pane below

When the last price was outside the price pane's visible range, for example
zoomed into an older stretch of data, the current-price tag and its dashed
line were drawn over the volume or indicator pane below (or the chart's top
edge above). The tag now stays inside the price pane, pinned to its top or
bottom edge like the series badges, and the dashed line is drawn only while
the price is in view.

### Fixed — narrowing the chart pushed the latest bars off screen

When the chart got narrower (a window resize, a phone rotated to portrait)
while zoomed in, it kept the left edge of the view, so the newest bars went
off the right side. It now keeps the right edge at the same zoom and gives
up bars on the left; widening adds bars on the left until the first bar.
A view showing all the data still refits, and a viewport set with
`setVisibleLogicalRange` keeps its own start.

### Fixed — the backtest summary ran into the price axis on narrow charts

The summary line above the equity curve (Return, Win, Sharpe, MaxDD, PF,
Trades) was drawn on one line whatever the width, so on a phone it ran past
the equity pane and over the price axis. Items that do not fit now move to
the next line.

### Fixed — candle bodies and volume bars sat up to a pixel off the wick and crosshair

The crosshair and the candle wick are drawn on the pixel column of each
bar's centre, but candle bodies rounded their left edge and width
separately, and volume and histogram bars were not rounded at all. Some
bodies sat a pixel to one side of their wick, and volume bars had blurred
edges that drifted from the crosshair. Bodies, volume bars, histogram bars,
and wick and OHLC line widths now use odd whole-pixel widths centred on that
column, so the crosshair runs through their middle. Bars can be up to a
pixel narrower than before.

### Fixed — a drawing tool was spent by a tap in the volume pane

With a drawing tool engaged, a tap in the volume pane (or any pane below
the price pane) read a price off the price scale far outside its range,
completed an invisible drawing and released the tool. Drawings live on the
price pane: taps outside it are now ignored (a vertical line too), the tool
stays engaged for the next tap, and a two-click tool's preview is hidden
while the cursor is outside the price pane.

### Fixed — the React and Vue wrappers re-added every indicator on each change

When the `indicators` list changed, the wrappers removed every series and
added the whole list back. A series hidden from the legend came back, and
panes moved (an equity pane could jump above an indicator's). Entries are
now matched by identity: an entry still in the list keeps its series, and
only removed or new entries are touched. Pass the same object for an
indicator that has not changed (memoise it, or build it once) to keep it.

### Fixed — a series colour was ignored by bands and multi-line presets

46 of the 104 presets ignored a `color` passed to them, and bands ignored
the colour the chart assigns, so Bollinger Bands, Keltner and Donchian (and
a second Bollinger Bands) were all the same blue. Now:

- **Bands** draw their lines and a light fill in the series colour unless
  `channelColors` sets them. Each band gets its own palette colour, so bands
  shown together differ; a single Bollinger Bands is still blue, now with a
  blue middle line instead of an orange one.
- **Presets with channel colours** (MACD, Stochastics, DMI, …): a `color`
  you pass recolours the series' own line (the MACD line, %K, ADX), and the
  other lines keep their colours. `channelColors` still sets every line.
  A line whose colour the series' own line now has takes that line's old
  colour, so Slow Stochastics (orange, like %D) draws %D in blue.
- **Other multi-line series** draw their first line in the series colour,
  so Adaptive RSI's line matches its orange legend. Their other lines skip
  any colour another line of the series already has, so ORB or VWAP added
  in orange does not draw two orange lines. Their series badges take the
  colours the lines are drawn in.

Presets drawn by their own renderer in colours that carry a meaning
(fractals, fair value gaps, order blocks, Heikin-Ashi) are unchanged.

### Fixed — multi-channel series showed a white or black legend swatch

Series drawn with `channelColors` and no `color` (Bollinger Bands, MACD,
Ichimoku, DMI, Keltner, Donchian, Supertrend, Stochastics and 17 other
presets) took the theme's text colour for their legend swatch, pane title
and info-overlay label: a white dot on dark charts and a black one on light
charts, matching none of their lines. They now use the series' first channel
colour, for example the upper band's blue for Bollinger Bands and the MACD
line's blue for MACD. The `color` passed to `formatInfoOverlay` follows the
same rule.

## [0.7.0] - 2026-11-02

This release reads times in UTC when `timeZone` is not set, so every viewer
sees the same dates and the chart agrees with `trendcraft`'s `resample`. It
also makes `YTD` and day-boundary gaps follow `timeZone`, fixes several axis
and label rendering bugs, and announces the removal of the CommonJS build in
0.8.0.

**Most likely to affect you**

| What | Was | Now |
| --- | --- | --- |
| Time labels with no `timeZone` option | The browser's local zone | UTC; pass `timeZone` to choose a zone ([details](#breaking--times-read-in-utc-when-timezone-is-not-set)) |
| Day-boundary gaps and `YTD` with `timeZone` set | UTC midnight and January 1 in UTC | Midnight and January 1 in `timeZone`; `sessionGaps.timeZone` overrides the gaps |
| SMC order-block labels | "BB" (bullish), "OB" (bearish) | "Bull OB", "Bear OB" |

### Breaking — times read in UTC when `timeZone` is not set

With no `timeZone` option, the time axis, its day boundaries, the crosshair
date and the year and month marks on daily charts used to read each bar in the
browser's local zone. A daily bar stamped at 00:00 UTC was labelled one day
early anywhere west of UTC: `Date.UTC(2017, 2, 1)` read as Feb 28 in New
York. Intraday bars showed each viewer's own clock time, so labels differed
from one viewer to the next, and the chart's day and month boundaries
disagreed with `trendcraft`'s `resample`, which groups bars by UTC days,
weeks and months.

The default is now UTC, so every viewer sees the same labels and the chart's
boundaries match `resample`. Intraday times read UTC too: in New York, the
09:30 open is labelled 14:30 (13:30 in summer). The headless
`autoFormatTime` and `formatCrosshairTime` read UTC when their `timeZone`
argument is omitted, and `applyOptions({ timeZone: "" })` returns to UTC.

What to do:

- **Daily bars stamped at 00:00 UTC, or at a US exchange's midnight** (04:00
  or 05:00 UTC, as Alpaca's are): nothing. They now read the right date in
  every zone.
- **Bars stamped at the midnight of an exchange east of UTC**: pass that
  exchange's zone, for example `timeZone: "Asia/Tokyo"`. Midnight in Tokyo
  is 15:00 UTC the day before, so in UTC such a bar reads one day early.
- **Intraday bars in the viewer's own time**, or to keep the previous
  behavior: pass `timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone`,
  or the exchange's zone (e.g. `"America/New_York"`) to show session times
  to every viewer.

### Fixed — `YTD` and day-boundary gaps ignored `timeZone`

`setVisibleRangeByDuration("YTD")` started at January 1 in UTC, and
`sessionGaps: { mode: "dayBoundary" }` split the bars at UTC midnight, while
the time axis read its dates in `timeZone`. With `timeZone: "Asia/Tokyo"`, a
year started nine hours late and the day gaps fell at 09:00 on the axis. Both
now read the calendar in `timeZone`, so `YTD` starts at that zone's January 1
and the gaps sit where the axis changes date. Without `timeZone` nothing
changes: both still use UTC.

With `timeZone` set, day gaps move. US stocks shown in `"Asia/Tokyo"` used to
get one gap per US session and now get a gap at Tokyo midnight, mid-session.
To split at the exchange's day while showing another zone, set
`sessionGaps.timeZone` (e.g. `"America/New_York"`), or `"UTC"` for the
previous split.

### Fixed — SMC order-block labels did not name the direction

`connectSmcLayer` labelled bullish order blocks "BB" and bearish ones "OB", so
a bearish block's label read as an order block of either direction, and "BB"
is easily taken for a breaker block. The labels are now "Bull OB" and
"Bear OB"; a mitigated block still gets the "✕" tag.

### Added — `sessionGaps.timeZone` for day-boundary gaps

`sessionGaps: { mode: "dayBoundary", timeZone: "America/New_York" }` splits
the bars at midnight in that zone while the axis shows the chart's
`timeZone`, for example US stocks in Tokyo time with one gap per New York
trading day. It defaults to the chart's `timeZone`.

### Deprecated — the CommonJS build, to be removed in 0.8.0

The package ships an ESM build and a CommonJS build (the `.cjs` files and
their `.d.cts` types). The CommonJS build will be removed in 0.8.0,
leaving ESM only, and that release will require Node.js 22.12 or later.
Nothing changes in this release.

Plain Node.js keeps loading it with `require("@trendcraft/chart")`: from 22.12,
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

### Fixed — series badges vanished near the top of a pane

Last-value badges (`showSeriesBadges`) cleared each other by shifting
upward only, and a badge pushed past the pane top was dropped. A series
whose latest value sat at the top of its pane lost its badge, as did all
but the lowest of several lines bunched near the top, even with room below.
Badges now move up or down by the least total squared distance that clears
each other, the current-price badge and the pane edges, keeping their price
order. This is an isotonic regression, solved exactly by
pool-adjacent-violators. A badge is dropped only when the free space is
too short for all of them.
### Fixed — year labels sat months into the year on daily charts

The time axis labelled every Nth bar and wrote the year on the first label
that fell in a new year, so on ten years of daily bars "2017" sat on
2017-08-18. Daily and coarser bars are now marked on calendar boundaries:
each bar is weighted by the largest boundary it starts (year, month, day),
and marks are kept from the heaviest down while they stay 80px apart. Marks
are picked over all the data, so they stay put while panning. "2017" now
sits on the year's first bar, and month starts are marked when zoomed in.
The vertical grid follows the same marks. Intraday bars are unchanged.

### Fixed — log-scale panes kept linear ticks and empty decades

A pane with `yScale: "log"` drew its series on a log scale but its axis
and grid with the linear nice steps, so on a range spanning decades every
label but "0" crowded into the top few pixels. Ticks are now the 1–9
multiples of each power of ten, then 1/2/5, then powers of ten alone,
whichever first fits the pane; over more decades than that, every k-th
power, aligned on multiples of k (1, 100, 10K …). Every tick is labelled,
so the ticks themselves are thinned rather than their labels. Each label
shows its own digits ("0.01, 0.1, 1, 10") and, from a million up, its own
M/B/T unit.
A log range inside one decade keeps linear ticks.

The 5% range padding was also linear, so a range spanning decades padded
its bottom below zero, and the log floor added ten-odd empty decades under
the data. A positive log range is now padded by 5% of its log span.

### Changed — size limits are the 0.7.0 budget

The `size-limit` entries are now set once per minor release as a budget,
instead of being raised one change at a time. For 0.7.0, main goes from
44.5 kB to 46 kB, the headless entry from 12.5 kB to 13 kB, and the React
and Vue wrappers, which include main, from 36.5 kB to 38 kB. The other
entries keep their limits.

### Fixed — prices of a million and up overflowed the price axis

The price axis printed every digit from 10,000 up, so a series in the
hundreds of billions labelled its ticks "140000000000", which the default
60px axis cut off. From a million up, tick labels now take one M, B or T
unit chosen by the largest tick ("20B, 40B, … 140B"), with the decimals the
tick step needs; a narrow range where the unit would make labels longer,
such as 1,234,520–1,234,600, keeps its full digits. Volume was already
shortened. Only the axis labels are shortened, since they are read for
scale and the exact price is a hover away: the crosshair, last-value badges
and OHLC legend keep every digit, so BTC/JPY at 15,234,567 still reads in
full. A `priceFormatter` passed to the chart is used as given.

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

The `/replay` declarations import types from `trendcraft`, so a CommonJS
project on node16 needs `trendcraft` 0.6.1 or later alongside this release
for those types.

### Fixed — price-axis labels mixed their decimals on one axis

The default formatter sized each tick label by its own value (two decimals
from 100, three below, `0` for zero), so a price axis crossing 100 read
`80.000` next to `100.00`, and a 0–100 oscillator pane `50.000` next to
`100.00`. Tick labels now take their decimals from the tick step and share
them across the axis: an RSI pane reads `0, 20, … 100`, and a step of 0.01
gives two decimals on every label. A `priceFormatter` you pass is still used as given,
and the crosshair and last-value labels are unchanged.

### Fixed — `detectPrecision` sorted the array it was given

`detectPrecision(prices)` (headless) found the median by sorting `prices` in
place, so the caller's array came back reordered. It now sorts a copy.

## [0.6.0] - 2026-10-30

### Breaking — the optional `trendcraft` peer needs 0.5.0 or later

`addBacktest` draws the equity curve from the result's `equityCurve` and
`firstBarTime`, which `trendcraft` returns from 0.5.0. The peer range was
`>=0.3.0`. A project that installs `trendcraft` 0.3 or 0.4 next to this
version can get a peer dependency conflict (npm reports `ERESOLVE`);
upgrade `trendcraft` to 0.5.0 or later. Forced past the conflict, the chart
still works, but it draws no equity curve and warns
`NO_EQUITY_CURVE`.

### Added — `chart.unregisterRenderer(type, plugin?)`

Removes a series renderer plugin, running its `destroy` hook, the counterpart
of `removePrimitive`. With `plugin`, it removes only that plugin and leaves a
renderer registered for the type since. The React and Vue wrappers use it: a
renderer they registered that is dropped from the `plugins` prop, or replaced
by another object of its type, is now unregistered, where it used to stay
registered, unless other code has registered that type since. While a renderer
is listed the prop wins: it is re-applied when `plugins` changes. When a type
is listed twice, the last one is used.

### Fixed — re-registering the same renderer warned and re-ran `init`

`registerRenderer` warned "already registered, overwriting" and called `init`
again even for the same plugin object. The React and Vue wrappers re-register
every renderer whenever `plugins` changes, so toggling a plugin in the
examples filled the console with warnings. Registering the same object again
now does nothing; a different plugin for a registered type still replaces it
with the warning.

### Changed — a replaced renderer's `destroy` now runs

When `registerRenderer` replaces the renderer of a registered type with a
different plugin, it now calls the old plugin's `destroy` first, as
`unregisterRenderer` and `chart.destroy()` do. It used to be dropped without
it, leaking whatever `init` had set up.

### Fixed — fractional volume below 1,000 was rounded to a whole number

`formatVolume`, used by the info overlay, rounded volumes under 1,000 to whole
numbers, so 0.3 read "0" and 12.5 read "13". Crypto, fractional shares and
thin intraday bars carry such volumes. A fractional volume under 1,000 now
shows 3 significant digits without trailing zeros or exponent ("0.3",
"12.5", "0.00000025"). The unit is also chosen after rounding, so 999.6
reads "1.0K" and 999,960 "1.0M" rather than "1000" and "1000.0K".

### Fixed — the crosshair showed a time on daily bars

The time axis leaves the hour off daily and coarser bars, where it is only the
time zone's offset (a 00:00 UTC bar reads 09:00 in Tokyo). The crosshair label
did not, so outside UTC every daily bar showed a time, e.g. `2023-06-26 09:00`.
It now follows the axis and shows the date alone. `formatCrosshairTime` takes
an optional `intervalMs` for the same rule.

The default zone is unchanged (the browser's). West of UTC a daily bar stamped
at 00:00 UTC is still labelled with the previous day, on the axis and the
crosshair alike; set `timeZone: "UTC"` for such data. The API reference has a
new [Time zones](docs/API.md#time-zones) section on choosing the zone.

### Fixed — twelve presets were labelled "Indicator"

`connectIndicators` left a series' label to the computed data's own
parametric label (e.g. "SMA(20)"). Twelve presets compute series without
one — `ewmaVol`, `volumeMa`, `zigzag`, `superSmoother`, `roofingFilter`,
`highest`, `lowest`, `cumulativeReturns`, `medianPrice`, `typicalPrice`,
`weightedClose` and `atrPercent` — so the legend and pane title showed the
generic "Indicator", several times over when more than one was added. A
series without its own label now takes the preset's label ("EWMA Vol",
"Highest", …); one with its own label keeps it.

### Breaking — `addBacktest` draws the engine's equity curve, or none

The equity pane drew a curve rebuilt from the trades, compounding each
trade's `returnPercent` over the whole account. That only holds when every
trade uses all the capital once. With partial take-profits it overstated the
result (one run ended at 162,093 against the engine's 115,939), and with
position sizing it showed the full-capital curve; the summary in the same
pane showed the engine's figures, so the two disagreed.

`addBacktest` now draws `result.equityCurve`, the mark-to-market equity
`runBacktest` computes for each candle, placed on the candles from
`result.firstBarTime`:

- **Without a usable curve, no curve is drawn.** A result with no
  `equityCurve` or no `firstBarTime`, or a curve that does not line up with
  the loaded candles, gets trades and the summary only, and a one-time
  warning with the new error code `NO_EQUITY_CURVE`.
- **Drawdown shading follows the drawn curve**, so dips inside a trade are
  shaded again. `drawdownPeriods` is no longer read and is optional in
  `BacktestResultData`.
- **Loaded part way** (a replay): the curve, the equity pane's range and the
  summary stop at the last loaded candle. The summary shows return and max
  drawdown from the curve so far, and trades and win rate from the trades
  closed by then; Sharpe and profit factor are left out until the run is
  loaded.

`BacktestResultData` gains optional `equityCurve`, `firstBarTime` and
`lastBarTime`, the fields of the same name in `BacktestResult`.

Migration: pass the `runBacktest` (or `runBacktestScaled`) result as it is;
it carries all three. A hand-built result must add `equityCurve` and
`firstBarTime` to keep its curve. A trimmed or filtered result without a
per-bar curve, such as `applyEquityCurveFilter(...).filtered`, shows no
curve.

### Fixed — trades beyond the loaded candles no longer pile up at the right edge

`addBacktest()` and `addTrades()` drew every trade after the last loaded
candle one bar past it, stacked in a column, and the equity curve dropped
vertically there. This happened whenever candles were loaded only part way,
as in a replay. Trades are now placed like `addSignals()` markers:

- A trade entirely before or after the loaded candles is not drawn.
- A trade that crosses the edge is shaded up to it. Only the marker inside
  the data is drawn, with no line to the other end, so a replay does not show
  an exit that has not happened yet.

The equity pane's curve, drawdown shading and summary stop at the last loaded
candle too; see the Breaking entry on the equity curve above.

### Changed — bundle size limits

Since 0.5.0 the `size-limit` budgets (brotli) were raised as fixes landed:

| Entry | 0.5.0 | Now |
|---|---|---|
| Main (`createChart` + all exports) | 42.5 kB | 44.5 kB |
| Headless API | 11.75 kB | 12.5 kB |
| React wrapper | 34 kB | 36.5 kB |
| Vue wrapper | 34 kB | 36.5 kB |
| Features (all), new | — | 6.25 kB |

Moving the optional features out of the core bundle (see below) brought the
measured sizes back down: main is 41.05 kB, the wrappers 32.37 and
32.79 kB, so the raised limits leave room for the fixes still to come.

### Breaking — drawing tools, backtest display, markers and scores are optional features

Four features moved out of the core bundle into `@trendcraft/chart/features`.
A chart that never uses them no longer ships their code. The main bundle,
`createChart` with all exports, went from about 44.3 kB to about 41 kB
(brotli, as size-limit measures it), and the React and Vue wrappers each
lost about 3.3 kB. Registering features adds their code back: `registerAll`
costs about 4.5 kB, so an app that migrates with it ends up slightly larger
than before, which is the cost of the registration step.

| Register function | Enables |
|---|---|
| `registerDrawingTools(chart)` | `addDrawing`, `setDrawingTool`, the drawing hotkeys (`Alt+H` / `Alt+V` / `Alt+T` / `Alt+F` / `Alt+C` by default), and the drawing auto-injection helpers (`addAutoFibRetracement` and the rest) |
| `registerBacktest(chart)` | `addBacktest`, `addPatterns` |
| `registerMarkers(chart)` | `addSignals`, `addTrades` |
| `registerScores(chart)` | `addScores` |
| `registerAll(chart)` | all of the above |

The methods stay on `ChartInstance` with the same types. Called without their
feature, they warn once per feature, emit an `error` event with the new code
`FEATURE_NOT_REGISTERED`, and do nothing. They do not throw, so an app that
passes these props through the React or Vue wrapper keeps running. The
drawing auto-injection helpers return `null` when the drawing was not
attached. A drawing hotkey (`Alt+H` / `Alt+V` / `Alt+T` / `Alt+F` / `Alt+C` by
default, or a custom `hotkeys` entry mapped to a drawing type) pressed on a
chart without drawing tools is ignored silently and left to the page.

A missing registration is reported and skipped rather than thrown, so that it
does not crash a page.

**Migrating:**

- Vanilla: call the register functions after `createChart`, or call
  `registerAll(chart)` to keep everything as before.

  ```ts
  import { createChart } from "@trendcraft/chart";
  import { registerAll } from "@trendcraft/chart/features";

  const chart = createChart(container);
  registerAll(chart);
  ```

- React / Vue: pass the functions as the new `features` prop (or
  `useTrendChart` option), e.g. `features={[registerBacktest]}`. It is read
  when the chart is created.
- If drawings or the drawing hotkeys stopped working, register the drawing
  feature: it is the one most often used implicitly.

### Fixed — `createChart` warns about a non-finite `scrollSensitivity`

`applyOptions({ scrollSensitivity: NaN })` warned and kept the current
sensitivity, but the same value passed to `createChart` was dropped without a
word. Both now warn the same way. The `error` event for it now carries the
`INVALID_OPTION` code, like the other ignored options; during construction no
listener is attached yet, so only the console warning is seen there.

### Fixed — a backtest with no losing trade shows PF ∞

`trendcraft` now reports the profit factor of a backtest with no losing
trade as `Infinity`; it used to report 999.99. The backtest summary bar drew
that value as "PF: Infinity", and threw on the `null` that `JSON.stringify`
turns it into. Both now draw as "PF: ∞".

### Fixed — a Supertrend with no direction yet is not drawn as a downtrend

`trendcraft`'s `supertrend()` now reports `direction: 0` after its warm-up
until price first breaks a band, with the bands already defined. The chart
drew those bars as a downtrend — the upper band in the bearish colour,
with a bearish cloud — and then switched colour at the first upward break,
which looked like a reversal. Bars with no direction are now left blank,
as missing values are.

### Breaking — Vue `<TrendChart @click>` receives the chart's click, not a DOM event

`@click` on the Vue component used to fall through to the container `<div>`
and receive a DOM `MouseEvent`. The component now emits `click` itself (see
below), so `@click` receives `ChartClickData` — `{ x, y, index, time }` plus
the modifier keys — and fires only for clicks the drawing tool does not
consume. Code that read `MouseEvent` fields such as `e.clientX` gets
`undefined`; read `data.x` / `data.y` (relative to the chart), or listen on
an element wrapping the component for the raw DOM event. React is
unaffected: `<TrendChart onClick>` never reached the DOM.

### Added — React/Vue wrappers forward every chart event

The wrappers bridged only `crosshairMove`, `seriesAdded`, `seriesRemoved` and
`error`, so reacting to a click on a candle meant dropping to
`useTrendChart()` and `chart.on("click", …)`. Every chart event now has a
prop — `onClick`, `onDoubleClick`, `onVisibleRangeChange`, `onResize`,
`onPaneResize`, `onDataFiltered`, `onDrawingComplete`,
`onDrawingToolChanged`, `onSeriesEditRequest`, `onSeriesRemoveRequest`
alongside the existing four — and the Vue component re-emits each under its
own name (`@click`, `@visible-range-change`, …), typed by `ChartEventMap`.
`onSeriesEditRequest` / `onSeriesRemoveRequest` are subscribed only when
given (in Vue, when the parent listens at mount), since a listener makes the
legend show its ⚙ / ✕ buttons.

### Added — event handlers receive their event's payload type

`chart.on()` and `chart.off()` used to type every handler's argument as
`unknown`, so each handler cast it. The handler for event `E` now receives
`ChartEventMap[E]`: `chart.on("click", (data) => data.shiftKey)` compiles
without a cast, and a handler written for another event's payload is a
type error. A handler that takes `unknown` still type-checks. New exported
types: `ChartEventMap`, `ChartEventHandler<E>`, and the payload types that
had no name — `ChartResizeData`, `PaneResizeData`, `DataFilteredData` and
`DrawingToolChangedData`. The React/Vue wrappers' `onCrosshairMove` /
`onSeriesAdded` / `onSeriesRemoved` / `onError` types are derived from the
map; their payloads are unchanged.

### Fixed — `error` events from a renderer that throws had no `message`

When a series renderer or primitive plugin threw while drawing, the `error`
event carried `{ source, error }` instead of the documented
`ChartErrorPayload`, so `onError((e) => e.message)` read `undefined`. It now
carries `message` (`"primitive:<name> threw while rendering: <reason>"` or
`"series:<id> …"`), the new code `"RENDER_ERROR"`, and
`detail: { source, error }`. Code that read the old fields reads them from
`detail` now: `e.detail.source` and `e.detail.error`.

### Breaking — requires Node.js 22 or later

`engines.node` is now `>=22.0.0` (was `>=18.0.0`). Node.js 18 and 20 have
reached end of life, and 18 was never tested. CI now tests Node.js 22, 24
and 26. On Node.js 20 or older, most package managers warn when installing
`@trendcraft/chart`; some refuse (yarn 1, or npm and pnpm with
`engine-strict`). Nothing in the package itself changed.

### Fixed — charts with many bars spent most of each frame on work they did not need

Every frame, the price range of a pane decomposed each multi-channel
series (Bollinger Bands, MACD, Ichimoku, Supertrend, Parabolic SAR, …)
over its whole length, not just the visible bars, at any zoom. With
20,000 bars and four such indicators that was about 6ms per frame at an
ordinary zoom, against about 0.2ms now: the range reuses the decomposition
the renderers already cache.

Zoomed far out (down to 0.1px per bar), volume and histogram bars and
marker dots were also drawn one by one, ten or more per pixel column.
Bars that share a pixel column are now drawn as one rect per colour, and
dots on the same pixel are drawn once, all in a single fill. The same
chart draws a frame in about 7.5ms instead of 21.5ms. At that zoom
volume and histogram panes look lighter than before: their translucent
colours no longer stack ten bars deep.

### Fixed — docs: `llms-full.txt` links pointed at files npm does not ship

`llms-full.txt` concatenates the docs at the package root, but kept their
relative links (`./API.md#built-in-plugins`, `./LIVE.md`, `./assets/…`).
The docs are not in the npm tarball, so from an installed package every
one of them led nowhere. The generator now points them at the docs on
GitHub (images at their raw URLs), and a test checks that each link in the
file reaches a shipped file or an existing file and heading in the repo.

### Fixed — docs: the accessibility guide described announcements and focus that do not exist

GUIDE's Accessibility section quoted an announcement with an indicator
value and a date (`"RSI: 42.5 at 2026-04-15"`) and said the chart container
is focusable. The live region announces the crosshair candle's OHLCV
(`"O 142.30, H 144.10, L 141.80, C 143.55, V 1,204,000"`, labels from
`locale`), and the focusable element is the chart's canvas, so focusing the
container did nothing. The section now says so and shows how to focus the
canvas from code. The guide's bundle-size figure is also updated (~44 kB).

### Fixed — docs: the live-data recipe blanked the chart

COOKBOOK Recipe 8 set the chart's candles from `history` and then called
`connectIndicators` without `initHistory: false`, so the call replaced
them with the live candle's still-empty `completedCandles` and the price
pane stayed blank until the first bar closed. The recipe now passes
`initHistory: false`, as LIVE.md already did.

### Added — `timeZone` option

The time axis and the crosshair time label always read the browser's local
zone, so the same bar showed a different date on machines in different
zones, and could disagree with an app's own panel formatted in the
exchange's zone (a US 5-minute bar at 20:55 UTC read "Nov 27 05:55" in
Japan). The new `timeZone` option (an IANA name such as
`"America/New_York"` or `"UTC"`) sets the zone that the single- and
two-row time axis, the two-row axis's day boundaries and the crosshair
label all read; `applyOptions` can change it at runtime, and `""` returns
to the browser's zone (from the React/Vue wrappers too: pass `""`, not
`undefined`). Without it nothing changes. An unknown name is
ignored with an `INVALID_OPTION` warning. In the headless API,
`formatCrosshairTime` and `autoFormatTime` take the zone as an optional last
argument, and `TimeScale.timeZone` sets the zone `getDateTicks` uses. A custom `timeFormatter`
still receives epoch ms and replaces only the axis labels. The
`sessionGaps` `dayBoundary` mode and the `YTD` range keep using UTC days.

### Fixed — the scrollbar thumb could be drawn outside its track

When the window started past the last bar (a right margin set through
`setVisibleLogicalRange`, or an overscroll bounce), the thumb was drawn,
and could be grabbed, past the right end of the scrollbar track; near the
end, the minimum thumb width could also run past it. The thumb now stays
inside the track. Dragging it still moves the window from where it is.

### Fixed — a live chart stopped following while its data area had no width

Resizing the chart so its data area had zero width (`resize(0, h)`, or a
width narrower than the price axis) collapsed the visible window to
nothing. The view then no longer counted as at the live edge, so bars
appended meanwhile stayed off-screen once the chart grew back, and
`getVisibleLogicalRange()` returned an empty range. The window from before
the resize is now kept until the data area has a width again. A
`setVisibleRange` call made meanwhile also collapsed the window and zoomed
to the minimum bar spacing; it is now ignored, as `setVisibleLogicalRange`
and `fitContent` already were at zero width.

### Changed — `crosshairMove` over the empty margin

With the crosshair over the empty space past the last bar (a right offset
or a margin set through `setVisibleLogicalRange`) or before the first, no
event fired, so listeners kept showing the bar the crosshair had just left.
Entering the margin now fires one `crosshairMove` with `time`, `index` and
`ohlcv` set to `null` and `paneId` set to the pane under the pointer
(`"main"` over no pane, such as the time axis). An
all-`null` event (including `paneId`) still means the crosshair left the
data area.

### Fixed — jumping to the end hid part of a fractional right offset

`scrollToEnd`-style navigation (the End key, the scrollbar's far right,
setting `timeScale.rightOffset` on a pinned view) placed the window using
its width rounded up to whole bars, so when the bar spacing did not divide
the width evenly, up to one bar of the configured `rightOffset` landed past
the right edge. The window's exact fractional width is now used, so the
last bar and the margin land exactly where `rightOffset` says. The scroll
limit uses the same width, so that position stays reachable.

### Fixed — a CSS-sized sparkline stopped following its container

Every render wrote the measured size into the canvas's inline
`style.width` / `style.height` whenever they were empty, so a canvas sized
by a stylesheet (say `width: 100%`) was frozen at the width it had at first
render and no longer followed its container; one hidden at first render
stayed at the 80×30 fallback after it was shown. The pinned size also
survived `destroy()`. The inline size is now written only when the canvas
is sized by its own bitmap (no CSS size), which is found by probing the
first time the canvas has a layout box, and `destroy()` removes it. Until
that probe has run (a canvas created hidden or detached without an inline
size), the sparkline draws at 1x rather than the device pixel ratio, so it
cannot show at a multiple of its size; the render scheduled for the next
frame, or any later render, draws it sharp.

A canvas follows its container when CSS gives it a definite width (e.g.
`width: 100%`). One sized only by `max-width` (with no width) is still
sized by its bitmap, so it stays pinned at its first measured width, as
before.

### Fixed — a re-attached sparkline could double its bitmap each time

Rendering writes the DPR-scaled bitmap size onto the canvas's `width` /
`height` attributes, and `destroy()` left it there. The next `add()` then
read that bitmap as the author's declared size, so a canvas that had no
layout box (hidden, collapsed, not yet attached) and is sized by a
non-pixel style (e.g. `width: 100%`) grew by the device pixel ratio on
every re-attach; the wrappers' default pixel sizing was not affected. Re-attaching happens on its own with
`<SparklineList>` (React and Vue) and under React StrictMode. `destroy()`
now restores the attributes the author set, and removes the ones the
renders added.

### Security — a colour could inject CSS into the legend and info overlay

Theme colours and series colours are written into `style` attributes of the
legend and the crosshair info overlay. They were HTML-escaped, which kept
them inside the attribute but not inside their declaration: a colour such as
`red;background-image:url(https://…)`, or a bare `url(…)` as a series colour
(the legend dot uses it as `background`), made the viewer's browser fetch
that URL. Apps that let users choose themes or series colours were exposed.
The `var()` / `env()` fallback forms (`var(--x, url(…))`) did the same.
These colours are now passed through the browser's canvas colour parser and
written in its canonical form (e.g. `#rrggbb`, `rgba(…)`), which cannot
carry extra CSS; `currentColor` is kept as is. An unparseable series colour falls back to the theme text
colour; an unparseable theme colour is left out, so the element inherits
its colour. Canvas drawing is unaffected.

### Fixed — daily time-axis labels showed a time after a DST change

Daily bars from real feeds are stamped at the exchange's local midnight in
UTC, which moves by an hour at every DST change (e.g. 05:00Z in winter,
04:00Z in summer for US data). The axis read that one-hour shift as an
intraday session gap and labelled the bar with a time ("Mar 10 13:00"),
which then ran into its neighbours. Daily and coarser bars no longer get a
time on any label, not just the first.

### Fixed — time-axis labels overlapped

The time axis placed labels at a fixed bar interval with no collision check,
so a long label (a date with a time, often the left-edge one, which is
pushed inward to stay readable) ran into the next. A label that would start
within a few pixels of the previous one in its row is now skipped, and the
next label is formatted against the last one actually shown. The two-row
intraday axis (time-proportional layout) gets the same check as a
safeguard; no overlap had been observed there.

### Fixed — `hmmRegimes()` series drew an empty pane

The built-in `hmmRegime` rule looked for a `confidence` field that
`hmmRegimes()` never emits, so its output matched no rule and drew nothing;
the rule's draw branch also fed whole objects to the area renderer.
`hmmRegimes()` output is now detected and drawn as an area of the regime
index. The rule no longer captures `volatilityRegime()` output, which it
used to mislabel and draw blank. The regime heatmap plugin now takes a
regime's confidence from its state probability when there is no
`confidence` field, so its shading and badge percentage work with
`hmmRegimes()`.

### Fixed — Volume Profile lines moved when the chart scrolled

A rolling `volumeProfileSeries` drew POC / VAH / VAL as single full-width
lines at the values of whichever bar was at the left edge of the view, so
the levels jumped as the chart scrolled. They are now drawn as stepped
lines, each bar at its own window's levels. `barColor` and `maxBarWidth`
in `HeatmapRenderOptions` are documented as reserved: per-level volume bars
are not drawn.

### Fixed — removing a series could delete a pane a hidden series still used

A pane was torn down when no *visible* series remained on it, so removing
the last visible series dropped the pane under a hidden one, which could
then never be shown again. A pane is now removed only when no series at all
is assigned to it. A pane whose series are all hidden therefore stays, as
an empty pane.

### Fixed — an animation started from a range-change listener was dropped

When a `visibleRangeChange` listener started a new range animation (for
example by calling `setVisibleRange`), the finishing animation cleared the
new one's callbacks, so the second range never applied and range-change
events stayed suppressed. An animation started from an animation callback
now runs normally.

### Fixed — `"percent"` scale mode was silently linear

`ScaleMode` accepts `"percent"`, but it was never implemented and rendered
as `"linear"` without a word, and the dual-scale example in the guide used
it. `setLayout` now emits a warning (`error` event) when a pane uses it, the
type documents it as reserved, and the guide example uses `"linear"`.

### Fixed — pressing the mouse did not stop a fling

A trackpad flick keeps the chart scrolling after the gesture, and pressing
the mouse button did not stop it, so the chart flew out from under the
cursor (releasing did not stop it either). A press now stops it, as a touch
already did. A click or tap that stops a fling or an edge bounce now also
finishes what that motion would have: an overscroll still springs back to
the edge, where a tap used to leave it stuck past it.

### Fixed — scrollbar drag and the Home key zoomed in

Dragging the scrollbar and pressing Home went through the range-setting
path, which clamps the bar spacing to at least 2 px. On a fitted or
zoomed-out view below that (e.g. thousands of bars), a pan therefore zoomed
in many times over. Both now only move the window and keep the zoom.

### Fixed — lifting one finger of a pinch froze the other

After a two-finger pinch, lifting one finger ended the whole gesture, so the
remaining finger could not pan (and the page could not scroll either) until
it was lifted and placed again. The remaining finger now pans.

### Fixed — `markers` on line series never drew

Both config resolvers (`addIndicator`'s introspection and
`connectIndicators`) copied `SeriesConfig` field by field and left out
`markers`, so `{ markers: true }` was always dropped before rendering. They
now pass every field through, so options added to `SeriesConfig` later
cannot be lost the same way.

### Fixed — `lineWidth` and `channelColors` ignored by band, MACD and Ichimoku

Bollinger / Keltner / Donchian bands drew at width 1 and MACD at 1.5 whatever
`lineWidth` said, and Ichimoku ignored both `lineWidth` and `channelColors`.
All three now honour them; an unset `lineWidth` keeps each renderer's
previous default. A partial Ichimoku `channelColors` keeps the default for
the lines it does not name. Ichimoku's built-in preset colours, which never
reached the canvas before, now apply: its Senkou A/B lines draw in the
preset's translucent green and red instead of opaque ones.

### Fixed — `setTheme()` did not reach the legend

Switching theme at runtime left the legend text in the old theme's colour,
which is nearly invisible on the new background. The legend now follows the
theme.

### Fixed — one non-finite value blanked the whole chart

`updateCandle` checked only `open` and `close`, so a live bar with an
`Infinity` high or low was stored. The candle renderer skipped that bar, but
the auto-range did not, so the price scale became infinite and every other
candle disappeared, with no error. A non-finite value in an indicator series
broke its pane's scale the same way, and on the main pane it took the
candles with it; sparklines had the same flaw. `updateCandle` now rejects a
bar with any non-finite price (as `setCandles` already did); the candle,
line, band, cloud and volume ranges and the sparkline scale skip non-finite
values; and a pane merges only the finite bounds each series reports, so a
custom renderer's range cannot drag it either.

### Fixed — a flat price range drew on the pane edge or upside down

A pane whose visible values were all equal had its range widened by
multiplying, which does nothing at 0 (the line sat on the bottom edge and the
axis had no labels) and inverted the axis for a negative value. The range is
now widened additively around the value, and an inverted range is swapped.
A range with a non-finite bound keeps the previous range rather than
collapsing around the finite one.

### Fixed — `PriceScale.getTicks()` returned its internal cache

On a cache hit `getTicks` returned the array it keeps for later frames, so a
caller that sorted or truncated the result emptied the axis until the range
changed. It now returns a copy every time.

### Fixed — theme colours could inject markup into the info overlay

The info overlay wrote some theme colours (`text`, `textSecondary`,
`upColor`, `downColor`) into `style` attributes through `innerHTML` without
escaping them, while its other colours were escaped. An app that loads
user-made themes could therefore have a colour such as `"><img …>` add
elements to the page. Every theme colour is now escaped.

The docs also described `formatInfoOverlay` as returning HTML. Its string has
been shown as plain text since the overlay stopped interpreting caller
markup, so returned tags appear literally; the docs now say so.

### Fixed — `applyOptions` now applies `hotkeys`, `interaction.wheelInertia`, `crosshair.lockOnLongPress` and `scrollSensitivity`

These four were read once, at construction, into the viewport's interaction
handlers. Passing them to `applyOptions` later did nothing and emitted no
warning — `hotkeys` and `interaction` were documented as silently ignored,
`scrollSensitivity` warned, and `crosshair.lockOnLongPress` was accepted and
stored while its two siblings (`mode`, `snapThreshold`) took effect, so a
crosshair block was applied only in part. After
`applyOptions({ hotkeys: false })` the chart kept handling Alt+letter
shortcuts and swallowing Escape; after
`applyOptions({ crosshair: { lockOnLongPress: false } })` a 500 ms touch-hold
still locked the crosshair.

The interaction handlers now read these settings per event, so a change
applies from the next gesture on (a wheel-inertia tail that is already running
is not interrupted). `scrollSensitivity` is no longer creation-only; a finite
value applies (clamped to a minimum of 0.1 as before) and a non-finite one is
ignored with a warning. The headless `Viewport` gains `setInteractionOptions()`
for the same purpose; `attach()` keeps starting from the defaults and applying
its own arguments, as before.

### Fixed — creation-only options warn only when the value actually changes

`applyOptions({ pixelRatio, locale, formatInfoOverlay })` warned whenever one of
those keys was *present*, even with the exact value the chart was created
with, so replaying an options object from a settings panel logged
"cannot be changed at runtime" on every call. The three fields are now
compared against the value in effect (`locale` field-by-field, structurally;
`formatInfoOverlay` by identity; `pixelRatio` against the pinned creation
value — pinning a chart that follows `devicePixelRatio` still warns) and only a
different value warns, naming just the fields that differ.

Bundle-size limits ratcheted for the runtime interaction settings: Main
42.5 → 43 kB, Headless 11.9 → 12 kB, React wrapper 34 → 34.5 kB.

### Breaking — React/Vue wrapper event callbacks are typed as the chart's own payloads

`onError` was declared as `(data: { source: string; error: unknown }) => void`
and `onSeriesAdded` / `onSeriesRemoved` as `(data: SeriesInfo) => void` in both
`useTrendChart` composables and the `<TrendChart>` components. The chart never
emitted those shapes: `error` carries `ChartErrorPayload = { message, code?,
detail? }`, `seriesAdded` carries `{ id, label }` and `seriesRemoved` carries
`{ id }`. A cast inside the wrappers hid the mismatch, so
`onError={(e) => report(e.source, e.error)}` type-checked and reported
`undefined undefined` for every chart warning.

The declarations now use `ChartErrorPayload`, `SeriesAddedData` and
`SeriesRemovedData` (the last two are new names for the shapes documented in
the events table). Code that read `e.source` / `e.error`, or `s.paneId` /
`s.type` / `s.visible` on the series callbacks, no longer compiles — those
fields were always `undefined` at runtime. The Vue `<TrendChart>` `emits`
declaration carries the same types.

### Fixed — React/Vue `<Sparkline>` repaints when `width` / `height` change

Both wrappers wrote the props onto the `<canvas>` `width`/`height` attributes.
Assigning either attribute resets the bitmap to transparent, and nothing in the
wrappers reacted to the change (the live-update path covers only the option
keys), so a sparkline whose size changed after mount — a collapsible watchlist
column, a responsive grid — stayed blank until some option such as `data`
happened to change. At a device pixel ratio other than 1 the attribute also
had two owners: the wrapper wrote CSS pixels, the core wrote CSS pixels × DPR.

The core is now the single owner of the bitmap size. The wrappers size the CSS
box only and repaint when it changes. A canvas with no layout box (hidden, or
not yet attached) reads its declared size from an inline px style before
falling back to the last measurement, so a hidden `<Sparkline width={200}>`
still gets a 200 px bitmap without the attribute, and a size change while
hidden takes effect at the next paint instead of leaving a stale bitmap.

### Fixed — React/Vue wrappers forward only the `options` fields that changed

`useTrendChart` (React) passed the whole `options` object to
`chart.applyOptions()` as soon as the chart existed and again on every identity
change; the Vue composable replayed the whole object on every change.
`applyOptions` warns — on the console and through the `error` event — for
fields that can only be set at creation (`locale`, `pixelRatio`,
`scrollSensitivity`, `formatInfoOverlay`), so `<TrendChart options={{ locale }}>`
logged "applyOptions: [locale] cannot be changed at runtime" on mount and on
every parent re-render, for a value that was applied correctly at creation and
never changed.

Both wrappers now keep a snapshot of the options previously passed through
the wrapper and forward only the top-level fields whose value differs,
comparing plain objects and arrays structurally: an inline literal with the
same content is not a change, a nested `undefined` reads as absent, and a
field that is dropped and later re-supplied unchanged is not a change. Vue's
deep watch also catches an in-place mutation of a nested field; React re-runs
the diff only when the `options` prop gets a new identity. Function-valued
options are compared by identity, so an inline `formatInfoOverlay` arrow —
a creation-only field — still warns on every render; memoize it. The snapshot
is what the wrapper passed, not the chart's live state: an imperative call on
the instance (`setChartType`, a container resize picked up by the chart's own
observer) is not undone by an unchanged `options` prop. Changing a
creation-only field still warns, because that is a real request the chart
cannot honour.

### Fixed — React wrapper dispatches events to the current callbacks, from the first series on

The React hook subscribed to chart events per callback identity, in an effect
declared after the data effects. Two consequences: `onSeriesAdded` never saw
the series created from the initial `indicators` prop, because that
subscription did not exist yet when they were added; and with inline-arrow
callbacks, the `seriesRemoved` emitted by the indicators cleanup during a
re-render reached the *previous* render's closure — the handler that was about
to be swapped out — so a callback closing over state saw stale state. The
subscription now lives as long as the chart instance, is registered before any
data effect, and dispatches to the callbacks of the latest *committed* render —
a render held back by a suspended sibling in a transition does not capture the
events of the chart still on screen.

### Added — event payload types are exported from the package root

`ChartClickData` (the documented `click` / `doubleClick` payload) and
`SeriesActionData` (`seriesEditRequest` / `seriesRemoveRequest`) were declared
and documented but missing from the root export list, so
`import type { ChartClickData } from '@trendcraft/chart'` failed with TS2305.
Both are exported now, together with the new `SeriesAddedData` and
`SeriesRemovedData`. A test pins every payload type in `core/types/event.ts`
to the root barrel so the list cannot drift again.

### Fixed — sparkline session geometry had three owners that disagreed

`buildSessionLayout` answered the same question in more than one way.
`timeToX` treated `break.start` as the last instant of the segment before the
break and returned a pixel for it; `segmentIndexOf` treated it as break-internal
and returned -1; `isInBreakGap` then classified the very pixel `timeToX` had
returned as inside the gap. Candle mode consults only `timeToX`, line mode
consults both, so a bar stamped at exactly `break.start` — what a feed that
stamps bars at their close produces for the last bar before a lunch break —
rendered as a candle and vanished as a line.

For a 100px canvas with a session of 0–100 and a break of 40–60:

```
before → timeToX(40) 45, segmentIndexOf(40) -1, isInBreakGap(45) true
after  → timeToX(40) 45, segmentIndexOf(40)  0, isInBreakGap(45) false
```

In line mode the morning polyline ended at x=33.75 instead of 45, showing a
21.25px break where 10px was configured; hovering the candle that candle mode
had painted at x=45 returned nothing. `classify(t)` is now the single owner of
the convention — a break is open at both ends, so `break.start` belongs to the
segment before it and `break.end` to the segment after it, and in pixel space
the gap is the open interval between the two — and `timeToX` / `segmentIndexOf`
are projections of it that cannot drift from it. This matches what the
`breakGap` docs already promised: `breakGap: 0` puts the 11:30 and 12:30 candles
next to each other, which requires the 11:30 bar to be a rendered pre-break
point.

Overlapping breaks are now merged before anything is measured. Summing them
unmerged counted the overlap twice and reserved a visual gap for each, so a
session of 0–100 with breaks of 40–70 and 50–60 on a 100px canvas measured its
active duration as 60 rather than 70 and gave away 20px of gap for one break:

```
before → timeToX(20) 26.67, timeToX(40) 53.33 (segment -1), timeToX(70) 60 (segment 2)
after  → timeToX(20) 25.71, timeToX(40) 51.43 (segment 0),  timeToX(70) 61.43 (segment 1)
```

Both ends of the canvas still lined up, so the error was invisible at the edges
and wrong everywhere in between.

Three further inconsistencies in the layout's own geometry are fixed with it,
each of which made the lookups disagree about a pixel:

- The gap budget is capped at the canvas. A `breakGap` wider than the canvas
  pushed segment offsets past the right edge — `classify` returned x=500 on a
  100px canvas — while `xToTime` rejected the same pixel as off-canvas.
- The inverse lookup no longer rejects the whole canvas when a session has no
  active time. It returned `null` for every pixel in that case, including the
  ones the forward lookup had just produced.
- A segment with no duration now occupies no pixels. A break running to
  `session.end` leaves a zero-length trailing segment, and its start and end
  pixels could differ by a float's worth, putting the pixel reported for
  `session.end` inside the gap that ended at the same place.

Across 864 combinations of session shape, canvas width and gap size — 131,040
sampled positions and 60,193 gap pixels — every position now falls inside the
canvas, no positioned time lands in a gap, positions round-trip back to their
own segment, and segments and gaps tile the canvas exactly.

### Fixed — sparkline density fallback measured the wrong candle width

`densityFallback` is documented as falling back to a line when a candle would be
under 2px wide. It computed that width as `canvas / slot count` — the slot-mode
formula — even when `session` was set, where the candles are placed by timestamp
and the spacing is unrelated to the bar count.

30 one-minute bars in a 6.5 hour session on an 80px canvas: the check saw
80/30 = 2.67px and kept candles, while the renderer painted at 0.205px — 30
bodies clamped to 1px, overlapping inside the leftmost 6 pixels.

The pitch now comes from `candlePitchPx`, the one function the renderer itself
uses, so the threshold and the painted width cannot disagree. In session mode it
asks the layout where the candles land and takes the median distance between
those pixels, rather than deriving it from the timestamps: a pair straddling a
break is not `interval × pxPerMs` apart, because the layout drops the break's
duration and puts a fixed `breakGap` there instead. On a 10px canvas with a 1px
gap, candles at t=40/60/61 of a 0–100 session broken at 40–60 sit 1px and 0.11px
apart, where measuring from the raw 20ms and 1ms deltas reported 2.25px and kept
them as candles.

Only candles the layout actually places count toward the pitch. Including the
ones it skips — outside the session, or inside a break — could blank a chart
outright: one visible candle among a hundred inside a break measured
80/101 = 0.79px, the fallback chose a line, and a line needs two visible points,
so nothing was drawn at all. The cases are now explicit: nothing painted reports
no pitch, a lone candle reports the full canvas width and so is never "too thin",
candles stacked on one pixel each get an equal share of the canvas, and anything
else is the median distance between neighbours.

The fallback stays selective: the same 30 bars spread across the whole session
still render as candles (pitch 2.67px), and six candles straddling a break on a
300px canvas all render.

### Fixed — sparkline `maxCandles` cropped the head of a session chart

`maxCandles` defaults to 60 and is applied from the tail. In slot mode that is
harmless — the surviving bars just get wider slots and still fill the canvas. In
session mode the x position comes from the timestamp, so the dropped head left a
proportionally blank region on the left with nothing to explain it. The
package's own intraday example lost the first half hour of the session.

66 five-minute bars in a 6.5 hour session with a lunch break, on a 200px canvas:

```
before → 49 bodies, leftmost at x=17
after  → 55 bodies (every bar outside the break), leftmost at x=-1
```

The default no longer applies when `session` is set; an explicit `maxCandles`
still does, in both modes. Truncating first also defeated the density fallback:
330 one-minute bars were cut to 60, which made the pitch look like 3.3px, so
they stayed candles over a session window they covered a fraction of. The
truncation and the layout are now ordered so the fallback sees the real data.

The Vue `Sparkline` wrapper declared `maxCandles` with a default of 60 of its
own, so every Vue sparkline passed the cap explicitly and the core could never
tell "the caller did not ask for a cap" from "the caller asked for 60". The
wrapper no longer restates it.

### Fixed — panes no longer leak between charts

`LayoutEngine` held the module-level `DEFAULT_LAYOUT` by reference and mutated
it in place: `addPane` pushed into its `panes`, `removePane` spliced it, and a
divider drag rewrote `flex` on the shared pane objects. Every runtime pane
change therefore rewrote the **create-time default for every chart constructed
afterwards** in the same page, permanently — `destroy()` did not undo it.

Adding an indicator to its own pane on chart A gave a chart B created later a
phantom, permanently empty pane eating vertical space, with no way to remove it
(no series ever lands in it, so the auto-empty-pane hook never fires). The
mirror cases were just as bad: `chartA.setShowVolume(false)` left chart B with
no volume pane despite `volume` defaulting to `true`, and one divider drag
changed the default main/volume proportions of every later chart. Two charts on
screen at once were not required — a wrapper unmounting and remounting, or a
double-mounted development build, inherits the same corruption.

Each engine now owns a private deep copy of its config. Every way a config
enters the engine copies it — the create-time default, `setLayout(config)` and
`addPane(paneConfig)` — so a caller's object is never mutated by the chart's
later pane changes. Adding one pane config to two engines and dragging a
divider on the first no longer resizes the second's pane (or the caller's own
object), and the zero-flex fallback normalises the engine's copies rather than
writing `flex: 1` back onto what the caller passed in.

`DEFAULT_LAYOUT` and `DEFAULT_LAYOUT_NO_VOLUME` are now frozen templates: code
that still tries to mutate them throws in strict mode instead of silently
corrupting the module.

### Fixed — a touch scrollbar drag no longer hijacks every later pan

The mouse path releases a scrollbar drag on `mouseup`, but `touchend` reset
`viewportMutated`, `isDragging`, the long-press lock and the pinch baseline
while leaving `scrollbarDragging` set. Since the touch move handler checks that
flag before the pan branch, one touch of the scrollbar turned the whole canvas
into a scrollbar-drag surface: with 20,000 bars and 100 visible at 800px, a
subsequent 50px finger drag in the plot area jumped the viewport to bar 11,200
instead of panning to 5,193.75 — 6,006 bars off — and kept doing so on every
later drag until a mouse event or Escape happened to clear it.

`touchend` and `touchcancel` now release the drag. The release itself is a
single owner sitting next to the code that begins the drag, so the flag and its
grab offset can no longer be cleared in one place and forgotten in another;
mouse-up, touch-end and Escape all go through it.

### Fixed — hidden sparklines no longer grow their canvas without bound

`setupCanvas` derived the CSS size with a fallback chain ending in
`canvas.width` — the *bitmap* width the same function had already multiplied by
`devicePixelRatio` on the previous render. With no layout box (`display: none`,
a collapsed panel, a hidden tab, a canvas not yet attached) both `rect.width`
and `clientWidth` read 0, so the DPR-scaled bitmap was read back as a CSS size
and re-scaled. At DPR 2 an 80x30 sparkline being updated by a live feed grew
160 -> 320 -> 640 -> ... -> 40,960 over eight updates, quadrupling its memory
each tick until it passed the browser's maximum canvas dimension and stayed
blank even after being shown again.

The CSS size now comes only from sources this function does not write: the
element's layout box, the last size measured from one, or the `width`/`height`
attributes the author declared (captured before the first render, since after
it those attributes hold the bitmap size). A hidden sparkline keeps its bitmap
and picks the real size back up when it becomes visible.

The deferred re-render that `add()` schedules for a not-yet-laid-out canvas now
triggers on whether a layout box was actually found, rather than on the CSS
width having come out as exactly 80 — a test that could never pass, because a
bare `<canvas>` reports a bitmap width of 300.

## [0.5.0] - 2026-08-10

### Fixed — interaction and event hardening for logical-range viewports

The states the logical-range API makes reachable (fractional resting
positions, viewports beyond the data, bar spacing outside the interactive
zoom range) are now handled consistently by the interaction and event
layers:

- Interactive zoom moves continuously toward its `[1, 50]` px/bar range
  when the current spacing sits outside it, instead of teleporting to the
  boundary — which inverted the gesture (zooming in at 800px/bar snapped
  out 16×; also reachable before via `fitContent` on very large datasets).
- Dragging from a fractional resting position no longer snaps the viewport
  by the fractional part on the first pixel of movement.
- A touch gesture cancelled by the system (`touchcancel` — incoming call,
  browser gesture takeover) now ends the drag like `touchend` instead of
  leaving a stuck drag state.
- Dragging the scrollbar thumb to the far right now lands on the same
  position as the End key — last bar plus the configured
  `timeScale.rightOffset` margin. The scrollbar derived its own right
  boundary as `total − visible`, so it always landed flush against the
  last bar, silently destroying a configured margin. (The scroll-to-end
  start index is exposed on the headless `TimeScale` as
  `scrollToEndTarget`.)
- An animated range transition lands on the exact target span even below
  one bar per screen (the interpolation floored the bar count to 1).
- A beyond-left viewport no longer blanks number-line series (a negative
  index reached `Array.slice`, which reads it as an offset from the end).
- `getVisibleRange()`'s time/index fields are clamped to the data as
  documented — a beyond-data viewport used to report epoch-0 times, which
  sent time-based viewport sync to the first bar.
- `visibleRangeChange` has a single emission owner: movement is detected
  on the fractional logical range with a ~0.25px threshold (sub-bar pans
  and zooms now emit; integer-floored comparison swallowed them), and a
  programmatic range change with animation enabled emits its final state
  exactly once on completion (previously it could emit nothing at all).
  Listeners may observe more frequent events during interaction.
- The internal viewport sync tags forwarded range changes with an
  origin/generation token, so the completion event of a forwarded change
  is consumed exactly once instead of echoing between charts — including
  multi-timeframe time-based sync, where the follower's quantized range
  differs from the sender's and value comparison cannot work.
- Only actual viewport gestures (pan, zoom, scrollbar, viewport keys,
  inertia) cancel a running programmatic range animation. Hovering the
  crosshair, resizing a pane, or previewing a drawing used to kill the
  animation mid-flight — freezing the view at an intermediate range and
  swallowing the completion event.
- Interactive zoom ignores a non-finite factor and falls back to the
  viewport center for a non-finite anchor, so an unexpected NaN in
  event-derived coordinates can no longer poison the viewport position
  permanently.
- The scroll clamp respects positions granted by `setVisibleLogicalRange`
  as a first-class envelope. Previously the interaction layer treated a
  granted beyond-boundary position as ordinary overscroll: the first
  wheel notch or drag pixel could fling the view most of the margin back
  toward the ordinary boundary, a streaming tick destroyed a margin
  before the first bar, and in the everything-fits regime a single arrow
  key snapped a both-sides margin to the left edge. Granted margins now
  behave predictably: user gestures consume them bar-by-bar (rubber-band
  resistance and bounce apply only beyond the granted position), they
  stream with the live-edge follow, and they are released by explicit
  navigation (`fitContent`, scroll-to-end, time-based ranges,
  `setCandles`). Consumed margin is not re-enterable by gestures — set a
  new logical range to widen it again. A container resize no longer
  auto-refits away a wide logical-range viewport, and a
  `timeScale.rightOffset` update leaves an active logical-range viewport
  in place (the new offset applies once the range is released).

### Added — logical-range viewport API: `setVisibleLogicalRange` / `getVisibleLogicalRange`

```ts
chart.setVisibleLogicalRange(250, 330); // bars 250..300 + 30 empty slots
const r = chart.getVisibleLogicalRange(); // { from, to } — fractional, unclamped
```

The time-based `setVisibleRange` cannot express empty space past the last
candle: times after the last bar all resolve to it. The logical-range API
works in bar-index units, accepts fractional values, and may extend beyond
the data on either side — so custom right-edge margins (wider than
`timeScale.rightOffset`, conditional, animated, whatever) can be built on
top of the public API. It composes with live-edge following: while the last
bar is visible, streaming updates preserve the window's distance from the
live edge, custom margin included.

Logical indices address the current candle array — they are shifted by
`maxCandles` trimming and invalidated by `setCandles`. Read-modify-set
synchronously; never persist them.

`VisibleRangeChangeData` (the `visibleRangeChange` payload and
`getVisibleRange()` result) gains an optional `logicalRange: { from, to }`
field carrying the unclamped window edges — the existing time/index fields
saturate at the last bar, so a right-edge margin was previously invisible
to listeners. The chart always populates it; it is typed optional so
existing code constructing this type (test mocks) keeps compiling.

The requested span is exact: bar spacing follows `width / span` directly,
bounded only by the render pipeline's 0.1px floor rather than the
interactive zoom limits, so narrow (sub-16-bar) and very wide ranges
round-trip through `getVisibleLogicalRange` without distortion.

### Fixed — `fontFamily` option now applies to canvas and overlay text

`ChartOptions.fontFamily` was documented but ignored: renderers hardcoded a
system UI stack, and `applyOptions({ fontFamily })` warned that the field
could not change at runtime. The option is now stored like `fontSize`,
passed through the render context, and used for axis/crosshair/overlay/
drawing/pattern/watermark canvas text plus DOM legend/info overlays.
Built-in primitives honor it too. Default remains the previous system stack
(`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`).
`applyOptions({ fontFamily })` updates live without re-creating the chart.
Also exports `DEFAULT_FONT_FAMILY` and `canvasFont()` for plugins that draw
their own labels.

For plugin authors: `PrimitiveRenderContext` gained a required `fontFamily`
field (the built-in primitives use it for their labels). Code that
*constructs* this context type — typically plugin test harnesses — must add
the field; plugins that only consume the context are unaffected.

```ts
createChart(el, {
  fontSize: 11,
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
});
```

### Added — `timeScale.rightOffset`: empty space after the last candle

```ts
createChart(el, { timeScale: { rightOffset: 5 } });
```

Reserves the given number of bar-slots (fractional allowed) between the last
candle and the price axis, so the forming candle isn't drawn flush against
the right edge. The margin is maintained while following the live edge and
honored by `scrollToEnd`-style navigation (keyboard End included),
`fitContent`, and `setVisibleRangeByDuration`. It can be changed at runtime
via `applyOptions({ timeScale: { rightOffset } })` — when the chart is at the
live edge the new margin applies immediately. Values that would leave fewer
than 2 bars visible are capped; negative or non-finite values are rejected
with a warning. Default: 0 (flush, as before).

### Changed — live-edge following shifts instead of snapping

When a new bar arrives while the last bar is visible, the chart used to
scroll back to the end position outright. It now preserves the viewer's
distance from the live edge instead. For a viewer pinned at the live edge
the result is identical, but two long-standing annoyances are gone:

- A custom viewport (a margin different from `rightOffset`, or any
  position set through the public API while the last bar is visible) is no
  longer overridden on the next update — the window drifts with the market
  instead of snapping.
- Panning a few bars into history no longer risks being yanked back to the
  live edge by the next tick; the view preserves its distance from the live
  edge.

`setCandles` still lands at the live edge, and viewers who scrolled fully
away from the last bar are still left alone, as before.

### Fixed — clamping is consistent in session-gap layouts

The scroll clamp compared the viewport size against the raw candle count,
while the scroll boundary used gap-expanded units. With session gaps enabled
and a viewport wider than the candle count but narrower than the expanded
layout, the chart forced the view to the far left even though the last bars
did not fit. Both now use the same units.

## [0.4.0] - 2026-07-26

### Fixed — `resize`, `paneResize`, and `seriesRemoved` events now fire

These three events were declared in the `ChartEvent` union and documented,
but the chart never emitted them. They now fire with the documented payloads:

- `resize` `{ width, height }` — once per actual CSS-px size change, whether
  triggered by `chart.resize()`, an `applyOptions()` size change, or the
  container's `ResizeObserver`. Same-size calls and DPR-only changes
  (e.g. dragging the window to a Retina display) stay silent, and the
  initial sizing during `createChart()` does not emit.
- `paneResize` `{ paneId, height }` — fires while the user drags a pane
  divider (per pointer-move), with the pane above the divider and its new
  height in CSS px. Drags clamped away by the minimum pane height are silent.
- `seriesRemoved` `{ id }` — fires when a series is removed via its handle
  (covers `handle.remove()` and `connectIndicators` teardown). Repeat
  `remove()` calls on the same handle are silent, and `chart.destroy()`
  emits nothing (matching `seriesAdded`, which is also silent on teardown).

### Breaking — `CrosshairMoveData` type now matches the emitted payload

The exported `CrosshairMoveData` type declared `{ time, price, x, y, paneId }`,
but the chart has always emitted `{ time, index, ohlcv, paneId }` from
`crosshairMove`. The type (and docs) now describe the real payload:

- `time: number | null` — epoch ms of the snapped candle
- `index: number | null` — candle index
- `ohlcv: { open, high, low, close, volume } | null` — the snapped candle's values
- `paneId: string | null` — pane under the pointer

All fields are `null` in the single emission fired when the crosshair leaves
the data area (the `ohlcv: null` key is now included there too). Runtime
behavior is otherwise unchanged — this is a type/docs correction. TypeScript
consumers who typed handlers against the old (never-delivered) `price`/`x`/`y`
fields will get compile errors pointing at the fields that never existed at
runtime.

### Added — unknown preset ids suggest the closest match

`connectIndicators(...).add()` used to fail an unrecognised preset id with a
bare "unknown preset" error, leaving a typo to be found by eye against a list
of over a hundred ids. It now names the closest id it knows, so
`add("bolinger")` points at `bollingerBands`.

### Fixed — two-row time axis labels no longer overflow the plot

Edge labels on the two-row time axis were positioned from their anchor without
regard to the plot bounds, so the first and last of them could hang past the
left or right edge and be clipped by the canvas. They are now clamped to stay
inside the plot area.

### Fixed — daily axis no longer shows a time on its first label

On a daily series the first label carried a time component that came from the
timezone offset of the underlying timestamp rather than from the data — a
daily chart could open with a label reading "1 Jan 09:00". Daily and coarser
timeframes now label the date alone.

### Changed — React peer dependency relaxed to `>=18`

The React wrapper declared a peer of `>=19.0.0`, which forced React 18
projects to either upgrade or install with an override even though nothing in
the wrapper needs 19. The peer is now `>=18.0.0`.

## [0.3.0] - 2026-06-09

### Breaking — `snapshotName` is now a default label, not a uniqueness key

`connectIndicators.add()` previously threw on **any** `snapshotName`
collision, forcing hosts to pass `{ snapshotName: "..." }` boilerplate
to keep multiple instances of the same preset — e.g. comparing two
SMA(20) lines in different colors, or stacking two anchored VWAPs from
different anchor times.

New behavior:

- A preset's `snapshotName(params)` is treated as a **default label
  suggestion**, not a uniqueness key.
- When the derived default collides, the library **auto-suffixes**:
  `"sma20"` → `"sma20#2"` → `"sma20#3"`, and so on. Identity is
  guaranteed by `connectIndicators`, not by the preset.
- When the caller passes an **explicit** `snapshotName` and it
  collides, the library still throws — an explicit id belongs to the
  caller and a duplicate is a caller-side bug.

**Migration**: drop the `{ snapshotName }` boilerplate you added solely
to dedupe same-preset instances; the auto-suffix now handles it. Keep
explicit `snapshotName` only where you rely on a stable, host-chosen id
(and ensure those ids are unique — duplicates still throw).

### Fixed — multiple chart instances no longer cross-contaminate decimated candles

The candle-decimation cache was a module-level singleton keyed only on
`{start, end, target, dataVersion}` — none instance-unique — so two charts on
one page, both zoomed out enough to decimate and sharing a viewport, could have
one render with the other's candles. The cache is now keyed on the source candle
array (a `WeakMap`, like the LTTB line cache), scoping it per instance.

### Fixed — a single touch tap fires the tap handler once, not twice

`onTap` listened to both `touchend` and the mouse `click` that browsers
synthesize for the same gesture, so each touch tap fired twice (and a
touch-drawn shape emitted a phantom click). The synthesized click is now
suppressed, matching the guard `onDoubleTap` already had.

### Fixed — Vue `<TrendChart>` applies runtime `options` changes

The Vue wrapper forwarded the `options` prop by value rather than as a reactive
getter, so replacing it with a new object never re-ran `applyOptions` and
runtime option changes (volume, watermark, formatters, …) were silently dropped.

### Added — Price Patterns plugin (`connectPricePatterns`)

A tree-shakeable visualization plugin for chart-pattern signals — Double
Top / Double Bottom, Head & Shoulders and its inverse, triangles,
channels, etc. Hosts compute the signals with `trendcraft`'s detectors
(`doubleTop`, `doubleBottom`, `headAndShoulders`,
`inverseHeadAndShoulders`, …) and pass them to the plugin verbatim; the
plugin renders the standard idiom — a zigzag line through the swing
extremes, a dashed neckline, light body shading, anchored labels, and a
dashed projector to the measured-move target.

New exports from the package entry:

- `connectPricePatterns(chart, signals, options?)` — attach to a chart and
  get a `{ remove() }` handle, matching the other `connect*` plugins.
- `createPricePatterns(signals, options?)` — the headless primitive
  factory, for hosts driving their own render loop.
- `filterPricePatterns(signals, options?)` — the dedup / confidence /
  cap pass used internally, exposed for hosts that want the same culling.
- `PricePatternSignal` (a structural subset of `trendcraft`'s
  `PatternSignal`, so detector output passes through directly) and
  `PricePatternsOptions`.

`PricePatternsOptions` covers bull/bear/neutral colors (hex + optional
`r,g,b` triplets for fills), body alpha, neckline / target dash patterns,
a `minConfidence` floor (default 60), and a `maxPatterns` cap (default 8).

### Added — `connectLivePrimitives` for live-mode plugin support

`connectLivePrimitives(chart, ...)` is a new public export from the
package entry, returning a `{ remove() }` handle like the other
`connect*` plugins. It lets the differentiation plugins (SMC, Wyckoff,
Regime Heatmap, S/R Confluence, Session Zones, etc.) participate in
live mode by recomputing their primitives as new bars arrive, rather
than rendering only against a static candle array. The replay subpath's
`createLiveSimulator` drives it directly (see the `@trendcraft/chart/replay`
entry below).

### Added / Changed — plugin visual enhancements

- **Volume Profile** now draws the VAH / VAL value-area boundary lines
  in addition to the POC, so the 70% value area is visible at a glance
  (#179).
- **Andrews Pitchfork** gains line labels and the 0.25 / 0.75 half-lines
  between the median and the outer tines (#180).
- **Plugin visuals clarified** (#181): TTM
  Squeeze markers render as circular dots on a zero-line rail (was
  rectangles, despite the "dots" name); the Regime Heatmap adds a
  top-left corner pill spelling out the active regime plus confidence
  ("trending-up · 72%") instead of relying on background tint alone.
  Pure rendering changes — the data layer is unchanged.
- **SMC Layer text annotations** label order blocks, fair-value gaps,
  and liquidity sweeps directly on the chart (#183).
- **Wyckoff** renders the sub-phase letter as a separate corner chip
  distinct from the phase label (#184).
- **Trade analysis** gains a P&L label and magnitude-aware MFE / MAE
  labels on each trade marker (#185).

### Added — `liveRecompute` option for batch-only indicator presets

`connectIndicators` presets gain a `liveRecompute?: boolean` flag
controlling how "batch-only" presets (those without a streaming factory,
e.g. HMM regimes) react to new bars:

- **`true` (default)** — the preset recomputes on every `candleComplete`,
  so a batch indicator stays in sync with live data without the host
  wiring its own recompute.
- **`false`** — the preset skips auto-recompute and holds its last value
  until the host calls `conn.recompute(...)`. Use it for presets whose
  recompute is too heavy to run per bar.

### Fixed — touch (double-tap) interaction parity

Pointer handling is unified across mouse and touch: double-tap now mirrors
double-click, the synthesized mouse event that mobile browsers fire after
a real touch double-tap is suppressed (so subscribers don't see it twice),
and a two-click drawing's second tap or a long-press no longer
double-fires as a viewport reset.

### Added — Replay playhead + seed-end integer accessors in `@trendcraft/chart/replay`

For hosts building a "scrubbable replay" UI on top of
`createLiveSimulator`, the subpath now exposes the simulator's
internal integer state directly. The cursor display, snapshot-
backtest slice, and indicator slices all need to agree on *which
bar the user has seen most recently*; reading that integer straight
off the simulator (instead of re-deriving it via independent math)
is the only design that doesn't admit a class of drift bugs at the
boundary.

Added on `SimulatorHandle`:

- `getEmittedQueueCount(): number` — exact integer count of queued
  candles the simulator has fully emitted.
- `getLastEmittedIdx(): number` — exact integer index, in candle
  space, of the last emitted bar. Equals
  `seedCandles.length + getEmittedQueueCount() - 1`. The canonical
  "playhead" for any snapshot backtest or cursor label that must
  not leak future data.

Added on `SimulatorOptions`:

- `seedEnd?: number` — integer seed-bar count, takes precedence
  over `seedRatio` when both are passed. Preferred when the host
  derives the anchor from a click index (passing `seedRatio =
  anchor / length` and letting the simulator multiply back can
  drift by one in IEEE-754, e.g. `Math.floor(22 * (15/22)) === 14`,
  not 15).

Added at module scope:

- `clampedSeedEnd(candles, cursorIndex): number` — clamps the
  anchor click to the same `[5%, 95%]` bounds the simulator uses.
  Stateless utility for previewing what the simulator will pick
  before construction.
- `SEED_RATIO_MIN` (`0.05`) / `SEED_RATIO_MAX` (`0.95`) —
  surface-able constants for hosts that display the bounds in UI.

**Why no `lastEmittedIdx(candles, cursor, count)` /
`resolveQueueIdx` standalone helpers**: an earlier draft of this
release exposed both. Review caught four drift bugs in succession
— float roundoff in the `seedRatio` round-trip; float roundoff in
`progress * queueLen`; double-clamping disagreement between the
simulator and the helper's own `clampedSeedEnd`; and a fractional-
cursor case where the helper preserved the fraction while the
simulator floored. All four were the same class: two parties (the
simulator and a stateless helper) deriving the same integer
through independent paths, which is inherently fragile. The
redesign drops the standalone helper entirely. The simulator owns
`seedEnd` and `nextIdx` as integers and exposes them via
`getEmittedQueueCount()` and `getLastEmittedIdx()` — there is no
second derivation path.

`clampedSeedEnd` survives because it serves a distinct purpose
(previewing the simulator's choice before construction), but it
is now defined so the simulator literally calls it for its own
`seedEnd` computation. The two paths share one function; they
cannot disagree by construction. The helper also floors the
cursor internally, so a fractional sub-pixel UI coordinate
produces the same integer in both places.

22 new tests in `__tests__/replay.test.ts` cover the `seedEnd`
integer path including the 22/15 float-drift case, an arbitrary
`(n, anchor)` sweep against `clampedSeedEnd`, out-of-range clamping
to `SEED_RATIO_MIN/MAX`, the fractional-cursor floor case
(`clampedSeedEnd(C, 10.9) === 10`), the `NaN`/`undefined`/non-
numeric fallback to the 60% default (silent-failure guard), the
±Infinity boundary clamps, empty-candle preview equality
(`clampedSeedEnd([], any) === 0` matching `sim.seedCandles.length`),
the `getLastEmittedIdx()` empty-array sentinel (`-1`), and a
**property test** that exhaustively asserts `clampedSeedEnd(C,
cursor) === createLiveSimulator({candles: C, seedEnd: cursor})
.seedCandles.length` for 9 candle shapes × 18 cursor values (162
combinations) — including degenerate inputs like `NaN`,
`±Infinity`, and empty `C`. If any drift remains, this property
test catches it.

Empty / degenerate inputs are explicitly handled rather than left
as undefined behavior:

- `clampedSeedEnd([], …)` returns `0` (matching the simulator's
  zero-bar seed) instead of the previous `1`.
- `sim.getLastEmittedIdx()` returns `-1` on empty candles —
  sentinel for "no bar emitted yet". A host slicing
  `candles.slice(0, idx + 1)` gets the correct empty array
  instead of pointing at a phantom `candles[0]`.

Bundle: replay subpath 935 B (limit 3 kB).

### Added — `chart.removeAllPrimitives()` helper

A new method on `ChartInstance` drops every primitive registered via
`registerPrimitive` in one call. Intended for the common host pattern
of swapping in an unrelated candle dataset (different symbol,
timeframe, file upload, etc.) — primitives capture `(time, price)`
coordinates at registration and don't auto-invalidate, so they would
otherwise keep rendering at the previous data's coordinates against
the new view.

This matches the documented host-driven primitive lifecycle (see
`connectPricePatterns` JSDoc and the new COOKBOOK recipe); the chart
still does not auto-remove
primitives in `setCandles`, but the helper gives the cleanup pattern
a named API so hosts don't have to track every handle individually.

- `setCandles` JSDoc now documents the lifecycle gotcha explicitly.
- `simple-chart` example fixed: enabling SMC / Wyckoff / Regime
  Heatmap / S/R Confluence / Session Zones on the daily view and
  then toggling Simulate (which calls `setCandles(simHistory)`) used
  to carry the daily-anchored primitives onto the 1-min simulation
  view, drawing at meaningless coordinates. The example now calls
  `removeAllPrimitives()` before each `setCandles` transition.

Renderers, series, drawings, and indicators are not affected by the
new helper.

### Added — `markers` option on scalar line series for "discrete-per-bar" affordance

`SeriesConfig.markers?: boolean | { radius?: number; color?: string }`
draws a filled circle at each bar's value point on **scalar line
series** (i.e. `Series<number>` such as SMA, EMA, RSI, CCI). This
makes it visually obvious that the underlying data is one value
per bar and the line connecting consecutive points is just linear
interpolation — particularly useful for backtest signal
interpretation, where the cross's visual x-position can land
mid-candle on slope-asymmetric crossings.

- `markers: true` → default radius 2.5 px, filled with the series color
- `markers: { radius: 4, color: "#fff" }` → custom override
- Auto-skipped when `barSpacing < 5 px` to avoid the dots smearing
  into a solid mass at high zoom-out
- No-op on multi-channel series (`band`, MACD, Stochastics, etc.)
  by design — those would clutter at high marker count and don't
  share the "where does the line really cross?" ambiguity

### Fixed — axis label "0.00000000" overflow on oscillator panes

For oscillator-style indicators (QStick, CCI, ROC, etc.) the visible
range is symmetric around zero. `PriceScale.getTicks` was generating
the tick array by accumulating `v += niceStep` in a loop, which
drifts after several iterations: what should be exactly 0 lands at
~1e-16, and `autoFormatPrice` then renders that drifted value as
"0.00000000" (8 decimals) — visibly overflowing the axis label area
and colliding with neighbouring ticks.

`PriceScale.getTicks` now computes ticks as integer multiples of
`niceStep` (`m * niceStep` for each integer `m` in the visible
range), so the 0 tick lands at exactly 0. A small upward tolerance
on the upper-bound floor handles the case where the max lands
exactly on a step boundary but the divided quotient lands at
`n - ε`. The lower bound stays strict (no downward tolerance) so
ranges whose endpoints are merely near a step boundary don't
generate ticks outside the visible range. Each computed tick is
also bounds-checked before being emitted as a final guard against
multiplicative FP drift.

### Fixed — chart now tracks `window.devicePixelRatio` across resizes

The main `createChart` instance previously cached
`window.devicePixelRatio` once at construction and never refreshed it.
When the user dragged the browser window between displays of
different DPR (e.g. an external 1× monitor ↔ a 2× Retina laptop
display) or changed OS scaling mid-session, the canvas internal
resolution stayed at the original DPR — the chart kept rendering at
1× resolution on a 2× display, producing visibly blurry output.

`_setSize` now re-reads `window.devicePixelRatio` on every resize
when no explicit `options.pixelRatio` was pinned at construction.
The pinned override path is unchanged — callers that supply
`pixelRatio` keep full control. Sparkline already re-read DPR each
frame and is unaffected.

### Fixed — sparkline hardens its device-pixel-ratio guard

The sparkline canvas setup resolved `window.devicePixelRatio` with a
truthiness check (`dpr ? dpr : 1`), which correctly falls back to `1`
for `0` / `NaN` / `undefined` but let `±Infinity` and negative values
through. Multiplying the CSS size by such a ratio yielded a non-finite
or negative canvas bitmap dimension. The main chart already clamped to
a finite positive ratio; both paths now share a single
`safeDevicePixelRatio()` helper, so the sparkline falls back to `1`
for those degenerate ratios as well. This is a defensive hardening —
real browsers report a small positive ratio.

### Fixed — non-finite value guards across render and layout paths

Canvas silently swallows draw calls with `NaN` / `±Infinity`
coordinates, which means a single contaminated value previously
produced an invisible primitive with no error. A code audit
surfaced four spots where non-finite inputs could leak through:

- `series/candlestick.ts` — candles with `NaN` / `±Infinity` in
  any of `open` / `high` / `low` / `close` are now skipped instead
  of issuing draw calls with NaN coords. Adjacent candles are
  unaffected.
- `renderer/overlay-renderer.ts` — same guard applied to the
  multi-timeframe candle overlay, plus `latestNumber` /
  `latestInArray` (used by the last-value badge labels) now treat
  `NaN` / `±Infinity` as missing. Previously these would have been
  passed to `valueFormatter`, rendering the literal string "NaN"
  inside a series badge.
- `core/layout.ts` — when every pane has `flex: 0` (or any other
  shape that sums to `0`), `recompute` now normalizes each pane's
  flex to `1` in place so the layout both renders AND stays
  interactive. The previous code produced `NaN` heights that
  propagated through every downstream pixel coordinate; an
  intermediate fix that only normalized the divisor would have
  left `resizePanes()` unable to make progress (divider drag would
  immediately revert because the underlying `flex` values were
  still `0`).
- `core/scale.ts` — `priceToY` now returns `NaN` explicitly when
  `price` is non-finite, instead of relying on the `1e-10` floor
  (which doesn't protect against `NaN` input because
  `Math.max(NaN, x) === NaN`). The behavior change is documented;
  callers that already guard the result are unaffected.

Six new unit tests cover the guard paths.

### Added — `@trendcraft/chart/replay` subpath

- New `createLiveSimulator(opts)` export at `@trendcraft/chart/replay`.
  Drives a `createLiveCandle` instance from a static candle array on a
  timer, splitting each pending candle into N intra-candle ticks
  before the final `candleComplete`. Useful for any chart host that
  wants to demo / dogfood `connectIndicators({ live })` and
  `connectLivePrimitives` without a real market feed.
- API: `play()`, `pause()`, `stepOnce({ wholeBar? })`,
  `setIntervalMs(ms)`, `reset()`, `onChange(cb)`, `dispose()`. Plus
  the `live` LiveSource that plugs straight into the connect APIs.
- Lifted from `examples/indicator-showcase` and
  `examples/strategy-studio`, where the same code was duplicated. Both
  examples now re-export from the canonical location. ~3 kB
  brotli-compressed.
- **Note**: this subpath imports `createLiveCandle` from `trendcraft`,
  so consumers using `@trendcraft/chart/replay` must install
  `trendcraft` alongside `@trendcraft/chart`. The chart's main entry
  stays standalone-capable; only `replay` (and existing `presets`)
  need the optional peer.

<!-- draft -->
<!-- - session gap rendering (ChartOptions.timeScale.sessionGaps, TimeScale.setGapsBefore) -->
<!-- - autoFormatTime shows date anchor after large time jumps within the same local day -->

### Added

- **`@trendcraft/chart/sparkline` subpath** — ultra-lightweight mini chart for watchlist-style UIs (200+ instances on a single page). Vanilla `createSparkline` / `createSparklineGroup`, plus `@trendcraft/chart/react/sparkline` and `@trendcraft/chart/vue/sparkline` thin wrappers. Supports both `line` (with optional fill) and `candle` modes, four color presets (`first-vs-last`, `open-vs-close`, `baseline`, `fixed` / per-candle `up`/`down`), and a single-listener delegated hover with a shared tooltip across all sparklines in a group. Vanilla bundle ≈ 2.5 kB brotli; React/Vue ≈ 3 kB. New example at `examples/sparkline-showcase/`.

### Changed

- Bundle size budgets raised (brotli) to absorb the new plugin
  enhancements and `connectLivePrimitives`. The headless budget is
  unchanged; per-feature subpaths (`sparkline`, `replay`) carry their
  own limits.

  | Entry | 0.2.0 limit | Unreleased limit |
  | --- | --- | --- |
  | Main (`@trendcraft/chart`) | 36 kB | **41 kB** |
  | Headless (`@trendcraft/chart/headless`) | 11 kB | 11 kB |
  | React (`@trendcraft/chart/react`) | 30 kB | **33 kB** |
  | Vue (`@trendcraft/chart/vue`) | 30 kB | **33 kB** |

### Not in this release

- Intraday session gap rendering (weekend/overnight visual gaps for minute data) — tracked for v0.3.
- C1 coverage 90% target — viewport / canvas-chart / drawing-tool DOM integration tests have low ROI; addressed incrementally.
- Plugin live-mode integration is now available via `connectLivePrimitives` (see Unreleased above); the differentiation plugins are no longer static-only.

## [0.2.0] - 2026-04-26

### Added — UX pass

- **Crosshair snap modes** via `ChartOptions.crosshair`:
  - `"normal"` (default) — current behavior, time-index snap only
  - `"magnet"` — y snaps to the active bar's close
  - `"magnetOHLC"` — y snaps to the nearest of O/H/L/C within `snapThreshold` pixels
- **Readable crosshair labels** — price/time label text color is now chosen via WCAG relative luminance of the crosshair background, so custom themes remain legible without manual tuning. New helper `pickReadableTextColor` exposed internally.
- **Wheel/trackpad pan inertia** — flick gestures decelerate via the shared inertia loop instead of stopping dead on the last event. Opt out with `interaction: { wheelInertia: false }`. Note: on macOS the trackpad has its own OS-level momentum scroll that keeps sending wheel events for a few hundred ms after the user lifts their fingers — those are indistinguishable from user input and are always processed; this option only governs the synthetic tail we add once OS momentum is done.
- **Escape cancels** every transient interaction (drag, both inertia loops, long-press crosshair lock, and any in-progress drawing tool) in one press.
- **Keyboard shortcuts** on focused canvases: `Alt+H` hline, `Alt+V` vline, `Alt+T` trendline, `Alt+F` fib retracement, `Alt+C` channel, `Ctrl+Alt+H` hide/show every series, `Escape` cancel. Customize or disable via `ChartOptions.hotkeys`. Matching uses `KeyboardEvent.code` so Option+letter combos on macOS resolve correctly despite the altered character output. Passing `hotkeys: false` now disables every keyboard interaction — including the pre-existing viewport nav keys (arrows / `+` / `-` / `Home` / `End` / `F`) — so a single flag hands all keyboard handling back to the host.
- **`chart.setCrosshair(time)`** — programmatic crosshair control for external consumers that want to drive the crosshair without a DOM pointer event.
- **`visibleRangeChange` event** is now actually emitted (was declared but unused). Fires when the visible range changes.

### Added — last-value badges

- **`ChartOptions.showSeriesBadges`** — opt-in. When enabled, every labeled series gets a colored pill on the right price axis showing its latest value, mirroring the existing candle current-price badge. Multi-channel series (Bollinger Bands / MACD / etc.) get one pill per decomposed channel, each in its own `channelColors[channel]`. The volume pane also gets a pill colored by the last bar direction. Tick labels that would collide with a pill are suppressed; pills stacked on the same axis are shifted upward to clear each other and skipped if a shift would push them off the pane. Default: `false`.
- **`ChartOptions.seriesBadgeMode`** — `"absolute"` (default) shows the data array's latest non-null value (live / streaming "current" value). `"visible"` shows the latest non-null value within the current visible range — useful when scrolling back through history.
- **`PriceAxisOptions.excludeYRanges`** (headless) — a list replaces the singular `excludeY` / `excludeHalfHeight` fields so multiple foreground labels can be avoided by the tick placer. The old single-range fields remain supported for back-compat.

### Fixed

- **Decimation alignment** — at low zoom (`barSpacing < 1 px`, e.g. Fit-content on a large dataset) candles and number-series indicators used three different decimation paths that disagreed on x-coordinates, so overlays (SMA / RSI / EMA / …) drifted left of the bars they were supposed to annotate. All three paths now share the original `timeScale` coordinate space via bucket-origin indices carried through the render pipeline.
- **Right price-axis label overlap** — with many stacked panes the right-side tick labels crowded together and the current-price badge could overlap neighboring ticks. The axis now picks a tick density from pane height, suppresses labels within a half-label of pane edges, and skips ticks that would collide with the current-price badge Y on the main pane.
- **Info + legend overlap** — when many indicators were active the top-left OHLC/indicator readout grew past the top-right legend button row. The legend is now placed on its own second row, and the info strip gets a max-width + ellipsis safety net.
- **Indicator color cycling on re-add** — removing and re-adding an indicator (for example when a showcase / alpaca-demo panel applies a parameter change) would assign the next palette slot instead of the one just vacated, so colors appeared to "change on events". Auto-assigned colors now prefer the first palette entry not currently in use.
- **Scrollbar thumb jumps to cursor on grab** — pressing anywhere on the thumb recentered the visible range on the pointer; now press-on-thumb records the grab offset so the thumb stays pinned where grabbed, while press-on-track still page-jumps.

### Breaking

- `decimateCandles(candles, start, end, maxBars)` now returns `{ candles, originalIndices: Int32Array }` instead of `CandleData[]`. Exposed via `@trendcraft/chart/headless`.
- `lttb(data, targetCount)` now returns `{ points, originalIndices: Int32Array }` instead of `DataPoint[]`, and accepts an optional 3rd `indexOffset` argument to shift `originalIndices` into the caller's coordinate space. Exposed via `@trendcraft/chart/headless`.

### Changed

- Bundle size budgets raised (brotli) to absorb the UX pass and last-value badges. The new limits are expected to hold through the 0.2.x line; future feature work either lives on a sub-path or compensates with equivalent reductions elsewhere.

  | Entry | 0.1.0 limit | 0.2.0 limit |
  | --- | --- | --- |
  | Main (`@trendcraft/chart`) | 31 kB | **36 kB** |
  | Headless (`@trendcraft/chart/headless`) | 11 kB | 11 kB |
  | React (`@trendcraft/chart/react`) | 27 kB | **30 kB** |
  | Vue (`@trendcraft/chart/vue`) | 27 kB | **30 kB** |

### Internal

- Seed infrastructure for multi-chart synchronization (`ViewportState.crosshairFractional` / `crosshairTime`, fractional time emission on `visibleRangeChange`, programmatic `setCrosshair(time)`). Not exported from any public entry point yet — cross-timeframe viewport sync proved trickier than the surface API suggests, so it's held back until the UX is tuned.

## [0.1.0] - 2026-04-20

Initial public release.

### Added

- Canvas-based financial charting library with zero runtime dependencies.
- Main entry (`@trendcraft/chart`): `createChart`, `connectIndicators` (unified static + live wiring).
- Headless entry (`@trendcraft/chart/headless`): `DataLayer`, `TimeScale`, `PriceScale`, `introspect`, `lttb`.
- React wrapper (`@trendcraft/chart/react`): `TrendChart` component and `useTrendChart` hook.
- Vue wrapper (`@trendcraft/chart/vue`): `TrendChart` component and `useTrendChart` composable.
- Preset indicators entry (`@trendcraft/chart/presets`).
- 13 series types: candlestick, line, area, histogram, band, cloud, marker, heatmap, arrow, signal, zone, labels, shapes.
- Plugin system: `defineSeriesRenderer`, `definePrimitive`.
- Auto-detection of TrendCraft `Series<T>` indicators via `introspect` (reads `__meta` set by core's `tagSeries`).
- Drawing auto-injection helpers: `addAutoFibRetracement`, `addAutoFibExtension`, `addAutoTrendLine`, `addAutoChannelLine`. Consume pre-computed swing anchors and emit the chart's built-in drawing types — no primitive plugin required. Keeps the chart package runtime-free of `trendcraft`.
- `createAndrewsPitchfork` / `connectAndrewsPitchfork` — primitive plugin that renders the three parallel pitchfork lines from three swing anchors (P0 + P1 + P2). Extends forward indefinitely across the visible range.
- `connectSmcLayer` now accepts an optional `choch` source alongside `bos`. Both use the same per-bar shape but render with separate labels ("BOS" vs "CHoCH"), so you can feed `breakOfStructure()` and `changeOfCharacter()` simultaneously to distinguish structural breaks from trend-reversing ones.
- `createVolumeProfile` / `connectVolumeProfile` — primitive plugin that renders a horizontal volume-by-price histogram along the right edge of the chart, with separate fills for the Value Area and a dashed POC line spanning the pane. Configurable strip width (fractional or pixel), highlight toggle, and color overrides.
- `createSqueezeDots` / `connectSqueezeDots` — primitive plugin that renders TTM-style squeeze dots along the bottom of the price pane: red dot per active-squeeze bar, green dot at each release. Consumes `bollingerSqueeze()` output (or any compatible `{ time }`-keyed signal list).
- SSR safety: headless exports work without a DOM; DOM exports throw a clear error in non-browser environments.
- ARIA accessibility support via `ChartAria`.
- Bundle size limits enforced via `size-limit` (brotli): main ≤ 31 kB, headless ≤ 11 kB, React ≤ 27 kB, Vue ≤ 27 kB.

### Changed

- `buildSeriesConfig` now uses `meta.label` as-is instead of wrapping it with `(params.period)`. Core v0.2.0 emits parameterized labels (`"SMA(20)"` etc.) directly, so the extra wrap would have produced `"SMA(20)(20)"`.
- Drop fixed `color` preset for the moving-average family (SMA / EMA / WMA / VWMA / KAMA / HMA / T3 / McGinley / DEMA / TEMA / ZLEMA / ALMA / FRAMA) in `registerTrendCraftPresets`. Multi-instance MA setups (e.g. 5/20/60 ribbon) now pick up distinct auto-cycled colors from the chart palette. Callers that want a specific color for one instance can still pass `color` via `SeriesConfig`.

### Peer dependencies

- `trendcraft` (optional, `>=0.2.0`) — enables auto-detection of indicator series and powers `connectIndicators` via `livePresets` / `indicatorPresets` / `createLiveCandle`.
- `react` (optional, `>=19.0.0`) — required only when using the React wrapper.
- `vue` (optional, `>=3.3.0`) — required only when using the Vue wrapper.

[0.12.1]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.12.1
[0.12.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.12.0
[0.11.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.11.0
[0.10.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.10.0
[0.9.1]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.9.1
[0.9.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.9.0
[0.8.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.8.0
[0.7.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.7.0
[0.6.1]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.6.1
[0.6.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.6.0
[0.5.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.5.0
[0.4.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.4.0
[0.3.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.3.0
[0.2.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.2.0
[0.1.0]: https://github.com/sawapi/trendcraft/releases/tag/chart-v0.1.0
