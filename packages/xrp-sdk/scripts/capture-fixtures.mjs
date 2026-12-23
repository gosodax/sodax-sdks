// Captures the parity fixture in test/fixtures/ from the upstream XRP Ledger packages (needs Node 22.18+ to import TypeScript).
//
//   node scripts/capture-fixtures.mjs <dir>...   each dir's node_modules has xrpl and ripple-keypairs
//
// The first dir is the version v2 installs, which the fixture records. Pass the other versions v2 allows and the one
// ported after it: accounts and valid transactions must match, and refusals that differ are listed in the fixture.
// test/parity.test.ts runs the same scenarios through this package.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { runScenarios } from '../test/scenarios.ts';

const PACKAGES = ['xrpl', 'ripple-keypairs', 'ripple-binary-codec', 'ripple-address-codec'];

function capture(upstreamDir) {
  const require = createRequire(join(upstreamDir, 'package.json'));
  const { Wallet } = require('xrpl');
  const { decodeSeed, deriveKeypair, sign } = require('ripple-keypairs');

  const results = runScenarios({
    seedType: seed => decodeSeed(seed).type,
    wallet: seed => {
      const { publicKey, privateKey } = deriveKeypair(seed);
      const wallet = new Wallet(publicKey, privateKey);
      return {
        publicKey,
        address: wallet.classicAddress,
        sign: messageHex => sign(messageHex, privateKey),
        signTransaction: tx => wallet.sign(tx),
      };
    },
  });
  const versionOf = name =>
    JSON.parse(readFileSync(join(upstreamDir, 'node_modules', name, 'package.json'), 'utf8')).version;
  return { versions: PACKAGES.map(name => `${name}@${versionOf(name)}`), results };
}

/** Names the hand-picked and broken transactions one version signs differently, or signs where the other refuses. */
function listDifferences(base, other) {
  for (const name of ['accounts', 'signer', 'seedTypes', 'random'])
    if (!isDeepStrictEqual(base.results[name], other.results[name]))
      throw new Error(`${other.versions.join(', ')} disagrees on "${name}"`);
  return ['named', 'broken'].flatMap(group =>
    Object.keys(base.results[group])
      .filter(name => base.results[group][name].hash !== other.results[group][name].hash)
      .map(name => (group === 'broken' ? `broken ${name}` : name)),
  );
}

const upstreamDirs = process.argv.slice(2);
if (upstreamDirs.length === 0)
  throw new Error('usage: node scripts/capture-fixtures.mjs <dir with upstream node_modules>...');
const [shipped, ...others] = upstreamDirs.map(capture);
const compared = others.map(other => ({ versions: other.versions, differences: listDifferences(shipped, other) }));

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'upstream.json');
writeFileSync(file, `${JSON.stringify({ upstream: shipped.versions, compared, results: shipped.results })}\n`);
console.log(`wrote ${file}`);
