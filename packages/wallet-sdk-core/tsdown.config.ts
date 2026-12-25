import { readdirSync } from 'node:fs';
import { defineConfig } from 'tsdown';
import { sharedOptions } from '../../tsdown.base.mts';

const PROVIDERS = 'src/wallet-providers';
const PRIVATE_PACKAGES = /^@sodax\/(bitcoin|injective|solana|stellar|ton|xrp)-sdk(\/|$)/;

const chains = readdirSync(PROVIDERS, { withFileTypes: true }).filter(entry => entry.isDirectory());

export default defineConfig({
  ...sharedOptions,
  // One internal file per chain, so an app that imports one wallet does not bundle the others. Only `index` is public.
  entry: {
    index: 'src/index.ts',
    ...Object.fromEntries(chains.map(({ name }) => [`chains/${name}`, `${PROVIDERS}/${name}/index.ts`])),
  },
  dts: { ...sharedOptions.dts, entry: 'src/index.ts' },
  deps: {
    // The private packages are never published. near-api-js is bundled as in @sodax/sdk.
    alwaysBundle: [PRIVATE_PACKAGES, 'near-api-js'],
    dts: { alwaysBundle: PRIVATE_PACKAGES, neverBundle: 'near-api-js' },
  },
});
