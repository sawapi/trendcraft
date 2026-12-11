/**
 * Plugins Panel — Toggle buttons for chart primitive plugins that don't fit
 * the `indicatorPresets` series-line model (background heatmaps, zones,
 * pitchfork, volume profile, etc.).
 *
 * Each entry computes its data from the current candles on toggle and
 * connects the plugin. The panel can be rebuilt against a new candle set
 * (e.g. daily ↔ intraday switch) via `destroy()` + re-create.
 *
 * Live mode: when `opts.live` is provided, every active plugin is also
 * driven by `connectLivePrimitives` so it recomputes on every candleComplete
 * event from the live source.
 */

import type { ChartInstance, LivePrimitivesConnection, SwingAnchor } from "@trendcraft/chart";
import {
  addAutoChannelLine,
  addAutoFibExtension,
  addAutoFibRetracement,
  addAutoTrendLine,
  connectAndrewsPitchfork,
  connectLivePrimitives,
  connectMarketProfile,
  connectRegimeHeatmap,
  connectSessionZones,
  connectSmcLayer,
  connectSrConfluence,
  connectVolumeProfile,
  connectWyckoffPhase,
} from "@trendcraft/chart";
import type { NormalizedCandle, Series } from "trendcraft";
import {
  fairValueGap,
  getAlternatingSwingPoints,
  hmmRegimes,
  incremental,
  killZones,
  type liquiditySweep,
  marketProfile,
  orderBlock,
  srZones,
  volumeProfile,
  vsa,
  wyckoffPhases,
} from "trendcraft";

type LiquiditySweepValue = Awaited<ReturnType<typeof liquiditySweep>>[number]["value"];

import type { LiveSource } from "./live-simulator";
import { createTag, intradayTag } from "./timeframe-notes";

// Per-plugin update signatures vary (zones[], smc sources, regime data, etc.).
// Each spec pairs the matching `recompute` shape with its own handle, so
// widening here is safe.
type PluginHandle = {
  remove: () => void;
  // biome-ignore lint/suspicious/noExplicitAny: see comment above
  update: (data: any) => void;
};

/**
 * One plugin spec — produces both a handle and the recompute closure that
 * the live wiring can call on every candleComplete.
 */
type PluginSpec = {
  id: string;
  label: string;
  description: string;
  /** Returns null when the candle history can't satisfy the plugin (e.g. <3 swings). */
  build: (candles: NormalizedCandle[]) => {
    handle: PluginHandle;
    recompute: (cs: readonly NormalizedCandle[]) => unknown;
  } | null;
};

export type PluginsPanelHandle = {
  /** Ids of the plugins currently connected, in activation order. */
  getActiveIds(): string[];
  /** Display name of a plugin, for messages about it. */
  getLabel(id: string): string;
  /** Remove the panel DOM + detach every active plugin from the chart. */
  destroy(): void;
};

