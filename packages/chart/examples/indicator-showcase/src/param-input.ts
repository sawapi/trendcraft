/**
 * Helpers for indicator parameters: the number inputs, the check that keeps
 * an out-of-range value from reaching the indicator, and the params to try
 * for a "+" copy.
 */
import type { ParamSchema } from "trendcraft";

/**
 * Whether `value` is acceptable for a parameter: a finite number within the
 * schema's min / max, and a whole number when the step is whole (periods).
 * An out-of-range period made the indicator throw or draw nothing.
 */
export function isValidParam(p: ParamSchema, value: number): boolean {
  if (!Number.isFinite(value)) return false;
  if (p.min !== undefined && value < p.min) return false;
  if (p.max !== undefined && value > p.max) return false;
  if (p.step !== undefined && Number.isInteger(p.step) && !Number.isInteger(value)) return false;
  return true;
}

/** A number input for `p`, with the schema's min / max / step. */
export function createParamInput(p: ParamSchema, value: number): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "number";
  input.value = String(value);
  if (p.min !== undefined) input.min = String(p.min);
  if (p.max !== undefined) input.max = String(p.max);
  if (p.step !== undefined) input.step = String(p.step);
  input.style.cssText =
    "width:70px;padding:4px 6px;background:var(--surface-2);border:1px solid var(--border);border-radius:4px;color:var(--text);font-size:12px;text-align:right;outline:none;";
  input.addEventListener("focus", () => {
    input.style.borderColor = "var(--accent)";
  });
  input.addEventListener("blur", () => {
    input.style.borderColor = "var(--border)";
  });
  return input;
}

/**
 * Values to try in place of `start`, going up to the maximum and then down to
 * the minimum: by half and by a third each time, or `fine`, a step at a time.
 */
function* otherValues(p: ParamSchema, start: number, fine: boolean): Generator<number> {
  const step = p.step ?? 1;
  const min = p.min ?? step;
  const max = p.max ?? Number.POSITIVE_INFINITY;
  // Adding steps such as 0.02 leaves digits like 0.12000000000000001
  const tidy = (value: number) => Number(value.toPrecision(12));
  const jump = (size: number) => (fine ? step : Math.max(step, Math.round(size)));
  let up = start;
  for (let i = 0; i < 50; i++) {
    up = tidy(up + jump(up / 2));
    if (up > max) break;
    yield up;
  }
  let down = start;
  for (let i = 0; i < 50; i++) {
    down = tidy(down - jump(down / 3));
    if (down < min) break;
    yield down;
  }
}

/**
 * Params to try for a "+" copy, best first: those given, then the same with
 * one parameter changed, starting with the first. Those an instance already
 * has are left out. The indicator can still reject some (a fast period not
 * below the slow one), so the caller takes the first that it accepts.
 */
export function* copyParams(
  schemas: readonly ParamSchema[],
  params: Record<string, unknown>,
  isUsed: (params: Record<string, unknown>) => boolean,
): Generator<Record<string, unknown>> {
  if (!isUsed(params)) yield params;
  for (const fine of [false, true]) {
    for (const schema of schemas) {
      const start = Number(params[schema.key] ?? schema.default);
      for (const value of otherValues(schema, start, fine)) {
        const candidate = { ...params, [schema.key]: value };
        if (!isUsed(candidate)) yield candidate;
      }
    }
  }
}
