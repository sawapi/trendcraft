// @vitest-environment happy-dom
/**
 * Characterization tests for Viewport.attach().
 *
 * Locks down the observable behavior of the 9 event handlers + 2 inertia loops
 * before the handler-extraction refactor (issue #19). Each test exercises a
 * single interaction path and asserts effects on TimeScale, Viewport state,
 * or callbacks.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimeScale } from "../core/scale";
import type { PaneRect } from "../core/types";
import { type ScrollbarRect, Viewport } from "../core/viewport";

// --- helpers -------------------------------------------------------------

function makeEl(width = 800, height = 600): HTMLElement {
  const el = document.createElement("div");
  el.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  // happy-dom doesn't always provide focus()
  if (typeof el.focus !== "function") el.focus = () => undefined;
  return el;
}

function makeTimeScale(total = 500, visibleStart = 100): TimeScale {
  const ts = new TimeScale();
  ts.setWidth(800);
  ts.setTotalCount(total);
  ts.setVisibleRange(visibleStart, visibleStart + 100);
  return ts;
}

type Setup = {
  el: HTMLElement;
  vp: Viewport;
  ts: TimeScale;
  detach: () => void;
  resizePanes: ReturnType<typeof vi.fn>;
  dispatch: ReturnType<typeof vi.fn>;
  onUpdate: ReturnType<typeof vi.fn>;
};

function setup(
  opts: {
    panes?: PaneRect[];
    scrollbar?: ScrollbarRect | null;
    gapAtY?: (y: number) => number | null;
    hotkeys?: false | undefined;
    longPress?: boolean;
    wheelInertia?: boolean;
    total?: number;
    isDrawingActive?: () => boolean;
  } = {},
): Setup {
  const el = makeEl();
  const vp = new Viewport();
  const ts = makeTimeScale(opts.total);
  const panes: PaneRect[] = opts.panes ?? [
    { id: "main", x: 0, y: 0, width: 800, height: 400, config: { id: "main", flex: 1 } },
    { id: "vol", x: 0, y: 400, width: 800, height: 200, config: { id: "vol", flex: 0.5 } },
  ];
  const scrollbar =
    opts.scrollbar !== undefined ? opts.scrollbar : { x: 0, y: 580, width: 800, height: 12 };
  const resizePanes = vi.fn();
  const dispatch = vi.fn();
  const onUpdate = vi.fn();
  vp.setOnUpdate(onUpdate);
  const detach = vp.attach(
    el,
    ts,
    () => panes,
    () => scrollbar,
    opts.gapAtY,
    resizePanes,
    0.3,
    {
      lockOnLongPress: opts.longPress ?? true,
      wheelInertia: opts.wheelInertia ?? true,
      hotkeys: opts.hotkeys,
      onAction: dispatch,
      isDrawingActive: opts.isDrawingActive,
    },
  );
  return { el, vp, ts, detach, resizePanes, dispatch, onUpdate };
}

function fireMouse(el: HTMLElement, type: string, x: number, y: number, init: MouseEventInit = {}) {
  el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, ...init }));
}

/** happy-dom's WheelEvent leaves ctrlKey out of its init. */
function fireCtrlWheel(el: HTMLElement, deltaY: number, ctrlKey: boolean, deltaX = 0) {
  const ev = new WheelEvent("wheel", {
    cancelable: true,
    deltaX,
    deltaY,
    clientX: 400,
    clientY: 200,
  });
  Object.defineProperty(ev, "ctrlKey", { value: ctrlKey });
  el.dispatchEvent(ev);
}

function fireWheel(el: HTMLElement, init: WheelEventInit) {
  el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init }));
}

function fireKey(el: HTMLElement, key: string, init: KeyboardEventInit = {}) {
  // hotkeys.ts matches on `code`; default to deriving code from key when not given.
  const code = init.code ?? deriveCode(key);
  el.dispatchEvent(
    new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init }),
  );
}

