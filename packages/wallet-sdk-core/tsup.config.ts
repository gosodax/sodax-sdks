import { readdirSync } from 'node:fs';
import { defineConfig } from 'tsup';
import { requireInCjs } from '../../scripts/tsup-require-in-cjs.mjs';

const PROVIDERS = 'src/wallet-providers';

const chains = readdirSync(PROVIDERS, { withFileTypes: true }).filter(entry => entry.isDirectory());

export default defineConfig(options => ({
  // One internal file per chain, so an app that imports one wallet does not bundle the others. Only `index` is public.
  entry: {
    index: 'src/index.ts',
    ...Object.fromEntries(chains.map(({ name }) => [`chains/${name}`, `${PROVIDERS}/${name}/index.ts`])),
  },
  format: ['esm', 'cjs'],
  outDir: 'dist',
  splitting: true,
  plugins: [requireInCjs()],
  sourcemap: !process.env.CI, // Off in CI, which publishes.
  // The private @sodax/* slim packages: bitcoin, injective, solana, ton and xrp map to source, stellar resolves from its build.
  dts: {
    entry: 'src/index.ts',
    resolve: [/^@sodax\/stellar-sdk(\/|$)/, /^\.\.?\//],
    compilerOptions: {
      rootDir: '..',
      paths: {
        '@sodax/bitcoin-sdk': ['../bitcoin-sdk/src/index.ts'],
        '@sodax/injective-sdk': ['../injective-sdk/src/index.ts'],
        '@sodax/solana-sdk': ['../solana-sdk/src/index.ts'],
        '@sodax/solana-sdk/wallet': ['../solana-sdk/src/wallet.ts'],
        '@sodax/ton-sdk': ['../ton-sdk/src/index.ts'],
        '@sodax/ton-sdk/wallet': ['../ton-sdk/src/wallet.ts'],
        '@sodax/xrp-sdk': ['../xrp-sdk/src/index.ts'],
      },
    },
  },
  clean: true,
  target: 'es2023',
  treeshake: true,
  external: [],
  // near-api-js and @sodax/types are ESM-only, so CJS needs them inlined; the private @sodax/* slim packages are never published.
  noExternal: [
    'near-api-js',
    '@sodax/types',
    '@sodax/bitcoin-sdk',
    '@sodax/injective-sdk',
    /^@sodax\/solana-sdk(\/|$)/,
    '@sodax/stellar-sdk',
    '@sodax/ton-sdk',
    '@sodax/xrp-sdk',
  ],
  esbuildOptions(options, { format }) {
    // ESM output imports `@sodax/types`, so an app with several SODAX packages ships its token tables once.
    if (format === 'esm') options.external = ['@sodax/types'];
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
