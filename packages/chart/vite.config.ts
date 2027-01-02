/// <reference types="vitest/config" />
import { resolve } from "node:path";
import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import dts from "vite-plugin-dts";
import { esmDts } from "../../scripts/dts-options";
import { shortInternals } from "./scripts/short-internals";

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: resolve(__dirname, "src/index.ts"),
        headless: resolve(__dirname, "src/headless.ts"),
        presets: resolve(__dirname, "src/presets.ts"),
        themes: resolve(__dirname, "src/themes.ts"),
        sparkline: resolve(__dirname, "src/sparkline/index.ts"),
        replay: resolve(__dirname, "src/replay.ts"),
        features: resolve(__dirname, "src/features/index.ts"),
        "react/index": resolve(__dirname, "react/index.ts"),
        "react/TrendChart": resolve(__dirname, "react/TrendChart.tsx"),
        "react/useTrendChart": resolve(__dirname, "react/useTrendChart.ts"),
        "react/sparkline": resolve(__dirname, "react/sparkline.tsx"),
        "vue/index": resolve(__dirname, "vue/index.ts"),
        "vue/TrendChart": resolve(__dirname, "vue/TrendChart.ts"),
        "vue/useTrendChart": resolve(__dirname, "vue/useTrendChart.ts"),
        "vue/sparkline": resolve(__dirname, "vue/sparkline.ts"),
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    // No source maps: they are not published, and a sourceMappingURL comment
    // pointing at a missing .map makes some tools warn.
    sourcemap: false,
    minify: "esbuild",
    rollupOptions: {
      external: ["trendcraft", "react", "react/jsx-runtime", "vue"],
    },
  },
  plugins: [
    shortInternals(__dirname),
    dts({
      ...esmDts,
      insertTypesEntry: true,
      exclude: ["**/__tests__/**", "**/*.test.*"],
    }),
  ],
  test: {
    globals: true,
    environment: "node",
    include: [
      "src/**/*.test.{ts,tsx}",
      "react/**/*.test.{ts,tsx}",
      "vue/**/*.test.{ts,tsx}",
    ],
    // CI runs the timing tests alone in their own step (`pnpm test:perf`),
    // away from the other test files that share the runner's CPUs.
    exclude:
      process.env.SKIP_PERF_TESTS === "1"
        ? [...configDefaults.exclude, "src/__tests__/performance.test.ts"]
        : configDefaults.exclude,
  },
});
