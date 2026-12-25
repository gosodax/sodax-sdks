import type { UserConfig } from 'tsdown';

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
  // Doc comments ship in the declarations. License and bundler comments stay.
  outputOptions: { comments: { jsdoc: false } },
  // Only affects bundled packages.
  inputOptions: { resolve: { mainFields: ['module', 'main'], conditionNames: ['import'] } },
} satisfies UserConfig;
