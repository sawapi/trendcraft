# @trendcraft/chart Cookbook

Practical recipes for common charting tasks. Each recipe is self-contained and copy-paste ready. For the conceptual model see [GUIDE.md](./GUIDE.md); for the full reference see [API.md](./API.md); for live data see [LIVE.md](./LIVE.md); for custom rendering see [PLUGINS.md](./PLUGINS.md).

---

## Recipe 1: Standalone candlestick chart (no dependencies)

**Goal:** A chart on plain OHLC data with one indicator, importing only from `@trendcraft/chart` — no `trendcraft` package required.

<!-- doctest-run -->
```typescript
import { createChart } from "@trendcraft/chart";

const container = document.getElementById("chart") as HTMLElement;
const chart = createChart(container, { theme: "dark" });

// Plain OHLC candle literals — any source works.
// `time` is epoch milliseconds (Date.now() units), not seconds.
const candles = [
  { time: 1717200000000, open: 100, high: 104, low: 99, close: 103, volume: 1200 },
  { time: 1717286400000, open: 103, high: 106, low: 102, close: 105, volume: 1500 },
  { time: 1717372800000, open: 105, high: 105, low: 101, close: 102, volume: 1100 },
  { time: 1717459200000, open: 102, high: 108, low: 102, close: 107, volume: 1800 },
  { time: 1717545600000, open: 107, high: 110, low: 106, close: 109, volume: 2000 },
];

chart.setCandles(candles);

// Add a plain { time, value }[] series as an indicator — no trendcraft needed.
const movingAvg = [
  { time: 1717372800000, value: 103.5 },
  { time: 1717459200000, value: 104.8 },
  { time: 1717545600000, value: 106.0 },
];
chart.addIndicator(movingAvg, { pane: "main", color: "#3b82f6", label: "MA(3)" });
```

The container needs an explicit height: `createChart` defaults to height 400 and takes its width from `clientWidth`, so a zero-height container renders blank — set e.g. `#chart { height: 400px }` in CSS.

The series here is detected purely by its `{ time, value }[]` key shape, so any data source renders. When you do pair with TrendCraft, indicator output also carries placement metadata — see Recipe 1b.

---

## Recipe 1b: Minimal candlestick chart with a TrendCraft indicator

**Goal:** The same chart, but letting a TrendCraft indicator auto-place itself.

<!-- doctest-run -->
```typescript
import { createChart } from "@trendcraft/chart";
import { sma } from "trendcraft";

const container = document.getElementById("chart") as HTMLElement;
const chart = createChart(container, { theme: "dark" });

chart.setCandles(candles);
chart.addIndicator(sma(candles, { period: 20 }));
```

`sma()` returns a `Series<number>` carrying `__meta` describing pane placement (`overlay`) and label — the chart auto-detects both and assigns a color from its palette. No `addIndicator` config needed.

---

## Recipe 2: A handful of indicators with one call

**Goal:** Hook up many indicators at once via the bundled presets.

<!-- doctest-run -->
```typescript
import { connectIndicators, createChart } from "@trendcraft/chart";
import { registerTrendCraftPresets } from "@trendcraft/chart/presets";
import { indicatorPresets } from "trendcraft";

const chart = createChart(container);
registerTrendCraftPresets(chart);

// `presets` is the indicator compute registry — required for `conn.add(...)`.
// `registerTrendCraftPresets` only wires up rendering, not the math.
const conn = connectIndicators(chart, { presets: indicatorPresets, candles });
conn.add("sma", { period: 20 });
conn.add("bb"); // Bollinger Bands — the `indicatorPresets` key is "bb"
conn.add("rsi");
conn.add("macd");
```

`connectIndicators` is a single API that handles both static (you pass `candles`) and live (you pass `live`) modes. See Recipe 8 for live.

---

## Recipe 3: Custom pane for a sub-indicator

**Goal:** Force an indicator into its own sub-pane, skipping auto-detection.

```typescript
chart.addIndicator(rsi(candles, { period: 14 }), {
  pane: "sub",
  yRange: [0, 100],
  referenceLines: [30, 70],
  color: "#f59e0b",
});
```

