// @vitest-environment node
/**
 * The build shortens internal names (`scripts/short-internals.ts`) by plain
 * text, so this checks what that relies on: names that users can see are kept,
 * and no string holds an internal name.
 *
 * The check against the declarations needs `pnpm build` first. Without `dist`
 * it is skipped locally, and fails when `CI` is set.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  INTERNAL_NAME,
  KEPT_NAMES,
  shorten,
  shortNames,
  sourceFiles,
} from "../../scripts/short-internals";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const inCI = Boolean(process.env.CI) && process.env.CI !== "false";
const hasDist = fs.existsSync(path.join(pkgRoot, "dist"));
const sources = sourceFiles(pkgRoot).map((file) => [file, fs.readFileSync(file, "utf8")] as const);

const isInternal = (name: string) => name.match(INTERNAL_NAME)?.[0] === name;

/**
 * Internal names that a declaration file shows: members that are not private,
 * and top-level names. Parameter names are left out, as callers never use them.
 */
function visibleInternalNames(file: string, code: string): string[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.ESNext, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    const named = (ts.isTypeElement(node) ||
      ts.isClassElement(node) ||
      ts.isVariableDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isEnumMember(node) ||
      ts.isExportSpecifier(node)) as boolean;
    const name = named ? (node as ts.NamedDeclaration).name : undefined;
    const isPrivate =
      ts.canHaveModifiers(node) &&
      ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.PrivateKeyword);
    if (name && !isPrivate && (ts.isIdentifier(name) || ts.isStringLiteral(name))) {
      if (isInternal(name.text)) found.push(name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Strings, template text, JSX text and regular expressions that hold an internal name. */
function textWithInternalNames(file: string, code: string): string[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.ESNext, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isLiteralExpression(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) &&
      node.text.match(INTERNAL_NAME)
    ) {
      found.push(`${path.relative(pkgRoot, file)}: ${node.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("shortened internal names", () => {
  it("gives every internal name its own short name", () => {
    const names = shortNames(sources.map(([, code]) => code));
    expect(names.size).toBeGreaterThan(100);
    const short = [...names.values()];
    expect(new Set(short).size).toBe(short.length);
    for (const name of short) {
      expect(name).toMatch(/^\$_[A-Za-z]{1,3}$/);
      expect(KEPT_NAMES.has(name)).toBe(false);
    }
    for (const kept of KEPT_NAMES) expect(names.has(kept)).toBe(false);
  });

  it("renames whole identifiers only, and leaves the kept names", () => {
    const code = "this._data.x_data + __data + a$_data + this._dataVersion + { _data }._dataLen";
    const names = shortNames([code, "_data"]);
    expect(shorten(code, names)).toBe(
      "this.$_a.x_data + __data + a$_data + this._dataVersion + { $_a }.$_b",
    );
  });

  it("does not run out of short names", () => {
    const many = Array.from({ length: 3000 }, (_, i) => `_name${i}`);
    expect(new Set(shortNames(many).values()).size).toBe(3000);
  });

  it("finds no internal name in text, where the build would change it", () => {
    expect(textWithInternalNames("x.ts", 'f("a _data", `b _data`, /_data/)')).toHaveLength(3);
    expect(sources.flatMap(([file, code]) => textWithInternalNames(file, code))).toEqual([]);
  });

  it.runIf(!hasDist)("needs packages/chart/dist (run `pnpm build` first)", (ctx) => {
    if (inCI) {
      expect.fail("packages/chart/dist is missing: CI must run `pnpm build` before `pnpm test`");
    }
    ctx.skip();
  });

  it("sees members, static and protected ones, and exports, but not private ones", () => {
    const code = `
      export declare class A { private _no; static _s: 1; protected _p(): void; get _g(): 1 }
      export type T = { a?: Record<string, { _deep: 1 }> };
      export declare function _f(_param: 1): void;
      declare const x: 1; export { x as _x };`;
    expect(visibleInternalNames("x.d.mts", code)).toEqual(["_s", "_p", "_g", "_deep", "_f", "_x"]);
  });

  it.runIf(hasDist)("keeps exactly the internal names that the declarations show", () => {
    // Add a name that is missing from KEPT_NAMES, or make the member private.
    // This reads the last build: rebuild first.
    const dist = path.join(pkgRoot, "dist");
    const files = fs
      .readdirSync(dist, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".d.mts"));
    expect(files.length).toBeGreaterThan(100);
    const names = files.flatMap((file) =>
      visibleInternalNames(file, fs.readFileSync(path.join(dist, file), "utf8")),
    );
    expect([...new Set(names)].sort()).toEqual([...KEPT_NAMES].sort());
  });
});
