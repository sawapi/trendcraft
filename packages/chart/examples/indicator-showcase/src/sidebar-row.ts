/**
 * One indicator in the sidebar list: its row, and its parameter fields.
 */

import type { Instances, SidebarEntry } from "./instances";
import { createParamInput } from "./param-input";
import { createTag } from "./timeframe-notes";

/** The row: checkbox, names, tags, "+" and the arrow that opens the parameters. */
export function createRow(
  entry: SidebarEntry,
  state: { isActive: boolean; isParamExpanded: boolean },
  actions: {
    /** The row was clicked. */
    toggle: () => void;
    /** "+" was clicked. */
    add: () => void;
    /** The arrow was clicked. */
    toggleParams: () => void;
  },
): HTMLElement {
  const { isActive, isParamExpanded } = state;
  const hasParams = entry.params.length > 0;

  const row = document.createElement("div");
  row.style.cssText = `padding:6px 12px 6px 20px;cursor:pointer;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--border);${isActive ? "background:color-mix(in srgb, var(--accent) 12%, transparent);" : ""}`;
  row.addEventListener("mouseenter", () => {
    row.style.background = isActive
      ? "color-mix(in srgb, var(--accent) 20%, transparent)"
      : "var(--surface-2)";
  });
  row.addEventListener("mouseleave", () => {
    row.style.background = isActive
      ? "color-mix(in srgb, var(--accent) 12%, transparent)"
      : "transparent";
  });

  // Checkbox
  const checkbox = document.createElement("span");
  checkbox.style.cssText = `width:16px;height:16px;border-radius:3px;border:1.5px solid ${isActive ? "var(--accent)" : "var(--text-muted)"};display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:10px;${isActive ? "background:var(--accent);color:var(--accent-text);" : ""}`;
  checkbox.textContent = isActive ? "\u2713" : "";
  row.appendChild(checkbox);

  // Label
  const labelWrap = document.createElement("div");
  labelWrap.style.cssText = "flex:1;min-width:0;";
  const nameEl = document.createElement("div");
  nameEl.style.cssText = `font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${isActive ? "color:var(--accent);" : ""}`;
  nameEl.textContent = entry.shortName;
  nameEl.title = `${entry.name}\n${entry.description}`;
  labelWrap.appendChild(nameEl);
  const descEl = document.createElement("div");
  descEl.style.cssText =
    "font-size:10px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
  descEl.textContent = entry.name;
  labelWrap.appendChild(descEl);
  row.appendChild(labelWrap);

  if (entry.tag) row.appendChild(createTag(entry.tag));

  // Overlay badge
  if (entry.overlay) {
    const badge = document.createElement("span");
    badge.style.cssText =
      "font-size:9px;padding:1px 4px;border-radius:3px;background:var(--border);color:var(--text-muted);flex-shrink:0;";
    badge.textContent = "overlay";
    row.appendChild(badge);
  }

  // "+" button: add another instance with current form params
  if (hasParams) {
    const addBtn = document.createElement("span");
    addBtn.style.cssText =
      "font-size:14px;color:var(--text-muted);flex-shrink:0;padding:2px 6px;border:1px solid var(--border);border-radius:4px;line-height:1;";
    addBtn.textContent = "+";
    addBtn.title = "Add an instance";
    addBtn.addEventListener("mouseenter", () => {
      addBtn.style.color = "var(--accent)";
      addBtn.style.borderColor = "var(--accent)";
    });
    addBtn.addEventListener("mouseleave", () => {
      addBtn.style.color = "var(--text-muted)";
      addBtn.style.borderColor = "var(--border)";
    });
    addBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.add();
    });
    row.appendChild(addBtn);
  }

  // Params expand button
  if (hasParams) {
    const expandBtn = document.createElement("span");
    expandBtn.style.cssText =
      "font-size:11px;color:var(--text-muted);flex-shrink:0;padding:2px 4px;";
    expandBtn.textContent = isParamExpanded ? "\u25B4" : "\u25BE";
    expandBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.toggleParams();
    });
    row.appendChild(expandBtn);
  }

  // Click to toggle
  row.addEventListener("click", actions.toggle);

  return row;
}

/** The parameter fields under a row. `onApplied` runs after each change. */
export function createParamBox(
  entry: SidebarEntry,
  instances: Instances,
  onApplied: () => void,
): HTMLElement {
  const paramBox = document.createElement("div");
  paramBox.style.cssText =
    "padding:8px 12px 8px 36px;background:var(--bg);border-bottom:1px solid var(--border);";
  paramBox.addEventListener("click", (e) => e.stopPropagation());
  let hintEl: HTMLElement | null = null;

  for (const p of entry.params) {
    const paramRow = document.createElement("div");
    paramRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-bottom:4px;";

    const label = document.createElement("label");
    label.style.cssText = "font-size:11px;color:var(--text-muted);width:70px;flex-shrink:0;";
    label.textContent = p.label;
    paramRow.appendChild(label);

    const input = createParamInput(
      p,
      (instances.getParams(entry.id)[p.key] ?? p.default) as number,
    );
    input.addEventListener("change", () => {
      const val = Number.parseFloat(input.value);
      instances.applyParam(entry, p, val);
      onApplied();
      // Show the value now in use (the old one if this one was refused)
      input.value = String(instances.getParams(entry.id)[p.key] ?? p.default);
      if (hintEl && entry.hint) hintEl.textContent = entry.hint(instances.getParams(entry.id));
    });
    paramRow.appendChild(input);
    paramBox.appendChild(paramRow);
  }

  if (entry.hint) {
    hintEl = document.createElement("div");
    hintEl.style.cssText = "font-size:11px;color:var(--text-muted);margin-top:4px;";
    hintEl.textContent = entry.hint(instances.getParams(entry.id));
    paramBox.appendChild(hintEl);
  }

  return paramBox;
}
