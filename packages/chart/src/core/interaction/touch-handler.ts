/**
 * Touch interaction handlers — single-touch pan, double-tap, long-press
 * crosshair lock, two-finger pinch zoom.
 */

import type { InertiaController } from "./inertia";
import type { InteractionContext } from "./types";
import { rubberBandDampen } from "./utils";

/** How far a finger may stray, in px, before the touch is a swipe and not a tap. */
const TAP_SLOP = 8;

export function attachTouchHandlers(
  ctx: InteractionContext,
  inertia: InertiaController,
): () => void {
  const { el, timeScale, scrollbar } = ctx;

  const onTouchStart = (e: TouchEvent) => {
    ctx.touch.undecided = false;
    // A finger down stops a fling or bounce; remember it so the touch end
    // still settles (see DragState.interruptedInertia). Only the first
    // finger's press can interrupt one, so keep an earlier finger's record.
    if (ctx.pan.raf !== null) ctx.drag.interruptedInertia = true;
    inertia.stopPan();
    if (e.touches.length === 1) {
      const now = Date.now();
      const touch = e.touches[0];

      // Scrollbar hit on touch
      const rect = el.getBoundingClientRect();
      const touchLocalX = touch.clientX - rect.left;
      const touchLocalY = touch.clientY - rect.top;
      const sb = scrollbar();
      if (sb && touchLocalY >= sb.y && touchLocalY <= sb.y + sb.height) {
        ctx.drag.viewportMutated = false;
        const before = timeScale.rawStartIndex;
        ctx.beginScrollbarDrag(touchLocalX, sb);
        if (timeScale.rawStartIndex !== before) {
          ctx.drag.viewportMutated = true;
          ctx.onViewportMutation();
        } else {
          ctx.onUpdate();
        }
        return;
      }

      // While a drawing tool is armed, suppress the gesture defaults so the
      // second tap of a two-click drawing (rectangle, ray, channel, fib...)
      // doesn't double-up as a viewport reset, and a long press doesn't
      // lock the crosshair instead of placing the start point.
      const drawingActive = ctx.isDrawingActive?.() ?? false;

      // Double-tap detection
      if (!drawingActive && now - ctx.touch.lastTapTime < 300) {
        timeScale.fitContent();
        ctx.onViewportMutation();
        ctx.touch.lastTapTime = 0;
        return;
      }
      ctx.touch.lastTapTime = drawingActive ? 0 : now;
      ctx.touch.startX = touch.clientX;
      ctx.touch.startY = touch.clientY;
      ctx.touch.undecided = ctx.settings.pageScroll;

      // Long-press detection (disabled when option is off, or while drawing).
      // Read per event: `crosshair.lockOnLongPress` can change via applyOptions.
      if (ctx.settings.longPressEnabled && !drawingActive) {
        ctx.touch.longPressTimer = setTimeout(() => {
          ctx.touch.longPressCrosshairLocked = true;
          const r = el.getBoundingClientRect();
          ctx.viewState.crosshairIndex = timeScale.xToIndex(touch.clientX - r.left);
          ctx.onUpdate();
        }, 500);
      }

      ctx.viewState.isDragging = true;
      ctx.drag.viewportMutated = false; // becomes true only if the pan moves
      ctx.pan.lastTouchX = touch.clientX;
      ctx.pan.lastTouchMoveTime = now;
      ctx.pan.velocity = 0;
      ctx.drag.startX = ctx.pan.lastTouchX;
      // Raw (fractional) start — same reason as the mouse handler: the
      // floored getter snaps a fractional resting position on first move.
      ctx.drag.startIndex = timeScale.rawStartIndex;
    } else if (e.touches.length === 2) {
      // Switch from pan to pinch: cancel drag state
      ctx.touch.lastTapTime = 0;
      if (ctx.touch.longPressTimer) {
        clearTimeout(ctx.touch.longPressTimer);
        ctx.touch.longPressTimer = null;
      }
      ctx.viewState.isDragging = false;
      ctx.touch.longPressCrosshairLocked = false;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      ctx.touch.lastDist = Math.sqrt(dx * dx + dy * dy);
    }
  };

  const onTouchMove = (e: TouchEvent) => {
    const dx = Math.abs(e.touches[0].clientX - ctx.touch.startX);
    const dy = Math.abs(e.touches[0].clientY - ctx.touch.startY);
    const moved = Math.max(dx, dy) >= TAP_SLOP;
    // A swipe is not the first tap of a double tap
    if (moved) ctx.touch.lastTapTime = 0;

    // With `pageScroll` a touch waits, unclaimed, until it shows a direction.
    // Not preventing a move is what lets the browser scroll the page with it.
    const undecided = ctx.touch.undecided && !ctx.touch.longPressCrosshairLocked;
    if (undecided && !moved) return;
    if (ctx.touch.longPressTimer) {
      clearTimeout(ctx.touch.longPressTimer);
      ctx.touch.longPressTimer = null;
    }
    if (undecided) {
      if (dy >= dx) ctx.viewState.isDragging = false;
      if (!ctx.viewState.isDragging) return; // the page's until the finger lifts
      ctx.touch.undecided = false;
      // Pan from where the wait ended, so the chart does not jump by it
      ctx.drag.startX += Math.sign(e.touches[0].clientX - ctx.touch.startX) * TAP_SLOP;
    }
    // A move the browser already scrolls the page with cannot be taken back
    if (e.cancelable) e.preventDefault();

    // Scrollbar drag (touch)
    if (ctx.drag.scrollbarDragging && e.touches.length === 1) {
      const sbTouch = e.touches[0];
      const rect = el.getBoundingClientRect();
      const localX = sbTouch.clientX - rect.left;
      const sb = scrollbar();
      const before = timeScale.rawStartIndex;
      if (sb) ctx.applyScrollbarDrag(localX, sb);
      if (timeScale.rawStartIndex !== before) {
        ctx.drag.viewportMutated = true;
        ctx.onViewportMutation();
      } else {
        ctx.onUpdate();
      }
      return;
    }

    if (e.touches.length === 1 && ctx.viewState.isDragging) {
      const now = Date.now();
      const currentX = e.touches[0].clientX;

      const dt = now - ctx.pan.lastTouchMoveTime;
      if (dt > 0) {
        ctx.pan.velocity = ((currentX - ctx.pan.lastTouchX) / dt) * 16 * ctx.settings.sens;
      }
      ctx.pan.lastTouchX = currentX;
      ctx.pan.lastTouchMoveTime = now;

      if (ctx.touch.longPressCrosshairLocked) {
        const rect = el.getBoundingClientRect();
        ctx.viewState.crosshairIndex = timeScale.xToIndex(currentX - rect.left);
        ctx.onUpdate();
        return;
      }

      const before = timeScale.rawStartIndex;
      const dx = currentX - ctx.drag.startX;
      const deltaBars = -(dx / timeScale.barSpacing);
      const rawStart = ctx.drag.startIndex + deltaBars;
      timeScale.setStartIndexUnclamped(rawStart);
      rubberBandDampen(timeScale);
      if (timeScale.rawStartIndex !== before) {
        ctx.drag.viewportMutated = true;
        ctx.onViewportMutation();
      } else {
        ctx.onUpdate();
      }
    } else if (e.touches.length === 2) {
      const tdx = e.touches[0].clientX - e.touches[1].clientX;
      const tdy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.sqrt(tdx * tdx + tdy * tdy);
      if (ctx.touch.lastDist > 0 && dist > 0) {
        // Amplify pinch: double the zoom delta for responsive feel
        const rawFactor = dist / ctx.touch.lastDist;
        const amplified = 1 + (rawFactor - 1) * 2.5;
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const rect = el.getBoundingClientRect();
        const before = timeScale.barSpacing;
        timeScale.zoom(amplified, midX - rect.left);
        if (timeScale.barSpacing !== before) {
          ctx.drag.viewportMutated = true;
          ctx.onViewportMutation();
        } else {
          ctx.onUpdate(); // pinch absorbed at the zoom limit
        }
      }
      ctx.touch.lastDist = dist;
    }
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (e.type === "touchcancel") ctx.touch.lastTapTime = 0; // not a tap
    // Lifting one finger of a pinch is not the end of the gesture: the
    // remaining finger(s) carry on. `touchcancel` always ends it.
    if (e.type === "touchend" && e.touches.length > 0 && !ctx.drag.scrollbarDragging) {
      if (e.touches.length === 1) {
        // Pinch -> one finger: re-arm a pan from where that finger is now.
        const touch = e.touches[0];
        ctx.viewState.isDragging = true;
        ctx.touch.lastDist = 0;
        ctx.pan.lastTouchX = touch.clientX;
        ctx.pan.lastTouchMoveTime = Date.now();
        ctx.pan.velocity = 0;
        ctx.drag.startX = touch.clientX;
        ctx.drag.startIndex = timeScale.rawStartIndex;
      } else {
        // Three fingers -> two: keep pinching from the current spread.
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        ctx.touch.lastDist = Math.sqrt(dx * dx + dy * dy);
      }
      return;
    }
    if (ctx.touch.longPressTimer) {
      clearTimeout(ctx.touch.longPressTimer);
      ctx.touch.longPressTimer = null;
    }

    // Only a gesture that actually moved the viewport settles the clamp
    // envelope — a tap or long-press crosshair must not dissolve a grant —
    // unless the touch stopped a fling or bounce whose settling it now owes.
    if (ctx.drag.viewportMutated || ctx.drag.interruptedInertia) {
      let settled = true;
      const overscrolled = Math.abs(timeScale.overscroll) > 0.1;
      const panning = ctx.viewState.isDragging && !ctx.touch.longPressCrosshairLocked;
      if (panning && (Math.abs(ctx.pan.velocity) > 3 || overscrolled)) {
        inertia.startPan();
        settled = false; // the inertia loop ratifies when it terminates
      } else if (ctx.drag.interruptedInertia && overscrolled) {
        // The touch stopped a bounce and then held still or locked the
        // crosshair: still owe the spring-back, but with no flick (a
        // crosshair session's finger velocity is not a pan).
        ctx.pan.velocity = 0;
        inertia.startPan();
        settled = false;
      }
      if (settled) {
        timeScale.ratifySettledPosition();
      }
    }
    ctx.drag.viewportMutated = false;
    ctx.drag.interruptedInertia = false;
    ctx.viewState.isDragging = false;
    // A scrollbar drag started by touch has no mouseup to release it. Without
    // this the flag survives the gesture, and onTouchMove's scrollbar branch
    // then swallows every later one-finger drag anywhere on the canvas.
    ctx.endScrollbarDrag();
    ctx.touch.longPressCrosshairLocked = false;
    ctx.touch.lastDist = 0;
  };

  el.addEventListener("touchstart", onTouchStart, { passive: false });
  el.addEventListener("touchmove", onTouchMove, { passive: false });
  el.addEventListener("touchend", onTouchEnd);
  // The browser can end a gesture with touchcancel (system gesture,
  // element removal, palm rejection). Same settle path as touchend, or the
  // drag's grant/overscroll would go unresolved.
  el.addEventListener("touchcancel", onTouchEnd);

  return () => {
    if (ctx.touch.longPressTimer) {
      clearTimeout(ctx.touch.longPressTimer);
      ctx.touch.longPressTimer = null;
    }
    el.removeEventListener("touchstart", onTouchStart);
    el.removeEventListener("touchmove", onTouchMove);
    el.removeEventListener("touchend", onTouchEnd);
    el.removeEventListener("touchcancel", onTouchEnd);
  };
}
