import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import {
  chainVocabulary,
  familyOf,
  featureOf,
  findFeatureLoadingViolations,
  findMisplacedCoreFiles,
  findNamingAndLoadingViolations,
  findViolations,
} from './check-sdk-chain-boundaries.mjs';

// The root has no TypeScript of its own; the package this gate runs in has it.
const ts = createRequire(new URL('../packages/sdk/package.json', import.meta.url))('typescript');

const file = (...parts) => path.join('src', ...parts);
const check = files =>
  findViolations(ts, new Map(Object.entries(files).map(([name, text]) => [file(...name.split('/')), text])));

const FAMILIES = {
  'chains/index.ts': "export * from './tron/index.js';\nexport * from './xrp/index.js';\n",
  'chains/tron/index.ts': "export * from './tron-utils.js';\n",
  'chains/tron/tron-utils.ts': 'export const tron = 1;\n',
  'chains/xrp/index.ts': "export * from './xrp-utils.js';\n",
  'chains/xrp/xrp-utils.ts': 'export const xrp = 1;\n',
  'chains/xrp/types.ts': 'export type Xrp = number;\n',
  'index.ts': "export type * from './chains/index.js';\n",
  'shared/sleep.ts': 'export const sleep = 1;\n',
  'shared/dispatch.ts': "import { xrp } from '../chains/xrp/xrp-utils.js';\nexport const pick = xrp;\n",
  'shared/relay.ts': "import { pick } from './dispatch.js';\nexport const relay = pick;\n",
};

test('names the family folder of a file, at any depth', () => {
  assert.equal(familyOf(file('chains', 'tron', 'TronSpokeService.ts')), 'tron');
  assert.equal(familyOf(file('chains', 'solana', 'utils', 'utils.ts')), 'solana');
  assert.equal(familyOf(file('chains', 'index.ts')), undefined);
  assert.equal(familyOf(file('shared', 'utils', 'shared-utils.ts')), undefined);
});

test('allows the own family, shared code that loads no chain, and packages', () => {
  const source = [
    "import { tron } from './tron-utils.js';",
    "import { sleep } from '../../shared/sleep.js';",
    "import { toHex } from 'viem';",
  ].join('\n');
  assert.deepEqual(check({ ...FAMILIES, 'chains/tron/address.ts': source }), []);
});

test('flags a static import, a re-export and a side-effect import of another family, with the line', () => {
  const source = [
    "import { xrp } from '../xrp/xrp-utils.js';",
    "export { xrp as other } from '../xrp/index.js';",
    "import '../xrp/xrp-utils.js';",
  ].join('\n');
  const address = file('chains', 'tron', 'address.ts');
  assert.deepEqual(check({ ...FAMILIES, 'chains/tron/address.ts': source }), [
    `${address}:1 chain family "tron" imports "xrp" through '../xrp/xrp-utils.js'`,
    `${address}:2 chain family "tron" imports "xrp" through '../xrp/index.js'`,
    `${address}:3 chain family "tron" imports "xrp" through '../xrp/xrp-utils.js'`,
  ]);
});

test('flags type imports, dynamic imports, require and test module mocks of another family', () => {
  const source = [
    "import type { Xrp } from '../xrp/types.js';",
    "type T = typeof import('../xrp/xrp-utils.js');",
    "const lazy = () => import('../xrp/xrp-utils.js');",
    "const legacy = require('../xrp/xrp-utils.js');",
    "vi.mock('../xrp/xrp-utils.js', () => ({}));",
    "const actual = await vi.importActual<object>('../xrp/xrp-utils.js');",
  ].join('\n');
  const lines = check({ ...FAMILIES, 'chains/tron/TronSpokeService.test.ts': source }).map(v => v.split(' ')[0]);
  const test = file('chains', 'tron', 'TronSpokeService.test.ts');
  assert.deepEqual(
    lines,
    [1, 2, 3, 4, 5, 6].map(line => `${test}:${line}`),
  );
});

