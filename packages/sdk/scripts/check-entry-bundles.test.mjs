import assert from 'node:assert/strict';
import test from 'node:test';
import { entrySource, findEntryBundleViolations } from './check-entry-bundles.mjs';

const CORE = ['src/shared/entities/assemble.ts', 'src/delivery/index.ts', 'src/errors/SodaxError.ts'];
const EVM = ['src/chains/evm/entry.ts', 'src/chains/evm/EvmSpokeService.ts'];
const SWAPS = ['src/features/swaps/entry.ts', 'src/features/swaps/SwapService.ts'];
const evmAndSwaps = { chains: ['evm'], features: ['swaps'] };
const none = { chains: [], features: [] };
const text = (...markers) => markers.map(marker => `var entry = { marker: "${marker}" };`).join('\n');
const check = (expected, bundle, emitted) => findEntryBundleViolations('a bundle', expected, bundle, emitted);

test('writes an entry that hands core the entries it names, and one that hands it none', () => {
  assert.equal(
    entrySource(evmAndSwaps),
    [
      "import { assemble } from './shared/entities/assemble.js';",
      "import { evm } from './chains/evm/entry.js';",
      "import { swaps } from './features/swaps/entry.js';",
      'export const sodax = assemble(undefined, { chains: { evm }, features: { swaps } });',
    ].join('\n'),
  );
  assert.equal(
    entrySource(none),
    [
      "import { assemble } from './shared/entities/assemble.js';",
      'export const sodax = assemble(undefined, { chains: {}, features: {} });',
    ].join('\n'),
  );
});

test('passes a bundle that holds core and the folders of its entries, with their markers', () => {
  const bundle = text('sodax:chain:evm', 'sodax:feature:swaps');
  assert.deepEqual(check(evmAndSwaps, bundle, [...CORE, ...EVM, ...SWAPS]), []);
  assert.deepEqual(check(none, '', CORE), []);
});

test('fails on the marker and on the code of a folder the entry was not handed', () => {
  const bundle = text('sodax:chain:evm', 'sodax:feature:swaps', 'sodax:chain:stellar');
  const emitted = [...CORE, ...EVM, ...SWAPS, 'src/chains/stellar/entry.ts', 'src/features/staking/StakingService.ts'];
  assert.deepEqual(check(evmAndSwaps, bundle, emitted), [
    'a bundle: the bundle holds the marker of src/chains/stellar',
    'a bundle: the bundle holds code of src/chains/stellar',
    'a bundle: the bundle holds code of src/features/staking',
  ]);
  assert.deepEqual(check(none, text('sodax:feature:swaps'), [...CORE, ...SWAPS]), [
    'a bundle: the bundle holds the marker of src/features/swaps',
    'a bundle: the bundle holds code of src/features/swaps',
  ]);
});

test('fails on a folder whose entry carries no marker', () => {
  assert.deepEqual(check(evmAndSwaps, text('sodax:chain:evm'), [...CORE, ...EVM, ...SWAPS]), [
    'a bundle: the bundle lacks the marker of src/features/swaps',
  ]);
});

test('takes the files directly in src/chains and src/features, and a marker in a longer word, as no folder', () => {
  const emitted = [...CORE, 'src/chains/index.ts', 'src/features/index.ts'];
  assert.deepEqual(check(none, 'sodax:chains and sodax:feature: are no markers', emitted), []);
});
