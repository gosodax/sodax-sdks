import { readdirSync } from 'node:fs';
import { defineConfig } from 'tsdown';
import { sharedOptions } from '../../tsdown.base.mts';

const PRIVATE_PACKAGES = /^@sodax\/(bitcoin|injective|pancakeswap|solana|stellar|ton)-sdk(\/|$)/;

// A new folder under src/chains or src/features is picked up here, and is importable under its own path.
const folderEntries = ['chains', 'features'].flatMap(kind =>
  readdirSync(`src/${kind}`, { withFileTypes: true })
    .filter(folder => folder.isDirectory())
    .map(folder => [`${kind}/${folder.name}/index`, `src/${kind}/${folder.name}/index.ts`]),
);

export default defineConfig({
  ...sharedOptions,
  // Entry points share chunks, so a class is the same object whichever path it is imported from.
  entry: { index: 'src/index.ts', all: 'src/all.ts', ...Object.fromEntries(folderEntries) },
  deps: {
    // The private packages are never published. Bundling near-api-js keeps apps about 15 KB smaller.
    alwaysBundle: [PRIVATE_PACKAGES, 'near-api-js'],
    dts: { alwaysBundle: PRIVATE_PACKAGES, neverBundle: 'near-api-js' },
  },
});