test('flags an import of an index that lists every family', () => {
  const tron = file('chains', 'tron', 'address.ts');
  assert.deepEqual(check({ ...FAMILIES, 'chains/tron/address.ts': "import { xrp } from '../index.js';" }), [
    `${tron}:1 chain family "tron" imports every family through '../index.js'`,
  ]);
  const everything = { ...FAMILIES, 'all.ts': "export * from './chains/index.js';\n" };
  assert.deepEqual(check({ ...everything, 'chains/tron/address.ts': "import { xrp } from '../../all.js';" }), [
    `${tron}:1 chain family "tron" imports every family through '../../all.js'`,
  ]);
});

test('lets a chain file import the main entry, which is core and loads no family', () => {
  assert.deepEqual(check({ ...FAMILIES, 'chains/tron/address.ts': "import { core } from '../../index.js';" }), []);
});

test('lets a chain test build the whole instance, and nothing else in a chain folder', () => {
  const whole = { ...FAMILIES, 'Sodax.ts': 'export const Sodax = 1;\n', 'all.ts': 'export const chains = 1;\n' };
  const source = "import { Sodax } from '../../Sodax.js';\nimport { chains } from '../../all.js';";
  assert.deepEqual(check({ ...whole, 'chains/tron/TronSpokeService.test.ts': source }), []);
  const shipped = file('chains', 'tron', 'address.ts');
  assert.deepEqual(check({ ...whole, 'chains/tron/address.ts': source }), [
    `${shipped}:2 chain family "tron" imports every family through '../../all.js'`,
  ]);
  const test = file('chains', 'tron', 'TronSpokeService.test.ts');
  assert.deepEqual(check({ ...whole, 'chains/tron/TronSpokeService.test.ts': "import { xrp } from '../index.js';" }), [
    `${test}:1 chain family "tron" imports every family through '../index.js'`,
  ]);
});

test('flags a shipped file that loads another family through shared code, with the chain of imports', () => {
  const violations = check({
    ...FAMILIES,
    'chains/tron/TronSpokeService.ts': "import { relay } from '../../shared/relay.js';",
  });
  const chain = ['chains/tron/TronSpokeService.ts', 'shared/relay.ts', 'shared/dispatch.ts', 'chains/xrp/xrp-utils.ts']
    .map(name => file(...name.split('/')))
    .join(' -> ');
  assert.deepEqual(violations, [
    `${file('chains', 'tron', 'TronSpokeService.ts')} chain family "tron" loads "xrp": ${chain}`,
  ]);
});

test('follows only imports that exist at run time', () => {
  const typeOnly = [
    "import type { relay } from '../../shared/relay.js';",
    "export type { relay as Relay } from '../../shared/relay.js';",
  ].join('\n');
  assert.deepEqual(check({ ...FAMILIES, 'chains/tron/TronSpokeService.ts': typeOnly }), []);
});

// `verbatimModuleSyntax` keeps `import { type X } from` as an import that loads the module.
test('follows an import whose names are all inline types, which still loads the module', () => {
  const inline = "import { type pick } from '../../shared/dispatch.js';";
  assert.equal(check({ ...FAMILIES, 'chains/tron/TronSpokeService.ts': inline }).length, 1);
  const mixed = "import { type pick, pick as value } from '../../shared/dispatch.js';";
  assert.equal(check({ ...FAMILIES, 'chains/tron/TronSpokeService.ts': mixed }).length, 1);
});

test('lets a test use shared code that picks a chain at run time', () => {
  const source = "import { relay } from '../../shared/relay.js';";
  assert.deepEqual(check({ ...FAMILIES, 'chains/tron/TronSpokeService.test.ts': source }), []);
});

test('ignores files outside the chain folders', () => {
  assert.deepEqual(check(FAMILIES), []);
});

test('allows delivery its own files, shared code that loads no chain, and the packages it may load', () => {
  const source = [
    "import { READY } from './recipient.js';",
    "import { sleep } from '../shared/sleep.js';",
    "import { base58 } from '@scure/base';",
    "import { mainnet } from 'viem/chains';",
    "import type { Hex } from '@sodax/types';",
  ].join('\n');
  assert.deepEqual(
    check({ ...FAMILIES, 'delivery/tron.ts': source, 'delivery/recipient.ts': 'export const READY = 1;' }),
    [],
  );
});

