import { describe, expect, it, vi } from "vitest";
import { DataLayer } from "../core/data-layer";
import type { PrimitiveRenderContext } from "../core/plugin-types";
import type { PriceScale, TimeScale } from "../core/scale";
import type { ChartInstance, PaneRect } from "../core/types";
import { connectWyckoffPhase, createWyckoffPhase } from "../plugins/wyckoff-phase";

const mockCtx = () =>
  ({
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 5.5 })),
    fillStyle: "",
    strokeStyle: "",
    font: "",
    lineWidth: 1,
    textAlign: "" as CanvasTextAlign,
    textBaseline: "" as CanvasTextBaseline,
  }) as unknown as CanvasRenderingContext2D;

const mockTs = (start = 0, end = 5) =>
  ({
    startIndex: start,
    endIndex: end,
    barSpacing: 8,
    indexToX: (i: number) => i * 8 + 4,
  }) as TimeScale;

const mockPs = () => ({ priceToY: (p: number) => 400 - p * 2 }) as PriceScale;

const mockPane = { id: "main", x: 0, y: 0, width: 800, height: 400 } as PaneRect;

const makeCtx = (ctx: CanvasRenderingContext2D, ts = mockTs(), ps = mockPs()) =>
  ({
    ctx,
    pane: mockPane,
    timeScale: ts,
    priceScale: ps,
    dataLayer: new DataLayer(),
  }) as PrimitiveRenderContext;

