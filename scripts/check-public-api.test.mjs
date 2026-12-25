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
    '- export { b };',
    '- function a(x: string): void;',
    '- function b(): void;',
    '+ function a(x: number): void;',
  ]);
});

test('follows re-exports through the own files of an unbundled package', t => {
  const record = describe(t, {
    'dist/index.d.ts': "export * from './a.js';\nexport { Inner as Outer } from './b.js';",
    'dist/a.d.ts': 'export interface A { value: string }',
    'dist/b.d.ts': 'export type Inner = 1;',
  });
  assert.match(record, /interface A \{\n {4}value: string;/);
  assert.match(record, /type Inner = 1;/);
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
      'export declare const DUST = 546n;',
      'export declare const OFFSET = -1;',
      'export declare class C { private secret; #hidden; open: string }',
      'export declare const SDK_VERSION = "1.2.3";',
      'export declare const TOKENS: { readonly soda: { readonly decimals: 18 } };',
    ].join('\n'),
  });
  assert.match(record, /class C \{\n {4}open: string;\n\}/);
  assert.match(record, /const SDK_VERSION: string;/);
  assert.match(record, /const DUST: 546n;/);
  assert.match(record, /const OFFSET: -1;/);
  assert.match(record, /readonly soda: Data;/);
  assert.doesNotMatch(record, /Doc\.|secret|hidden|1\.2\.3|decimals/);
});

test('keeps the types inside the constants that hold schemas and functions', t => {
  const record = describe(t, {
    'dist/index.d.ts': [
      'interface Schema<T> { type: T }',
      "export declare const RESPONSE: Schema<{ status: Schema<['open', 'done']>; data: { hash: string } }>;",
      'export declare const client: { readonly v2: { get: (options: { deep: { id: string } }, pair: [string]) => void } };',
    ].join('\n'),
  });
  assert.match(record, /Schema<\[\n? *'open',\n? *'done'\n? *\]>/);
  assert.match(record, /hash: string/);
  assert.match(record, /id: string/);
  assert.match(record, /pair: \[\n? *string\n? *\]/);
  assert.doesNotMatch(record, /Data/);
});

test('records an own type that shares its name with a bundled private one', t => {
  const record = describe(
    t,
    {
      'dist/index.d.ts': 'type Connection$1 = 1;\nexport declare function get(): Connection$1;\nexport {};',
      'node_modules/@sodax/x-sdk/dist/index.d.ts': 'export type Connection = 2;',
    },
    { ...ENTRY, devDependencies: { '@sodax/x-sdk': 'workspace:*' } },
  );
  assert.match(record, /^type Connection = 1;/m);
});

test('swapped overloads and a constructor that turns private each show', t => {
  const [first, second] = ['(x: string): 1;', "(x: 'a'): 2;"].map(rest => `export declare function o${rest}`);
  const before = describe(t, { 'dist/index.d.ts': `${first}\n${second}\nexport declare class C { }` });
  const swapped = describe(t, { 'dist/index.d.ts': `${second}\n${first}\nexport declare class C { }` });
  const closed = describe(t, {
    'dist/index.d.ts': `${first}\n${second}\nexport declare class C { private constructor(); }`,
  });
  assert.notEqual(before, swapped);
  assert.deepEqual(changedLines(before, closed), ['+     private constructor();']);
});

test('removing one of two names for the same export shows', t => {
  const file = names => ({ 'dist/index.d.ts': `declare function make(): void;\nexport { ${names} };` });
  const changes = changedLines(describe(t, file('make, make as build')), describe(t, file('make as build')));
  assert.deepEqual(changes, ['- export { make };']);
});

test('an export that turns type-only shows', t => {
  const file = name => ({ 'dist/index.d.ts': `declare class C { }\nexport { ${name} };` });
  assert.deepEqual(changedLines(describe(t, file('C')), describe(t, file('type C'))), [
    '- export { C };',
    '+ export type { C };',
  ]);
});