test('flags a delivery import of a chain folder, of a chain library and of buffer, in any form', () => {
  const source = [
    "import { tron } from '../chains/tron/tron-utils.js';",
    "import type { Xrp } from '../chains/xrp/types.js';",
    "import { xrp } from '../chains/index.js';",
    "import { StrKey } from '@sodax/stellar-sdk';",
    "import type { Horizon } from '@sodax/stellar-sdk/horizon';",
    "import { Buffer } from 'buffer';",
    "const lazy = () => import('near-api-js');",
  ].join('\n');
  const delivery = file('delivery', 'tron.ts');
  assert.deepEqual(check({ ...FAMILIES, 'delivery/tron.ts': source }), [
    `${delivery}:1 delivery imports chain family "tron" through '../chains/tron/tron-utils.js'`,
    `${delivery}:2 delivery imports chain family "xrp" through '../chains/xrp/types.js'`,
    `${delivery}:3 delivery imports every family through '../chains/index.js'`,
    `${delivery}:4 delivery imports the package "@sodax/stellar-sdk"`,
    `${delivery}:5 delivery imports the package "@sodax/stellar-sdk"`,
    `${delivery}:6 delivery imports the package "buffer"`,
    `${delivery}:7 delivery imports the package "near-api-js"`,
  ]);
});

test('flags a delivery file that loads a chain folder or a refused package through shared code', () => {
  const route = (...names) => names.map(name => file(...name.split('/'))).join(' -> ');
  assert.deepEqual(check({ ...FAMILIES, 'delivery/xrp.ts': "import { relay } from '../shared/relay.js';" }), [
    `${file('delivery', 'xrp.ts')} delivery loads chain family "xrp": ${route('delivery/xrp.ts', 'shared/relay.ts', 'shared/dispatch.ts', 'chains/xrp/xrp-utils.ts')}`,
  ]);
  const files = {
    ...FAMILIES,
    'shared/bytes.ts': "import { Buffer } from 'buffer';\nexport const bytes = Buffer;\n",
    'shared/types.ts': "import type { Buffer } from 'buffer';\nexport type Bytes = Buffer;\n",
    'delivery/ton.ts': "import { bytes } from '../shared/bytes.js';",
    'delivery/sui.ts': "import type { Bytes } from '../shared/types.js';\nimport '../shared/types.js';",
  };
  assert.deepEqual(check(files), [
    `${file('delivery', 'ton.ts')} delivery loads the package "buffer": ${route('delivery/ton.ts', 'shared/bytes.ts')}`,
  ]);
});

test('lets a delivery test use any package, and no chain folder', () => {
  const source = [
    "import { expect } from 'vitest';",
    "import { relay } from '../shared/relay.js';",
    "import { tron } from '../chains/tron/tron-utils.js';",
  ].join('\n');
  assert.deepEqual(check({ ...FAMILIES, 'delivery/Delivery.test.ts': source }), [
    `${file('delivery', 'Delivery.test.ts')}:3 delivery imports chain family "tron" through '../chains/tron/tron-utils.js'`,
  ]);
});

const VOCABULARY = chainVocabulary(
  ts,
  [
    "export const ChainTypeArr = ['EVM', 'TRON', 'XRP'] as const;",
    "export const ChainKeys = { SONIC_MAINNET: 'sonic', BASE_MAINNET: '0x2105.base', TRON_MAINNET: 'tron', XRP_MAINNET: 'xrp' } as const;",
  ].join('\n'),
);
const CHAINS = {
  'index.ts': "export type * from './chains/index.js';\n",
  'chains/index.ts': "export * from './tron/index.js';\nexport * from './xrp/index.js';\n",
  'all.ts': "import { tron } from './chains/tron/tron-utils.js';\nexport const chains = { tron };\n",
  'Sodax.ts': 'export const Sodax = 1;\n',
  'chains/tron/index.ts': "export * from './tron-utils.js';\n",
  'chains/tron/tron-utils.ts':
    "import { TronWeb } from 'tronweb';\nimport { keccak256 } from 'viem';\nexport const tron = 1;\n",
  'chains/xrp/index.ts': "export * from './xrp-utils.js';\n",
  'chains/xrp/xrp-utils.ts': "import { encode } from '@sodax/libs/xrp/codec';\nexport const xrp = 1;\n",
};
const checkCore = (files, list = []) =>
  findNamingAndLoadingViolations(
    ts,
    new Map(Object.entries({ ...CHAINS, ...files }).map(([name, text]) => [file(...name.split('/')), text])),
    VOCABULARY,
    list,
  );
