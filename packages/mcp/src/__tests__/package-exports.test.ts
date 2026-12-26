/**
 * The package is ESM only. `require()` loads the same file, which Node.js
 * supports without a flag from 22.12, so an entry has no `import` / `require`
 * split: an `import` condition alone would make `require()` fail to resolve.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const pkg = JSON.parse(readFileSync(resolve(__dirname, "../../package.json"), "utf8")) as {
  type: string;
  main: string;
  types: string;
  exports: Record<string, Record<string, string>>;
  files: string[];
  engines: { node: string };
};

describe("package.json exports", () => {
  it.each(Object.entries(pkg.exports))("%s is one ESM file with its types", (_subpath, entry) => {
    expect(Object.keys(entry)).toEqual(["types", "default"]);
    expect(entry.types).toMatch(/\.d\.mts$/);
    expect(entry.default).toMatch(/\.js$/);
  });

  it("points main and types at the root entry", () => {
    expect(pkg.type).toBe("module");
    expect(pkg.main).toBe(pkg.exports["."].default);
    expect(pkg.types).toBe(pkg.exports["."].types);
  });

  it("requires a Node.js that can require() an ES module", () => {
    expect(pkg.engines.node).toBe(">=22.12.0");
  });

  it("leaves declaration maps out of the published files", () => {
    expect(pkg.files).toContain("!dist/**/*.d.*ts.map");
  });
});
