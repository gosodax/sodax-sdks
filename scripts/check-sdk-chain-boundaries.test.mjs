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
