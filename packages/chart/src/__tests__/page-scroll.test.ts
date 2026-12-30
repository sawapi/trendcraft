// @vitest-environment happy-dom
/**
 * `pageScroll`: a gesture is the page's when the chart does not call
 * `preventDefault` on it. Real scrolling is checked in `page-scroll.e2e.ts`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimeScale } from "../core/scale";
import { Viewport } from "../core/viewport";

const BAR = { x: 0, y: 580, width: 800, height: 12 };

let detach: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  detach?.();
  vi.useRealTimers();
});

function setup(pageScroll?: boolean) {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect;
  const ts = new TimeScale();
  ts.setWidth(800);
  ts.setTotalCount(500);
  ts.setVisibleRange(200, 300);
  const vp = new Viewport();
  detach = vp.attach(
    el,
    ts,
    () => [],
    () => BAR,
    undefined,
    undefined,
    undefined,
    { pageScroll, wheelInertia: false },
  );
  /** Send an event; true when the chart kept it from the page. */
  const fire = (ev: Event) => {
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  };
  const wheel = (init: WheelEventInit) => {
    const ev = new WheelEvent("wheel", { cancelable: true, clientX: 400, clientY: 100, ...init });
    // happy-dom's WheelEvent leaves the modifier keys out
    for (const key of ["ctrlKey", "metaKey"] as const) {
      Object.defineProperty(ev, key, { value: init[key] ?? false });
    }
    return fire(ev);
  };
  const touch = (type: string, ...points: Array<[number, number]>) => {
    const ev = new Event(type, { cancelable: true });
    Object.assign(ev, { touches: points.map(([clientX, clientY]) => ({ clientX, clientY })) });
    return fire(ev);
  };
  return { el, ts, vp, wheel, touch };
}

describe("wheel", () => {
  it("leaves only plain vertical turns to the page", () => {
    const { ts, wheel } = setup(true);
    const before = [ts.rawStartIndex, ts.barSpacing];
    expect(wheel({ deltaY: 100 })).toBe(false);
    expect(wheel({ deltaY: 100, deltaX: 40 })).toBe(false);
    expect([ts.rawStartIndex, ts.barSpacing]).toEqual(before);
    expect(wheel({ deltaY: -20, ctrlKey: true })).toBe(true);
    expect(wheel({ deltaY: -20, metaKey: true })).toBe(true);
    expect(ts.barSpacing).toBeGreaterThan(before[1]);
  });

  it("keeps a sideways pan through an odd vertical event, until it settles", () => {
    const { ts, wheel } = setup(true);
    const { barSpacing } = ts;
    expect(wheel({ deltaX: 80 })).toBe(true);
    expect(wheel({ deltaX: 3, deltaY: 5 })).toBe(true);
    expect(ts.barSpacing).toBe(barSpacing);
    vi.advanceTimersByTime(200);
    expect(wheel({ deltaX: 3, deltaY: 5 })).toBe(false);
  });

  it("gives a scroll that began a little sideways to the page", () => {
    const { wheel } = setup(true);
    wheel({ deltaX: 1 });
    const kept = Array.from({ length: 30 }, () => {
      vi.advanceTimersByTime(12);
      return wheel({ deltaY: 30 });
    });
    expect(kept.filter(Boolean).length).toBeLessThanOrEqual(13); // 150 ms
    expect(kept.at(-1)).toBe(false);
  });

  it("takes everything by default", () => {
    expect(setup().wheel({ deltaY: 100 })).toBe(true);
  });
});

describe("touch", () => {
  it("waits for a direction, then keeps to it until the finger lifts", () => {
    const { ts, touch } = setup(true);
    const start = ts.rawStartIndex;
    touch("touchstart", [400, 200]);
    expect(touch("touchmove", [403, 205])).toBe(false);
    expect(touch("touchmove", [405, 230])).toBe(false);
    expect(touch("touchmove", [560, 235])).toBe(false);
    expect(ts.rawStartIndex).toBe(start);
    touch("touchcancel");

    touch("touchstart", [400, 200]);
    expect(touch("touchmove", [412, 203])).toBe(true);
    // Only the 8 px it waited for are left out
    expect(ts.rawStartIndex).toBeCloseTo(start - 4 / ts.barSpacing, 6);
    expect(touch("touchmove", [492, 400])).toBe(true);
    expect(ts.rawStartIndex).toBeCloseTo(start - 84 / ts.barSpacing, 6);
  });

  it("pans on a flick of a single move, either way", () => {
    for (const dx of [90, -90]) {
      const { ts, touch } = setup(true);
      const start = ts.rawStartIndex;
      touch("touchstart", [400, 200]);
      touch("touchmove", [400 + dx, 205]);
      expect((start - ts.rawStartIndex) * ts.barSpacing).toBeCloseTo(dx - Math.sign(dx) * 8, 6);
      detach?.();
    }
  });

  it("does not try to cancel a move the browser is scrolling with", () => {
    const { el } = setup(true);
    const ev = new Event("touchmove", { cancelable: false });
    const spy = vi.spyOn(ev, "preventDefault");
    const at = (clientX: number) => ({ clientX, clientY: 200 });
    Object.assign(ev, { touches: [at(300), at(400)] });
    el.dispatchEvent(ev);
    expect(spy).not.toHaveBeenCalled();
  });

  it("keeps a scrollbar drag, also right after the page's swipe", () => {
    const { touch } = setup(true);
    touch("touchstart", [400, 200]);
    touch("touchmove", [400, 260]);
    touch("touchcancel");
    touch("touchstart", [400, 585]);
    expect(touch("touchmove", [402, 540])).toBe(true);
  });

  it("does not lock the crosshair during the page's swipe", () => {
    const { vp, touch } = setup(true);
    touch("touchstart", [400, 200]);
    touch("touchmove", [400, 230]);
    vi.advanceTimersByTime(800);
    expect(vp.state.crosshairIndex).toBeNull();
  });

  it("changes at runtime from the next gesture", () => {
    const { el, vp, touch } = setup();
    expect(el.style.touchAction).toBe(""); // the host's own until it asks
    touch("touchstart", [400, 200]);
    expect(touch("touchmove", [400, 230])).toBe(true);
    touch("touchend");
    vp.setInteractionOptions({ pageScroll: true });
    touch("touchstart", [400, 200]);
    expect(touch("touchmove", [400, 230])).toBe(false);
    expect(el.style.touchAction).toBe("pan-y");
  });
});