const LIST = 'scripts/chain-naming-exceptions.json';

test('reads the chain types and chain keys from the source of chain-keys.ts', () => {
  assert.deepEqual(VOCABULARY.chainTypes, ['EVM', 'TRON', 'XRP']);
  assert.equal(VOCABULARY.chainKeys.TRON_MAINNET, 'tron');
});

test('flags a guard, a chain key, a chain type literal and a named chain service in feature and shared code', () => {
  const source = [
    'export function deposit(chainKey, spoke) {',
    '  if (isTronChainKeyType(chainKey)) return 1;',
    '  if (isXrpWalletProviderType(spoke)) return 2;',
    '  if (chainKey === ChainKeys.BASE_MAINNET) return 3;',
    "  if (chainKey === 'xrp') return 4;",
    "  if (getChainType(chainKey) === 'TRON') return 5;",
    '  if (TRON_CHAIN_KEYS.includes(chainKey)) return 6;',
    '  if (spoke instanceof TronSpokeService) return 7;',
    '  return this.spoke.tron.deposit(spoke.xrp);',
    '}',
  ].join('\n');
  const feature = file('swap', 'SwapService.ts');
  assert.deepEqual(checkCore({ 'swap/SwapService.ts': source }), [
    `${feature}:2 names the chain guard "isTronChainKeyType" outside a chain folder`,
    `${feature}:3 names the chain guard "isXrpWalletProviderType" outside a chain folder`,
    `${feature}:4 names the chain key "ChainKeys.BASE_MAINNET" outside a chain folder`,
    `${feature}:5 names the chain key 'xrp' outside a chain folder`,
    `${feature}:6 names the chain type 'TRON' outside a chain folder`,
    `${feature}:7 names the chain keys "TRON_CHAIN_KEYS" outside a chain folder`,
    `${feature}:8 names the chain service "TronSpokeService" outside a chain folder`,
    `${feature}:9 names the chain service "tron" outside a chain folder`,
    `${feature}:9 names the chain service "xrp" outside a chain folder`,
  ]);
  assert.equal(checkCore({ 'shared/utils/shared-utils.ts': source }).length, 9);
});

test('lets core name the hub, an EVM wallet and the MPC relay, and ask the contract', () => {
  const source = [
    'export function deposit(chainKey, walletProvider, spoke) {',
    '  if (isHubChainKeyType(chainKey) || isSonicChainKeyType(chainKey)) return spoke.sonic;',
    '  if (chainKey === ChainKeys.SONIC_MAINNET || chainKey === HUB_CHAIN_KEY) return 1;',
    '  if (isEvmWalletProviderType(walletProvider) || isOptionalEvmWalletProviderType(walletProvider)) return 2;',
    '  if (isMpcRelayChainKeyType(chainKey)) return 3;',
    "  invariant(spoke.ask(chainKey).approval, 'Approval only supported for EVM spoke chains and Stellar');",
    "  return base.tron + 'sonic';",
    '}',
  ].join('\n');
  assert.deepEqual(checkCore({ 'swap/SwapService.ts': source }), []);
});

test('reads only code that runs: not types, import lists, tests or test support', () => {
  const types = [
    "import { isTronChainKeyType, type TronChainKey } from '../shared/guards.js';",
    "export { isXrpChainKeyType } from '../shared/guards.js';",
    "export type Source<K> = K extends TronChainKey ? 'TRON' : GetChainType<K> extends 'XRP' ? 1 : never;",
    'export interface Services { tron: TronSpokeService }',
    "export function typed(key: TronChainKey, kind: 'TRON'): key is TronChainKey { return check<'TRON'>(key) satisfies boolean; }",
  ].join('\n');
  const named = 'export const key = ChainKeys.TRON_MAINNET;';
  assert.deepEqual(
    checkCore({
      'swap/types.ts': types,
      'swap/SwapService.test.ts': named,
      'test-utils/chains.ts': named,
      'e2e-tests/swap.ts': named,
    }),
    [],
  );
});

test('lets a chain folder and delivery name a chain', () => {
  const named = "export const isTron = key => isTronChainKeyType(key) || getChainType(key) === 'TRON';";
  assert.deepEqual(checkCore({ 'chains/tron/contract.ts': named, 'delivery/tron.ts': named }), []);
});

