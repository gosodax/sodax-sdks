import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { entriesIn, markerViolations, measure, scriptsIn, sizeViolations } from './measure.mjs';

const BUDGETS = { evmAndSwapsShareOfEverything: 0.45, helperBytes: 5000 };

test('finds the scripts of an app in every folder, and the markers in them', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'measure-'));
  mkdirSync(path.join(dir, 'chunks'));
  writeFileSync(path.join(dir, 'app.js'), 'const a = "sodax:chain:evm"; const b = "sodax:chain:evm";');
  writeFileSync(path.join(dir, 'chunks', 'later.mjs'), 'const c = "sodax:feature:moneyMarket";');
  writeFileSync(path.join(dir, 'index.html'), '<p>sodax:chain:solana</p>');

  const files = scriptsIn(dir);

  assert.deepEqual(files, [path.join(dir, 'app.js'), path.join(dir, 'chunks', 'later.mjs')]);
  assert.deepEqual(measure(files).markers, ['sodax:chain:evm', 'sodax:feature:moneyMarket']);
  assert.ok(measure(files).bytes > 0);
});

test('reads the chain types and features from the folders of the built SDK', () => {
  const dist = mkdtempSync(path.join(tmpdir(), 'dist-'));
  mkdirSync(path.join(dist, 'chains', 'evm'), { recursive: true });
  mkdirSync(path.join(dist, 'features', 'moneyMarket'), { recursive: true });
  writeFileSync(path.join(dist, 'chains', 'index.mjs'), '');

  assert.deepEqual(entriesIn(dist), [
    { kind: 'chains', name: 'evm', marker: 'sodax:chain:evm' },
    { kind: 'features', name: 'moneyMarket', marker: 'sodax:feature:moneyMarket' },
  ]);
});

test('names a missing marker and one that should not be there', () => {
  assert.deepEqual(
    markerViolations(['sodax:chain:evm', 'sodax:chain:solana'], ['sodax:chain:evm', 'sodax:feature:swaps']),
    ['lacks sodax:feature:swaps', 'holds sodax:chain:solana'],
  );
  assert.deepEqual(markerViolations(['sodax:chain:evm'], ['sodax:chain:evm']), []);
});

test('holds the listed app to its share of everything, after taking off what the bundler emits by itself', () => {
  assert.deepEqual(sizeViolations({ baseline: 100, 'evm-swaps': 550, everything: 1100, helper: 200 }, BUDGETS), []);
  assert.match(
    sizeViolations({ baseline: 100, 'evm-swaps': 560, everything: 1100, helper: 200 }, BUDGETS)[0],
    /adds 460 B, 46\.0% of the 1000 B/,
  );
});

test('holds the helper app to its bytes, and fails when a size is missing', () => {
  assert.match(
    sizeViolations({ baseline: 100, 'evm-swaps': 200, everything: 1100, helper: 5200 }, BUDGETS)[0],
    /one helper adds 5100 B/,
  );
  assert.equal(sizeViolations({ baseline: 100, 'evm-swaps': 200, everything: 100, helper: 200 }, BUDGETS).length, 1);
});