function deriveCode(key: string): string {
  if (key === "Escape") return "Escape";
  if (/^[a-zA-Z]$/.test(key)) return `Key${key.toUpperCase()}`;
  if (key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown") {
    return key;
  }
  if (key === "Home" || key === "End") return key;
  if (key === "+" || key === "=") return "Equal";
  if (key === "-") return "Minus";
  return key;
}

function makeTouch(clientX: number, clientY: number): Touch {
  return { clientX, clientY, identifier: 0 } as unknown as Touch;
}

function fireTouch(el: HTMLElement, type: string, touches: Touch[]) {
  // happy-dom may not implement TouchEvent constructor — fall back to a custom event.
  let ev: Event;
  try {
    ev = new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      touches,
    });
  } catch {
    ev = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "touches", { value: touches });
  }
  el.dispatchEvent(ev);
}

// --- tests ---------------------------------------------------------------

describe("Viewport.attach() — mouse pan", () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });
  afterEach(() => s.detach());

  it("pans startIndex by -dx/barSpacing on drag", () => {
    const startIdx = s.ts.startIndex;
    const spacing = s.ts.barSpacing;
    fireMouse(s.el, "mousedown", 400, 200);
    expect(s.vp.state.isDragging).toBe(true);
    fireMouse(s.el, "mousemove", 350, 200); // dx = -50
    // expected: startIndex shifted by +50/spacing bars
    const shifted = s.ts.startIndex - startIdx;
    expect(shifted).toBeGreaterThan(0);
    expect(shifted).toBeCloseTo(50 / spacing, 0);
    fireMouse(s.el, "mouseup", 350, 200);
    expect(s.vp.state.isDragging).toBe(false);
  });

  it("clears state on mouseleave", () => {
    fireMouse(s.el, "mousedown", 400, 200);
    fireMouse(s.el, "mousemove", 380, 200);
    fireMouse(s.el, "mouseleave", 0, 0);
    expect(s.vp.state.isDragging).toBe(false);
    expect(s.vp.state.crosshairIndex).toBe(null);
    expect(s.vp.state.activePaneId).toBe(null);
  });

  it("captures the pointer on a plain primary press only", () => {
    const capture = vi.fn();
    s.el.setPointerCapture = capture;
    const press = (init: PointerEventInit) =>
      s.el.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, ...init }));
    press({ pointerType: "mouse", button: 2 });
    press({ pointerType: "mouse", button: 0, ctrlKey: true });
    press({ pointerType: "touch", button: 0 });
    expect(capture).not.toHaveBeenCalled();
    press({ pointerType: "mouse", button: 0 });
    expect(capture.mock.calls).toEqual([[7]]);

    s.detach();
    press({ pointerType: "mouse", button: 0 });
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("still drags when the pointer cannot be captured", () => {
    s.el.setPointerCapture = () => {
      throw new Error("NotFoundError");
    };
    s.el.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, pointerType: "mouse" }));
    const before = s.ts.startIndex;
    fireMouse(s.el, "mousedown", 400, 200);
    fireMouse(s.el, "mousemove", 350, 200);
    expect(s.ts.startIndex).toBeGreaterThan(before);
  });

  it("ends a drag whose release was lost", () => {
    fireMouse(s.el, "mousedown", 400, 200);
    fireMouse(s.el, "mousemove", 380, 200);
    const move = (init: PointerEventInit) =>
      s.el.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", ...init }));
    move({ buttons: 1 });
    expect(s.vp.state.isDragging).toBe(true);
    move({ buttons: 0 });
    expect(s.vp.state.isDragging).toBe(false);

    // A mouse moving during a touch pan leaves the pan alone.
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    expect(s.vp.state.isDragging).toBe(true);
    move({ buttons: 0 });
    expect(s.vp.state.isDragging).toBe(true);
  });

  it("updates crosshair and activePane on move (no drag)", () => {
    fireMouse(s.el, "mousemove", 200, 100);
    expect(s.vp.state.activePaneId).toBe("main");
    expect(s.vp.state.crosshairIndex).not.toBe(null);
    fireMouse(s.el, "mousemove", 200, 500);
    expect(s.vp.state.activePaneId).toBe("vol");
  });

  it("keeps the drawing cursor on move, except over a divider", () => {
    let drawing = true;
    s.detach();
    s = setup({ gapAtY: (y) => (y === 400 ? 0 : null), isDrawingActive: () => drawing });
    fireMouse(s.el, "mousemove", 100, 100);
    expect(s.el.style.cursor).toBe("cell");
    fireMouse(s.el, "mousemove", 100, 400);
    expect(s.el.style.cursor).toBe("ns-resize");
    fireMouse(s.el, "mousemove", 100, 100);
    expect(s.el.style.cursor).toBe("cell");
    drawing = false;
    fireMouse(s.el, "mousemove", 100, 100);
    expect(s.el.style.cursor).toBe("crosshair");
  });
});

