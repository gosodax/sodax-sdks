import { defineConfig } from 'tsdown';
import { sharedOptions } from '../../tsdown.base.mts';

const PRIVATE_PACKAGES = /^@sodax\/(bitcoin|injective|pancakeswap|solana|stellar|ton)-sdk(\/|$)/;

export default defineConfig({
  ...sharedOptions,
  entry: 'src/index.ts',
  deps: {
    // The private packages are never published. Bundling near-api-js keeps apps about 15 KB smaller.
    alwaysBundle: [PRIVATE_PACKAGES, 'near-api-js'],
    dts: { alwaysBundle: PRIVATE_PACKAGES, neverBundle: 'near-api-js' },
  },
});
