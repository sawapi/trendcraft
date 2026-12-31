// @vitest-environment node
/**
 * Generated-declarations JSDoc harness for @trendcraft/chart.
 *
 * Editors show the JSDoc that directly precedes a declaration in the
 * package's `.d.mts` files. A description that sits only at the top of the
 * module, or that a helper inserted in between has taken over, does not
 * reach users, and neither `tsc` nor the build notices.
 *
 * So this checks the build output: every function and component exported
 * from an entry in `package.json#exports` has a description, and no tag that
 * JSDoc does not know: an unquoted `@trendcraft/chart` in a sentence starts
 * one, and editors cut the description off there. Functions that no entry
 * exports are not checked. Neither are classes, types and constants.
 *
 * Needs `pnpm build` first. Without `dist` the check is skipped locally, and
 * fails when `CI` is set, since CI builds before it tests.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const inCI = Boolean(process.env.CI) && process.env.CI !== "false";
const hasDist = fs.existsSync(path.join(pkgRoot, "dist"));

/** Entry name to its declaration file, from `package.json#exports`. */
function entries(): [name: string, file: string][] {
  const { exports } = JSON.parse(fs.readFileSync(path.join(pkgRoot, "package.json"), "utf8"));
  return Object.entries(exports as Record<string, { types: string }>).map(([name, { types }]) => [
    name,
    path.join(pkgRoot, types),
  ]);
}

/** Tags the descriptions may use. Add to it when a new one is meant as a tag. */
const TAGS = new Set(["default", "deprecated", "example", "param", "returns", "see", "template"]);

type Description = { text: string; unknownTags: string[] };

/** Every exported function or component, keyed `<entry> :: <name>`, to its description. */
function descriptions(): Map<string, Description> {
  const files = entries();
  const program = ts.createProgram(
    files.map(([, file]) => file),
    {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ESNext,
      skipLibCheck: true,
      strict: true,
      types: [],
    },
  );
  const checker = program.getTypeChecker();
  const found = new Map<string, Description>();
  for (const [entry, file] of files) {
    const source = program.getSourceFile(file);
    const module = source && checker.getSymbolAtLocation(source);
    if (!module) throw new Error(`no declarations for the entry "${entry}" at ${file}`);
    for (const exported of checker.getExportsOfModule(module)) {
      const symbol =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      if (!(symbol.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Variable))) continue;
      // A React component is callable; a Vue one has a construct signature.
      const type = checker.getTypeOfSymbol(symbol);
      if (type.getCallSignatures().length + type.getConstructSignatures().length === 0) continue;
      const text = ts.displayPartsToString(symbol.getDocumentationComment(checker));
      const tags = symbol.getJsDocTags(checker).map((tag) => tag.name);
      found.set(`${entry} :: ${exported.name}`, {
        text: text.trim(),
        unknownTags: tags.filter((name) => !TAGS.has(name)),
      });
    }
  }
  return found;
}

describe("generated declarations describe the exported functions", () => {
  it.runIf(!hasDist)("needs packages/chart/dist (run `pnpm build` first)", (ctx) => {
    if (inCI) {
      expect.fail("packages/chart/dist is missing: CI must run `pnpm build` before `pnpm test`");
    }
    ctx.skip();
  });

  it.runIf(hasDist)(
    "documents every function and component of every entry",
    () => {
      const found = descriptions();
      // Guards against a change that leaves nothing to check. The wrappers are
      // the ones whose types come from react and vue.
      expect(found.size).toBeGreaterThan(60);
      for (const wrapper of ["react", "vue"]) {
        expect([...found.keys()]).toContain(`./${wrapper} :: TrendChart`);
        expect([...found.keys()]).toContain(`./${wrapper}/sparkline :: Sparkline`);
      }
      // Write the JSDoc directly before each function listed here, or move
      // what sits between the two. This reads the last build: rebuild first.
      const undocumented = [...found].filter(([, d]) => d.text === "").map(([key]) => key);
      expect(undocumented).toEqual([]);
      // Put the `@` in backticks, or reword.
      const cutOff = [...found]
        .filter(([, d]) => d.unknownTags.length > 0)
        .map(([key, d]) => `${key}: @${d.unknownTags.join(", @")}`);
      expect(cutOff).toEqual([]);
    },
    30_000,
  );
});