`pane: "sub"` creates a fresh sub-pane (each call gets its own auto-generated pane). `pane: "main"` forces the main pane. Omit it to let `__meta` decide.

---

## Recipe 4: Theming

**Goal:** Switch between dark and light, or supply a fully custom theme.

```typescript
import { DARK_THEME, LIGHT_THEME } from "@trendcraft/chart";

chart.setTheme("dark");
chart.setTheme("light");

// Custom theme, with its own line palette
chart.setTheme({
  ...DARK_THEME,
  background: "#0b1020",
  upColor: "#00c2a8",
  downColor: "#ff5c8a",
  palette: ["#4fc3f7", "#ffb74d", "#ba68c8", "#aed581", "#f06292"],
});
```

For a one-shot custom theme at construction, pass it as `createChart(el, { theme: { ... } })`. Series without a colour of their own take the theme palette and are recoloured on a theme switch; see [GUIDE.md#theming](./GUIDE.md#theming).

---

## Recipe 5: Drawing tools — programmatic and interactive

**Goal:** Pre-place drawings, or let the user draw the next one with the keyboard.

```typescript
import { registerDrawingTools } from "@trendcraft/chart/features";

registerDrawingTools(chart);
chart.addDrawing({
  id: "support-1",
  type: "hline",
  price: 142.5,
  color: "#22c55e",
});

// Enter interactive mode — next click drops a trend line
chart.setDrawingTool("trendline");
```

Default hotkeys: `Alt+H` (h-line), `Alt+V` (v-line), `Alt+T` (trendline), `Alt+F` (fib retracement), `Alt+C` (channel), `Esc` (cancel), `Ctrl+Alt+H` (toggle overlays). Override or disable via `ChartOptions.hotkeys`.

---

## Recipe 6: Auto-fib from swing points

**Goal:** Drop a Fibonacci retracement between the last two swing points without computing anchors yourself.

```typescript
import { addAutoFibRetracement } from "@trendcraft/chart";
import { registerDrawingTools } from "@trendcraft/chart/features";
import { getAlternatingSwingPoints } from "trendcraft";

registerDrawingTools(chart);
// getAlternatingSwingPoints returns the SwingAnchor shape directly.
const anchors = getAlternatingSwingPoints(candles, 10, { leftBars: 5, rightBars: 5 });
addAutoFibRetracement(chart, anchors);
```

Companions: `addAutoFibExtension`, `addAutoTrendLine`, `addAutoChannelLine`.

---

## Recipe 7: Visualizing a backtest

**Goal:** Drop a `trendcraft` backtest result onto the chart in one call.

```typescript
import { registerBacktest } from "@trendcraft/chart/features";
import { runBacktest, goldenCrossCondition, deadCrossCondition } from "trendcraft";

const result = runBacktest(
  candles,
  goldenCrossCondition(5, 25),
  deadCrossCondition(5, 25),
  { capital: 1_000_000, stopLoss: 5, takeProfit: 15 },
);

registerBacktest(chart);
chart.addBacktest(result);
```

`addBacktest` adds entry/exit markers, an equity curve sub-pane, and a summary bar. For just markers, use `addTrades(result.trades)` with `registerMarkers`.

---

## Recipe 8: Live data via WebSocket

**Goal:** Stream trades into a chart with live indicators.

```typescript
import { connectIndicators, createChart } from "@trendcraft/chart";
import { registerTrendCraftPresets } from "@trendcraft/chart/presets";
import { createLiveCandle, indicatorPresets } from "trendcraft";

const chart = createChart(container);
registerTrendCraftPresets(chart);
chart.setCandles(history);

const live = createLiveCandle({
  intervalMs: 60_000,
  history,
  maxHistory: 2000,
});

// initHistory: false — the chart was primed with setCandles(history) above.
// The default would replace its candles with live.completedCandles, which is
// empty here: createLiveCandle's `history` only warms up the indicators.
const conn = connectIndicators(chart, {
  presets: indicatorPresets,
  candles: history,
  live,
  initHistory: false,
});
conn.add("rsi");
conn.add("bb"); // Bollinger Bands

ws.on("trade", (t) => {
  live.addTick({ time: t.ts, price: t.px, volume: t.size });
});

// On unmount
function cleanup() {
  conn.disconnect();
  chart.destroy();
  ws.close();
}
```

See [LIVE.md](./LIVE.md) for backfill, reconnect, and pre-formed candle inputs.

---

## Recipe 9: React

**Goal:** A reactive chart in React 18+.

```tsx
import { TrendChart } from "@trendcraft/chart/react";
import { sma, rsi, type NormalizedCandle } from "trendcraft";

// NormalizedCandle (numeric time) satisfies both trendcraft indicators and the chart
export function ChartView({ candles }: { candles: NormalizedCandle[] }) {
  const indicators = [
    sma(candles, { period: 20 }),
    sma(candles, { period: 50 }),
    rsi(candles, { period: 14 }),
  ];
  return (
    <TrendChart
      candles={candles}
      indicators={indicators}
      theme="dark"
      style={{ height: 480 }}
    />
  );
}
```

Need imperative access? Use `useTrendChart()`, which returns `{ containerRef, chart }` — spread `containerRef` onto your own `<div ref={containerRef} />` and read `chart` (the `ChartInstance`, `null` until mounted).

---

## Recipe 10: Vue

**Goal:** Same as Recipe 9, in Vue 3.3+.

```vue
<script setup lang="ts">
import { TrendChart } from "@trendcraft/chart/vue";
import { sma, rsi } from "trendcraft";
import { computed } from "vue";

const props = defineProps<{ candles: Candle[] }>();

const indicators = computed(() => [
  sma(props.candles, { period: 20 }),
  rsi(props.candles, { period: 14 }),
]);
</script>

<template>
  <TrendChart :candles="candles" :indicators="indicators" theme="dark" />
</template>
```

---

## Recipe 11: Sparkline grid

**Goal:** Render hundreds of mini-charts in a watchlist.

```typescript
import { createSparklineGroup } from "@trendcraft/chart/sparkline";

const group = createSparklineGroup({ container: root, hover: true });

for (const ticker of tickers) {
  const canvas = document.createElement("canvas");
  canvas.style.width = "120px";
  canvas.style.height = "32px";
  rowEl.appendChild(canvas);

  group.add(canvas, {
    type: "line",
    data: ticker.candles,
    color: { trend: "auto" },
    fill: true,
    baseline: "auto",
  });
}
```

The hover tooltip is one element on `document.body`, dark by default. Set its colours from your stylesheet on `:root` (or `html` / `body`), for example per theme. Variables scoped to a container do not reach it, since the tooltip is not inside that container:

```css
:root[data-theme="light"] {
  --tc-sparkline-tooltip-bg: #ffffff;
  --tc-sparkline-tooltip-color: #131722;
  --tc-sparkline-tooltip-border: 1px solid #e0e3eb;
}
```

The sparkline subpath has its own bundle budget (see the `size-limit` field in `packages/chart/package.json`) and does not pull in the main chart code.

---

## Recipe 12: Crosshair snap and current-price badges

**Goal:** Snap the crosshair to OHLC and show last-value badges next to the price axis.

```typescript
const chart = createChart(container, {
  crosshair: { mode: "magnetOHLC", snapThreshold: 12 },
  showSeriesBadges: true,
  seriesBadgeMode: "absolute", // or "visible" for the latest in-range value
});
```

Switch modes at runtime via `chart.applyOptions({ crosshair: { mode: "magnet" } })`.

---

## Recipe 13: Custom primitive plugin

**Goal:** Draw something the built-in series types do not cover (here: a horizontal-zone overlay).

```typescript
import { definePrimitive } from "@trendcraft/chart";

type ZoneState = { lo: number; hi: number };

function createSupportZone(state: ZoneState) {
  return definePrimitive<ZoneState>({
    name: "supportZone",
    pane: "main",
    zOrder: "below",
    defaultState: state,
    render: ({ ctx, priceScale, pane }, { lo, hi }) => {
      const y1 = priceScale.priceToY(lo);
      const y2 = priceScale.priceToY(hi);
      ctx.fillStyle = "rgba(34,197,94,0.12)";
      ctx.fillRect(pane.x, Math.min(y1, y2), pane.width, Math.abs(y2 - y1));
    },
  });
}

chart.registerPrimitive(createSupportZone({ lo: 140, hi: 145 }));

// To change the zone, re-register with new state (overwrites by name):
chart.registerPrimitive(createSupportZone({ lo: 138, hi: 143 }));
```

`render(context, state)` receives the live `priceScale` (use `priceScale.priceToY(price)`) and `pane` rect (`pane.x`, `pane.y`, `pane.width`, `pane.height`). State comes from `defaultState`; update it by re-registering the plugin under the same `name`, or via the optional `update(state)` hook called before each frame. Remove with `chart.removePrimitive("supportZone")`.

For series-type plugins (e.g. footprint candles), use `defineSeriesRenderer`. See [PLUGINS.md](./PLUGINS.md).

---

## Recipe 14: Swapping the candle dataset (symbol / timeframe change)

**Goal:** Replace the chart's candles with an unrelated dataset (a different symbol, a new timeframe, a freshly uploaded file) without leaving primitive overlays anchored to the old (time, price) coordinates.

Chart primitives — anything registered via `registerPrimitive` or the built-in `connectPricePatterns` / `connectVolumeProfile` / `connectSrConfluence` / etc. — capture their coordinates at build time and **do not** auto-invalidate when `setCandles` runs. This is intentional: annotations stay attached and re-project from `(time, price)` each frame. The downside is that primitives built from the previous data can render at coordinates that happen to overlap the new view, silently misleading the reader.

The cleanup pattern:

```typescript
function loadDataset(next: CandleData[]) {
  // Drop overlays anchored to the old candles. Renderers, series, and
  // drawings are independent — they update on their own.
  chart.removeAllPrimitives();
  chart.setCandles(next);

  // Re-register any primitives that should follow the new data,
  // recomputed from the fresh candles. registerTrendCraftPresets adds a
  // primitive too (the Gap Analysis zones), so call it again if you use it.
  registerTrendCraftPresets(chart);
  if (showPatterns) {
    connectPricePatterns(chart, [
      ...doubleBottom(next),
      ...doubleTop(next),
      ...inverseHeadAndShoulders(next),
      ...headAndShoulders(next),
    ]);
  }
}
```

When *not* to call `removeAllPrimitives`:

- `updateCandle(latest)` / streaming bar appends — the time axis only grows; existing primitives still anchor to valid coordinates.
- User drawing tools anchored to specific dates the user picked — those are owned by the chart's drawing layer (`addDrawing` / `removeDrawing`), not primitives.

For React / Vue wrappers, calling `chart.removeAllPrimitives()` before the effect that calls `setCandles` (or making it part of the same `useEffect` deps trigger) is the equivalent host-side pattern.

---

## Recipe 15: PNG export

**Goal:** Save the current chart as a PNG.

```typescript
const blob = await chart.toImage("image/png");
const url = URL.createObjectURL(blob);
const a = document.createElement("a");
a.href = url;
a.download = "chart.png";
a.click();
URL.revokeObjectURL(url);
```

`toImage(type?, quality?, timeoutMs?)` waits for the next render to settle before snapshotting.

---

## Recipe 16: Headless usage (SSR / tests)

**Goal:** Compute layout, scales, or LTTB-decimated series on the server.

```typescript
import { DataLayer, TimeScale, PriceScale, lttb } from "@trendcraft/chart/headless";

const data = new DataLayer();
data.setCandles(candles);

const time = new TimeScale();
time.setTotalCount(candles.length);

const price = new PriceScale();
price.setDataRange(Math.min(...candles.map((c) => c.low)), Math.max(...candles.map((c) => c.high)));

// Decimate a long series for a 480-pixel-wide thumbnail
const decimated = lttb(series, 480);
```

`@trendcraft/chart/headless` has zero DOM dependencies and is safe to import on the server.

---

## See also

- [GUIDE.md](./GUIDE.md) — the mental model
- [API.md](./API.md) — every exported symbol
- [LIVE.md](./LIVE.md) — streaming / reconnect / backfill
- [PLUGINS.md](./PLUGINS.md) — custom renderers and primitives
