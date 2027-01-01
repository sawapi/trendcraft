/**
 * Sidebar UI Component
 *
 * Renders a categorized, searchable indicator panel with parameter controls.
 * What is on (rows and "+" copies) is kept in `instances.ts`.
 */

import type { IndicatorCategory } from "trendcraft";
import { type ActiveBarItem, createActiveBar } from "./active-bar";
import { createInstances, type SidebarCallbacks, type SidebarEntry } from "./instances";
import { isValidParam } from "./param-input";
import { createParamBox, createRow } from "./sidebar-row";

const CATEGORIES: IndicatorCategory[] = [
  "Moving Averages",
  "Momentum",
  "Volatility",
  "Trend",
  "Volume",
  "Price",
  "Filter",
  "Adaptive",
  "Session",
  "SMC",
  "Wyckoff",
];

export type SidebarAPI = {
  updateActive: (activeIds: Set<string>) => void;
  /** Toggle a primary instance as if its row were clicked (fires `onToggle`). */
  setPrimaryActive: (id: string, active: boolean) => void;
  /** Whether the parameter fields of this indicator are open. */
  isParamsOpen: (id: string) => boolean;
  /**
   * Set one parameter of the primary instance as if it were typed in its
   * field (fires `onParamChange` when the indicator is on). Returns false
   * when the value is out of range or the indicator rejected it.
   */
  setParam: (id: string, key: string, value: number) => boolean;
  /** Redraw the list, for hints that depend on the loaded data. */
  refresh: () => void;
  /**
   * Add an extra instance with these params, as the "+" button does but
   * without changing them to differ from the others (fires `onAddExtra`).
   * Returns its snapshotName, or null when the indicator rejected the params.
   */
  addExtra: (presetId: string, params: Record<string, unknown>) => string | null;
  /** Remove an extra instance as its pill's remove button does (fires `onRemoveExtra`). */
  removeExtra: (snapshotName: string) => void;
  /** Element that auxiliary panels (plugins, signals) should be appended into
   * so they share the sidebar's single scroll viewport. */
  getScrollSlot: () => HTMLElement;
};

