import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * Smoke tests of the built examples (`pnpm test:examples`). Apart from the
 * e2e suite, because they need every example installed and built first; see
 * e2e/README.md.
 */
export default defineConfig({
  ...base,
  testDir: "./e2e/examples",
  // Each run empties its output folder, so sharing one would break an e2e run
  // that is still going.
  outputDir: "./e2e/examples/test-results",
  use: {
    ...base.use,
    baseURL: "http://localhost:5311",
    // The tests compare the canvas before and after. Chrome moves a canvas
    // that is read back from the GPU to the CPU, which draws edges slightly
    // differently; drawing on the CPU from the start keeps them the same.
    launchOptions: { args: ["--disable-accelerated-2d-canvas"] },
  },
  webServer: {
    command:
      "node ./node_modules/vite/bin/vite.js preview --config e2e/examples/vite.config.ts",
    // Any answer will do: an example that is missing fails its own test.
    port: 5311,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
