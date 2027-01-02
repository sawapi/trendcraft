/**
 * Build step that gives internal names a short form in the published files.
 *
 * Names with a leading underscore are internal. Minifiers keep property names,
 * so these would reach users in full; here each becomes `$_a`, `$_b`, … in every
 * output file alike. The `$` keeps them clear of a field such as `_h` in a
 * user's subclass of an exported class. They stay ordinary properties: a chart held in a Vue
 * `ref()` is a proxy, which cannot read `#private` fields.
 *
 * The source, its type declarations and the tests keep the full names.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";

/**
 * Internal names on exported types (`InternalSeries`), which plugin authors
 * read, so they stay as written. `short-internals.test.ts` checks this list
 * against the built declarations.
 */
export const KEPT_NAMES: ReadonlySet<string> = new Set([
  "_channels",
  "_channelsFuture",
  "_channelsLen",
  "_dataVersion",
  "_future",
  "_lineColors",
  "_rule",
]);

/** An identifier with one leading underscore. */
export const INTERNAL_NAME = /(?<![\w$])_[A-Za-z][\w$]*/g;

const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** 0 → `$_a`, 51 → `$_Z`, 52 → `$_aa`, … */
function shortName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / LETTERS.length)) {
    name = LETTERS[(n - 1) % LETTERS.length] + name;
  }
  return `$_${name}`;
}

/** Internal names in `sources` to their short form, the most used first. */
export function shortNames(sources: Iterable<string>): Map<string, string> {
  const uses = new Map<string, number>();
  for (const code of sources) {
    for (const [name] of code.matchAll(INTERNAL_NAME)) {
      if (!KEPT_NAMES.has(name)) uses.set(name, (uses.get(name) ?? 0) + 1);
    }
  }
  // Ties go by name, so the same source always gives the same files.
  const order = [...uses].sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1));
  return new Map(order.map(([name], i) => [name, shortName(i)]));
}

export function shorten(code: string, names: ReadonlyMap<string, string>): string {
  return code.replace(INTERNAL_NAME, (name) => names.get(name) ?? name);
}

/** The source files that go into the build. */
export function sourceFiles(root: string): string[] {
  return ["src", "react", "vue"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes("__tests__"))
      .map((file) => resolve(root, dir, file)),
  );
}

export function shortInternals(root: string): Plugin {
  let names = new Map<string, string>();
  let files = new Set<string>();
  return {
    name: "short-internals",
    apply: "build",
    enforce: "pre",
    buildStart() {
      files = new Set(sourceFiles(root));
      names = shortNames([...files].map((file) => readFileSync(file, "utf8")));
    },
    transform(code, id) {
      // No source map: the build does not write any.
      return files.has(resolve(id)) ? { code: shorten(code, names), map: null } : null;
    },
  };
}
