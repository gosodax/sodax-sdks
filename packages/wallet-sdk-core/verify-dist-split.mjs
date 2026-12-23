import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// An app that imports one wallet must not bundle another chain's code, so each provider has to stay in its own chunk.
const IMPORT = /^(?:import|export)\b[^'"]*?['"](\.[^'"]+)['"];?$/gm;

function filesLoadedBy(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const [, path] of readFileSync(file, 'utf8').matchAll(IMPORT)) filesLoadedBy(join(dirname(file), path), seen);
  return seen;
}

const index = readFileSync('dist/index.mjs', 'utf8');
const code = index.replace(/^(?:import|export)\b[^;]*;$/gm, '').replace(/^\/\/.*$/gm, '');
assert.equal(code.trim(), '', 'dist/index.mjs must only re-export: code in it reaches every app');

const chains = readdirSync('dist/chains').filter(name => name.endsWith('.mjs'));
for (const chain of chains) {
  const loaded = [...filesLoadedBy(join('dist/chains', chain))].map(file => readFileSync(file, 'utf8')).join('\n');
  const providers = loaded.match(/\bextends BaseWalletProvider\b/g) ?? [];
  assert.equal(providers.length, 1, `dist/chains/${chain} loads ${providers.length} wallet providers`);
}
console.log(`wallet-sdk-core keeps ${chains.length} chains apart`);
