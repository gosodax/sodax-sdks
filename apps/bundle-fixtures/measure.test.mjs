import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { entriesIn, markerViolations, measure, scriptsIn, sizeViolations, walletsIn } from './measure.mjs';

const BUDGETS = { evmAndSwapsShareOfEverything: 0.45, helperBytes: 5000, evmWalletsShareOfEveryWallet: 0.3 };
const WALLETS = { 'wallet-hook': 200, 'wallet-evm': 400, 'wallet-everything': 1200 };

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

test('reads the chain types of the wallet package from its folders', () => {
  const dist = mkdtempSync(path.join(tmpdir(), 'dist-'));
  mkdirSync(path.join(dist, 'xchains', 'evm'), { recursive: true });

  assert.deepEqual(walletsIn(dist), [{ name: 'evm', marker: 'sodax:wallets:evm' }]);
});

test('names a missing marker and one that should not be there', () => {
  assert.deepEqual(
    markerViolations(['sodax:chain:evm', 'sodax:chain:solana'], ['sodax:chain:evm', 'sodax:feature:swaps']),
    ['lacks sodax:feature:swaps', 'holds sodax:chain:solana'],
  );
  assert.deepEqual(markerViolations(['sodax:chain:evm'], ['sodax:chain:evm']), []);
});

test('holds the listed app to its share of everything, after taking off what the bundler emits by itself', () => {
  assert.deepEqual(
    sizeViolations({ ...WALLETS, baseline: 100, 'evm-swaps': 550, everything: 1100, helper: 200 }, BUDGETS),
    [],
  );
  assert.match(
    sizeViolations({ ...WALLETS, baseline: 100, 'evm-swaps': 560, everything: 1100, helper: 200 }, BUDGETS)[0],
    /adds 460 B, 46\.0% of the 1000 B/,
  );
});

test('holds the helper app to its bytes, and fails when a size is missing', () => {
  assert.match(
    sizeViolations({ ...WALLETS, baseline: 100, 'evm-swaps': 200, everything: 1100, helper: 5200 }, BUDGETS)[0],
    /one helper adds 5100 B/,
  );
  assert.equal(
    sizeViolations({ ...WALLETS, baseline: 100, 'evm-swaps': 200, everything: 100, helper: 200 }, BUDGETS).length,
    1,
  );
});

test('holds the EVM wallets app to its share, after taking off React and the hooks', () => {
  const bytes = { baseline: 100, 'evm-swaps': 200, everything: 1100, helper: 200, ...WALLETS };
  assert.deepEqual(sizeViolations(bytes, BUDGETS), []);
  assert.match(sizeViolations({ ...bytes, 'wallet-evm': 600 }, BUDGETS)[0], /adds 40\.0% of what every chain type/);
  assert.equal(sizeViolations({ ...bytes, 'wallet-evm': undefined }, BUDGETS).length, 1);
});
