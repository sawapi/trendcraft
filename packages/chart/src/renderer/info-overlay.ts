/**
 * Info Overlay — DOM-based OHLCV + indicator value display.
 * Positioned over the canvas, updated on crosshair move.
 */

import { isUpBar } from "../core/close-points";
import type { InternalSeries } from "../core/data-layer";
import { DEFAULT_FONT_FAMILY } from "../core/font";
import { autoFormatPrice, formatVolume } from "../core/format";
import { cssColor, escapeHtml } from "../core/html";
import { type ChartLocale, DEFAULT_LOCALE } from "../core/i18n";
import type { RendererRegistry } from "../core/renderer-registry";
import { defaultRegistry } from "../core/series-registry";
import type { CandleData, InfoOverlayData, PaneRect, ThemeColors } from "../core/types";
import { HIDDEN_TITLE_OPACITY, TITLE_BACKDROP_OPACITY } from "./overlay-renderer";
import { seriesColor } from "./series-color";

export class InfoOverlay {
  private _container: HTMLElement;
  private _mainInfo: HTMLElement;
  private _paneInfos = new Map<string, HTMLElement>();
  private _theme: ThemeColors;
  private _rendererRegistry: RendererRegistry | null = null;
  private _lastMainHtml = "";
  private _lastPaneHtml = new Map<string, string>();
  private _priceFormatter: (price: number) => string;
  private _formatInfoOverlay: ((data: InfoOverlayData) => string | null) | null;
  private _locale: ChartLocale;
  private _fontFamily: string;

  private _styleEl: HTMLStyleElement | null = null;

  constructor(
    container: HTMLElement,
    theme: ThemeColors,
    priceFormatter?: (price: number) => string,
    formatInfoOverlay?: (data: InfoOverlayData) => string | null,
    locale?: ChartLocale,
    fontFamily: string = DEFAULT_FONT_FAMILY,
  ) {
    this._container = container;
    this._container.style.position = "relative";
    this._theme = theme;
    this._priceFormatter = priceFormatter ?? autoFormatPrice;
    this._formatInfoOverlay = formatInfoOverlay ?? null;
    this._locale = locale ?? DEFAULT_LOCALE;
    this._fontFamily = fontFamily;

    // Inject responsive styles once
    this._styleEl = document.createElement("style");
    this._styleEl.textContent = `
      .tc-info { position:absolute; z-index:10; pointer-events:none; font-size:11px; line-height:1.4; white-space:nowrap; max-width:calc(100% - 8px); overflow:hidden; text-overflow:ellipsis; }
      .tc-info-text { background:var(--tc-info-bg); padding:0 3px; -webkit-box-decoration-break:clone; box-decoration-break:clone; }
      @media (max-width:480px) { .tc-info { white-space:normal; font-size:10px; max-width:90vw; overflow:visible; text-overflow:clip; } }
    `;
    container.appendChild(this._styleEl);

    // Main pane OHLCV info
    this._mainInfo = this.createInfoElement();
    this._mainInfo.style.top = "4px";
    this._mainInfo.style.left = "4px";
    container.appendChild(this._mainInfo);
  }

  /** The price pane's readout, empty without a crosshair */
  get mainElement(): HTMLElement {
    return this._mainInfo;
  }

  private createInfoElement(): HTMLElement {
    const el = document.createElement("div");
    el.className = "tc-info";
    el.style.fontFamily = this._fontFamily;
    return el;
  }

  setTheme(theme: ThemeColors): void {
    this._theme = theme;
  }

  setFontFamily(fontFamily: string): void {
    this._fontFamily = fontFamily;
    this._mainInfo.style.fontFamily = fontFamily;
    for (const el of this._paneInfos.values()) {
      el.style.fontFamily = fontFamily;
    }
  }

  setRendererRegistry(registry: RendererRegistry): void {
    this._rendererRegistry = registry;
  }

