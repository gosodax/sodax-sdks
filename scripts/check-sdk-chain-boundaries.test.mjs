import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { familyOf, findViolations } from './check-sdk-chain-boundaries.mjs';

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
  'index.ts': "export * from './chains/index.js';\n",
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
  assert.deepEqual(check({ ...FAMILIES, 'chains/tron/address.ts': "import { xrp } from '../../index.js';" }), [
    `${tron}:1 chain family "tron" imports every family through '../../index.js'`,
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