test('accepts a listed place: a folder, a file, or one declaration in a file', () => {
  const service = [
    'export class SpokeService {',
    '  constructor(services) { this.tron = services.tron; }',
    "  wording(chainKey) { return getChainType(chainKey) === 'EVM' ? 'settle' : 'spoke'; }",
    '}',
    'export function relay(chainKey) { return isTronChainKeyType(chainKey); }',
    'export const table = key => (key === ChainKeys.XRP_MAINNET ? 1 : 2);',
  ].join('\n');
  const files = {
    'sponsoring/internal/create.ts': 'export const key = ChainKeys.XRP_MAINNET;',
    'shared/guards.ts': 'export const isTronChainKeyType = key => isTronChainKey(key);',
    'shared/service.ts': service,
  };
  const list = [
    { path: 'src/sponsoring/', why: 'A feature of one chain.' },
    { path: 'src/shared/guards.ts', why: 'Defines the public guards.' },
    { path: 'src/shared/service.ts', within: 'SpokeService.constructor', why: 'Sets the public properties.' },
    { path: 'src/shared/service.ts', within: 'SpokeService.wording', why: 'Public wording.' },
    { path: 'src/shared/service.ts', within: 'relay', why: 'Public function.' },
    { path: 'src/shared/service.ts', within: 'table', why: 'A table.' },
  ];
  assert.deepEqual(checkCore(files, list), []);

  const shared = file('shared', 'service.ts');
  assert.deepEqual(checkCore(files, list.slice(0, 4)), [
    `${shared}:5 names the chain guard "isTronChainKeyType" outside a chain folder`,
    `${shared}:6 names the chain key "ChainKeys.XRP_MAINNET" outside a chain folder`,
  ]);
});

test('fails on a list entry that matches nothing, and on one without a reason', () => {
  const files = { 'shared/guards.ts': 'export const isTronChainKeyType = key => isTronChainKey(key);' };
  assert.deepEqual(
    checkCore(files, [
      { path: 'src/shared/guards.ts', why: 'Defines the public guards.' },
      { path: 'src/shared/guards.ts', within: 'isXrpChainKeyType', why: 'Gone.' },
      { path: 'src/swap/speed-tier.ts', why: 'Gone.' },
    ]),
    [
      `${LIST} lists src/shared/guards.ts isXrpChainKeyType, which names no chain any more: remove the entry`,
      `${LIST} lists src/swap/speed-tier.ts, which names no chain any more: remove the entry`,
    ],
  );
  assert.deepEqual(checkCore(files, [{ path: 'src/shared/guards.ts', why: ' ' }]), [
    `${LIST} entry 1 needs a path and a reason, and may add only within and loads`,
  ]);
  assert.deepEqual(checkCore(files, [{ path: 'src/shared/guards.ts', why: 'Guards.', reason: 'x' }]), [
    `${LIST} entry 1 needs a path and a reason, and may add only within and loads`,
  ]);
});

test('flags every chain type loaded into the main entry and into the file that creates an instance', () => {
  const source = "import { chains } from './all.js';\nexport const Sodax = chains;\n";
  for (const core of ['Sodax.ts', 'index.ts']) {
    assert.deepEqual(checkCore({ [core]: source }), [`${file(core)}:1 loads every chain type through './all.js'`]);
  }
});

test('flags a chain folder or a chain library loaded into feature code and shared code', () => {
  const source = [
    "import { tron } from '../chains/tron/tron-utils.js';",
    "import { TronWeb } from 'tronweb';",
    "import { decode } from '@sodax/libs/xrp/address';",
    "import { xrp } from '../chains/index.js';",
    "import { chains } from '../all.js';",
    "const lazy = () => import('../chains/xrp/xrp-utils.js');",
  ].join('\n');
  const feature = file('swap', 'SwapService.ts');
  assert.deepEqual(checkCore({ 'swap/SwapService.ts': source }), [
    `${feature}:1 loads chain type "tron" through '../chains/tron/tron-utils.js'`,
    `${feature}:4 loads every chain type through '../chains/index.js'`,
    `${feature}:5 loads every chain type through '../all.js'`,
    `${feature}:6 loads chain type "xrp" through '../chains/xrp/xrp-utils.js'`,
    `${feature}:2 loads "tronweb", the library of chain type "tron", outside its folder`,
    `${feature}:3 loads "@sodax/libs/xrp", the library of chain type "xrp", outside its folder`,
  ]);
  assert.equal(checkCore({ 'shared/utils/shared-utils.ts': source.replaceAll("'../", "'../../") }).length, 6);
});

