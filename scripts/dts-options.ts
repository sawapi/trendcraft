/**
 * vite-plugin-dts options shared by the published packages.
 *
 * The packages are ESM only. Their declarations are .d.mts files with .mjs on
 * every relative specifier, which TypeScript's node16, nodenext and bundler
 * resolution can all follow; extensionless imports leave node16 and nodenext
 * users with `any`.
 */

/** Matches a bare directory specifier: '.', '..', '../..', ... */
const DIR_SPECIFIER = /(\bimport\(|\bfrom )(['"])(\.{1,2}(?:\/\.\.)*)\2/g;

// Typed here rather than with vite-plugin-dts's PluginOptions: this file sits
// outside the packages, where that dependency does not resolve.
export const esmDts = {
  // Declaration maps are not published, so emitting them only leaves
  // sourceMappingURL comments that point at missing .map files.
  compilerOptions: { declarationMap: false },
  outDirs: [{ dir: "dist", moduleFormat: "esm" as const }],
  // The plugin adds .mjs to relative specifiers but leaves a bare directory
  // specifier, such as the `import('..')` TypeScript writes for an inferred
  // type, which node16/nodenext resolution cannot follow.
  beforeWriteFile: (filePath: string, content: string) => ({
    filePath,
    content: content.replace(
      DIR_SPECIFIER,
      (_m: string, head: string, q: string, dir: string) => `${head}${q}${dir}/index.mjs${q}`,
    ),
  }),
};
