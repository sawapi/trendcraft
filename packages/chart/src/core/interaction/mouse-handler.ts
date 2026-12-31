/**
 * Mouse interaction handlers — mousedown / mousemove / mouseup / mouseleave.
 *
 * Owns: pan drag, scrollbar drag (delegates to ctx helpers), pane-resize gap drag,
 * crosshair tracking, active-pane detection, mouse-up bounce-back trigger.
 */

import type { InertiaController } from "./inertia";
import type { InteractionContext } from "./types";
import { rubberBandDampen } from "./utils";

export function attachMouseHandlers(
  ctx: InteractionContext,
  inertia: InertiaController,
): () => void {
  const { el, timeScale, panes, scrollbar, gapAtY, resizePanes } = ctx;

  // Whether the running gesture began with a mouse press. The drag state in
  // `ctx` is shared with touch, whose drags are not ours to end.
  let mousePressed = false;

  const dividerY = (gap: number) => {
    const upper = panes()[gap];
    return upper ? upper.y + upper.height : 0;
  };

  // Keep the mouse events of a drag on the canvas until the button is
  // released, also over the legend or outside the chart, where the drag would
  // otherwise end in a mouseleave. Only for a plain primary press: one that
  // opens the context menu may never deliver the release.
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "touch" || e.button !== 0 || e.ctrlKey) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // No such pointer (a scripted event): the drag ends at the canvas edge.
    }
  };

  const onMouseDown = (e: MouseEvent) => {
    mousePressed = true;
    // Grabbing the chart stops a running fling, as a finger down does
    // (touch-handler's onTouchStart). Also drop the wheel session's pending
    // velocity, or its settle timer would restart the fling after the press.
    // Remember whether a loop was running: its settle step is now owed by
    // this gesture's end (endDragGesture).
    ctx.drag.interruptedInertia = ctx.pan.raf !== null || ctx.zoom.raf !== null;
    inertia.stopPan();
    inertia.stopZoom();
    ctx.pan.velocity = 0;
    ctx.wheel.panVelocity = 0;
    el.focus();
    const rect = el.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (gapAtY) {
      const gap = gapAtY(my);
      if (gap !== null) {
        ctx.paneResize.gap = gap;
        ctx.paneResize.grabOffset = my - dividerY(gap);
        return;
      }
    }

    const sb = scrollbar();
    if (sb && my >= sb.y && my <= sb.y + sb.height) {
      // A track press jumps the viewport; a thumb grab does not. Track the
      // actual change so releasing an untouched thumb doesn't ratify.
      ctx.drag.viewportMutated = false;
      const before = timeScale.rawStartIndex;
      ctx.beginScrollbarDrag(mx, sb);
      if (timeScale.rawStartIndex !== before) {
        ctx.drag.viewportMutated = true;
        ctx.onViewportMutation(); // track press jumped the viewport
      } else {
        ctx.onUpdate(); // thumb grab: nothing moved yet
      }
      return;
    }

    ctx.viewState.isDragging = true;
    ctx.drag.viewportMutated = false; // becomes true only if the drag moves
    ctx.drag.startX = e.clientX;
    // Raw (fractional) start: the floored getter would snap the viewport by
    // the fractional part on the first pixel of drag — a resting fractional
    // position is the norm after setVisibleLogicalRange.
    ctx.drag.startIndex = timeScale.rawStartIndex;
  };

  const onMouseMove = (e: MouseEvent) => {
    const rect = el.getBoundingClientRect();
    ctx.viewState.mouseX = e.clientX - rect.left;
    ctx.viewState.mouseY = e.clientY - rect.top;

    if (ctx.paneResize.gap !== null && resizePanes) {
      // Measured from where the divider is now, not from the last event: past
      // the panes' minimum height it stays put, and the pointer has to come
      // back to it before it moves again.
      const { gap, grabOffset } = ctx.paneResize;
      resizePanes(gap, ctx.viewState.mouseY - grabOffset - dividerY(gap));
      ctx.onUpdate();
      return;
    }

    if (gapAtY) {
      const gap = gapAtY(ctx.viewState.mouseY);
      el.style.cursor = gap !== null ? "ns-resize" : ctx.isDrawingActive?.() ? "cell" : "crosshair";
    }

    if (ctx.drag.scrollbarDragging) {
      const sb = scrollbar();
      const before = timeScale.rawStartIndex;
      if (sb) ctx.applyScrollbarDrag(ctx.viewState.mouseX, sb);
      if (timeScale.rawStartIndex !== before) {
        ctx.drag.viewportMutated = true;
        ctx.onViewportMutation();
      } else {
        ctx.onUpdate();
      }
      return;
    }

    const currentPanes = panes();
    ctx.viewState.activePaneId = null;
    for (const pane of currentPanes) {
      if (ctx.viewState.mouseY >= pane.y && ctx.viewState.mouseY < pane.y + pane.height) {
        ctx.viewState.activePaneId = pane.id;
        break;
      }
    }

    ctx.viewState.crosshairIndex = timeScale.xToIndex(ctx.viewState.mouseX);

    if (ctx.viewState.isDragging) {
      const before = timeScale.rawStartIndex;
      const dx = e.clientX - ctx.drag.startX;
      const deltaBars = -(dx / timeScale.barSpacing);
      const rawStart = ctx.drag.startIndex + deltaBars;
      timeScale.setStartIndexUnclamped(rawStart);
      rubberBandDampen(timeScale);
      if (timeScale.rawStartIndex !== before) {
        ctx.drag.viewportMutated = true;
        ctx.onViewportMutation();
      } else {
        ctx.onUpdate(); // zero-delta move event: repaint only
      }
      return;
    }

    // Plain hover (crosshair only) — must not cancel a running range animation
    ctx.onUpdate();
  };

  // Shared gesture-end: mouseup AND a mouseleave that interrupts a drag.
  // An uncaptured drag (see onPointerDown) released outside the canvas never
  // delivers mouseup here; unsettled, its grant/overscroll would leave
  // a stale envelope (a consumed margin re-enterable without resistance)
  // and, when overscrolled, no bounce-back.
  const endDragGesture = () => {
    mousePressed = false;
    // Only a gesture that actually MOVED the viewport settles the clamp
    // envelope: a plain click (mousedown+up without movement) or an
    // untouched scrollbar thumb must not dissolve an in-bounds grant. A
    // press that stopped a fling or bounce settles too: the stopped loop
    // would have, and otherwise an overscroll is left stranded.
    if (ctx.drag.viewportMutated || ctx.drag.interruptedInertia) {
      // Bounce-back if overscrolled via mouse drag. The inertia loop
      // handles both spring-back and velocity flick; velocity is zeroed
      // because mouse drag doesn't track flick speed.
      if (
        (ctx.viewState.isDragging || ctx.drag.interruptedInertia) &&
        Math.abs(timeScale.overscroll) > 0.1
      ) {
        inertia.stopPan();
        ctx.pan.velocity = 0;
        inertia.startPan();
      } else {
        // Gesture settles right here (no bounce/inertia will follow):
        // ratify the resting position into the clamp envelope.
        timeScale.ratifySettledPosition();
      }
    }
    ctx.drag.viewportMutated = false;
    ctx.drag.interruptedInertia = false;
    ctx.viewState.isDragging = false;
    ctx.endScrollbarDrag();
    ctx.paneResize.gap = null;
  };

  // A move with no button down means the release was lost (it went to a dialog
  // or another window): end the drag, or it would go on without a button.
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons !== 0) return;
    if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
    if (mousePressed) endDragGesture();
  };

  const onMouseUp = () => {
    endDragGesture();
  };

  const onMouseLeave = () => {
    endDragGesture();
    // Plain hover exit: clear the crosshair and repaint (never a
    // viewport mutation — must not cancel a running range animation).
    ctx.viewState.crosshairIndex = null;
    ctx.viewState.activePaneId = null;
    ctx.onUpdate();
  };

  el.addEventListener("pointerdown", onPointerDown);
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("mousedown", onMouseDown);
  el.addEventListener("mousemove", onMouseMove);
  el.addEventListener("mouseup", onMouseUp);
  el.addEventListener("mouseleave", onMouseLeave);

  return () => {
    el.removeEventListener("pointerdown", onPointerDown);
    el.removeEventListener("pointermove", onPointerMove);
    el.removeEventListener("mousedown", onMouseDown);
    el.removeEventListener("mousemove", onMouseMove);
    el.removeEventListener("mouseup", onMouseUp);
    el.removeEventListener("mouseleave", onMouseLeave);
  };
}
