// Captures the parity fixtures in test/fixtures/ from the upstream Bitcoin packages (needs Node 22.18+ to import TypeScript).
//
//   node scripts/capture-fixtures.mjs <dir>...   each dir's node_modules has bitcoinjs-lib, ecpair, bip322-js,
//                                                @bitcoinerlab/secp256k1 and secp256k1
//
// Pass one dir per version to cover (the one SODAX shipped and the one ported); their results must match.
// test/parity.test.ts runs the same scenarios through this package.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { signPsbt } from '../test/psbt.ts';
import { fixRandomness, runScenarios } from '../test/scenarios.ts';

fixRandomness();

const PACKAGES = ['bitcoinjs-lib', 'ecpair', 'bip322-js', '@bitcoinerlab/secp256k1', 'secp256k1'];

async function capture(upstreamDir) {
  const require = createRequire(join(upstreamDir, 'package.json'));
  const [bitcoin, { ECPairFactory }, { Signer }, ecc, secp256k1] = PACKAGES.map(name => require(name));
  const ECPair = ECPairFactory(ecc);
  bitcoin.initEccLib(ecc);

  const payment = ({ publicKey: pubkey, network }, addressType) => {
    const { p2pkh, p2sh, p2tr, p2wpkh } = bitcoin.payments;
    if (addressType === 'P2PKH') return p2pkh({ pubkey, network });
    if (addressType === 'P2WPKH') return p2wpkh({ pubkey, network });
    if (addressType === 'P2SH') return p2sh({ redeem: p2wpkh({ pubkey, network }), network });
    return p2tr({ internalPubkey: pubkey.subarray(1), network });
  };

  const results = await runScenarios({
    networks: bitcoin.networks,
    keyPair: (privateKey, network) => ECPair.fromPrivateKey(privateKey, { network }),
    payment,
    tapTweak: xOnly => bitcoin.crypto.taggedHash('TapTweak', xOnly),
    addTweak: (xOnly, tweak) => ecc.xOnlyPointAddTweak(xOnly, tweak),
    isXOnlyPoint: xOnly => ecc.isXOnlyPoint(xOnly),
    signRecoverable: (hash, privateKey) => {
      const { signature, recid } = secp256k1.ecdsaSign(hash, Uint8Array.from(privateKey));
      return { signature, recovery: recid };
    },
    signMessage: async (keyPair, addressType, message) =>
      Signer.sign(keyPair.toWIF(), payment(keyPair, addressType).address, message),
    signPsbt: (signer, spent) => signPsbt(bitcoin, signer, spent),
    decodeBech32: address => bitcoin.address.fromBech32(address),
    decodeBase58Check: address => bitcoin.address.fromBase58Check(address),
  });

  const versionOf = name =>
    JSON.parse(readFileSync(join(upstreamDir, 'node_modules', name, 'package.json'), 'utf8')).version;
  return { versions: PACKAGES.map(name => `${name}@${versionOf(name)}`), results: JSON.parse(JSON.stringify(results)) };
}

const upstreamDirs = process.argv.slice(2);
if (upstreamDirs.length === 0)
  throw new Error('usage: node scripts/capture-fixtures.mjs <dir with upstream node_modules>...');
const captures = [];
for (const dir of upstreamDirs) captures.push(await capture(dir));
const [{ results }] = captures;
for (const other of captures)
  for (const name of Object.keys(results))
    if (!isDeepStrictEqual(other.results[name], results[name]))
      throw new Error(`${other.versions.join(', ')} disagrees on "${name}"`);

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'upstream.json');
writeFileSync(file, `${JSON.stringify({ upstream: captures.map(({ versions }) => versions), results })}\n`);
console.log(`wrote ${file}`);
