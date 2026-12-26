#!/usr/bin/env node
// Entry bundle gate for @sodax/sdk, run from the package dir as part of its `checkTs` script.
// Core builds an instance from the chain and feature entries it is handed, and an app carries the folders of those
// entries and no other. Every folder's entry carries one marker string, `sodax:chain:<type>` or
// `sodax:feature:<name>`, so for each set of entries in BUNDLES, built from source with esbuild:
//   1. the bundle holds the markers of the entries it was handed, and no other;
//   2. the files with bytes in the bundle sit in core or in the folders of those entries, by esbuild's own list.
// Packages stay outside the bundle: the gate is about which of the SDK's own folders an entry brings.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const SRC_DIR = 'src';
const ASSEMBLE = './shared/entities/assemble.js';
const MARKER = /sodax:(chain|feature):([A-Za-z]+)/g;
const KINDS = { chain: 'chains', feature: 'features' };

const foldersIn = dir =>
  readdirSync(path.join(SRC_DIR, dir), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();

/** The source of an entry file that hands core the entries of `chains` and `features`, each a list of folder names. */
export function entrySource({ chains, features }) {
  const imports = [
    ...chains.map(name => `import { ${name} } from './chains/${name}/entry.js';`),
    ...features.map(name => `import { ${name} } from './features/${name}/entry.js';`),
  ];
  const record = names => (names.length > 0 ? `{ ${names.join(', ')} }` : '{}');
  const handed = `{ chains: ${record(chains)}, features: ${record(features)} }`;
  return [
    `import { assemble } from '${ASSEMBLE}';`,
    ...imports,
    `export const sodax = assemble(undefined, ${handed});`,
  ].join('\n');
}

/**
 * Violations of rules 1 and 2 for one bundle. `expected` names the chain and feature folders the entry was handed,
 * `text` is the bundle, and `emitted` the files with bytes in it.
 */
export function findEntryBundleViolations(name, expected, text, emitted) {
  const wanted = new Set([
    ...expected.chains.map(folder => `chains/${folder}`),
    ...expected.features.map(folder => `features/${folder}`),
  ]);
  const marked = new Set([...text.matchAll(MARKER)].map(([, kind, folder]) => `${KINDS[kind]}/${folder}`));
  const loaded = new Set(
    emitted
      .map(
        file =>
          file
            .split(path.sep)
            .join('/')
            .match(/^src\/((?:chains|features)\/[^/]+)\/./)?.[1],
      )
      .filter(Boolean),
  );

  const violations = [];
  for (const folder of wanted) {
    if (!marked.has(folder)) violations.push(`${name}: the bundle lacks the marker of src/${folder}`);
  }
  for (const folder of marked) {
    if (!wanted.has(folder)) violations.push(`${name}: the bundle holds the marker of src/${folder}`);
  }
  for (const folder of loaded) {
    if (!wanted.has(folder)) violations.push(`${name}: the bundle holds code of src/${folder}`);
  }
  return violations;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const BUNDLES = {
    'every entry': { chains: foldersIn('chains'), features: foldersIn('features') },
    'the EVM entry and the swaps entry': { chains: ['evm'], features: ['swaps'] },
    'no entry': { chains: [], features: [] },
  };
  const violations = [];
  const sizes = [];
  for (const [name, expected] of Object.entries(BUNDLES)) {
    const { outputFiles, metafile } = await build({
      stdin: { contents: entrySource(expected), resolveDir: SRC_DIR, sourcefile: 'entry.ts', loader: 'ts' },
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      packages: 'external',
      write: false,
      metafile: true,
      logLevel: 'silent',
    });
    const [output] = Object.values(metafile.outputs);
    const emitted = Object.keys(output.inputs).filter(file => output.inputs[file].bytesInOutput > 0);
    violations.push(...findEntryBundleViolations(name, expected, outputFiles[0].text, emitted));
    sizes.push(`${name}: ${emitted.length} files`);
  }

  for (const violation of violations) console.error(violation);
  if (violations.length > 0) {
    console.error(
      `check-entry-bundles: ${violations.length} violation(s). An app carries core and the folders of the entries it hands over: keep core free of chain and feature folders, and give every folder's entry its marker.`,
    );
    process.exit(1);
  }
  console.log(`check-entry-bundles: each bundle holds the folders of its entries and no other (${sizes.join(', ')})`);
}
