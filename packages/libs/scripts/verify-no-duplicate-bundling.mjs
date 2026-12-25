#!/usr/bin/env node
/**
 * Fails if a consumer dist contains the bundled `@stacks/*` source, which must live only in `@sodax/libs`. Run after
 * `pnpm build:packages`.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, '..', '..', '..');

/** Strings that appear only when a package's source is bundled inline, not when it is merely imported. */
const FORBIDDEN_INLINE_MARKERS = {
  '@stacks/transactions': [
    'function makeContractCall(',
    'function broadcastTransaction(',
    'function fetchCallReadOnlyFunction(',
  ],
  '@stacks/network': ['function createNetwork(', 'function networkFrom('],
  '@stacks/connect': [
    // RPC method names such as "stx_callContract" are not safe markers: consumers use them at their own call sites.
    '"blockstack-session"',
    '"authenticationRequest"',
    '"connect-modal"',
  ],
};

// Walk each consumer's whole dist so code-split entries (xchains/*) aren't missed.
const CONSUMER_DIST_ROOTS = ['packages/sdk/dist', 'packages/wallet-sdk-core/dist', 'packages/wallet-sdk-react/dist'];

function walkJs(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) out.push(...walkJs(p));
    else if (/\.(mjs|cjs)$/.test(name)) out.push(p);
  }
  return out;
}

let failed = false;
const fail = msg => {
  console.error(`FAIL: ${msg}`);
  failed = true;
};

let checked = 0;
for (const distRoot of CONSUMER_DIST_ROOTS) {
  const absRoot = join(repoRoot, distRoot);
  if (!existsSync(absRoot)) {
    // A dist may not be built yet when this script runs standalone.
    continue;
  }
  for (const absPath of walkJs(absRoot)) {
    checked++;
    const src = readFileSync(absPath, 'utf8');
    const relPath = relative(repoRoot, absPath);

    for (const [pkg, markers] of Object.entries(FORBIDDEN_INLINE_MARKERS)) {
      const leaked = markers.filter(m => src.includes(m));
      if (leaked.length > 0) {
        fail(`${relPath}: ${pkg} appears to be bundled inline (found: ${leaked.join(', ')})`);
      }
    }
  }
}

if (checked === 0) {
  console.error('verify-no-duplicate-bundling: no consumer dists found — run `pnpm build:packages` first');
  process.exit(1);
}

if (failed) {
  console.error('\nverify-no-duplicate-bundling: FAILED — a problem dep leaked back into a consumer dist.');
  console.error(
    'Check that no consumer tsdown.config.ts has the dep in `alwaysBundle`. It should only be bundled in @sodax/libs.',
  );
  process.exit(1);
}

console.log(`verify-no-duplicate-bundling: OK (${checked} consumer dists checked)`);
