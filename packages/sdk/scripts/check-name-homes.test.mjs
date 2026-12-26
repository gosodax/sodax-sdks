import assert from 'node:assert/strict';
import test from 'node:test';
import { accountForV2, findSharedNames, renderTables, replaceTables } from './check-name-homes.mjs';

const HOMES = {
  '@sodax/sdk': ['Sodax', 'encodeAddress'],
  '@sodax/sdk/chains/evm': ['evm', 'EvmSpokeService'],
  '@sodax/sdk/features/swaps': ['swaps', 'SwapService', 'isSwapError'],
};
const V2 = {
  values: ['Sodax', 'encodeAddress', 'EvmSpokeService', 'SwapService', 'isSwapError', 'IconSpokeService'],
  types: ['Sodax', 'SwapService', 'IconSpokeService', 'SwapParams', 'IconAddress'],
};

test('names a run-time name that two places export', () => {
  assert.deepEqual(findSharedNames(HOMES), []);
  assert.deepEqual(findSharedNames({ ...HOMES, '@sodax/sdk/features/bridge': ['bridge', 'encodeAddress'] }), [
    '`encodeAddress` is exported from @sodax/sdk and @sodax/sdk/features/bridge',
  ]);
});

test('says which v2 names moved to a path and which are exported from nowhere', () => {
  assert.deepEqual(accountForV2({ v2: V2, homes: HOMES, mainTypes: ['Sodax', 'SwapService', 'SwapParams'] }), {
    moved: [
      ['@sodax/sdk/chains/evm', ['EvmSpokeService']],
      ['@sodax/sdk/features/swaps', ['SwapService', 'isSwapError']],
    ],
    removedValues: ['IconSpokeService'],
    removedTypes: ['IconAddress'],
  });
});

test('leaves a name the path adds since v2, such as its entry, out of the moved names', () => {
  const { moved } = accountForV2({ v2: V2, homes: HOMES, mainTypes: [] });
  assert.ok(!moved.flatMap(([, names]) => names).includes('evm'));
});

test('writes the two lists from their heading to the next section, and nothing else', () => {
  const tables = renderTables(accountForV2({ v2: V2, homes: HOMES, mainTypes: ['Sodax', 'SwapService', 'SwapParams'] }));
  assert.match(tables, /\| `@sodax\/sdk\/features\/swaps` \| `SwapService`, `isSwapError` \|/);
  assert.match(tables, /- Run-time names: `IconSpokeService`\n- Types: `IconAddress`\n/);

  const guide = '# Guide\n\n## Paths\n\nText.\n\n### Moved names\n\nstale\n\n## Later\n\nKept.\n';
  const written = replaceTables(guide, tables);
  assert.equal(written, `# Guide\n\n## Paths\n\nText.\n\n${tables}\n## Later\n\nKept.\n`);
  assert.equal(replaceTables(written, tables), written);
  assert.equal(replaceTables('## Paths\n\n### Moved names\n\nstale\n', tables), `## Paths\n\n${tables}`);
  assert.throws(() => replaceTables('# Guide\n', tables), /no "### Moved names" section/);
});
