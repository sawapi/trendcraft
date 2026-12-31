import { resolve } from "node:path";
import { defineConfig } from "vite";

// Serves the built examples, each at /<example>/dist/: under a sub-path, as on
// GitHub Pages. "mpa": an example that is not built answers 404 instead of
// some other page.
export default defineConfig({
  appType: "mpa",
  build: { outDir: resolve(import.meta.dirname, "../../examples") },
  preview: { port: 5311, strictPort: true },
});