test('names the original of a renamed export from another package', t => {
  const record = describe(t, {
    'dist/index.d.ts': "export { One as First } from 'one';\nexport * from 'one';",
    'node_modules/one/package.json': JSON.stringify({ name: 'one', types: './index.d.ts' }),
    'node_modules/one/index.d.ts': 'export type One = 1;',
  });
  assert.match(record, /export \{ One as First \} from 'one';/);
  assert.match(record, /export \* from 'one';/);
});

test('follows namespaces, both as files and bundled', t => {
  const files = describe(t, {
    'dist/index.d.ts': "export * as ns from './ns.js';",
    'dist/ns.d.ts': 'export interface Held { a: 1 }',
  });
  assert.match(files, /export \* as ns \{\n {4}export \{ Held \};\n\}/);
  assert.match(files, /^interface Held/m);
  const bundled = describe(t, {
    'dist/index.d.ts': 'interface Held { a: 1 }\ndeclare namespace ns { export { Held } }\nexport { ns };',
  });
  assert.match(bundled, /^interface Held/m);
});

test('records global declarations and the types they use', t => {
  const record = describe(t, {
    'dist/index.d.ts':
      'interface Wallet { id: 1 }\ndeclare global { interface Window { wallet?: Wallet } }\nexport {};',
  });
  assert.match(record, /global \{\n {4}interface Window \{\n {8}wallet\?: Wallet;/);
  assert.match(record, /^interface Wallet/m);
});

test('keeps the members of a list that a union type is derived from', t => {
  const record = describe(t, {
    'dist/index.d.ts': "export declare const KINDS: readonly ['a', 'b'];\nexport type Kind = (typeof KINDS)[number];",
  });
  assert.match(record, /KINDS: readonly \[\n? *'a',\n? *'b'\n? *\];/);
});

test('a type that comes from another package, or under another name, shows', t => {
  const record = line => describe(t, { 'dist/index.d.ts': `${line}\nexport declare function f(a: A): void;` });
  const one = record("import { A } from 'one';");
  assert.match(one, /f\(a: import\('one'\)\.A\): void/);
  assert.notEqual(one, record("import { A } from 'two';"));
  assert.notEqual(one, record("import { B as A } from 'one';"));
});

test('keeps different types that share a name apart, whatever the bundler numbers them', t => {
  const record = (first, second, parameter) =>
    describe(t, {
      'dist/index.d.ts': `type ${first} = 1;\ntype ${second} = 2;\nexport declare function f(a: ${parameter}): void;\nexport declare function g(a: ${first}, b: ${second}): void;\nexport {};`,
    });
  const before = record('A', 'A$1', 'A');
  assert.equal(before, record('A$1', 'A', 'A$1'));
  assert.notEqual(before, record('A', 'A$1', 'A$1'));
});

test('the numbers that TypeScript gives inferred parameters do not show', t => {
  const record = n =>
    describe(t, { 'dist/index.d.ts': `export declare const is: <K${n}>(e${n}: K${n}) => e${n} is K${n};` });
  assert.equal(record(''), record('_2'));
});

test('keeps the types inside a constant that is not a table of values', t => {
  const record = describe(t, { 'dist/index.d.ts': 'export declare const C: { opts: { timeout: number } };' });
  assert.match(record, /timeout: number/);
});

test('records every entry of a subpath pattern', t => {
  const record = describe(
    t,
    { 'dist/x/one/index.d.ts': 'export type One = 1;', 'dist/x/two/index.d.ts': 'export type Two = 2;' },
    { exports: { './x/*': { types: './dist/x/*/index.d.ts' } } },
  );
  assert.match(record, /=== pkg\/x\/one ===\n\nexport \{ One \};/);
  assert.match(record, /=== pkg\/x\/two ===\n\nexport \{ Two \};/);
});

test('fails when an entry was not built', t => {
  assert.throws(() => describe(t, {}), /Build the packages first/);
});
