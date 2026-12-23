import { defineConfig } from 'tsup';
import { requireInCjs } from '../../scripts/tsup-require-in-cjs.mjs';

export default defineConfig(options => ({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  outDir: 'dist',
  splitting: true, // Keeps the Solana code that loads on demand out of the main file
  plugins: [requireInCjs()],
  sourcemap: !process.env.CI, // On for local debug builds, off in CI (publish + ci.yml set CI=true)
  // The private @sodax/* slim packages: bitcoin, injective, pancakeswap, solana and ton map to source, stellar resolves from its build.
  dts: {
    resolve: [/^@sodax\/stellar-sdk(\/|$)/, /^\.\.?\//],
    compilerOptions: {
      rootDir: '..',
      paths: {
        '@sodax/bitcoin-sdk': ['../bitcoin-sdk/src/index.ts'],
        '@sodax/injective-sdk': ['../injective-sdk/src/index.ts'],
        '@sodax/pancakeswap-sdk': ['../pancakeswap-sdk/src/index.ts'],
        '@sodax/solana-sdk': ['../solana-sdk/src/index.ts'],
        '@sodax/solana-sdk/anchor': ['../solana-sdk/src/on-demand/anchor.ts'],
        '@sodax/ton-sdk': ['../ton-sdk/src/index.ts'],
      },
    },
  },
  clean: true,
  target: 'es2023',
  treeshake: true,
  external: [], // tsup still externalizes all dependencies by default; this is additive, not a replacement
  // near-api-js and @sodax/types are ESM-only (CJS compat); the private @sodax/* slim packages must ship inside the bundle.
  noExternal: [
    'near-api-js',
    '@sodax/types',
    '@sodax/bitcoin-sdk',
    '@sodax/injective-sdk',
    '@sodax/pancakeswap-sdk',
    /^@sodax\/solana-sdk(\/|$)/,
    '@sodax/stellar-sdk',
    '@sodax/ton-sdk',
  ],
  esbuildOptions(options, { format }) {
    // ESM output imports `@sodax/types`, so an app with several SODAX packages ships its token tables once.
    if (format === 'esm') options.external = ['@sodax/types'];
    options.platform = 'neutral'; // Don't assume node/browser — supports both
    options.mainFields = ['module', 'main'];
    options.conditions = ['import']; // Required because near-api-js is ESM-only. Only affects bundled (noExternal) packages.
  },
  outExtension({ format }) {
    return {
      js: format === 'esm' ? '.mjs' : '.cjs',
    };
  },
}));
