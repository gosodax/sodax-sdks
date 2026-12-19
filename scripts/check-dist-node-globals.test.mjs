import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { findNodeGlobalRefs, listScripts } from './check-dist-node-globals.mjs';

// The root has no TypeScript of its own; every package that runs this gate has it.
const ts = createRequire(new URL('../packages/sdk/package.json', import.meta.url))('typescript');

const scan = (t, files) => {
  const dir = mkdtempSync(join(tmpdir(), 'check-dist-node-globals-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return findNodeGlobalRefs(ts, listScripts(dir)).map(
    ({ file, line, name }) => `${file.slice(dir.length + 1)}:${line} ${name}`,
  );
};

test('flags a module-scope read of the global Buffer (#795)', t => {
  const refs = scan(t, {
    'index.mjs': 'class BitString {\n  static EMPTY = new BitString(Buffer.alloc(0));\n}\nexport { BitString };\n',
  });
  assert.deepEqual(refs, ['index.mjs:2 Buffer']);
});

test('flags every Node-only global in ESM, including nested chunks', t => {
  const refs = scan(t, {
    'index.mjs': 'export const env = process.env.NODE_ENV;\nexport const g = global;\n',
    'chunks/a.js': 'export const later = () => setImmediate(() => {}, __dirname, __filename);\n',
  });
  assert.deepEqual(refs.sort(), [
    'chunks/a.js:1 __dirname',
    'chunks/a.js:1 __filename',
    'chunks/a.js:1 setImmediate',
    'index.mjs:1 process',
    'index.mjs:2 global',
  ]);
});

test('accepts imported and locally declared bindings', t => {
  const refs = scan(t, {
    'index.mjs':
      "import { Buffer } from 'buffer';\nconst process = { env: {} };\nexport const a = [Buffer.alloc(0), process.env];\n",
    'index.cjs': "const { Buffer } = require('buffer');\nmodule.exports = Buffer.alloc(0);\n",
  });
  assert.deepEqual(refs, []);
});

test('accepts reads guarded by typeof, and only on the guarded side', t => {
  const refs = scan(t, {
    'index.mjs': [
      "export const node = typeof process !== 'undefined' && !!process.versions && !!process.versions.node;",
      "export const root = typeof global == 'object' && global && global.Object === Object && global;",
      "export const env = typeof process === 'object' ? process.env : {};",
      "export const leak = typeof process === 'object' ? {} : process.env;",
      "export const unrelated = typeof window !== 'undefined' && Buffer.alloc(0);",
    ].join('\n'),
  });
  assert.deepEqual(refs, ['index.mjs:4 process', 'index.mjs:5 Buffer']);
});

test('skips source maps and declaration files', t => {
  assert.deepEqual(scan(t, { 'index.mjs.map': 'Buffer', 'index.d.ts': 'declare const x: Buffer;' }), []);
});
