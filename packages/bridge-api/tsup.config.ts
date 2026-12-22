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
  // `@sodax/types` is ESM-only: left external, CJS consumers would `require()` it and hit ERR_REQUIRE_ESM on Node
  // <20.19. `valibot` ships a `require` export, so it stays external.
  noExternal: ['@sodax/types'],
  esbuildOptions(options) {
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
