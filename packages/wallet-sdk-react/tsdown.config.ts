import { existsSync, readdirSync } from 'node:fs';
import { defineConfig } from 'tsdown';
import { sharedOptions } from '../../tsdown.base.mts';

const PRIVATE_PACKAGES = /^@sodax\/(injective|solana|stellar|ton)-sdk(\/|$)/;

// A new src/xchains/<chain>/index.ts is picked up here.
const chainEntries = readdirSync('src/xchains').flatMap(chain =>
  ['index.ts', 'index.tsx']
    .map(file => `src/xchains/${chain}/${file}`)
    .filter(path => existsSync(path))
    .map(path => [`xchains/${chain}/index`, path]),
);

export default defineConfig({
  ...sharedOptions,
  // One file per module. Turbopack keeps every import of a file it loads, so a file shared by chain types would bring
  // them all; and each `'use client'` stays on its own module, so Server Components can import the sub-paths.
  unbundle: true,
  entry: {
    index: 'src/index.ts',
    'solana-wallet-adapter/index': 'src/solana-wallet-adapter/index.tsx',
    // Opt-in: nothing outside `src/privy/` may value-import it (checked after build).
    'privy/index': 'src/privy/index.ts',
    ...Object.fromEntries(chainEntries),
  },
  deps: { alwaysBundle: PRIVATE_PACKAGES },
});