  /**
   * Update the info display for a given crosshair index.
   */
  update(
    index: number | null,
    candles: readonly CandleData[],
    paneRects: readonly PaneRect[],
    seriesByPane: Map<string, InternalSeries[]>,
    /** Panes whose every series is hidden: they keep a dimmed title */
    hiddenByPane?: Map<string, InternalSeries[]>,
    /** The candles are close-only points: the readout gives the close alone */
    closeOnly = false,
  ): void {
    const hasIndex = index !== null && index >= 0 && index < candles.length;

    // Main pane: OHLCV + indicators (only when crosshair is active)
    let mainHtml = "";
    let mainCustom = false;
    if (hasIndex) {
      const i = index as number;
      const candle = candles[i];
      const isUp = isUpBar(candles, i, closeOnly);
      // Theme values are caller-supplied: sanitise before they enter innerHTML.
      const color = cssColor(isUp ? this._theme.upColor : this._theme.downColor);
      const muted = cssColor(this._theme.textSecondary);
      const text = cssColor(this._theme.text);
      const fmtP = (n: number) => escapeHtml(this._priceFormatter(n));
      const mainSeries = seriesByPane.get("main") ?? [];

      let customHtml: string | null = null;
      if (this._formatInfoOverlay) {
        const seriesData = mainSeries.map((s) => ({
          label: s.config.label ?? "",
          color: seriesColor(s.config, this._theme, s._rule),
          value: s.data[i]?.value ?? null,
        }));
        customHtml = this._formatInfoOverlay({
          candle,
          index: i,
          paneId: "main",
          series: seriesData,
        });
        mainCustom = customHtml !== null;
      }

      if (customHtml !== null) {
        mainHtml = customHtml;
      } else {
        const indicatorParts = mainSeries.map((s) => this.formatSeriesValue(s, i)).filter(Boolean);
        const l = this._locale;
        const ohlcv = [
          `<span style="color:${muted}">${escapeHtml(l.open)}</span> <span style="color:${color}">${fmtP(candle.open)}</span>`,
          `<span style="color:${muted}">${escapeHtml(l.high)}</span> <span style="color:${color}">${fmtP(candle.high)}</span>`,
          `<span style="color:${muted}">${escapeHtml(l.low)}</span> <span style="color:${color}">${fmtP(candle.low)}</span>`,
          `<span style="color:${muted}">${escapeHtml(l.close)}</span> <span style="color:${color}">${fmtP(candle.close)}</span>`,
          `<span style="color:${muted}">${escapeHtml(l.volume)}</span> <span style="color:${text}">${fmtVol(candle.volume)}</span>`,
        ];
        mainHtml = [...(closeOnly ? [ohlcv[3]] : ohlcv), ...indicatorParts].join("&nbsp;&nbsp;");
      }
    }

    if (mainHtml !== this._lastMainHtml) {
      if (mainCustom) {
        this._mainInfo.textContent = mainHtml;
      } else {
        this._mainInfo.innerHTML = mainHtml;
      }
      this._lastMainHtml = mainHtml;
    }

    // Sub panes (+ volume): always show labels; add values when crosshair is active
    for (const pane of paneRects) {
      if (pane.id === "main") continue;

      let el = this._paneInfos.get(pane.id);
      if (!el) {
        el = this.createInfoElement();
        this._container.appendChild(el);
        this._paneInfos.set(pane.id, el);
      }
      el.style.top = `${pane.y + 6}px`;
      // The text starts at 4px and stops short of the price axis
      el.style.left = "1px";
      el.style.maxWidth = `${pane.width - 1}px`;
      // A property, so that a colour the browser cannot read leaves no background
      el.style.setProperty(
        "--tc-info-bg",
        `color-mix(in srgb, ${cssColor(this._theme.background)} ${TITLE_BACKDROP_OPACITY * 100}%, transparent)`,
      );

      const hidden = hiddenByPane?.get(pane.id);
      const paneHtml = hidden
        ? `<span style="opacity:${HIDDEN_TITLE_OPACITY}">${this.seriesLabels(hidden)}</span>`
        : this.buildPaneHtml(
            pane.id,
            seriesByPane,
            hasIndex ? (index as number) : null,
            closeOnly ? [] : candles,
          );
      if (paneHtml !== this._lastPaneHtml.get(pane.id)) {
        el.innerHTML = paneHtml && `<span class="tc-info-text">${paneHtml}</span>`;
        this._lastPaneHtml.set(pane.id, paneHtml);
      }
    }

    // Clean up removed panes
    for (const [id, el] of this._paneInfos) {
      if (!paneRects.some((p) => p.id === id)) {
        el.remove();
        this._paneInfos.delete(id);
        this._lastPaneHtml.delete(id);
      }
    }
  }

