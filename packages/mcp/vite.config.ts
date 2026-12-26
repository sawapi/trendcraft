/// <reference types="vitest/config" />
import { resolve } from "node:path";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";
import { esmDts } from "../../scripts/dts-options";

export default defineConfig({
  build: {
    target: "node22",
    lib: {
      entry: {
        index: resolve(__dirname, "src/index.ts"),
        "bin/trendcraft-mcp": resolve(__dirname, "src/bin/trendcraft-mcp.ts"),
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    // No source maps: they are not published, and a sourceMappingURL comment
    // pointing at a missing .map makes some tools warn.
    sourcemap: false,
    minify: false,
    rollupOptions: {
      external: [
        /^node:/,
        "@modelcontextprotocol/sdk",
        /^@modelcontextprotocol\/sdk\//,
        "trendcraft",
        /^trendcraft\//,
        "zod",
      ],
      output: {
        banner: (chunk) =>
          chunk.fileName.startsWith("bin/") ? "#!/usr/bin/env node" : "",
      },
    },
  },
  plugins: [
    dts({
      ...esmDts,
      insertTypesEntry: true,
      exclude: ["**/__tests__/**"],
    }),
  ],
  test: {
    globals: true,
    environment: "node",
  },
});