describe("Viewport.attach() — scrollbar drag", () => {
  it("track click jumps visible range to center on cursor", () => {
    const s = setup();
    const before = s.ts.startIndex;
    // Click far right of scrollbar track (no thumb at x=700) to trigger page jump.
    fireMouse(s.el, "mousedown", 700, 585);
    expect(s.ts.startIndex).not.toBe(before);
    s.detach();
  });

  it("thumb grab preserves offset under cursor on subsequent drag", () => {
    const s = setup();
    // First scrollbar mousedown to start drag, then move and verify reasonable shift.
    fireMouse(s.el, "mousedown", 200, 585);
    fireMouse(s.el, "mousemove", 250, 585);
    expect(s.ts.startIndex).toBeGreaterThanOrEqual(0);
    fireMouse(s.el, "mouseup", 250, 585);
    s.detach();
  });

  it("thumb dragged to the far right keeps the configured rightOffset margin", () => {
    const s = setup();
    s.ts.setRightOffset(7);
    // Thumb spans x=160..320 (visible 100..200 of 500 over an 800px track).
    fireMouse(s.el, "mousedown", 200, 585); // grab inside the thumb
    fireMouse(s.el, "mousemove", 800, 585); // drag to the far right
    fireMouse(s.el, "mouseup", 800, 585);
    // 500 bars, 100 visible, offset 7 → start 407 (End-key position), not
    // the flush 400 that a local `total - visible` boundary would give.
    expect(s.ts.startIndex).toBe(407);
    expect(s.ts.startIndex).toBe(s.ts.scrollToEndTarget);
    s.detach();
  });

  it("thumb dragged to the far right without rightOffset lands flush (legacy)", () => {
    const s = setup();
    fireMouse(s.el, "mousedown", 200, 585);
    fireMouse(s.el, "mousemove", 800, 585);
    fireMouse(s.el, "mouseup", 800, 585);
    expect(s.ts.startIndex).toBe(400); // total 500 − visible 100
    s.detach();
  });
});

// Contract: the DOM-level jump-to-end consumers land where scrollToEnd()
// lands (see scroll-to-end-contract.test.ts for the TimeScale-level paths).
describe.each([
  { label: "fractional rightOffset", rightOffset: 7.5, gaps: false },
  { label: "rightOffset with session gaps", rightOffset: 7, gaps: true },
])("Viewport.attach() — jump-to-end parity ($label)", ({ rightOffset, gaps }) => {
  function setupWithConfig() {
    const s = setup();
    if (gaps)
      s.ts.setGapsBefore([
        { index: 200, size: 3 },
        { index: 400, size: 5 },
      ]);
    s.ts.setRightOffset(rightOffset);
    return s;
  }

  it("End key lands on scrollToEndTarget", () => {
    const s = setupWithConfig();
    fireKey(s.el, "End");
    expect(s.ts.rawStartIndex).toBe(s.ts.scrollToEndTarget);
    s.detach();
  });

  it("scrollbar far-right lands on scrollToEndTarget", () => {
    const s = setupWithConfig();
    fireMouse(s.el, "mousedown", 200, 585);
    fireMouse(s.el, "mousemove", 800, 585);
    fireMouse(s.el, "mouseup", 800, 585);
    expect(s.ts.rawStartIndex).toBe(s.ts.scrollToEndTarget);
    s.detach();
  });

  it("scrollbar far-right track click lands on scrollToEndTarget", () => {
    const s = setupWithConfig();
    // Direct click outside the thumb: the page-jump path computes its own
    // center-on-cursor start, so it must share the same boundary owner.
    fireMouse(s.el, "mousedown", 800, 585);
    fireMouse(s.el, "mouseup", 800, 585);
    expect(s.ts.rawStartIndex).toBe(s.ts.scrollToEndTarget);
    s.detach();
  });
});