  /**
   * Build the HTML for a sub-pane label (and values when crosshair is active).
   * Volume pane uses the localized "Volume" title; other panes join series labels.
   */
  private buildPaneHtml(
    paneId: string,
    seriesByPane: Map<string, InternalSeries[]>,
    index: number | null,
    candles: readonly CandleData[],
  ): string {
    const paneSeries = seriesByPane.get(paneId) ?? [];
    if (paneId === "volume") {
      // The volume title and value, then any series drawn over the bars
      // (Volume MA), in volume notation like the axis.
      let html = `<span style="color:${cssColor(this._theme.textSecondary)}">${escapeHtml(this._locale.volumePaneTitle)}</span>`;
      const vol = index === null ? null : candles[index]?.volume;
      if (vol !== undefined && vol !== null) {
        html += `&nbsp;&nbsp;<span style="color:${cssColor(this._theme.text)}">${escapeHtml(formatVolume(vol))}</span>`;
      }
      for (const s of paneSeries) {
        const part =
          index === null ? this.seriesLabel(s) : this.formatSeriesValue(s, index, formatVolume);
        if (part) html += `&nbsp;&nbsp;${part}`;
      }
      return html;
    }

    if (index === null) {
      return this.seriesLabels(paneSeries);
    }
    // Labels + values
    return paneSeries
      .map((s) => this.formatSeriesValue(s, index))
      .filter(Boolean)
      .join("&nbsp;&nbsp;");
  }

  private seriesLabels(series: readonly InternalSeries[]): string {
    return series
      .map((s) => this.seriesLabel(s))
      .filter(Boolean)
      .join("&nbsp;&nbsp;");
  }

  private seriesLabel(s: InternalSeries): string {
    const label = s.config.label;
    if (!label) return "";
    const color = cssColor(seriesColor(s.config, this._theme, s._rule), cssColor(this._theme.text));
    return `<span style="color:${color}">${escapeHtml(label)}</span>`;
  }

  private formatSeriesValue(
    s: InternalSeries,
    index: number,
    fmt: (n: number) => string = this._priceFormatter,
  ): string {
    const point = s.data[index];
    if (!point || point.value === null || point.value === undefined) return "";

    const label = escapeHtml(s.config.label ?? "?");
    const color = cssColor(seriesColor(s.config, this._theme, s._rule), cssColor(this._theme.text));

    const rule = s._rule !== undefined ? s._rule : defaultRegistry.detect(s.data);

    // A custom renderer's readout comes first: the renderer the series is
    // drawn by, found by series type or rule name as when it is drawn.
    const registry = this._rendererRegistry;
    const custom = registry?.getRenderer(s.type) ?? (rule && registry?.getRenderer(rule.name));
    if (custom?.formatValue) {
      const formatted = custom.formatValue(s, index);
      if (formatted !== null) return escapeHtml(formatted);
    }

    const fmtP = (n: number) => escapeHtml(fmt(n));

    if (rule?.name === "number") {
      return `<span style="color:${color}">${label} ${fmtP(point.value as number)}</span>`;
    }

    if (rule) {
      const decomposed = rule.decompose(point.value as Record<string, number | null>);
      // A line's legend name, when the series gives one, reads better than
      // its data key.
      const names = s.config.channelLabels;
      const parts = Object.entries(decomposed)
        .filter(([, v]) => v !== null && v !== undefined)
        .map(([k, v]) => `${escapeHtml(names?.[k] ?? k)}:${fmtP(v as number)}`)
        .join(" ");
      return `<span style="color:${color}">${label}</span> <span style="color:${cssColor(this._theme.text)}">${parts}</span>`;
    }

    return "";
  }

  destroy(): void {
    this._mainInfo.remove();
    for (const el of this._paneInfos.values()) el.remove();
    this._paneInfos.clear();
    this._styleEl?.remove();
  }
}

const fmtVol = (n: number) => escapeHtml(formatVolume(n));
