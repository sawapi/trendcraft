/**
 * React bindings for `@trendcraft/chart/sparkline`.
 *
 * @example
 * ```tsx
 * import { Sparkline, SparklineList } from '@trendcraft/chart/react/sparkline';
 *
 * <SparklineList hover>
 *   {tickers.map(t => (
 *     <Sparkline key={t.id} type="line" data={t.closes} width={80} height={30} />
 *   ))}
 * </SparklineList>
 * ```
 */
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  createSparkline,
  createSparklineGroup,
  type SparklineGroup,
  type SparklineHandle,
  type SparklineOptions,
} from "../src/sparkline";

export type {
  ColorSpec,
  HoverPayload,
  SparklineCandle,
  SparklineOptions,
} from "../src/sparkline";

type GroupContext = SparklineGroup | null;
const GroupCtx = createContext<GroupContext>(null);

export type SparklineListProps = {
  hover?: boolean | { format?: (d: import("../src/sparkline").HoverPayload) => string };
  style?: CSSProperties;
  className?: string;
  children?: ReactNode;
};

/**
 * Wrapper for many `Sparkline`s, which then share one tooltip and one mouse
 * listener. `hover` is read when it mounts.
 */
export function SparklineList({ hover = true, style, className, children }: SparklineListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [group, setGroup] = useState<SparklineGroup | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: hover changes not re-applied; remount to change.
  useEffect(() => {
    if (!containerRef.current) return;
    const g = createSparklineGroup({ container: containerRef.current, hover });
    setGroup(g);
    return () => {
      g.destroy();
      setGroup(null);
    };
  }, []);

  return (
    <div ref={containerRef} className={className} style={style}>
      <GroupCtx.Provider value={group}>{children}</GroupCtx.Provider>
    </div>
  );
}

export type SparklineProps = SparklineOptions & {
  width?: number;
  height?: number;
  style?: CSSProperties;
  className?: string;
};

/**
 * A small line or candle chart without axes, for tables and lists. Inside a
 * `SparklineList` it shares the list's tooltip.
 */
export function Sparkline({ width = 80, height = 30, style, className, ...opts }: SparklineProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<SparklineHandle | null>(null);
  const group = useContext(GroupCtx);

  // biome-ignore lint/correctness/useExhaustiveDependencies: opts handled by separate update effect below.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (group) {
      handleRef.current = group.add(canvas, opts as SparklineOptions);
    } else {
      handleRef.current = createSparkline(canvas, opts as SparklineOptions);
    }
    return () => {
      handleRef.current?.destroy();
      handleRef.current = null;
    };
  }, [group]);

  // `width`/`height` are deps too: the core owns the canvas bitmap (CSS px ×
  // DPR) and sizes it from the CSS box, so a size change only needs the box
  // resized (below) and a repaint, which `update()` does. Writing the props
  // onto the `width`/`height` attributes instead wiped the bitmap on every
  // change with nothing repainting it, and at DPR ≠ 1 fought the core over
  // the attribute value.
  // biome-ignore lint/correctness/useExhaustiveDependencies: granular opts deps; a full opts ref would over-trigger. React requires an array literal here, so keep this list in sync with SPARKLINE_OPTION_KEYS.
  useEffect(() => {
    handleRef.current?.update(opts as Partial<SparklineOptions>);
  }, [
    width,
    height,
    opts.type,
    opts.data,
    opts.color,
    opts.fill,
    opts.baseline,
    opts.maxCandles,
    opts.totalSlots,
    opts.session,
    opts.breakGap,
    opts.densityFallback,
    opts.colors,
    opts.hover,
  ]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ width, height, display: "inline-block", ...style }}
    />
  );
}
