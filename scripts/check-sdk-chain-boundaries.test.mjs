import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { crossFamilyImports, familyOf } from './check-sdk-chain-boundaries.mjs';

const inChains = (...parts) => path.join('src', 'chains', ...parts);
const targets = (file, source) => crossFamilyImports(file, source).map(v => `${v.line} ${v.family}->${v.target}`);

test('names the family folder of a file, at any depth', () => {
  assert.equal(familyOf(inChains('tron', 'TronSpokeService.ts')), 'tron');
  assert.equal(familyOf(inChains('solana', 'utils', 'utils.ts')), 'solana');
});

test('gives no family to the index that lists the families or to shared code', () => {
  assert.equal(familyOf(inChains('index.ts')), undefined);
  assert.equal(familyOf(path.join('src', 'shared', 'utils', 'shared-utils.ts')), undefined);
});

test('allows imports of the own family, shared code and packages', () => {
  const source = [
    "import { tronIdentityBytes } from './tron-utils.js';",
    "import { sleep } from '../../shared/utils/sleep.js';",
    "import { toHex } from 'viem';",
    "export * from './TronSpokeService.js';",
  ].join('\n');
  assert.deepEqual(targets(inChains('tron', 'address.ts'), source), []);
});

test('flags a static import, a re-export and a side-effect import of another family', () => {
  const source = [
    "import { xrpIdentityBytes } from '../xrp/xrp-utils.js';",
    "export { EvmSpokeService } from '../evm/EvmSpokeService.js';",
    "import '../ton/ton-utils.js';",
  ].join('\n');
  assert.deepEqual(targets(inChains('tron', 'address.ts'), source), ['1 tron->xrp', '2 tron->evm', '3 tron->ton']);
});

test('flags dynamic imports, type imports, require and test module mocks', () => {
  const source = [
    "const mod = await import('../sui/SuiSpokeService.js');",
    "type T = typeof import('../near/NearSpokeService.js');",
    "const legacy = require('../stacks/stacks-utils.js');",
    "vi.mock('../zcash/zcash-utils.js', () => ({}));",
    "const actual = await vi.importActual<object>('../cardano/cardano-utils.js');",
  ].join('\n');
  assert.deepEqual(targets(inChains('tron', 'TronSpokeService.test.ts'), source), [
    '1 tron->sui',
    '2 tron->near',
    '3 tron->stacks',
    '4 tron->zcash',
    '5 tron->cardano',
  ]);
});

test('resolves the path from a nested folder', () => {
  const file = inChains('solana', 'utils', 'utils.ts');
  assert.deepEqual(targets(file, "import { a } from '../instructions.js';"), []);
  assert.deepEqual(targets(file, "import { a } from '../../stellar/stellar-utils.js';"), ['1 solana->stellar']);
});

test('ignores files outside the chain folders', () => {
  const source = "import { EvmSpokeService } from '../../../chains/evm/EvmSpokeService.js';";
  assert.deepEqual(targets(path.join('src', 'shared', 'services', 'spoke', 'SpokeService.ts'), source), []);
  assert.deepEqual(targets(inChains('index.ts'), "export * from './evm/index.js';"), []);
});
