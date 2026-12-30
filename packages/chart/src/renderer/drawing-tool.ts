/**
 * DrawingTool — Interactive drawing state machine.
 * Handles click-to-place drawing creation (one-click and two-click tools).
 */

import type { ChartLocale } from "../core/i18n";
import type { LayoutEngine } from "../core/layout";
import type { PointerInfo } from "../core/pointer";
import type { PriceScale, TimeScale } from "../core/scale";
import type { CandleData, Drawing, DrawingType } from "../core/types";
import type { ViewportState } from "../core/viewport";
import type { ChartEventEmitter } from "./event-emitter";

export type DrawingToolDeps = {
  getCandles: () => readonly CandleData[];
  getTimeScale: () => TimeScale;
  getLayout: () => LayoutEngine;
  getPriceScales: () => Map<string, { left: PriceScale; right: PriceScale }>;
  getViewportState: () => ViewportState;
  addDrawing: (drawing: Drawing) => void;
  emit: ChartEventEmitter;
  requestRender: () => void;
  locale: ChartLocale;
};

export class DrawingTool {
  private _activeTool: DrawingType | null = null;
  private _inProgress: { startTime: number; startPrice: number } | null = null;
  private _idCounter = 0;

  constructor(private _deps: DrawingToolDeps) {}

  get activeTool(): DrawingType | null {
    return this._activeTool;
  }

  setTool(tool: DrawingType | null): void {
    // Always reset the in-progress anchor so that re-selecting the same
    // multi-click tool (e.g. via repeated toolbar click or re-pressing the
    // hotkey) starts a fresh gesture instead of completing the abandoned
    // half-drawn one. The `drawingToolChanged` emit is still de-duped so
    // listeners don't churn on no-op calls.
    const sameTool = this._activeTool === tool;
    this._inProgress = null;
    if (sameTool) {
      this._deps.requestRender();
      return;
    }
    this._activeTool = tool;
    this._deps.emit("drawingToolChanged", { tool });
    this._deps.requestRender();
  }

  /** True when a drawing tool is selected and waiting for taps. Used by the
   *  chart to suppress the generic `click` event while drawing is engaged. */
  isActive(): boolean {
    return this._activeTool !== null;
  }

  /**
   * Returns `true` when the tap was consumed (a drawing tool was active and
   * processed it), so callers can skip emitting a generic `click` event.
   */
  handleTap(pos: PointerInfo): boolean {
    if (!this._activeTool) return false;

    const mainPane = this._deps.getLayout().paneRects.find((p) => p.id === "main");
    if (!mainPane) return false;
    // Drawings live on the price pane. A tap in another pane (volume, an
    // indicator) would read a price off the main scale far outside its
    // range and spend the tool on an invisible drawing; ignore it and keep
    // the tool engaged.
    if (pos.y < mainPane.y || pos.y > mainPane.y + mainPane.height) return false;

    const ts = this._deps.getTimeScale();
    const candles = this._deps.getCandles();
    const idx = ts.xToIndex(pos.x);
    const candle = candles[idx];
    if (!candle) return false;
    const time = candle.time;

    const scales = this._deps.getPriceScales().get("main");
    if (!scales) return false;
    const price = scales.right.yToPrice(pos.y - mainPane.y);

    const tool = this._activeTool;
    const oneClick =
      tool === "hline" || tool === "vline" || tool === "hray" || tool === "textLabel";

    if (oneClick) {
      this._complete(time, price, time, price);
      return true;
    }

    // Two-click tools
    if (!this._inProgress) {
      this._inProgress = { startTime: time, startPrice: price };
      this._deps.requestRender();
    } else {
      this._complete(this._inProgress.startTime, this._inProgress.startPrice, time, price);
    }
    return true;
  }

