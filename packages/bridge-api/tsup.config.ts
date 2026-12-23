import { defineConfig } from 'tsup';

export default defineConfig(() => ({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  outDir: 'dist',
  splitting: false,
  sourcemap: !process.env.CI, // Off in CI, which publishes.
  dts: true,
  clean: true,
  target: 'es2023',
  treeshake: true,
  external: [],
  // `@sodax/types` is ESM-only, so CJS output inlines it: `require()` of it fails in Jest and on Node <20.19.
  // `valibot` ships a `require` export, so it stays external.
  noExternal: ['@sodax/types'],
  esbuildOptions(options, { format }) {
    // ESM output imports `@sodax/types`, so an app with several SODAX packages ships its token tables once.
    if (format === 'esm') options.external = ['@sodax/types'];
    options.platform = 'neutral'; // Works in both node and browser.
    options.mainFields = ['module', 'main'];
    options.conditions = ['import']; // Resolves the ESM entry of bundled (noExternal) packages.
  },
  outExtension({ format }) {
    return {
      js: format === 'esm' ? '.mjs' : '.cjs',
    };
  },
}));
