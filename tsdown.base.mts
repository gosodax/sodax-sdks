import type { Rolldown, UserConfig } from 'tsdown';

/**
 * near-api-js imports the `.js` paths of `@noble/*` 2.x. Its bundled code runs on the 1.x copy the package declares,
 * which has the same paths without the suffix.
 */
const nobleWithoutSuffix: Rolldown.Plugin = {
  name: 'noble-without-suffix',
  resolveId: {
    order: 'pre',
    handler(id, importer) {
      const path = /^(@noble\/(?:curves|hashes)\/.+)\.js$/.exec(id)?.[1];
      if (path && importer?.includes('near-api-js')) return { id: path, external: true };
    },
  },
};

/** Options every published package shares. Each package adds its entries and the dependencies it bundles. */
export const sharedOptions = {
  format: 'esm',
  platform: 'neutral', // Supports both node and browser.
  target: 'es2023',
  sourcemap: !process.env.CI, // On for local debug builds, off in CI, which publishes.
  outExtensions: () => ({ js: '.mjs', dts: '.d.ts' }),
  // TypeScript 7 writes the declarations. The packages' own `typescript` is version 6, for tools that need its API.
  dts: { generator: 'tsgo', sourcemap: false, tsgo: { moduleUrl: import.meta.resolve('@typescript/native') } },
  // near-api-js brings in borsh, which has no side effects but does not say so.
  treeshake: { moduleSideEffects: [{ test: /[\\/]node_modules[\\/]borsh[\\/]/, sideEffects: false }] },
  plugins: [nobleWithoutSuffix],
  // Doc comments ship in the declarations. License and bundler comments stay.
  outputOptions: { comments: { jsdoc: false } },
  // Only affects bundled packages.
  inputOptions: { resolve: { mainFields: ['module', 'main'], conditionNames: ['import'] } },
} satisfies UserConfig;
