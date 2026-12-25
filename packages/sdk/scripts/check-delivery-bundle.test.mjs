import assert from 'node:assert/strict';
import test from 'node:test';
import { findBundleViolations } from './check-delivery-bundle.mjs';

const SCURE = '../../node_modules/.pnpm/@scure+base@1.2.6/node_modules/@scure/base/lib/esm/index.js';
const VIEM = '../../node_modules/.pnpm/viem@2.29.2/node_modules/viem/_esm/utils/encoding/toHex.js';
const NOBLE = '../../node_modules/.pnpm/@noble+hashes@1.8.0/node_modules/@noble/hashes/esm/sha256.js';
const BUFFER = '../../node_modules/.pnpm/buffer@6.0.3/node_modules/buffer/index.js';
// A workspace package resolves to its folder, with no `node_modules` in the path.
const STELLAR_SDK = '../stellar-sdk/dist/index.mjs';

const imports = (...written) => ({ imports: written.map(([original, path]) => ({ original, path })) });

test('allows delivery its own modules, its packages, what those load, and the package left outside', () => {
  const modules = {
    'src/delivery/index.ts': {
      imports: [
        { original: './tron.js', path: 'src/delivery/tron.ts' },
        { original: '@sodax/types', path: '@sodax/types', external: true },
      ],
    },
    'src/delivery/tron.ts': imports(
      ['@scure/base', SCURE],
      ['viem/utils', VIEM],
      ['../shared/utils/sleep.js', 'src/shared/utils/sleep.ts'],
    ),
    'src/shared/utils/sleep.ts': imports(),
    [VIEM]: imports(['@noble/hashes/sha256', NOBLE]),
    [NOBLE]: imports(),
    [SCURE]: imports(),
  };
  assert.deepEqual(findBundleViolations(modules, Object.keys(modules)), []);
});

test('flags a chain folder module and a package delivery may not load, even where the bundler drops them', () => {
  const modules = {
    'src/delivery/tron.ts': imports(
      ['../chains/tron/tron-utils.js', 'src/chains/tron/tron-utils.ts'],
      ['@noble/hashes/sha256', NOBLE],
    ),
    'src/chains/tron/tron-utils.ts': imports(['@sodax/stellar-sdk/horizon', STELLAR_SDK]),
    'src/shared/bytes.ts': { imports: [{ original: 'near-api-js', path: 'near-api-js', external: true }] },
    [STELLAR_SDK]: imports(),
    [NOBLE]: imports(),
  };
  assert.deepEqual(findBundleViolations(modules, ['src/delivery/tron.ts']), [
    'src/delivery/tron.ts: loads the package "@noble/hashes"',
    "src/chains/tron/tron-utils.ts: delivery loads a chain folder's module",
    'src/chains/tron/tron-utils.ts: loads the package "@sodax/stellar-sdk"',
    'src/shared/bytes.ts: loads the package "near-api-js"',
  ]);
});

test('flags buffer in the output whichever package loads it, and not where the bundler drops it', () => {
  const modules = {
    'src/delivery/tron.ts': imports(['@scure/base', SCURE]),
    [SCURE]: imports(['buffer', BUFFER]),
    [BUFFER]: imports(),
  };
  assert.deepEqual(findBundleViolations(modules, ['src/delivery/tron.ts', SCURE]), []);
  assert.deepEqual(findBundleViolations(modules, ['src/delivery/tron.ts', SCURE, BUFFER]), [
    `${BUFFER}: the bundle holds the "buffer" package`,
  ]);
});
