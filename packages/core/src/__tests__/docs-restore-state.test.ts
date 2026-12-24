/**
 * Documented streaming indicator factories must restore the state they are
 * given.
 *
 * `createPipeline`, `createStreamingMtf` and the sessions pass each
 * indicator's saved state to its `create` when resuming from `fromState`.
 * A factory written as `create: () => createSma(...)` drops it, so the
 * indicator starts over after a restore. Examples get copied, so every code
 * fence in the docs, every fence in a JSDoc comment under `src/`, and the
 * quick-start examples must use the restoring form
 * (`create: (s) => createSma({ ... }, restoreState(s))`).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, "../..");

const DOC_FILES = [
  "docs/COOKBOOK.md",
  "docs/GUIDE.md",
  "docs/API.md",
  "docs/GUIDE.ja.md",
  "docs/API.ja.md",
  "docs/migration-0.7-to-0.8.md",
  "docs/migration-0.5-to-0.6.md",
  "README.md",
  "README.ja.md",
  "llms.txt",
  "llms-full.txt",
];
const QUICK_START_DIR = "examples/quick-start";

/**
 * An indicator factory that takes no argument and calls an incremental
 * `create*` function. Condition factories (`create: () => rsiBelow(30)`,
 * `create: () => conditions.goldenCross(5, 25)`) do not match.
 */
const DROPS_STATE_RE = /create:\s*\(\)\s*=>\s*(\w+\.)?create[A-Z]\w*\(/g;

type Source = { file: string; startLine: number; code: string };

/** Code fences in a Markdown or text file. */
function markdownFences(relFile: string): Source[] {
  const lines = readFileSync(path.join(pkgRoot, relFile), "utf8").split("\n");
  const out: Source[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*```/.test(lines[i])) continue;
    const start = i + 1;
    i++;
    while (i < lines.length && !/^\s*```/.test(lines[i])) i++;
    out.push({ file: relFile, startLine: start + 1, code: lines.slice(start, i).join("\n") });
  }
  return out;
}

/** Code fences inside JSDoc comments of a source file. */
function jsdocFences(relFile: string): Source[] {
  const lines = readFileSync(path.join(pkgRoot, relFile), "utf8").split("\n");
  const out: Source[] = [];
  const strip = (l: string) => l.replace(/^\s*\*\s?/, "");
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\*\s*```/.test(lines[i])) continue;
    const start = i + 1;
    i++;
    while (i < lines.length && !/^\s*\*\s*```/.test(lines[i])) i++;
    out.push({
      file: relFile,
      startLine: start + 1,
      code: lines.slice(start, i).map(strip).join("\n"),
    });
  }
  return out;
}

function sourceFiles(relDir: string): string[] {
  return readdirSync(path.join(pkgRoot, relDir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !f.split(path.sep).includes("__tests__"))
    .map((f) => path.join(relDir, f));
}

/** Every place where a documented factory drops the state it is given. */
function findStateDroppingFactories(sources: Source[]): string[] {
  const hits: string[] = [];
  for (const { file, startLine, code } of sources) {
    for (const m of code.matchAll(DROPS_STATE_RE)) {
      const line = startLine + code.slice(0, m.index).split("\n").length - 1;
      hits.push(`${file}:${line}  ${m[0]}`);
    }
  }
  return hits;
}

describe("documented streaming indicator factories restore their state", () => {
  it("the pattern matches the dropping form and nothing else", () => {
    const sample = (code: string) =>
      findStateDroppingFactories([{ file: "sample", startLine: 1, code }]).length;
    expect(sample("{ name: 'sma', create: () => createSma({ period: 20 }) }")).toBe(1);
    expect(sample("{ name: 'rsi', create: () =>\n  incremental.createRsi({ period: 14 }) }")).toBe(
      1,
    );
    expect(
      sample("{ name: 'sma', create: (s) => createSma({ period: 20 }, restoreState(s)) }"),
    ).toBe(0);
    expect(sample("{ name: 'gc', create: () => conditions.goldenCross(5, 25) }")).toBe(0);
    expect(sample("{ name: 'dip', create: () => rsiBelow(30) }")).toBe(0);
  });

  it("no doc fence, JSDoc fence or quick-start example drops the state", () => {
    const sources = [
      ...DOC_FILES.flatMap(markdownFences),
      ...sourceFiles("src").flatMap(jsdocFences),
      ...sourceFiles(QUICK_START_DIR).map((file) => ({
        file,
        startLine: 1,
        code: readFileSync(path.join(pkgRoot, file), "utf8"),
      })),
    ];
    expect(sources.length).toBeGreaterThan(500);
    const hits = findStateDroppingFactories(sources);
    expect(
      hits,
      `Write factories as create: (s) => createX({ ... }, restoreState(s)):\n${hits.join("\n")}`,
    ).toEqual([]);
  });
});
