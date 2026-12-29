/**
 * Singleton-per-group tooltip element. Lives on document.body, hidden by default.
 *
 * Its colours come from CSS custom properties, so a page can restyle it from a
 * stylesheet and a theme switch carries over with no call into the group:
 * `--tc-sparkline-tooltip-bg`, `--tc-sparkline-tooltip-color` and
 * `--tc-sparkline-tooltip-border`, set on `:root` (it is a child of `body`,
 * so variables scoped to a container do not reach it). Unset, it keeps its
 * dark default.
 */
export type Tooltip = {
  /** Show `text` at a pointer position (viewport px) over `target`. */
  show(x: number, y: number, text: string, target: Element): void;
  hide(): void;
  destroy(): void;
};

export function createTooltip(): Tooltip {
  if (typeof document === "undefined") {
    return {
      show: () => {},
      hide: () => {},
      destroy: () => {},
    };
  }

  const el = document.createElement("div");
  el.setAttribute("data-tc-sparkline-tooltip", "");
  el.style.cssText = [
    "position: fixed",
    "pointer-events: none",
    "background: var(--tc-sparkline-tooltip-bg, rgba(20, 23, 34, 0.92))",
    "color: var(--tc-sparkline-tooltip-color, #e5e7eb)",
    "border: var(--tc-sparkline-tooltip-border, none)",
    "font: 11px/1.3 ui-sans-serif, system-ui, -apple-system, sans-serif",
    "padding: 4px 6px",
    "border-radius: 4px",
    "white-space: nowrap",
    "z-index: 99999",
    "display: none",
  ].join(";");
  document.body.appendChild(el);

  let shownOver: { target: Element; left: number; top: number } | null = null;

  const hide = () => {
    el.style.display = "none";
    shownOver = null;
    window.removeEventListener("scroll", onScroll, true);
  };

  // A scroll may send no mousemove, so the text would stay while another
  // sparkline moves under the pointer. Scrolls elsewhere on the page do not
  // move the target and leave the tooltip alone.
  const onScroll = () => {
    if (!shownOver) return;
    const { left, top } = shownOver.target.getBoundingClientRect();
    if (left !== shownOver.left || top !== shownOver.top) hide();
  };

  return {
    show(x, y, text, target) {
      el.textContent = text;
      el.style.display = "block";
      // Above the pointer and centred on it, but inside the window: moved
      // sideways at the left and right edges, below the pointer at the top
      // unless the window is too low for that.
      const { width, height } = el.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      const maxLeft = clientWidth - width;
      const above = y - 8 - height;
      const below = y + 20;
      el.style.left = `${Math.max(0, Math.min(x - width / 2, maxLeft))}px`;
      el.style.top = `${above < 0 && below + height <= clientHeight ? below : Math.max(0, above)}px`;
      const rect = target.getBoundingClientRect();
      shownOver = { target, left: rect.left, top: rect.top };
      window.addEventListener("scroll", onScroll, true);
    },
    hide,
    destroy() {
      hide();
      if (el.parentNode) el.parentNode.removeChild(el);
    },
  };
}