  buildPreview(): Drawing | undefined {
    if (!this._activeTool || !this._inProgress) return undefined;

    const vs = this._deps.getViewportState();
    if (vs.crosshairIndex === null) return undefined;

    const candles = this._deps.getCandles();
    const endCandle = candles[vs.crosshairIndex];
    if (!endCandle) return undefined;

    const mainPane = this._deps.getLayout().paneRects.find((p) => p.id === "main");
    if (!mainPane) return undefined;
    const scales = this._deps.getPriceScales().get("main");
    if (!scales) return undefined;

    // Outside the price pane a tap would be ignored, so show no preview
    // there rather than one at an off-scale price that cannot be placed.
    if (vs.mouseY < mainPane.y || vs.mouseY > mainPane.y + mainPane.height) return undefined;

    const endTime = endCandle.time;
    const endPrice = scales.right.yToPrice(vs.mouseY - mainPane.y);
    const { startTime, startPrice } = this._inProgress;
    const tool = this._activeTool;

    switch (tool) {
      case "trendline":
        return { id: "__preview__", type: "trendline", startTime, startPrice, endTime, endPrice };
      case "ray":
        return { id: "__preview__", type: "ray", startTime, startPrice, endTime, endPrice };
      case "arrow":
        return { id: "__preview__", type: "arrow", startTime, startPrice, endTime, endPrice };
      case "rectangle":
        return { id: "__preview__", type: "rectangle", startTime, startPrice, endTime, endPrice };
      case "fibRetracement":
        return {
          id: "__preview__",
          type: "fibRetracement",
          startTime,
          startPrice,
          endTime,
          endPrice,
        };
      case "fibExtension":
        return {
          id: "__preview__",
          type: "fibExtension",
          startTime,
          startPrice,
          endTime,
          endPrice,
        };
      case "channel":
        return {
          id: "__preview__",
          type: "channel",
          startTime,
          startPrice,
          endTime,
          endPrice,
          channelWidth: Math.abs(endPrice - startPrice) * 0.3,
        };
      default:
        return undefined;
    }
  }

  reset(): void {
    this._activeTool = null;
    this._inProgress = null;
  }

  private _complete(
    startTime: number,
    startPrice: number,
    endTime: number,
    endPrice: number,
  ): void {
    const tool = this._activeTool;
    if (!tool) return;

    const id = `draw_${++this._idCounter}`;
    let drawing: Drawing;

    switch (tool) {
      case "hline":
        drawing = { id, type: "hline", price: startPrice };
        break;
      case "vline":
        drawing = { id, type: "vline", time: startTime };
        break;
      case "hray":
        drawing = { id, type: "hray", time: startTime, price: startPrice };
        break;
      case "textLabel":
        drawing = {
          id,
          type: "textLabel",
          time: startTime,
          price: startPrice,
          text: this._deps.locale.defaultLabel,
        };
        break;
      case "trendline":
        drawing = { id, type: "trendline", startTime, startPrice, endTime, endPrice };
        break;
      case "ray":
        drawing = { id, type: "ray", startTime, startPrice, endTime, endPrice };
        break;
      case "arrow":
        drawing = { id, type: "arrow", startTime, startPrice, endTime, endPrice };
        break;
      case "rectangle":
        drawing = { id, type: "rectangle", startTime, startPrice, endTime, endPrice };
        break;
      case "fibRetracement":
        drawing = { id, type: "fibRetracement", startTime, startPrice, endTime, endPrice };
        break;
      case "fibExtension":
        drawing = { id, type: "fibExtension", startTime, startPrice, endTime, endPrice };
        break;
      case "channel": {
        const ts = this._deps.getTimeScale();
        const candles = this._deps.getCandles();
        const visStart = ts.startIndex;
        const visEnd = ts.endIndex;
        let avgRange = 0;
        let count = 0;
        for (let i = visStart; i < visEnd && i < candles.length; i++) {
          const c = candles[i];
          if (c) {
            avgRange += c.high - c.low;
            count++;
          }
        }
        const channelWidth =
          // Close-only data have no bar range to go by
          avgRange > 0 ? (avgRange / count) * 2 : Math.abs(endPrice - startPrice) * 0.5;
        drawing = { id, type: "channel", startTime, startPrice, endTime, endPrice, channelWidth };
        break;
      }
      default:
        return;
    }

    this._deps.addDrawing(drawing);
    this._deps.emit("drawingComplete", drawing);
    this._activeTool = null;
    this._inProgress = null;
    // Mirror `setTool(null)` so listeners that key off `drawingToolChanged`
    // (e.g. host toolbars syncing their highlighted-button state) see the
    // tool clear immediately after a successful placement.
    this._deps.emit("drawingToolChanged", { tool: null });
    this._deps.requestRender();
  }
}