export function createSidebar(
  container: HTMLElement,
  catalog: SidebarEntry[],
  callbacks: SidebarCallbacks,
): SidebarAPI {
  const instances = createInstances(catalog, callbacks);
  const expandedParams = new Set<string>();

  // Group by category
  const grouped = new Map<IndicatorCategory, SidebarEntry[]>();
  for (const cat of CATEGORIES) {
    grouped.set(cat, []);
  }
  for (const entry of catalog) {
    grouped.get(entry.category)?.push(entry);
  }

  // Expanded categories
  const expandedCats = new Set<IndicatorCategory>([CATEGORIES[0]]);

  // Search state
  let searchQuery = "";

  // Build DOM
  container.innerHTML = "";
  // No height here: the page sizes the sidebar (a stretched flex item on
  // desktop, top/bottom insets in the phone drawer). An inline height:100%
  // overrode the drawer's bottom inset and pushed it off a phone screen.
  container.style.cssText =
    "display:flex;flex-direction:column;background:var(--surface);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:13px;overflow:hidden;";

  // Search bar
  const searchBox = document.createElement("div");
  searchBox.style.cssText = "padding:12px;border-bottom:1px solid var(--border);flex-shrink:0;";
  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.placeholder = "Search indicators...";
  searchInput.style.cssText =
    "width:100%;box-sizing:border-box;padding:8px 12px;background:var(--surface-2);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:13px;outline:none;";
  searchInput.addEventListener("focus", () => {
    searchInput.style.borderColor = "var(--accent)";
  });
  searchInput.addEventListener("blur", () => {
    searchInput.style.borderColor = "var(--border)";
  });
  searchBox.appendChild(searchInput);
  container.appendChild(searchBox);

  // Scroll wrapper: contains the indicator list AND any panels appended by
  // the caller (plugins / signals). main.ts appends those panels to this
  // wrapper via `getScrollSlot()` so the three share one scroll context and
  // the active bar below can stay pinned.
  const scrollSlot = document.createElement("div");
  scrollSlot.dataset.role = "sidebar-scroll";
  scrollSlot.style.cssText = "flex:1 1 auto;overflow-y:auto;overflow-x:hidden;";
  container.appendChild(scrollSlot);
  const listEl = document.createElement("div");
  listEl.style.cssText = "flex:0 0 auto;";
  scrollSlot.appendChild(listEl);

  // Active bar — pinned at the bottom of the sidebar (outside the scroll area)
  const activeBar = createActiveBar(container);

  function matchesSearch(entry: SidebarEntry): boolean {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      entry.name.toLowerCase().includes(q) ||
      entry.shortName.toLowerCase().includes(q) ||
      entry.description.toLowerCase().includes(q) ||
      entry.id.toLowerCase().includes(q) ||
      (entry.tag?.text.toLowerCase().includes(q) ?? false)
    );
  }

  function renderList() {
    listEl.innerHTML = "";

    for (const cat of CATEGORIES) {
      const entries = grouped.get(cat) ?? [];
      const visibleEntries = entries.filter(matchesSearch);
      if (visibleEntries.length === 0) continue;

      const activeCount = visibleEntries.filter((e) => instances.isActive(e.id)).length;
      const isExpanded = searchQuery ? true : expandedCats.has(cat);

      // Category header
      const header = document.createElement("div");
      header.style.cssText =
        "padding:10px 12px;cursor:pointer;user-select:none;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--surface-2);background:var(--bg);";
      header.addEventListener("mouseenter", () => {
        header.style.background = "var(--surface-2)";
      });
      header.addEventListener("mouseleave", () => {
        header.style.background = "var(--bg)";
      });

      const headerLeft = document.createElement("span");
      headerLeft.style.cssText =
        "font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:0.5px;";
      headerLeft.textContent = `${isExpanded ? "\u25BC" : "\u25B6"} ${cat}`;
      header.appendChild(headerLeft);

      const headerRight = document.createElement("span");
      headerRight.style.cssText = "font-size:11px;color:var(--text-muted);";
      headerRight.textContent =
        activeCount > 0 ? `${activeCount}/${visibleEntries.length}` : `${visibleEntries.length}`;
      header.appendChild(headerRight);

      header.addEventListener("click", () => {
        if (expandedCats.has(cat)) {
          expandedCats.delete(cat);
        } else {
          expandedCats.add(cat);
        }
        renderList();
      });

      listEl.appendChild(header);

      if (!isExpanded) continue;

      // Indicator rows
      for (const entry of visibleEntries) {
        const isParamExpanded = expandedParams.has(entry.id);
        const row = createRow(
          entry,
          { isActive: instances.isActive(entry.id), isParamExpanded },
          {
            toggle: () => setPrimary(entry.id, !instances.isActive(entry.id)),
            add: () => {
              instances.addInstance(entry);
              render();
            },
            toggleParams: () => {
              if (isParamExpanded) expandedParams.delete(entry.id);
              else expandedParams.add(entry.id);
              renderList();
            },
          },
        );
        listEl.appendChild(row);
        if (entry.params.length > 0 && isParamExpanded) {
          // Keep the pill in the active bar in step with the fields
          listEl.appendChild(createParamBox(entry, instances, renderActiveBar));
        }
      }
    }

    if (!listEl.firstChild) {
      const empty = document.createElement("div");
      empty.style.cssText =
        "padding:12px;color:var(--text-muted);overflow-wrap:anywhere;border-bottom:1px solid var(--border);";
      empty.textContent = `No indicators match "${searchQuery}"`;
      listEl.appendChild(empty);
    }
  }

  function renderActiveBar() {
    const items: ActiveBarItem[] = [];

    // Primary instances first
    for (const id of instances.activeIds) {
      const entry = catalog.find((e) => e.id === id);
      if (!entry) continue;
      const editable = entry.params.find((p) => typeof p.default === "number");
      items.push({
        shortName: entry.shortName,
        params: instances.getParams(id),
        editableKey: editable?.key ?? null,
        onEdit: (newVal) => {
          // An invalid value leaves the indicator as it was; redraw the pill only
          if (editable && isValidParam(editable, newVal)) {
            instances.applyParam(entry, editable, newVal);
            renderList();
          }
          renderActiveBar();
        },
        onRemove: () => setPrimary(id, false),
      });
    }

    // Extra instances
    for (const extra of instances.extras()) {
      const entry = catalog.find((e) => e.id === extra.presetId);
      if (!entry) continue;
      const editable = entry.params.find((p) => typeof p.default === "number");
      items.push({
        shortName: entry.shortName,
        params: extra.params,
        editableKey: editable?.key ?? null,
        onEdit: (newVal) => {
          if (editable) instances.applyExtraParam(extra, editable, newVal);
          renderActiveBar();
        },
        onRemove: () => {
          instances.removeExtra(extra.snapshotName);
          renderActiveBar();
        },
      });
    }

    activeBar.render(items);
  }

  function render() {
    renderList();
    renderActiveBar();
  }

  /** Turn a row on or off. */
  function setPrimary(id: string, active: boolean) {
    instances.setPrimary(id, active);
    render();
  }

  // Search handler
  let searchTimer: ReturnType<typeof setTimeout>;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = searchInput.value.trim();
      renderList();
    }, 150);
  });

  // Initial render
  render();

  return {
    updateActive(ids: Set<string>) {
      instances.setActiveIds(ids);
      render();
    },
    setPrimaryActive(id, active) {
      if (instances.isActive(id) !== active) setPrimary(id, active);
    },
    addExtra(presetId, params) {
      const snapshotName = instances.addExtra(presetId, params);
      renderActiveBar();
      return snapshotName;
    },
    removeExtra(snapshotName) {
      instances.removeExtra(snapshotName);
      renderActiveBar();
    },
    getScrollSlot() {
      return scrollSlot;
    },
    isParamsOpen(id) {
      return expandedParams.has(id);
    },
    setParam(id, key, value) {
      const entry = catalog.find((e) => e.id === id);
      const schema = entry?.params.find((p) => p.key === key);
      if (!entry || !schema) return false;
      const applied = instances.applyParam(entry, schema, value);
      render();
      return applied;
    },
    refresh() {
      renderList();
    },
  };
}
