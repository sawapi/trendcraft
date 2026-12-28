/**
 * Containing and reporting a series renderer or primitive that throws.
 */

import type { ChartErrorPayload } from "../core/types";
import type { RenderContext } from "./render-pipeline";

/** Sources already warned about, per chart (each has its own registry) */
const _warned = new WeakMap<object, Set<string>>();

/**
 * Emit the `error` event for a throwing plugin, and warn in the console the
 * first time: it throws again on every frame, and without a listener nothing
 * else would tell why it is not drawn.
 */
export function reportRenderError(rc: RenderContext, source: string, error: unknown): void {
  const payload = renderError(source, error);
  const warned = _warned.get(rc.rendererRegistry) ?? new Set();
  _warned.set(rc.rendererRegistry, warned);
  if (!warned.has(source)) {
    warned.add(source);
    if (typeof console !== "undefined") console.warn(`[@trendcraft/chart] ${payload.message}`);
  }
  rc.emit("error", payload);
}

/**
 * The `error` payload for a renderer or primitive that threw mid-frame:
 * `source` names it (`series:<id>` / `primitive:<name>`), and `detail` keeps
 * the source and the thrown value.
 */
function renderError(source: string, error: unknown): ChartErrorPayload {
  return {
    message: describeRenderError(source, error),
    code: "RENDER_ERROR",
    detail: { source, error },
  };
}

/**
 * Total: this runs inside the catch that contains a throwing plugin, and
 * describing the thrown value can itself throw (String() of a null-prototype
 * object, a throwing toString or `message` getter, a revoked Proxy), so the
 * whole message is built inside the try.
 */
function describeRenderError(source: string, error: unknown): string {
  try {
    const reason = error instanceof Error ? error.message : error;
    return `${source} threw while rendering: ${String(reason)}`;
  } catch {
    return `${source} threw while rendering a value that cannot be described`;
  }
}