test('flags a chain library loaded into another chain folder', () => {
  const tron = file('chains', 'tron', 'tron-utils.ts');
  const xrp = file('chains', 'xrp', 'address.ts');
  assert.deepEqual(checkCore({ 'chains/xrp/address.ts': "import { TronWeb } from 'tronweb/utils';" }), [
    `"tronweb" is loaded by chain types "tron" and "xrp": ${tron}:1, ${xrp}:1`,
  ]);
});

test('lets core and chain folders load shared packages, types of any package, and core its own packages', () => {
  const shared = [
    "import { keccak256 } from 'viem';",
    "import type { TronWeb } from 'tronweb';",
    "import { Buffer } from 'buffer';",
  ].join('\n');
  const core = `${shared}\nimport BigNumber from 'bignumber.js';`;
  assert.deepEqual(checkCore({ 'swap/SwapService.ts': core, 'chains/xrp/address.ts': shared }), []);
});

test('lets a listed place load the chain type it names, and fails when it no longer does', () => {
  const source = [
    "import { tron } from '../chains/tron/tron-utils.js';",
    "import { TronWeb } from 'tronweb';",
    'export const key = ChainKeys.TRON_MAINNET;',
  ].join('\n');
  const entry = { path: 'src/sponsoring/', loads: 'tron', why: 'A feature of one chain.' };
  assert.deepEqual(checkCore({ 'sponsoring/SponsoringService.ts': source }, [entry]), []);

  const sponsoring = file('sponsoring', 'SponsoringService.ts');
  assert.deepEqual(checkCore({ 'sponsoring/SponsoringService.ts': source }, [{ ...entry, loads: 'xrp' }]), [
    `${sponsoring}:1 loads chain type "tron" through '../chains/tron/tron-utils.js'`,
    `${sponsoring}:2 loads "tronweb", the library of chain type "tron", outside its folder`,
    `${LIST} says src/sponsoring/ loads "xrp", which it no longer does: remove "loads"`,
  ]);
});

const FEATURES = {
  'index.ts': "export type * from './features/swaps/index.js';\nexport * from './shared/index.js';\n",
  'all.ts': "import { swaps } from './features/swaps/entry.js';\nexport const features = { swaps };\n",
  'features/swaps/index.ts': "export * from './SwapService.js';\n",
  'features/swaps/entry.ts': "import { SwapService } from './SwapService.js';\nexport const swaps = SwapService;\n",
  'features/swaps/SwapService.ts':
    "import { solve } from '../../shared/index.js';\nexport class SwapService {\n  solve = solve;\n}\n",
  'features/staking/StakingService.ts':
    "import { solve } from '../../shared/solver.js';\nexport class StakingService {\n  solve = solve;\n}\n",
  'features/staking/types.ts': 'export type Stake = number;\n',
  'shared/index.ts': "export * from './solver.js';\nexport { relay as send } from './relay.js';\n",
  'shared/solver.ts': 'export const solve = 1;\n',
  'shared/relay.ts': 'export const relay = 1;\n',
  'shared/assemble.ts': "import { send } from './index.js';\nexport const assemble = send;\n",
};
const sourcesOf = files =>
  new Map(Object.entries({ ...FEATURES, ...files }).map(([name, text]) => [file(...name.split('/')), text]));
const checkFeatures = files => findFeatureLoadingViolations(ts, sourcesOf(files));
const checkOwners = files => findMisplacedCoreFiles(ts, sourcesOf(files));

test('names the feature folder of a file, at any depth', () => {
  assert.equal(featureOf(file('features', 'swaps', 'SwapService.ts')), 'swaps');
  assert.equal(featureOf(file('features', 'dex', 'abis', 'pool.abi.ts')), 'dex');
  assert.equal(featureOf(file('shared', 'solver.ts')), undefined);
});

test('lets a feature load itself and core, and src/all.ts load every feature', () => {
  assert.deepEqual(checkFeatures({}), []);
});

