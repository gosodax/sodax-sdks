import { defineConfig } from 'tsup';

export default defineConfig(options => ({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'], // Dual format: ESM for web, CJS for Node (optionally ESM too)
  outDir: 'dist',
  splitting: false, // Flat output, easier for consumers
  sourcemap: !process.env.CI, // On for local debug builds, off in CI (publish + ci.yml set CI=true)
  // @sodax/stellar-sdk is private (never published), so its types are inlined rather than imported.
  dts: { resolve: [/^@sodax\/stellar-sdk(\/|$)/, /^\.\.?\//] },
  clean: true,
  target: 'es2023',
  treeshake: true,
  external: [], // tsup still externalizes all dependencies by default; this is additive, not a replacement
  noExternal: ['near-api-js', '@sodax/types', '@sodax/stellar-sdk'], // ESM-only packages for CJS compatibility; @sodax/stellar-sdk because it is never published
  esbuildOptions(options) {
    options.platform = 'neutral'; // Don't assume node/browser — supports both
    options.mainFields = ['module', 'main'];
    options.conditions = ['import']; // Required because near-api-js is ESM-only. Only affects bundled (noExternal) packages.
  },
  outExtension({ format }) {
    return {
      js: format === 'esm' ? '.mjs' : '.cjs', // Explicit extensions
    };
  },
}));