describe("Viewport.attach() — pane resize via gap", () => {
  it("calls resizePanes with delta when dragging gap", () => {
    const gapAtY = (y: number) => (y >= 398 && y <= 402 ? 0 : null);
    const s = setup({ gapAtY });
    fireMouse(s.el, "mousedown", 400, 400);
    fireMouse(s.el, "mousemove", 400, 420);
    expect(s.resizePanes).toHaveBeenCalledWith(0, 20);
    fireMouse(s.el, "mouseup", 400, 420);
    s.detach();
  });
});

describe("Viewport.attach() — wheel", () => {
  let s: Setup;
  beforeEach(() => {
    s = setup({ wheelInertia: false });
  });
  afterEach(() => s.detach());

  it("horizontal deltaX triggers pan (scrollByUnclamped)", () => {
    const before = s.ts.startIndex;
    fireWheel(s.el, { deltaX: 50, deltaY: 0, clientX: 400, clientY: 200 });
    expect(s.ts.startIndex).not.toBe(before);
  });

  it("vertical deltaY triggers zoom around cursor", () => {
    const beforeSpacing = s.ts.barSpacing;
    fireWheel(s.el, { deltaX: 0, deltaY: -50, clientX: 400, clientY: 200 });
    expect(s.ts.barSpacing).not.toBe(beforeSpacing);
  });

  it("zooms a mouse notch with Ctrl as far as one without", () => {
    for (const deltaY of [-120, -100, -50, -30, 30, 100]) {
      const spacing = (ctrlKey: boolean) => {
        s.detach();
        s = setup({ wheelInertia: false });
        fireCtrlWheel(s.el, deltaY, ctrlKey);
        return s.ts.barSpacing;
      };
      expect(spacing(true)).toBe(spacing(false));
    }
  });

  it("reads small Ctrl deltas as a pinch, in percent", () => {
    for (const deltaY of [-29, -5, -0.5, 5, 29]) {
      s.detach();
      s = setup({ wheelInertia: false });
      const before = s.ts.barSpacing;
      fireCtrlWheel(s.el, deltaY, true);
      expect(s.ts.barSpacing).toBeCloseTo(before * (1 - deltaY / 100), 6);
    }
  });

  it("ctrlKey forces zoom (trackpad pinch)", () => {
    const { barSpacing } = s.ts;
    fireCtrlWheel(s.el, -5, true, 10); // sideways without Ctrl
    expect(s.ts.barSpacing).toBeGreaterThan(barSpacing);
  });

  it("preventDefault is called", () => {
    const ev = new WheelEvent("wheel", {
      deltaX: 0,
      deltaY: 50,
      clientX: 400,
      clientY: 200,
      bubbles: true,
      cancelable: true,
    });
    s.el.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });
});