test('flags a feature loaded into the main entry and into the file that creates an instance, which are core', () => {
  const source = "import { SwapService } from './features/swaps/SwapService.js';\nexport const Sodax = SwapService;\n";
  for (const core of ['Sodax.ts', 'index.ts']) {
    assert.deepEqual(checkFeatures({ [core]: source }), [
      `${file(core)}:1 core loads the feature "swaps" through './features/swaps/SwapService.js'`,
    ]);
  }
});

test('flags a feature loaded into core and into a chain folder', () => {
  const source =
    "import { SwapService } from '../features/swaps/SwapService.js';\nexport const service = SwapService;\n";
  const deeper = source.replace("'../", "'../../");
  const files = { 'shared/assemble.ts': source, 'chains/tron/TronSpokeService.ts': deeper };
  assert.deepEqual(checkFeatures(files), [
    `${file('shared', 'assemble.ts')}:1 core loads the feature "swaps" through '../features/swaps/SwapService.js'`,
    `${file('chains', 'tron', 'TronSpokeService.ts')}:1 chain type "tron" loads the feature "swaps" through '../../features/swaps/SwapService.js'`,
  ]);
});

test('flags a feature loaded into another feature, and not its types', () => {
  const source = [
    "import { SwapService } from '../swaps/SwapService.js';",
    "import type { Stake } from '../staking/types.js';",
    "export * from '../swaps/index.js';",
    'export const service: Stake = SwapService.length;',
  ].join('\n');
  const dex = file('features', 'dex', 'DexService.ts');
  assert.deepEqual(checkFeatures({ 'features/dex/DexService.ts': source }), [
    `${dex}:1 the feature "dex" loads the feature "swaps" through '../swaps/SwapService.js'`,
    `${dex}:3 the feature "dex" loads the feature "swaps" through '../swaps/index.js'`,
  ]);
});

test('flags a feature loaded on demand outside its folder, by core or by another feature', () => {
  const lazy = "export const load = () => import('../features/swaps/SwapService.js');\n";
  const files = { 'shared/assemble.ts': lazy, 'features/dex/DexService.ts': lazy.replace('../features/', '../') };
  assert.deepEqual(checkFeatures(files), [
    `${file('shared', 'assemble.ts')}:1 core loads the feature "swaps" through '../features/swaps/SwapService.js'`,
    `${file('features', 'dex', 'DexService.ts')}:1 the feature "dex" loads the feature "swaps" through '../swaps/SwapService.js'`,
  ]);
  assert.deepEqual(
    checkFeatures({ 'features/swaps/quote.ts': "export const load = () => import('./SwapService.js');\n" }),
    [],
  );
});

test('lets a test load another feature', () => {
  const source = "import { SwapService } from '../swaps/SwapService.js';\n";
  assert.deepEqual(checkFeatures({ 'features/dex/DexService.test.ts': source }), []);
});

test('leaves in core a file that core or two folders use, through an index or directly', () => {
  assert.deepEqual(checkOwners({}), []);
});

test('flags a core file that one folder alone uses, through an index or directly', () => {
  const direct = { 'features/staking/StakingService.ts': 'export class StakingService {}\n' };
  assert.deepEqual(checkOwners(direct), [
    `${file('shared', 'solver.ts')} is core, and src/features/swaps alone uses it at run time: move it into that folder`,
  ]);

  const throughIndex = {
    'shared/assemble.ts': 'export const assemble = 1;\n',
    'chains/tron/TronSpokeService.ts': "import { send } from '../../shared/index.js';\nexport const tron = send;\n",
  };
  assert.deepEqual(checkOwners(throughIndex), [
    `${file('shared', 'relay.ts')} is core, and src/chains/tron alone uses it at run time: move it into that folder`,
  ]);
});

test('counts no test, no type import and no export of the main entry as a use', () => {
  const files = {
    'features/staking/StakingService.ts':
      "import type { solve } from '../../shared/solver.js';\nexport type Solve = typeof solve;\n",
    'features/staking/StakingService.test.ts': "import { solve } from '../../shared/solver.js';\nvoid solve;\n",
  };
  assert.deepEqual(checkOwners(files), [
    `${file('shared', 'solver.ts')} is core, and src/features/swaps alone uses it at run time: move it into that folder`,
  ]);
});
