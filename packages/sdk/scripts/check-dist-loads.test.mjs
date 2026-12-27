import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { droppableEntries, markersIn, reachedFrom, staticImports } from './check-dist-loads.mjs';

const ts = createRequire(import.meta.url)('typescript');
const FILES = {
  'dist/index.mjs': 'import { a } from "./core-1.mjs";\nexport * from "./shared-2.mjs";\nimport "viem";\n',
  'dist/core-1.mjs': 'export const a = 1;\nexport const later = () => import("./chains/evm/index.mjs");\n',
  'dist/shared-2.mjs': 'export const b = 2;\n',
  'dist/chains/evm/index.mjs': 'export { t as evm } from "../../entry-3.mjs";\n',
  'dist/entry-3.mjs': 'import { a } from "./core-1.mjs";\nexport const t = { marker: "sodax:chain:evm", a };\n',
};
const read = file => FILES[file];
const MARKERS = ['sodax:chain:evm', 'sodax:chain:evmos', 'sodax:feature:swaps'];

test('lists the relative files of static imports and re-exports, and not an import()', () => {
  assert.deepEqual(staticImports(ts, 'dist/index.mjs', FILES['dist/index.mjs']), ['dist/core-1.mjs', 'dist/shared-2.mjs']);
  assert.deepEqual(staticImports(ts, 'dist/core-1.mjs', FILES['dist/core-1.mjs']), []);
  assert.deepEqual(staticImports(ts, 'dist/chains/evm/index.mjs', FILES['dist/chains/evm/index.mjs']), ['dist/entry-3.mjs']);
});

test('follows static imports from an entry to every file it loads', () => {
  assert.deepEqual([...reachedFrom(ts, read, 'dist/index.mjs')].sort(), ['dist/core-1.mjs', 'dist/index.mjs', 'dist/shared-2.mjs']);
  assert.deepEqual([...reachedFrom(ts, read, 'dist/chains/evm/index.mjs')].sort(), [
    'dist/chains/evm/index.mjs',
    'dist/core-1.mjs',
    'dist/entry-3.mjs',
  ]);
});

test('finds the entries a set of files holds by their markers', () => {
  assert.deepEqual(markersIn(read, reachedFrom(ts, read, 'dist/index.mjs'), MARKERS), []);
  assert.deepEqual(markersIn(read, reachedFrom(ts, read, 'dist/chains/evm/index.mjs'), MARKERS), ['sodax:chain:evm']);
  const longer = () => 'export const t = { marker: "sodax:chain:evmos" };\n';
  assert.deepEqual(markersIn(longer, ['dist/entry-4.mjs'], MARKERS), ['sodax:chain:evmos']);
});

test('counts an entry as droppable when it is an object literal or a call marked pure', () => {
  const text = [
    'const evm = /* @__PURE__ */ chainEntry({',
    '\tmarker: "sodax:chain:evm",',
    '});',
    'const staking = {',
    '\tmarker: "sodax:feature:staking",',
    '};',
    'const swaps = featureEntry({',
    '\tmarker: "sodax:feature:swaps",',
    '});',
    'const dex = register({',
    '\tmarker: "sodax:feature:dex",',
    '});',
  ].join('\n');
  assert.deepEqual(droppableEntries(text), ['sodax:chain:evm', 'sodax:feature:staking']);
});
