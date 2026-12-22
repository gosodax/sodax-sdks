import { existsSync, readdirSync } from 'node:fs';
import { defineConfig } from 'tsup';

const isWatchMode = process.argv.includes('--watch');

// A new src/xchains/<chain>/index.ts is picked up here. Listed rather than globbed because `dts.entry` ignores globs.
const mainEntries = [
  'src/index.ts',
  'src/solana-wallet-adapter/index.tsx',
  ...readdirSync('src/xchains').flatMap(chain =>
    ['index.ts', 'index.tsx'].map(file => `src/xchains/${chain}/${file}`).filter(entry => existsSync(entry)),
  ),
];

// Private packages map to source so their declarations are inlined; stellar-sdk's come from its build via `dts.resolve`.
// `paths` replaces tsconfig's, so the `@/*` alias is repeated here.
const dtsPaths = {
  '@/*': ['./src/*'],
  '@sodax/injective-sdk': ['../injective-sdk/src/index.ts'],
  '@sodax/injective-sdk/wallet': ['../injective-sdk/src/wallet.ts'],
  '@sodax/solana-sdk': ['../solana-sdk/src/index.ts'],
  '@sodax/solana-sdk/react': ['../solana-sdk/src/react.ts'],
  '@sodax/ton-sdk': ['../ton-sdk/src/index.ts'],
};

export default defineConfig({
  // `privy` is opt-in: nothing outside `src/privy/` may value-import it (checked after build).
  entry: [...mainEntries, 'src/privy/index.ts'],
  outDir: 'dist',
  format: ['esm'],
  // splitting shares class identity across entry points (barrel + sub-path exports),
  // so `instanceof XverseXConnector` works when imported from either location.
  splitting: true,
  clean: true,
  // Skip slow .d.ts generation during watch. `./privy` declarations come from tsup.privy-dts.config.ts:
  // emitted together with these, the declaration worker outgrows 8 GB build machines.
  dts: isWatchMode
    ? false
    : {
        entry: mainEntries,
        resolve: [/^@sodax\/stellar-sdk(\/|$)/, /^\.\.?\//],
        compilerOptions: { rootDir: '..', paths: dtsPaths },
      },
  sourcemap: !process.env.CI, // On for local debug builds, off in CI (publish + ci.yml set CI=true)
  target: 'es2023',
  treeshake: true,
  external: ['react', 'react-dom', '@tanstack/react-query'],
  // The private @sodax/* slim packages must ship inside the bundle.
  noExternal: [/^@sodax\/(injective|solana|stellar|ton)-sdk(\/|$)/],
  esbuildOptions(options) {
    options.platform = 'neutral';
    options.mainFields = ['module', 'main'];
  },
  outExtension() {
    return { js: '.mjs' };
  },
});
