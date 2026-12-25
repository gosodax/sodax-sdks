#!/usr/bin/env node
/** Loads every built subpath with import and with require() and checks its runtime exports, without network access. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distRoot = join(__dirname, '..', 'dist');
const require = createRequire(import.meta.url);

// On Windows, import() would parse a bare `C:\…` path as a `c:` URL.
const importDist = relFile => import(pathToFileURL(join(distRoot, relFile)).href);

let failed = false;
const ok = msg => console.log('OK:', msg);
const fail = msg => {
  console.error('FAIL:', msg);
  failed = true;
};

// Mirrors the named exports of each `src/<subpath>/index.ts`; update both together.
const EXPECTED_EXPORTS = {
  'stacks/core': [
    'Cl',
    'serializeCV',
    'cvToString',
    'deserializeCV',
    'someCV',
    'uintCV',
    'noneCV',
    'parseContractId',
    'broadcastTransaction',
    'fetchCallReadOnlyFunction',
    'getAddressFromPrivateKey',
    'makeContractCall',
    'makeSTXTokenTransfer',
    'PostConditionMode',
    'makeUnsignedContractCall',
    'fetchFeeEstimateTransaction',
    'validateStacksAddress',
    'serializePayloadBytes',
    'privateKeyToPublic',
    'publicKeyToHex',
    'createNetwork',
    'networkFrom',
  ],
  'stacks/connect': ['request', 'disconnect'],
};

function assertExportsPresent(subpath, mod) {
  for (const name of EXPECTED_EXPORTS[subpath]) {
    if (mod[name] === undefined) fail(`${subpath}: missing export ${name}`);
  }
  ok(`${subpath}: all ${EXPECTED_EXPORTS[subpath].length} expected exports present`);
}

console.log('=== stacks/core (ESM) ===');
const core = await importDist('stacks/core/index.mjs');
assertExportsPresent('stacks/core', core);
if (typeof core.Cl === 'object' && core.Cl !== null) ok('Cl is a namespace object');
else fail(`Cl=${typeof core.Cl}`);

console.log('\n=== stacks/connect (ESM) ===');
const connect = await importDist('stacks/connect/index.mjs');
assertExportsPresent('stacks/connect', connect);
if (typeof connect.request === 'function' && typeof connect.disconnect === 'function') {
  ok('request + disconnect are functions');
} else {
  fail(`shape: request=${typeof connect.request} disconnect=${typeof connect.disconnect}`);
}

console.log('\n=== require() from CommonJS ===');
for (const subpath of Object.keys(EXPECTED_EXPORTS)) {
  try {
    assertExportsPresent(subpath, require(`@sodax/libs/${subpath}`));
  } catch (e) {
    fail(`${subpath} require failed: ${e.message}`);
  }
}

if (failed) {
  console.error('\nverify-runtime-smoke: FAILED');
  process.exit(1);
}
console.log('\nverify-runtime-smoke: OK (subpaths load with import and require, named exports verified)');
