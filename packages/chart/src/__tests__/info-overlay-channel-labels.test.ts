// @vitest-environment happy-dom
/**
 * The crosshair readout of a multi-line series names each value. A series
 * with `channelLabels` names its lines that way in the legend, so the
 * readout uses the same names; a line without one keeps its data key.
 */

import { describe, expect, it } from "vitest";
import type { InternalSeries } from "../core/data-layer";
import { DARK_THEME } from "../core/types/theme";
import { InfoOverlay } from "../renderer/info-overlay";

describe("InfoOverlay line names", () => {
  it("reads each value under its channel label, falling back to the key", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const overlay = new InfoOverlay(container, DARK_THEME);
    const candles = [{ time: 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 100 }];
    const series = {
      id: "s1",
      paneId: "main",
      visible: true,
      config: { label: "Range", channelLabels: { highest: "High" } },
      data: [{ time: 1000, value: { highest: 3, lowest: 1 } }],
    } as unknown as InternalSeries;

    overlay.update(0, candles, [], new Map([["main", [series]]]));

    const text = container.textContent ?? "";
    expect(text).toContain("High:3");
    expect(text).toContain("lowest:1");
    expect(text).not.toContain("highest:");
    overlay.destroy();
    container.remove();
  });
});
