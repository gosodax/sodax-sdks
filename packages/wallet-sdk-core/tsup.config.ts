import { defineConfig } from 'tsup';

export default defineConfig(options => ({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  outDir: 'dist',
  splitting: false,
  sourcemap: !process.env.CI, // Off in CI, which publishes.
  // The private @sodax/* slim packages: injective and ton map to source, stellar resolves from its build.
  dts: {
    resolve: [/^@sodax\/stellar-sdk(\/|$)/, /^\.\.?\//],
    compilerOptions: {
      rootDir: '..',
      paths: {
        '@sodax/injective-sdk': ['../injective-sdk/src/index.ts'],
        '@sodax/ton-sdk': ['../ton-sdk/src/index.ts'],
        '@sodax/ton-sdk/wallet': ['../ton-sdk/src/wallet.ts'],
      },
    },
  },
  clean: true,
  target: 'es2023',
  treeshake: true,
  external: [],
  // near-api-js is ESM-only, so CJS needs it inlined; the private @sodax/* slim packages are never published.
  noExternal: ['near-api-js', '@sodax/types', '@sodax/injective-sdk', '@sodax/stellar-sdk', '@sodax/ton-sdk'],
  esbuildOptions(options) {
    options.platform = 'neutral'; // Supports both node and browser.
    options.mainFields = ['module', 'main'];
    options.conditions = ['import']; // near-api-js is ESM-only. Affects bundled (noExternal) packages only.
  },
  outExtension({ format }) {
    return {
      js: format === 'esm' ? '.mjs' : '.cjs',
    };
  },
}));