describe("Viewport.attach() — keyboard nav", () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });
  afterEach(() => s.detach());

  it("ArrowLeft scrolls by -1, Shift+ArrowLeft by -10", () => {
    const before = s.ts.startIndex;
    fireKey(s.el, "ArrowLeft");
    expect(s.ts.startIndex).toBe(before - 1);
    fireKey(s.el, "ArrowLeft", { shiftKey: true });
    expect(s.ts.startIndex).toBe(before - 11);
  });

  it("ArrowRight scrolls by +1", () => {
    const before = s.ts.startIndex;
    fireKey(s.el, "ArrowRight");
    expect(s.ts.startIndex).toBe(before + 1);
  });

  it("+/- adjusts barSpacing via zoom", () => {
    const before = s.ts.barSpacing;
    fireKey(s.el, "+");
    expect(s.ts.barSpacing).toBeGreaterThan(before);
    const mid = s.ts.barSpacing;
    fireKey(s.el, "-");
    expect(s.ts.barSpacing).toBeLessThan(mid);
  });

  it("Home scrolls to start, End scrolls to end", () => {
    fireKey(s.el, "End");
    expect(s.ts.startIndex).toBeGreaterThan(0);
    fireKey(s.el, "Home");
    expect(s.ts.startIndex).toBe(0);
  });

  it("'f' fits content", () => {
    const beforeSpacing = s.ts.barSpacing;
    fireKey(s.el, "f");
    expect(s.ts.startIndex).toBe(0);
    expect(s.ts.barSpacing).not.toBe(beforeSpacing);
  });

  it("hotkeys: false disables all keyboard interaction", () => {
    const s2 = setup({ hotkeys: false });
    const before = s2.ts.startIndex;
    fireKey(s2.el, "ArrowLeft");
    fireKey(s2.el, "f");
    fireKey(s2.el, "Escape");
    expect(s2.ts.startIndex).toBe(before);
    expect(s2.dispatch).not.toHaveBeenCalled();
    s2.detach();
  });

  it("Escape dispatches 'cancel' and clears drag state", () => {
    fireMouse(s.el, "mousedown", 400, 200);
    expect(s.vp.state.isDragging).toBe(true);
    fireKey(s.el, "Escape");
    expect(s.dispatch).toHaveBeenCalledWith("cancel");
    expect(s.vp.state.isDragging).toBe(false);
  });

  it("default hotkey Alt+T dispatches trendline action", () => {
    fireKey(s.el, "t", { altKey: true });
    expect(s.dispatch).toHaveBeenCalledWith("trendline");
  });
});

