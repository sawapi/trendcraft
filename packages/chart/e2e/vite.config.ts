import { resolve } from "node:path";
import { defineConfig } from "vite";

const dist = resolve(import.meta.dirname, "../dist");

// Serves the e2e fixture page straight from package source, or with USE_DIST=1
// from the built files that users get.
export default defineConfig({
  root: resolve(import.meta.dirname, "fixture"),
  resolve: {
    alias:
      process.env.USE_DIST === "1"
        ? [
            { find: "../../src/index", replacement: `${dist}/index.js` },
            { find: "../../src/sparkline", replacement: `${dist}/sparkline.js` },
          ]
        : [],
  },
  server: { port: 5310, strictPort: true },
});
