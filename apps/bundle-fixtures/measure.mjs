// What a built app holds: the bytes of its JavaScript, and the entries found in it by their markers.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const MARKER = /sodax:(?:chain|feature|wallets):[A-Za-z]+/g;

/** Every JavaScript file under `dir`. */
export function scriptsIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.m?js$/.test(entry.name))
    .map(entry => path.join(entry.parentPath, entry.name))
    .sort();
}

/** The gzipped bytes of `files` together, and the markers their text holds. */
export function measure(files) {
  const texts = files.map(file => readFileSync(file, 'utf8'));
  return {
    bytes: texts.reduce((sum, text) => sum + gzipSync(text).length, 0),
    markers: [...new Set(texts.flatMap(text => text.match(MARKER) ?? []))].sort(),
  };
}

/** Each chain type and feature that the built SDK in `dist` gives a path, with its marker. */
export function entriesIn(dist) {
  return ['chains', 'features'].flatMap(kind =>
    readdirSync(path.join(dist, kind), { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(({ name }) => ({ kind, name, marker: `sodax:${kind.slice(0, -1)}:${name}` })),
  );
}

/** Each chain type that the built wallet package in `dist` gives a path, with the marker of its wallet code. */
export function walletsIn(dist) {
  return readdirSync(path.join(dist, 'xchains'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(({ name }) => ({ name, marker: `sodax:wallets:${name}` }));
}

/** What is wrong with the markers found in an app, against the ones it must hold and no other. */
export function markerViolations(found, expected) {
  return [
    ...expected.filter(marker => !found.includes(marker)).map(marker => `lacks ${marker}`),
    ...found.filter(marker => !expected.includes(marker)).map(marker => `holds ${marker}`),
  ];
}

/** What is wrong with the sizes of one bundler's apps, each given as gzipped bytes, against the budgets. */
export function sizeViolations(bytes, budgets) {
  const added = app => bytes[app] - bytes.baseline;
  const share = added('evm-swaps') / added('everything');
  const violations = [];
  if (!(share <= budgets.evmAndSwapsShareOfEverything)) {
    violations.push(
      `the app with EVM and swaps adds ${added('evm-swaps')} B, ${(share * 100).toFixed(1)}% of the ${added('everything')} B that everything adds; the budget is ${budgets.evmAndSwapsShareOfEverything * 100}%`,
    );
  }
  if (!(added('helper') <= budgets.helperBytes)) {
    violations.push(`the app with one helper adds ${added('helper')} B; the budget is ${budgets.helperBytes} B`);
  }
  const addedByWallets = app => bytes[app] - bytes['wallet-hook'];
  const walletsShare = addedByWallets('wallet-evm') / addedByWallets('wallet-everything');
  if (!(walletsShare <= budgets.evmWalletsShareOfEveryWallet)) {
    violations.push(
      `the app with EVM wallets adds ${(walletsShare * 100).toFixed(1)}% of what every chain type's wallets add; the budget is ${budgets.evmWalletsShareOfEveryWallet * 100}%`,
    );
  }
  return violations;
}
