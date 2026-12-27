import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { listEntryExports } from './list-entry-exports.mjs';

const ts = createRequire(import.meta.url)('typescript');

test('lists run-time names from the module and type names from its declarations', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'entry-exports-'));
  t.after(() => rmSync(dir, { recursive: true }));
  writeFileSync(join(dir, 'other.d.ts'), 'export type FromOther = string;\nexport declare const fromOther: number;\n');
  writeFileSync(join(dir, 'other.js'), 'export const fromOther = 1;\n');
  writeFileSync(
    join(dir, 'entry.d.ts'),
    [
      "export * from './other.js';",
      'export declare const value: number;',
      'export declare class Service {}',
      'export type Shape = { a: string };',
      'export declare enum DeclaredOnly { A = 0 }',
      'declare class Hidden {}',
      'export type { Hidden };',
    ].join('\n'),
  );
  writeFileSync(
    join(dir, 'entry.js'),
    "export * from './other.js';\nexport const value = 1;\nexport class Service {}\n",
  );
  writeFileSync(join(dir, 'package.json'), '{ "type": "module" }');

  assert.deepEqual(
    await listEntryExports(ts, { moduleFile: join(dir, 'entry.js'), declarationFile: join(dir, 'entry.d.ts') }),
    { values: ['Service', 'fromOther', 'value'], types: ['DeclaredOnly', 'FromOther', 'Hidden', 'Service', 'Shape'] },
  );
});
