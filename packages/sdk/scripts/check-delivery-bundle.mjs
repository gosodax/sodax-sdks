#!/usr/bin/env node
// Delivery bundle gate for @sodax/sdk, run from the package dir as the tail of its `checkTs` script.
// Every app carries src/delivery/ whichever chains it uses, so its bundle must hold no chain's code and stay small:
//   1. no module of a chain folder, and no package loaded from SDK source outside DELIVERY_PACKAGES, used or not;
//   2. no module of the `buffer` package, whichever module loads it;
//   3. a gzipped size within scripts/delivery-bundle-budget.json.
// `@sodax/types` stays out of the bundle: its chain data ships with every app already and would hide delivery's size.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { DELIVERY_PACKAGES } from '../../../scripts/check-sdk-chain-boundaries.mjs';

const ENTRY = 'src/delivery/index.ts';
const SRC_DIR = 'src/';
const CHAINS_DIR = 'src/chains/';
const BUDGET_FILE = 'scripts/delivery-bundle-budget.json';
const OUTSIDE_BUNDLE = '@sodax/types';

const BUFFER_MODULE = /node_modules\/buffer\//;

const packageOf = specifier =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

/**
 * Violations of rules 1 and 2 in a bundle. `loaded` maps every module the bundle reads to its imports, each with the
 * specifier as written (`original`), as esbuild's metafile lists them. `emitted` names the modules with bytes in the
 * output: a package's own modules count only there, because a bundler drops the parts of a package nothing uses.
 */
export function findBundleViolations(loaded, emitted) {
  const violations = [];
  for (const [file, { imports }] of Object.entries(loaded)) {
    if (!file.startsWith(SRC_DIR)) continue;
    if (file.startsWith(CHAINS_DIR)) violations.push(`${file}: delivery loads a chain folder's module`);
    for (const { original } of imports) {
      if (!original || original.startsWith('.')) continue;
      const name = packageOf(original);
      if (!DELIVERY_PACKAGES.includes(name)) violations.push(`${file}: loads the package "${name}"`);
    }
  }
  for (const file of emitted) {
    if (BUFFER_MODULE.test(file)) violations.push(`${file}: the bundle holds the "buffer" package`);
  }
  return violations;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { outputFiles, metafile } = await build({
    entryPoints: [ENTRY],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    minify: true,
    external: [OUTSIDE_BUNDLE],
    write: false,
    metafile: true,
    logLevel: 'silent',
  });
  const [output] = Object.values(metafile.outputs);
  const emitted = Object.keys(output.inputs).filter(file => output.inputs[file].bytesInOutput > 0);

  const violations = findBundleViolations(metafile.inputs, emitted);
  const gzipBytes = gzipSync(outputFiles[0].contents).length;
  const { maxGzipBytes } = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'));
  if (gzipBytes > maxGzipBytes) {
    violations.push(`the bundle is ${gzipBytes} B gzipped, over the budget of ${maxGzipBytes} B in ${BUDGET_FILE}`);
  }

  for (const violation of violations) console.error(violation);
  if (violations.length > 0) {
    console.error(
      `check-delivery-bundle: ${violations.length} violation(s). Delivery is paid for by every app: keep chain code in its chain folder, and raise the budget only for a deliberate increase.`,
    );
    process.exit(1);
  }
  console.log(
    `check-delivery-bundle: ${emitted.length} modules, ${gzipBytes} B gzipped of a ${maxGzipBytes} B budget, no chain code`,
  );
}
