// @vitest-environment node
/**
 * Generated-declarations JSDoc harness.
 *
 * Editors show the JSDoc that ships in the package's `.d.ts` files, and a
 * function's JSDoc is the comment directly before its declaration. A private
 * helper inserted between a public function's JSDoc and the function takes
 * the comment over, and the public function ships without docs.
 * Source tests, `tsc` and the build all pass, and a check that compares the
 * source with the declarations misses it too, because the source still holds
 * the comment.
 *
 * So this checks the build output itself: every exported function declaration
 * in `dist/**\/*.d.mts` has a JSDoc comment. An overload group counts as
 * documented when one of its signatures has one, since TypeScript emits the
 * JSDoc on the signature it was written on and editors show it for the whole
 * group. The `.d.cts` files are generated from the same declarations, so only
 * the `.d.mts` side is read.
 *
 * Exceptions go in ALLOWLIST with the reason. An entry that is documented or
 * gone fails the run too, so the list only holds what still needs it.
 *
 * Needs `pnpm build` first. Without `dist` the check is skipped locally, and
 * fails when `CI` is set, since CI builds before it tests.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(here, "../../dist");

/**
 * Exported functions allowed to ship without JSDoc, keyed
 * `<path under dist> :: <name>`.
 */
const ALLOWLIST: Record<string, string> = {
  "src/analysis/edge-analysis-types.d.mts :: getPercentBucket":
    "internal bucketing helper of analyzeEdge; exported only for edge-analysis.ts and not reachable from any package entry",
  "src/analysis/edge-analysis-types.d.mts :: getHoldingPeriodLabel":
    "internal bucketing helper of analyzeEdge; exported only for edge-analysis.ts and not reachable from any package entry",
};

const inCI = Boolean(process.env.CI) && process.env.CI !== "false";
const hasDist = fs.existsSync(DIST);

function declarationFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return declarationFiles(full);
    return entry.name.endsWith(".d.mts") ? [full] : [];
  });
}

function isExported(node: ts.FunctionDeclaration): boolean {
  return node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
}

/** Whether a `/** ... *\/` comment directly precedes the node. */
function hasJsDoc(text: string, node: ts.Node): boolean {
  const comments = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
  return comments.some(
    (c) =>
      c.kind === ts.SyntaxKind.MultiLineCommentTrivia && /^\/\*\*(?!\/)/.test(text.slice(c.pos)),
  );
}

/**
 * Every exported function in the declarations, keyed
 * `<path under dist> :: <name>`, mapped to whether any of its signatures
 * carries JSDoc.
 */
function exportedFunctions(): Map<string, boolean> {
  const documented = new Map<string, boolean>();
  for (const file of declarationFiles(DIST)) {
    const text = fs.readFileSync(file, "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const rel = path.relative(DIST, file).split(path.sep).join("/");
    for (const statement of source.statements) {
      if (!ts.isFunctionDeclaration(statement) || !statement.name || !isExported(statement)) {
        continue;
      }
      const key = `${rel} :: ${statement.name.text}`;
      documented.set(key, (documented.get(key) ?? false) || hasJsDoc(text, statement));
    }
  }
  return documented;
}

describe("generated declarations keep the JSDoc of exported functions", () => {
  it.runIf(!hasDist)("needs packages/core/dist (run `pnpm build` first)", (ctx) => {
    if (inCI) {
      expect.fail("packages/core/dist is missing: CI must run `pnpm build` before `pnpm test`");
    }
    ctx.skip();
  });

  describe.runIf(hasDist)("dist/**/*.d.mts", () => {
    const functions = hasDist ? exportedFunctions() : new Map<string, boolean>();

    it("finds the exported functions", () => {
      // Guards against a layout change that leaves nothing to check.
      expect(functions.size).toBeGreaterThan(500);
    });

    it("documents every exported function", () => {
      const undocumented = [...functions]
        .filter(([key, documented]) => !documented && !(key in ALLOWLIST))
        .map(([key]) => key);
      // A function listed here lost its JSDoc in the build. Usually something
      // (a helper, an import) sits between the comment and the function in the
      // source: move it above the comment. Otherwise write the JSDoc. This
      // reads the last build, so rebuild before running it again.
      expect(undocumented).toEqual([]);
    });

    it("keeps no stale allowlist entries", () => {
      const stale = Object.keys(ALLOWLIST).filter((key) => functions.get(key) !== false);
      // Documented or no longer exported: remove the entry.
      expect(stale).toEqual([]);
    });
  });
});
