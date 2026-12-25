import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { changedLines, describePackage } from './check-public-api.mjs';

// The root has no TypeScript of its own; every package that is built has it.
const ts = createRequire(new URL('../packages/sdk/package.json', import.meta.url))('typescript');

const ENTRY = { exports: { '.': { types: './dist/index.d.ts' } } };

const describe = (t, files, manifest = ENTRY) => {
  const dir = mkdtempSync(join(tmpdir(), 'check-public-api-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const all = { 'package.json': JSON.stringify({ name: 'pkg', type: 'module', ...manifest }), ...files };
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return describePackage(ts, dir);
};

test('a removed export and a changed signature each show', t => {
  const before = describe(t, {
    'dist/index.d.ts': 'export declare function a(x: string): void;\nexport declare function b(): void;',
  });
  const after = describe(t, { 'dist/index.d.ts': 'export declare function a(x: number): void;' });
  assert.deepEqual(changedLines(before, after), [
    '- export function a(x: string): void;',
    '- export function b(): void;',
    '+ export function a(x: number): void;',
  ]);
});

test('follows re-exports through the own files of an unbundled package', t => {
  const record = describe(t, {
    'dist/index.d.ts': "export * from './a.js';\nexport { Inner as Outer } from './b.js';",
    'dist/a.d.ts': 'export interface A { value: string }',
    'dist/b.d.ts': 'export type Inner = 1;',
  });
  assert.match(record, /export interface A \{\n {4}value: string;/);
  assert.match(record, /export type Inner = 1;/);
  assert.match(record, /export \{ Inner as Outer \};/);
});

test('names re-exports of another package without copying their types', t => {
  const record = describe(t, {
    'dist/index.d.ts': "import { One } from 'one';\nexport { One };\nexport * from 'all';",
    'node_modules/one/package.json': JSON.stringify({ name: 'one', types: './index.d.ts' }),
    'node_modules/one/index.d.ts': 'export type One = 1;',
    'node_modules/all/package.json': JSON.stringify({ name: 'all', types: './index.d.ts' }),
    'node_modules/all/index.d.ts': 'export type Every = 1;',
  });
  assert.match(record, /export \{ One \} from 'one';/);
  assert.match(record, /export \* from 'all';/);
  assert.doesNotMatch(record, /Every|= 1/);
});

test('records unexported types that an export refers to, but not unused or bundled private ones', t => {
  const record = describe(
    t,
    {
      'dist/index.d.ts':
        'interface Options { deep: Deep }\ntype Deep = 1;\ntype Unused = 2;\ntype Vendored$1 = 3;\nexport declare function run(options: Options, v: Vendored$1): void;\nexport {};',
      'node_modules/@sodax/x-sdk/dist/index.d.ts': 'export type Vendored = 3;',
    },
    { ...ENTRY, devDependencies: { '@sodax/x-sdk': 'workspace:*' } },
  );
  assert.match(record, /^interface Options/m);
  assert.match(record, /^type Deep = 1;/m);
  assert.match(record, /run\(options: Options, v: Vendored\): void/);
  assert.doesNotMatch(record, /type Vendored|Unused/);
});

test('leaves out comments, private members, versions and the data inside constants', t => {
  const record = describe(t, {
    'dist/index.d.ts': [
      '/** Doc. */',
      'export declare class C { private secret; #hidden; open: string }',
      'export declare const VERSION = "1.2.3";',
      'export declare const TOKENS: { readonly soda: { readonly decimals: 18 } };',
    ].join('\n'),
  });
  assert.match(record, /export class C \{\n {4}open: string;\n\}/);
  assert.match(record, /export const VERSION: string;/);
  assert.match(record, /readonly soda: Data;/);
  assert.doesNotMatch(record, /Doc\.|secret|hidden|1\.2\.3|decimals/);
});

test('records every entry of a subpath pattern', t => {
  const record = describe(
    t,
    { 'dist/x/one/index.d.ts': 'export type One = 1;', 'dist/x/two/index.d.ts': 'export type Two = 2;' },
    { exports: { './x/*': { types: './dist/x/*/index.d.ts' } } },
  );
  assert.match(record, /=== pkg\/x\/one ===\n\nexport type One = 1;/);
  assert.match(record, /=== pkg\/x\/two ===\n\nexport type Two = 2;/);
});

test('fails when an entry was not built', t => {
  assert.throws(() => describe(t, {}), /Build the packages first/);
});