const SPECS: PluginSpec[] = [
  {
    id: "srConfluence",
    label: "S/R Confluence",
    description: "Multi-source support/resistance zones",
    build: (candles) => {
      const handle = connectSrConfluence(chartRef, srZones(candles).zones);
      return {
        handle: handle as PluginHandle,
        recompute: (cs) => srZones(cs as NormalizedCandle[]).zones,
      };
    },
  },
  {
    id: "smcLayer",
    label: "SMC Layer (bundle)",
    description:
      "OB + FVG + Sweeps in one pass — use the individual SMC presets for per-indicator params",
    build: (candles) => {
      // Sweeps run incrementally — `recompute` only feeds new candles into
      // the live indicator instead of reprocessing the full history.
      // OB / FVG remain batch (no incremental versions in core).
      const sweepLive = incremental.createLiquiditySweep({});
      const sweepSeries: Series<LiquiditySweepValue> = [];
      for (const c of candles) sweepSeries.push(sweepLive.next(c));

      // Gaps under a quarter of an ATR are noise at this zoom; they only
      // stack "FVG" labels on top of each other.
      const fvgOptions = { minGapAtr: 0.25 };
      const sources = {
        orderBlocks: orderBlock(candles),
        fvgs: fairValueGap(candles, fvgOptions),
        sweeps: sweepSeries,
      };
      const handle = connectSmcLayer(chartRef, sources, { showFvgMidline: true });
      return {
        handle: handle as PluginHandle,
        recompute: (cs) => {
          const arr = cs as NormalizedCandle[];
          for (let i = sweepLive.count; i < arr.length; i++) {
            sweepSeries.push(sweepLive.next(arr[i]));
          }
          return {
            orderBlocks: orderBlock(arr),
            fvgs: fairValueGap(arr, fvgOptions),
            sweeps: sweepSeries,
          };
        },
      };
    },
  },
  {
    id: "regimeHeatmap",
    label: "Regime Heatmap",
    description: "HMM-classified market regime background",
    build: (candles) => {
      const handle = connectRegimeHeatmap(chartRef, hmmRegimes(candles));
      return {
        handle: handle as PluginHandle,
        recompute: (cs) => hmmRegimes(cs as NormalizedCandle[]),
      };
    },
  },
  {
    id: "wyckoffPhase",
    label: "Wyckoff Phase",
    description: "Range boxes + PS/SC/SOS/... event labels + phase badge",
    build: (candles) => {
      const handle = connectWyckoffPhase(chartRef, {
        phases: wyckoffPhases(candles),
        vsa: vsa(candles),
        candles,
      });
      return {
        handle: handle as PluginHandle,
        recompute: (cs) => {
          const arr = cs as NormalizedCandle[];
          return {
            phases: wyckoffPhases(arr),
            vsa: vsa(arr),
            candles: arr,
          };
        },
      };
    },
  },
  {
    id: "sessionZones",
    label: "Session Zones",
    description: "ICT kill-zone backgrounds",
    build: (candles) => {
      const handle = connectSessionZones(chartRef, killZones(candles));
      return {
        handle: handle as PluginHandle,
        recompute: (cs) => killZones(cs as NormalizedCandle[]),
      };
    },
  },
  {
    id: "andrewsPitchfork",
    label: "Andrew's Pitchfork",
    description: "Median + handles from the last 3 swing anchors",
    build: (candles) => {
      const points = pitchforkPoints(candles);
      if (!points) return null;
      const handle = connectAndrewsPitchfork(chartRef, points);
      return {
        handle: handle as PluginHandle,
        recompute: (cs) => pitchforkPoints(cs as NormalizedCandle[]) ?? points,
      };
    },
  },
  {
    id: "volumeProfile",
    label: "Volume Profile",
    description: "Horizontal volume-by-price histogram + POC",
    build: (candles) => {
      const handle = connectVolumeProfile(chartRef, volumeProfile(candles, { levels: 30 }));
      return {
        handle: handle as PluginHandle,
        recompute: (cs) => volumeProfile(cs as NormalizedCandle[], { levels: 30 }),
      };
    },
  },
  {
    id: "marketProfile",
    label: "Market Profile",
    description: "TPO-based time-at-price + POC / VAH / VAL",
    build: (candles) => {
      const handle = connectMarketProfile(chartRef, marketProfile(candles));
      return {
        handle: handle as PluginHandle,
        recompute: (cs) => marketProfile(cs as NormalizedCandle[]),
      };
    },
  },
  // Auto-fib / channel / trend-line plugins — built on top of the chart's
  // `addAutoXxx` drawing helpers. Each removes its previous drawing(s) before
  // attaching new ones on `candleComplete`.
  makeDrawingPluginSpec(
    "autoFibRetracement",
    "Auto Fib Retracement",
    "Auto-anchored fib retracement levels between the latest swing high and low",
    (chart, anchors) => {
      const id = addAutoFibRetracement(chart, anchors);
      return id ? [id] : [];
    },
  ),
  makeDrawingPluginSpec(
    "autoFibExtension",
    "Auto Fib Extension",
    "Auto-anchored fib extension projecting from the last 3 alternating swings",
    (chart, anchors) => {
      const id = addAutoFibExtension(chart, anchors);
      return id ? [id] : [];
    },
  ),
  makeDrawingPluginSpec(
    "autoTrendLines",
    "Auto Trend Lines",
    "Resistance + support trend lines through the last 2 swing highs / lows",
    (chart, anchors, extendToTime) => {
      const ids: string[] = [];
      const r = addAutoTrendLine(chart, anchors, { line: "resistance", extendToTime });
      if (r) ids.push(r);
      const s = addAutoTrendLine(chart, anchors, { line: "support", extendToTime });
      if (s) ids.push(s);
      return ids;
    },
  ),
  makeDrawingPluginSpec(
    "autoChannel",
    "Auto Channel",
    "Parallel channel through the last 2 same-type swings + opposing offset",
    (chart, anchors, extendToTime) => {
      const id = addAutoChannelLine(chart, anchors, { extendToTime });
      return id ? [id] : [];
    },
  ),
];