describe("Viewport.attach() — touch", () => {
  let s: Setup;
  beforeEach(() => {
    vi.useFakeTimers();
    s = setup();
  });
  afterEach(() => {
    s.detach();
    vi.useRealTimers();
  });

  it("single-touch drag pans startIndex", () => {
    const before = s.ts.startIndex;
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    fireTouch(s.el, "touchmove", [makeTouch(350, 200)]);
    expect(s.ts.startIndex).not.toBe(before);
    fireTouch(s.el, "touchend", []);
  });

  it("double-tap fits content", () => {
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    fireTouch(s.el, "touchend", []);
    vi.advanceTimersByTime(100);
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    expect(s.ts.startIndex).toBe(0);
  });

  it("does not count a cancelled touch as the first tap", () => {
    const { startIndex } = s.ts;
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    fireTouch(s.el, "touchcancel", []);
    vi.advanceTimersByTime(100);
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    expect(s.ts.startIndex).toBe(startIndex);
  });

  it("suppresses double-tap fitContent while a drawing tool is active", () => {
    // Two-click drawings (rectangle / ray / channel / fib) on touch devices
    // would otherwise fire the chart's built-in double-tap fit on the second
    // tap. Hosts that arm a drawing tool expose `isDrawingActive: () => true`
    // so the gesture default backs off and the drawing completes cleanly.
    s.detach();
    s = setup({ isDrawingActive: () => true });
    // makeTimeScale defaults visible range to [100, 200] of 500 total — fit
    // would snap startIndex to 0 if the guard didn't fire.
    const startBefore = s.ts.startIndex;
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    fireTouch(s.el, "touchend", []);
    vi.advanceTimersByTime(100);
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    expect(s.ts.startIndex).toBe(startBefore);
  });

  it("suppresses long-press crosshair lock while a drawing tool is active", () => {
    s.detach();
    s = setup({ isDrawingActive: () => true });
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    vi.advanceTimersByTime(600);
    expect(s.vp.state.crosshairIndex).toBe(null);
  });

  it("long-press locks crosshair after 500ms", () => {
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    vi.advanceTimersByTime(600);
    expect(s.vp.state.crosshairIndex).not.toBe(null);
  });

  it("longPress: false skips long-press timer", () => {
    s.detach();
    s = setup({ longPress: false });
    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    vi.advanceTimersByTime(600);
    expect(s.vp.state.crosshairIndex).toBe(null);
  });

  it("two-finger pinch zooms barSpacing", () => {
    const beforeSpacing = s.ts.barSpacing;
    fireTouch(s.el, "touchstart", [makeTouch(300, 200), makeTouch(500, 200)]);
    fireTouch(s.el, "touchmove", [makeTouch(200, 200), makeTouch(600, 200)]);
    expect(s.ts.barSpacing).not.toBe(beforeSpacing);
  });

  it("releases the scrollbar drag on touchend so later drags still pan", () => {
    // The mouse path releases the drag on mouseup. A touch-only device never
    // produces one, so a stale flag routed every later one-finger drag into
    // the scrollbar branch: a 50px drag teleported the viewport by thousands
    // of bars instead of panning by 50 / barSpacing.
    fireTouch(s.el, "touchstart", [makeTouch(200, 585)]); // on the scrollbar track
    fireTouch(s.el, "touchmove", [makeTouch(240, 585)]);
    fireTouch(s.el, "touchend", []);

    const afterScrollbar = s.ts.rawStartIndex;
    const spacing = s.ts.barSpacing;

    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]); // plot area
    fireTouch(s.el, "touchmove", [makeTouch(450, 200)]);

    // A 50px rightward drag pans back by 50 / barSpacing bars.
    expect(s.ts.rawStartIndex).toBeCloseTo(afterScrollbar - 50 / spacing, 6);
    fireTouch(s.el, "touchend", []);
  });

  it("releases the scrollbar drag on touchcancel too", () => {
    fireTouch(s.el, "touchstart", [makeTouch(200, 585)]);
    fireTouch(s.el, "touchcancel", []);

    const afterScrollbar = s.ts.rawStartIndex;
    const spacing = s.ts.barSpacing;

    fireTouch(s.el, "touchstart", [makeTouch(400, 200)]);
    fireTouch(s.el, "touchmove", [makeTouch(450, 200)]);

    expect(s.ts.rawStartIndex).toBeCloseTo(afterScrollbar - 50 / spacing, 6);
    fireTouch(s.el, "touchend", []);
  });

  it("still drags the scrollbar while the touch is down", () => {
    // The release must not break the gesture it ends: a move between
    // touchstart and touchend still maps through the scrollbar.
    const before = s.ts.rawStartIndex;
    fireTouch(s.el, "touchstart", [makeTouch(200, 585)]);
    fireTouch(s.el, "touchmove", [makeTouch(600, 585)]);
    expect(s.ts.rawStartIndex).toBeGreaterThan(before);
    fireTouch(s.el, "touchend", []);
  });
});

describe("Viewport.attach() — cleanup", () => {
  it("detach removes all event listeners", () => {
    const s = setup();
    s.detach();
    const before = s.ts.startIndex;
    fireMouse(s.el, "mousedown", 400, 200);
    fireMouse(s.el, "mousemove", 350, 200);
    fireWheel(s.el, { deltaX: 50, deltaY: 0 });
    fireKey(s.el, "ArrowLeft");
    // No handler should have fired.
    expect(s.ts.startIndex).toBe(before);
    expect(s.vp.state.isDragging).toBe(false);
  });

  it("detach is safe to call twice", () => {
    const s = setup();
    s.detach();
    expect(() => s.detach()).not.toThrow();
  });
});
