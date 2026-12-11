/**
 * Default Fibonacci extension ratios, shared by the `fibExtension` drawing
 * renderer and `addAutoFibExtension` so that a drawing without `levels` and
 * an auto-placed one show the same lines.
 *
 * These mirror the default `levels` of `fibonacciExtension` in `trendcraft`,
 * so a chart drawing and the indicator's output name the same targets. The
 * chart keeps no runtime dependency on `trendcraft`, so the list is repeated
 * here; a test checks it against the indicator's defaults.
 */
export const DEFAULT_FIB_EXTENSION_LEVELS = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];
