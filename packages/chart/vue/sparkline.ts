/**
 * Vue bindings for `@trendcraft/chart/sparkline`.
 *
 * @example
 * ```vue
 * <script setup>
 * import { Sparkline, SparklineList } from '@trendcraft/chart/vue/sparkline';
 * </script>
 *
 * <template>
 *   <SparklineList :hover="true">
 *     <Sparkline v-for="t in tickers" :key="t.id" type="line" :data="t.closes" />
 *   </SparklineList>
 * </template>
 * ```
 */
import {
  defineComponent,
  h,
  type InjectionKey,
  inject,
  onBeforeUnmount,
  onMounted,
  type PropType,
  provide,
  ref,
  type ShallowRef,
  shallowRef,
  watch,
} from "vue";
import {
  type ColorSpec,
  createSparkline,
  createSparklineGroup,
  type HoverPayload,
  SPARKLINE_OPTION_KEYS,
  type SparklineCandle,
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

const GROUP_KEY: InjectionKey<ShallowRef<SparklineGroup | null>> = Symbol("tc-sparkline-group");

/**
 * Wrapper for many `Sparkline`s, which then share one tooltip and one mouse
 * listener. `hover` is read when it mounts.
 */
export const SparklineList = defineComponent({
  name: "SparklineList",
  props: {
    hover: {
      type: [Boolean, Object] as PropType<boolean | { format?: (d: HoverPayload) => string }>,
      default: true,
    },
  },
  setup(props, { slots }) {
    const containerRef = ref<HTMLDivElement | null>(null);
    const groupRef = shallowRef<SparklineGroup | null>(null);
    provide(GROUP_KEY, groupRef);

    onMounted(() => {
      if (!containerRef.value) return;
      groupRef.value = createSparklineGroup({
        container: containerRef.value,
        hover: props.hover,
      });
    });

    onBeforeUnmount(() => {
      groupRef.value?.destroy();
      groupRef.value = null;
    });

    return () => h("div", { ref: containerRef as unknown as string }, slots.default?.());
  },
});

/**
 * A small line or candle chart without axes, for tables and lists. Inside a
 * `SparklineList` it shares the list's tooltip.
 */
export const Sparkline = defineComponent({
  name: "Sparkline",
  props: {
    type: {
      type: String as PropType<"line" | "candle">,
      required: true,
    },
    data: {
      type: Array as PropType<number[] | SparklineCandle[]>,
      required: true,
    },
    color: { type: Object as PropType<ColorSpec>, default: undefined },
    fill: { type: Boolean, default: true },
    baseline: {
      type: [String, Number, Boolean] as PropType<"auto" | number | false>,
      default: "auto",
    },
    // No default here: the core owns it, and it is not a constant — a
    // `session` chart has no default cap because the session window, not a bar
    // count, sets the visible range. Restating 60 made every Vue sparkline pass
    // it explicitly, so the core could never apply the session rule.
    maxCandles: { type: Number, default: undefined },
    totalSlots: { type: Number, default: undefined },
    session: {
      type: Object as PropType<NonNullable<SparklineOptions["session"]>>,
      default: undefined,
    },
    breakGap: {
      type: [String, Number] as PropType<NonNullable<SparklineOptions["breakGap"]>>,
      default: undefined,
    },
    colors: {
      type: Object as PropType<NonNullable<SparklineOptions["colors"]>>,
      default: undefined,
    },
    densityFallback: { type: Boolean, default: true },
    hover: { type: Boolean, default: true },
    width: { type: Number, default: 80 },
    height: { type: Number, default: 30 },
  },
  setup(props) {
    const canvasRef = ref<HTMLCanvasElement | null>(null);
    const handleRef = shallowRef<SparklineHandle | null>(null);
    const groupRef = inject(GROUP_KEY, null);

    const buildOpts = (): SparklineOptions => {
      const out: Record<string, unknown> = {};
      for (const k of SPARKLINE_OPTION_KEYS) {
        out[k] = (props as Record<string, unknown>)[k];
      }
      return out as SparklineOptions;
    };

    /** Track which mode the current handle was attached in, so we can detect
     *  the standalone→group transition (children mount before parent's onMounted
     *  inside <SparklineList>, so the first attach falls back to standalone). */
    let attachedMode: "standalone" | "group" | null = null;

    const attach = () => {
      if (!canvasRef.value) return;
      handleRef.value?.destroy();
      const opts = buildOpts();
      const group = groupRef?.value ?? null;
      if (group) {
        handleRef.value = group.add(canvasRef.value, opts);
        attachedMode = "group";
      } else {
        handleRef.value = createSparkline(canvasRef.value, opts);
        attachedMode = "standalone";
      }
    };

    onMounted(attach);

    // When the parent's <SparklineList> creates the shared group after our
    // initial mount, re-attach so we use delegated hover instead of our own
    // standalone tooltip.
    if (groupRef) {
      watch(
        () => groupRef.value,
        (g) => {
          if (!canvasRef.value) return;
          if (g && attachedMode !== "group") attach();
          else if (!g && attachedMode === "group") attach();
        },
      );
    }

    // `width`/`height` are sources too: the core owns the canvas bitmap (CSS
    // px × DPR) and sizes it from the CSS box, so a size change only needs the
    // box patched and a repaint. `flush: "post"` runs the repaint after the
    // DOM patch, so it measures the new box rather than the old one. Writing
    // the props onto the `width`/`height` attributes instead wiped the bitmap
    // on every change with nothing repainting it, and at DPR ≠ 1 fought the
    // core over the attribute value.
    watch(
      [
        ...SPARKLINE_OPTION_KEYS.map((k) => () => (props as Record<string, unknown>)[k]),
        () => props.width,
        () => props.height,
      ],
      () => handleRef.value?.update(buildOpts()),
      { flush: "post" },
    );

    onBeforeUnmount(() => {
      handleRef.value?.destroy();
      handleRef.value = null;
    });

    return () =>
      h("canvas", {
        ref: canvasRef as unknown as string,
        style: {
          width: `${props.width}px`,
          height: `${props.height}px`,
          display: "inline-block",
        },
      });
  },
});