type DrawingPluginPayload = {
  anchors: SwingAnchor[];
  /** Last candle time, used to extend slope-based drawings to the right edge. */
  extendToTime: number;
};

/**
 * Build a plugin spec for indicators that render via the `addAutoXxx` drawing
 * helpers. Each call replaces the previous drawing(s) so `connectLivePrimitives`
 * can drive updates by passing fresh swing anchors plus the latest candle time
 * (so slope-based drawings can extend to the right edge).
 */
function makeDrawingPluginSpec(
  id: string,
  label: string,
  description: string,
  applyDrawings: (chart: ChartInstance, anchors: SwingAnchor[], extendToTime: number) => string[],
): PluginSpec {
  const SWING_OPTS = { leftBars: 10, rightBars: 10 };
  const NUM_ANCHORS = 6;
  return {
    id,
    label,
    description,
    build: (candles) => {
      // Capture the chart at construction time so a second panel mounted on
      // a different chart does not redirect this plugin's removeDrawing /
      // applyDrawings calls (matches the existing connect* primitive helpers
      // which bind their chart at construction).
      const ownChart = chartRef;
      let currentIds: string[] = [];
      const apply = (payload: DrawingPluginPayload): void => {
        for (const drawingId of currentIds) ownChart.removeDrawing(drawingId);
        currentIds = applyDrawings(ownChart, payload.anchors, payload.extendToTime);
      };
      const initial: DrawingPluginPayload = {
        anchors: getAlternatingSwingPoints(candles, NUM_ANCHORS, SWING_OPTS),
        extendToTime: candles[candles.length - 1]?.time ?? 0,
      };
      apply(initial);
      // Match the documented `build()` contract: if the helpers couldn't
      // produce any drawings on the initial history, treat the plugin as
      // unavailable so the toggle row doesn't flip to active with no visual.
      if (currentIds.length === 0) return null;
      return {
        handle: {
          remove: () => {
            for (const drawingId of currentIds) ownChart.removeDrawing(drawingId);
            currentIds = [];
          },
          update: (payload: unknown) => apply(payload as DrawingPluginPayload),
        } as PluginHandle,
        recompute: (cs): DrawingPluginPayload => {
          const arr = cs as NormalizedCandle[];
          return {
            anchors: getAlternatingSwingPoints(arr, NUM_ANCHORS, SWING_OPTS),
            extendToTime: arr[arr.length - 1]?.time ?? 0,
          };
        },
      };
    },
  };
}

function pitchforkPoints(candles: NormalizedCandle[]) {
  const last3 = getAlternatingSwingPoints(candles, 3, { leftBars: 10, rightBars: 10 });
  if (last3.length < 3) return null;
  return {
    p0: { index: last3[0].index, price: last3[0].price },
    p1: { index: last3[1].index, price: last3[1].price },
    p2: { index: last3[2].index, price: last3[2].price },
  };
}

// The specs above close over a mutable `chartRef`. The panel factory sets it
// on every mount so SPECS can stay a single module-level list.
let chartRef: ChartInstance = null as unknown as ChartInstance;

