#!/usr/bin/env node
/**
 * Loads every built subpath with import and with require() and checks its runtime exports, then builds and signs
 * transactions and compares them with the unbundled `@stacks/transactions`. No network access.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as upstream from '@stacks/transactions';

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

console.log('\n=== same bytes as @stacks/transactions ===');
// The build replaces the crypto and clone packages of `@stacks/transactions`; the unbundled one still uses its own.
async function signedBytes(stacks, seed) {
  const senderKey = `${seed.toString(16).padStart(2, '0').repeat(32)}01`;
  const publicKey = stacks.privateKeyToPublic(senderKey);
  const address = stacks.getAddressFromPrivateKey(senderKey);
  const common = { network: 'mainnet', fee: 300n, nonce: BigInt(seed) };
  const call = {
    ...common,
    contractAddress: 'SP1D5PA98M0PF9Z4Q4N2CDTMTD7XSZ6GE7QQG5XBX',
    contractName: 'asset-manager',
    functionName: 'transfer',
    functionArgs: [
      stacks.Cl.uint(seed),
      stacks.Cl.principal(address),
      stacks.Cl.tuple({ to: stacks.Cl.bufferFromHex('00ff'), memo: stacks.Cl.some(stacks.Cl.stringUtf8('š')) }),
    ],
    postConditions: [stacks.Pc.principal(address).willSendEq(seed).ustx()],
  };
  const transactions = [
    await stacks.makeSTXTokenTransfer({ ...common, recipient: address, amount: BigInt(seed), memo: 'm', senderKey }),
    await stacks.makeContractCall({ ...call, senderKey }),
    await stacks.makeUnsignedContractCall({ ...call, publicKey }),
  ];
  const signers = transactions.slice(0, 2).map(transaction => transaction.verifyOrigin());
  return JSON.stringify([publicKey, address, signers, transactions.map(each => [each.serialize(), each.txid()])]);
}
const seeds = Array.from({ length: 20 }, (_, index) => index + 1);
for (const seed of seeds) {
  if ((await signedBytes(core, seed)) !== (await signedBytes(upstream, seed))) fail(`seed ${seed}: different bytes`);
}
ok(`${seeds.length} keys: same addresses, signed and unsigned transactions, and recovered signers`);

if (failed) {
  console.error('\nverify-runtime-smoke: FAILED');
  process.exit(1);
}
console.log(
  '\nverify-runtime-smoke: OK (subpaths load with import and require, named exports verified, same signed bytes as upstream)',
);