describe("createWyckoffPhase", () => {
  it("returns a valid PrimitivePlugin", () => {
    const plugin = createWyckoffPhase([]);
    expect(plugin.name).toBe("wyckoffPhase");
    expect(plugin.pane).toBe("main");
    expect(plugin.zOrder).toBe("above");
  });

  it("renders timeline bar for each data point", () => {
    const phases = [
      { time: 1000, value: { phase: "accumulation", confidence: 80 } },
      { time: 1060, value: { phase: "markup", confidence: 60 } },
      { time: 1120, value: { phase: "distribution", confidence: 90 } },
    ];
    const plugin = createWyckoffPhase(phases);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 3)), plugin.defaultState);
    // Each bar in timeline bar → 3 fillRects (at minimum; the corner badge
    // adds one more). Confirm timeline rendered at least 3.
    const fillRectCalls = (ctx.fillRect as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(fillRectCalls).toBeGreaterThanOrEqual(3);
  });

  it("draws a range box when accumulation/distribution has valid rangeHigh/rangeLow", () => {
    const phases = [
      {
        time: 1000,
        value: { phase: "accumulation", confidence: 50, rangeHigh: 110, rangeLow: 100 },
      },
      {
        time: 1060,
        value: { phase: "accumulation", confidence: 60, rangeHigh: 110, rangeLow: 100 },
      },
      {
        time: 1120,
        value: { phase: "accumulation", confidence: 70, rangeHigh: 110, rangeLow: 100 },
      },
    ];
    const plugin = createWyckoffPhase(phases);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 3)), plugin.defaultState);
    // At least one strokeRect call for the range box border.
    expect(ctx.strokeRect).toHaveBeenCalled();
  });

  it("renders event label text at the bar where an event fires", () => {
    const phases = [
      {
        time: 1000,
        value: {
          phase: "accumulation",
          confidence: 40,
          event: "SC",
          rangeHigh: 110,
          rangeLow: 100,
        },
      },
    ];
    const plugin = createWyckoffPhase(phases);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 1)), plugin.defaultState);
    // Event label "SC" should have been drawn (at least once).
    const calls = (ctx.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.some((c) => c[0] === "SC")).toBe(true);
  });

  it("puts the test label above the bar in distribution, below it in accumulation", () => {
    const labelY = (phase: string) => {
      const value = { phase, event: "test", rangeHigh: 110, rangeLow: 100 };
      const plugin = createWyckoffPhase([{ time: 1000, value }]);
      const ctx = mockCtx();
      plugin.render(makeCtx(ctx, mockTs(0, 1)), plugin.defaultState);
      const calls = (ctx.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls;
      return calls.find((call) => call[0] === "test")?.[2];
    };
    expect(labelY("distribution")).toBe(400 - 110 * 2 - 4);
    expect(labelY("accumulation")).toBe(400 - 100 * 2 + 12);
  });

  it("renders the corner phase badge with current phase text", () => {
    const phases = [
      { time: 1000, value: { phase: "distribution", confidence: 72, subPhase: "phase_B" } },
    ];
    const plugin = createWyckoffPhase(phases);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 1)), plugin.defaultState);
    const calls = (ctx.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls;
    const badgeCall = calls.find((c) => typeof c[0] === "string" && c[0].includes("Wyckoff:"));
    expect(badgeCall).toBeDefined();
    expect(badgeCall?.[0]).toBe("Wyckoff: Distribution (72%)");
    // subPhase is rendered as its own chip, not stuffed into the main badge.
    expect(badgeCall?.[0]).not.toContain("phase_B");
  });

  it.each([0, 0.4, undefined])("leaves a confidence of %s out of the badge", (confidence) => {
    const plugin = createWyckoffPhase([{ time: 1000, value: { phase: "unknown", confidence } }]);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 1)), plugin.defaultState);
    expect(ctx.fillText).toHaveBeenCalledWith(
      "Wyckoff: Unknown",
      expect.any(Number),
      expect.any(Number),
    );
  });

  it("renders subPhase as a separate chip next to the main badge", () => {
    const phases = [
      { time: 1000, value: { phase: "accumulation", confidence: 65, subPhase: "phase_B" } },
    ];
    const plugin = createWyckoffPhase(phases);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 1)), plugin.defaultState);
    expect(ctx.fillText).toHaveBeenCalledWith("Phase B", expect.any(Number), expect.any(Number));
  });

  // The chip showed the core value "phase_C" as it is.
  it("names a schematic phase in words and leaves other sub-phase text as it is", () => {
    const render = (subPhase: string) => {
      const plugin = createWyckoffPhase([
        { time: 1000, value: { phase: "accumulation", confidence: 65, subPhase } },
      ]);
      const ctx = mockCtx();
      plugin.render(makeCtx(ctx, mockTs(0, 1)), plugin.defaultState);
      return (ctx.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    };
    expect(render("phase_C")).toContain("Phase C");
    expect(render("phase_C")).not.toContain("phase_C");
    expect(render("phase_d")).toContain("Phase D");
    expect(render("Spring")).toContain("Spring");
    expect(render("phase_foo")).toContain("phase_foo");
  });

  it("does not render the subPhase chip when subPhase is missing or empty", () => {
    const phases = [
      // No subPhase at all.
      { time: 1000, value: { phase: "accumulation", confidence: 50 } },
    ];
    const plugin = createWyckoffPhase(phases);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 1)), plugin.defaultState);
    const calls = (ctx.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls;
    // Only the main badge text should fire — no second chip text.
    const badgeCalls = calls.filter((c) => typeof c[0] === "string" && c[0].includes("Wyckoff:"));
    expect(badgeCalls).toHaveLength(1);

    // Empty-string subPhase should also stay quiet.
    const phasesEmpty = [
      { time: 1000, value: { phase: "accumulation", confidence: 50, subPhase: "  " } },
    ];
    const plugin2 = createWyckoffPhase(phasesEmpty);
    const ctx2 = mockCtx();
    plugin2.render(makeCtx(ctx2, mockTs(0, 1)), plugin2.defaultState);
    const calls2 = (ctx2.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls;
    const badgeCalls2 = calls2.filter((c) => typeof c[0] === "string" && c[0].includes("Wyckoff:"));
    expect(badgeCalls2).toHaveLength(1);
    expect(calls2.some((c) => c[0] === "  ")).toBe(false);
  });

  it("renders VSA event markers as dots", () => {
    const phases = [{ time: 1000, value: { phase: "accumulation" } }];
    const vsa = [{ time: 1000, value: { barType: "spring", isEffortDivergence: false } }];
    const plugin = createWyckoffPhase(phases, vsa);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 1)), plugin.defaultState);
    expect(ctx.arc).toHaveBeenCalled();
    expect(ctx.fill).toHaveBeenCalled();
  });

  it("skips normal VSA bars", () => {
    const phases = [{ time: 1000, value: { phase: "accumulation" } }];
    const vsa = [{ time: 1000, value: { barType: "normal", isEffortDivergence: false } }];
    const plugin = createWyckoffPhase(phases, vsa, [], {
      showEventLabels: false, // event-label dots use arc too, so disable to isolate VSA check
    });
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx, mockTs(0, 1)), plugin.defaultState);
    expect(ctx.arc).not.toHaveBeenCalled();
  });

  it("handles empty data", () => {
    const plugin = createWyckoffPhase([]);
    const ctx = mockCtx();
    plugin.render(makeCtx(ctx), plugin.defaultState);
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });
});

describe("connectWyckoffPhase", () => {
  it("registers primitive and returns handle", () => {
    const chart = {
      registerPrimitive: vi.fn(),
      removePrimitive: vi.fn(),
    } as unknown as ChartInstance;
    const handle = connectWyckoffPhase(chart, { phases: [] });
    expect(chart.registerPrimitive).toHaveBeenCalledOnce();
    expect(typeof handle.remove).toBe("function");
  });

  it("remove() calls chart.removePrimitive", () => {
    const chart = {
      registerPrimitive: vi.fn(),
      removePrimitive: vi.fn(),
    } as unknown as ChartInstance;
    connectWyckoffPhase(chart, { phases: [] }).remove();
    expect(chart.removePrimitive).toHaveBeenCalledWith("wyckoffPhase");
  });
});