export function createPluginsPanel(
  container: HTMLElement,
  candles: NormalizedCandle[],
  chart: ChartInstance,
  opts: {
    live?: LiveSource;
    /**
     * Plugins to connect right away. Used when the panel is rebuilt on a
     * mode / timeframe switch: each plugin is built again from `candles`,
     * because a build captures the candle history it was given.
     */
    initialActive?: readonly string[];
    /** Called after a plugin is turned on or off from its row. */
    onChange?: () => void;
  } = {},
): PluginsPanelHandle {
  chartRef = chart;
  const active = new Map<string, PluginHandle>();
  const toggles = new Map<string, () => void>();
  const liveConns = new Map<string, LivePrimitivesConnection>();
  const panelRoot = document.createElement("div");
  panelRoot.dataset.role = "plugins-panel";
  container.appendChild(panelRoot);

  // Header
  const header = document.createElement("div");
  header.style.cssText =
    "padding:10px 12px;background:var(--bg);border-top:1px solid var(--border);border-bottom:1px solid var(--border);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:0.5px;";
  header.textContent = "▼ Plugins";
  panelRoot.appendChild(header);

  for (const spec of SPECS) {
    const row = document.createElement("div");
    row.style.cssText =
      "padding:8px 12px 8px 24px;cursor:pointer;border-bottom:1px solid var(--border);display:flex;align-items:flex-start;gap:10px;user-select:none;";

    const checkbox = document.createElement("div");
    checkbox.style.cssText =
      "width:14px;height:14px;border:1px solid var(--text-muted);border-radius:3px;margin-top:2px;flex-shrink:0;";

    const text = document.createElement("div");
    text.style.cssText = "flex:1;min-width:0;";
    const title = document.createElement("div");
    title.textContent = spec.label;
    title.style.cssText = "font-weight:500;";
    const desc = document.createElement("div");
    desc.textContent = spec.description;
    desc.style.cssText = "font-size:11px;color:var(--text-muted);margin-top:2px;";
    text.appendChild(title);
    text.appendChild(desc);

    row.appendChild(checkbox);
    row.appendChild(text);
    const tagInfo = intradayTag(spec.id);
    if (tagInfo) row.appendChild(createTag(tagInfo, "margin-top:2px;"));
    panelRoot.appendChild(row);

    const applyActive = (isActive: boolean) => {
      if (isActive) {
        checkbox.style.background = "var(--accent)";
        checkbox.style.borderColor = "var(--accent)";
        row.style.background = "color-mix(in srgb, var(--accent) 12%, transparent)";
      } else {
        checkbox.style.background = "transparent";
        checkbox.style.borderColor = "var(--text-muted)";
        row.style.background = "transparent";
      }
    };

    const toggle = () => {
      const existing = active.get(spec.id);
      if (existing) {
        liveConns.get(spec.id)?.disconnect();
        liveConns.delete(spec.id);
        existing.remove();
        active.delete(spec.id);
        applyActive(false);
      } else {
        // In Live mode, build from the bars streamed so far (seed included),
        // not from the seed the panel was mounted with.
        const built = spec.build(
          opts.live ? [...(opts.live.completedCandles as NormalizedCandle[])] : candles,
        );
        if (!built) {
          console.warn(`Plugin ${spec.id} could not be connected (insufficient data)`);
          return;
        }
        active.set(spec.id, built.handle);
        applyActive(true);
        if (opts.live) {
          const conn = connectLivePrimitives(opts.live, [
            { recompute: built.recompute, handle: built.handle, name: spec.id },
          ]);
          liveConns.set(spec.id, conn);
        }
      }
    };
    toggles.set(spec.id, toggle);
    row.addEventListener("click", () => {
      toggle();
      opts.onChange?.();
    });
  }

  for (const id of opts.initialActive ?? []) {
    if (!active.has(id)) toggles.get(id)?.();
  }

  return {
    getActiveIds() {
      return [...active.keys()];
    },
    getLabel(id) {
      return SPECS.find((s) => s.id === id)?.label ?? id;
    },
    destroy() {
      for (const conn of liveConns.values()) conn.disconnect();
      liveConns.clear();
      for (const h of active.values()) h.remove();
      active.clear();
      panelRoot.remove();
    },
  };
}
