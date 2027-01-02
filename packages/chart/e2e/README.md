# Browser (e2e) tests for @trendcraft/chart

The unit suite (`pnpm test`) runs in happy-dom, which has no canvas
rasterizer, no layout and no real input pipeline. These Playwright specs cover
what only a browser can: painted pixels, sizes, and wheel / mouse / touch
gestures with their real timing.

Build core first (`pnpm --filter trendcraft build`): some specs import the built
`trendcraft`, and without it the whole run stops.

```bash
pnpm test:e2e                 # all specs (starts the fixture server itself)
pnpm test:e2e -g "wheel"      # by title
pnpm test:e2e:dist            # all specs against the built files; run `pnpm build` first
pnpm exec playwright show-trace test-results/<dir>/trace.zip   # after a failure
```

Locally the installed Google Chrome is used, so no browser download is
needed. CI uses Playwright's Chromium (`playwright install --with-deps
chromium`).

`test:e2e:dist` runs the same specs against `dist/`, where internal names
(`_data`) are shortened (`scripts/short-internals.ts`) and the code is
minified. CI runs both.

## The built examples

`examples/examples.e2e.ts` opens the five chart examples that CI builds and
works their main controls. It is the only place where the React and Vue chart
wrappers run in a real browser (their sparkline wrappers do not run in one).
The tests have a config of their own, because each example must be installed and
built first (from the repo root, after `pnpm build`):

```bash
cd packages/chart/examples/simple-chart
pnpm install --ignore-workspace --frozen-lockfile && pnpm build   # and the other four
cd ../.. && pnpm test:examples
```

They run against `examples/*/dist`, so rebuild an example after changing it or
the chart. CI runs them right after its "Build examples" step.

## Layout

- `fixture/` — `index.html` mounts a chart built from `src/` (`dist/` in `test:e2e:dist`)
  with deterministic candles and exposes it as `window.__tc`
  (`chart`, `candles`, `events`, `ready`). Query params: `?bars=N`,
  `?volume=0`, `?infoOverlay=0`, `?pageScroll=1`, `?sessionGaps=1` (time-proportional layout;
  intraday data then uses the two-row time axis). `sparkline.html` is an empty page with
  the sparkline API on `window.__spark`; specs build the canvases, and its
  `.fluid` class is a stylesheet-sized canvas.
- `specs/*.e2e.ts` — the tests. `helpers.ts` holds `openChart`,
  `logicalRange`, `chartBox`, `frames`, `isMoving`, `isFlinging`,
  `wheelFlick`, `scrollbarThumb` and `touchDriver` (multi-touch over the
  DevTools protocol), and `sourceUrl` / `TRENDCRAFT_URL` to import chart source
  (`dist/` in `test:e2e:dist`) or the built `trendcraft` inside the page.
- `vite.config.ts` — serves the fixture on port 5310. The config never reuses
  a server already on that port, so stop any stray one first.

## Conventions

- Drive the chart the way a user does (`page.mouse`, `page.keyboard`,
  `page.touchscreen` or CDP touch events), and read state back through the
  public API (`getVisibleLogicalRange`, `getVisibleRange`, events), not
  internals.
- Exception: a gesture whose meaning is the spacing between its events (a
  wheel flick, whose velocity comes from that spacing) may be dispatched
  inside the page with `setTimeout` spacing, as `wheelFlick` does. Those
  events are untrusted synthetic events that skip the browser's input
  pipeline (hit-testing, wheel coalescing and latching), so use this only
  where test-runner round trips would make the spacing unreliable; everything
  else goes through `page.mouse` and friends.
- Pixel checks sample colours or coverage rather than comparing full
  screenshots, so they survive font and antialiasing differences between
  machines.
- A known, unfixed bug is written as `test.fail(...)` with a comment on the cause.
  When the fix lands the test starts passing, Playwright reports that as a
  failure, and the fix PR drops `.fail`.
- A `test.fail` must not be able to fail before the assertion that names the
  bug, or it goes green for the wrong reason (a slow runner, a broken setup).
  Guard its setup twice: a preceding plain `test` asserts the setup works,
  and a `test.skip(!precondition, ...)` inside the `test.fail` skips rather
  than "fails as expected" when the setup did not happen. The precondition
  must be specific: "the view is moving" also holds for an overscroll
  spring-back at the data edge, so a fling is checked with `isFlinging`
  (fling-rate movement, inside the data).
- Wait on state or on animation frames (`frames`, `expect.poll`), never on
  fixed wall-clock sleeps: inertia and animations run per frame, and frame
  rate differs between machines and CI runners. The one exception is the
  spacing of an in-page gesture such as `wheelFlick`, where the wall-clock
  gap between events is itself the input.

## Exploring with agent-browser

Before writing a spec for a bug, reproduce it by hand with `agent-browser`
against the fixture (or an example app) to find the exact gesture and the
observable that shows it:

```bash
node ./node_modules/vite/bin/vite.js --config e2e/vite.config.ts &
agent-browser open http://localhost:5310/
agent-browser eval "window.__tc.chart.getVisibleLogicalRange()"
agent-browser screenshot /tmp/before.png
agent-browser close
```

Then encode that gesture and observable as a spec.

## Test perspectives

What the browser suite should cover, and where it stands. A spec for a known,
unfixed bug is a `test.fail` until the bug is fixed.

| Area | Perspective | Status |
|---|---|---|
| Rendering | Candles paint in both colours; canvas fills the container | covered |
| Rendering | Bars have sharp edges at a pixel ratio of 1, 1.25, 1.5 and 1.75 | covered (`pixel-ratio.e2e.ts`); the canvas size by unit tests (`dpr-tracking.test.ts`) |
| Rendering | Visible range lies inside the data | covered |
| Rendering | A non-finite OHLC value or indicator value does not blank the chart | covered |
| Rendering | Flat or zero price range still draws an axis with ticks | covered by unit tests (`price-scale-degenerate.test.ts`) |
| Rendering | Theme change reaches the legend | covered |
| Rendering | Series `lineWidth` / `channelColors` / `markers` reach band, MACD, ichimoku, line | covered by unit tests (`series-config-reaches-renderer.test.ts`) |
| Rendering | Hidden series keep their pane | covered by unit tests (`pane-teardown.test.ts`) |
| Rendering | hmmRegime draws; volume-profile levels stay put on scroll | covered (hmmRegime); volume profile by unit tests (`heatmap-series.test.ts`) |
| Rendering | Volume Profile bars draw under the candles, its lines over them | covered |
| Presets | Every preset of `indicatorPresets` (except `heikinAshi`, a chart type now) paints, overlays on the price pane and the others on a new pane with their name; it is named in the legend, leaves nothing behind when removed, and logs no error or chart warning | covered (`presets.e2e.ts`; new presets are picked up on their own) |
| Examples | The five built examples open and log no error or warning. simple-chart: every control. indicator-showcase: one indicator, hourly data, every plugin, live bars, the search, copies of an indicator, and what is kept when the data or the mode changes. sparkline-showcase: both modes, the tooltip, phone width and a change of pixel ratio | covered (`pnpm test:examples`) |
| Wrappers | `TrendChart` in React and Vue: indicators, backtest, plugins (primitives and renderers), options and theme that change after mounting; unmounting; the hook and composable | covered (`pnpm test:examples`) |
| Backtest | Trades after the last loaded candle are not drawn | covered |
| Backtest | The equity curve is the one core computed, with partial position sizes and partial exits | covered |
| Pan / zoom | Wheel up zooms in | covered |
| Pan / zoom | Zooming out with the wheel or the `-` key gets back to all the bars | covered |
| Pan / zoom | A wheel notch with Ctrl zooms as far as one without | covered |
| Pan / zoom | Mouse drag pans | covered |
| Pan / zoom | A horizontal wheel flick starts a fling | covered |
| Pan / zoom | Mouse press stops a wheel fling | covered |
| Pan / zoom | A click, tap or long-press during an edge bounce still settles at the edge | covered |
| Pan / zoom | Scrollbar drag and Home / End keep the zoom level | covered |
| Pan / zoom | Scroll-to-end keeps the right offset exactly | covered |
| Pan / zoom | Scrollbar thumb stays inside the track | covered by unit tests (`scrollbar-geometry.test.ts`) |
| Crosshair | Pointer move emits `crosshairMove` with the bar index | covered |
| Crosshair | Over the empty margin, one `crosshairMove` with no candle (pane kept) | covered |
| Data | `{ time, value }` points draw a line with no volume pane and a close-only readout; candles bring both back | covered |
| Drawing | The default keys (`Alt+H`, `Alt+V`, `Alt+T`, `Alt+F`, `Alt+C`) and clicks place each drawing under the clicked points; a trend line shows a preview after the first click; `Escape` puts the tool away; a trend line stays on its bars when the chart pans | covered (`drawing-tools.e2e.ts`) |
| Drawing | The cursor of a chosen tool stays while the pointer moves, and changes back when the drawing is placed | covered (`drawing-tools.e2e.ts`) |
| Lifecycle | A listener of any event can destroy the chart: no error, and nothing stays in the page | covered (`destroy-in-listener.e2e.ts`) |
| Panes | Dragging a divider resizes both panes, stops at the 30 px minimum and does not pan the chart | covered (`pane-resize.e2e.ts`) |
| Crosshair | `infoOverlay: false` hides the readout values and keeps the pane titles | covered |
| Rendering | The titles and values of the lower panes have a background, which follows the theme | covered |
| Touch | Two quick swipes pan; two quick taps fit the content | covered |
| Page scroll | With `pageScroll`, vertical wheel and swipes scroll the page; sideways, pinch, Ctrl / ⌘ + wheel and a long press stay with the chart; by default the page never moves | covered in Chromium; not on a real iOS device |
| Touch | Lifting one finger after a pinch leaves the other able to pan | covered |
| Legend | On a narrow screen: one row clear of the time axis, swiped sideways, below a readout of several lines, with a whole focus ring | covered |
| Animation | An animation started from another's `onDone` runs | covered |
| Axis | Labels do not overlap at any start offset, on the single- and two-row axes; DST does not add times | covered (overlap); DST by unit tests (`format-daily-dst.test.ts`) |
| Axis | Intraday labels on the single-row axis sit on days and round times | covered |
| Axis | The axis and crosshair label read the `timeZone` option, identically in any browser zone | covered |
| Sizing | A zero-width data area does not lose the live edge | covered |
| Rendering | A theme or series colour cannot inject CSS into the legend or info overlay | covered |
| Sparkline | The hover tooltip stays inside the window, and goes away when a scroll moves its sparkline | covered |
| Sparkline | Re-attach keeps its CSS size (bitmap does not grow) | covered by unit tests (`sparkline-hidden.test.ts`) |
| Sparkline | A CSS-sized canvas follows its container; one sized by its bitmap keeps its CSS size at any DPR, hidden or not | covered |
