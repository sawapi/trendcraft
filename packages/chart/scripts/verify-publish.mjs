#!/usr/bin/env node
/**
 * Publish gate: verify that every entry point listed in package.json#exports
 * resolves and loads with both import and require().
 *
 * Run after `pnpm build`. Hooked from `prepublishOnly`.
 *
 * Catches:
 *  - Missing dist/ artifact for an entry (stale exports map or broken build)
 *  - Entry that fails to evaluate (bad re-export, circular tree-shake)
 *  - Entry that require() cannot load, e.g. because of a top-level await
 *  - .d.ts file missing for any entry
 *  - Any listed entry that doesn't actually expose its advertised symbols
 */

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, "..");
const pkgJson = JSON.parse(readFileSync(resolve(pkgRoot, "package.json"), "utf8"));
const exportsMap = pkgJson.exports ?? {};
const require = createRequire(import.meta.url);

/** Expected top-level symbols per entry. Kept small on purpose — just enough to catch regressions. */
const EXPECTED_SYMBOLS = {
  ".": ["createChart", "connectIndicators", "defineIndicator", "DARK_THEME", "LIGHT_THEME"],
  "./headless": ["DataLayer", "TimeScale", "PriceScale", "introspect", "lttb"],
  "./presets": ["registerTrendCraftPresets"],
  "./themes": ["BLUE_ORANGE_DARK_THEME", "BLUE_ORANGE_LIGHT_THEME"],
  "./replay": ["createLiveSimulator"],
  "./react": ["TrendChart", "useTrendChart"],
  "./vue": ["TrendChart", "useTrendChart"],
};

const failures = [];
const pass = (msg) => console.log(`  ✓ ${msg}`);
const fail = (msg) => {
  console.log(`  ✗ ${msg}`);
  failures.push(msg);
};

async function verifyEntry(subpath, entry) {
  console.log(`\n[${subpath}]`);
  const file = resolve(pkgRoot, entry.default ?? "");

  // File existence
  for (const [what, path] of [
    ["types file", entry.types],
    ["module file", entry.default],
  ]) {
    if (path && existsSync(resolve(pkgRoot, path))) pass(`${what} exists (${path})`);
    else fail(`missing ${what}: ${path}`);
  }

  const expected = EXPECTED_SYMBOLS[subpath] ?? [];

  // React/Vue entries import their peer deps — skip runtime evaluation if they're not installed.
  const skipRuntime =
    (subpath === "./react" && !canRequire("react")) || (subpath === "./vue" && !canRequire("vue"));

  if (skipRuntime) {
    pass("skipping runtime eval (peer dep not installed; file checks above cover surface)");
    return;
  }

  if (!entry.default || !existsSync(file)) return;
  for (const [how, load] of [
    ["import", () => import(pathToFileURL(file).href)],
    ["require()", () => require(file)],
  ]) {
    try {
      const mod = await load();
      for (const sym of expected) {
        if (sym in mod) pass(`${how} gives ${sym}`);
        else fail(`${how}: missing symbol ${sym}`);
      }
    } catch (err) {
      fail(`${how} threw: ${err.message}`);
    }
  }
}

function canRequire(id) {
  try {
    require.resolve(id, { paths: [pkgRoot] });
    return true;
  } catch {
    return false;
  }
}

console.log(`Publish gate: @trendcraft/chart@${pkgJson.version}`);

for (const [subpath, entry] of Object.entries(exportsMap)) {
  if (typeof entry !== "object" || entry === null) continue;
  await verifyEntry(subpath, entry);
}

console.log();
if (failures.length > 0) {
  console.error(`FAILED: ${failures.length} issue(s) found. Fix before publishing.`);
  process.exit(1);
}
console.log(`OK: all ${Object.keys(exportsMap).length} entry points resolve correctly.`);
