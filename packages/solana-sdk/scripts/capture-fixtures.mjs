// Captures the parity fixtures in test/fixtures/ from the upstream Solana packages (needs Node 22.18+ to import TypeScript).
//
//   node scripts/capture-fixtures.mjs <dir>...   each dir's node_modules has @solana/web3.js and @solana/spl-token
//
// Pass one dir per version to cover (the one SODAX shipped and the one ported); their results must match.
// test/parity.test.ts runs the same scenarios through this package.
import { isDeepStrictEqual } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRpcScenario, SCENARIOS } from '../test/rpc-scenarios.ts';
import { runScenarios } from '../test/scenarios.ts';

async function capture(upstreamDir) {
  const require = createRequire(join(upstreamDir, 'package.json'));
  const web3 = require('@solana/web3.js');
  const spl = require('@solana/spl-token');
  const { ComputeBudgetProgram, PublicKey } = web3;
  const versionOf = name =>
    JSON.parse(readFileSync(join(upstreamDir, 'node_modules', name, 'package.json'), 'utf8')).version;

  const transaction = () => {
    const recentBlockhash = PublicKey.default.toBase58();
    const payerKey = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
    const message = new web3.TransactionMessage({ payerKey, recentBlockhash, instructions: [] }).compileToV0Message();
    return new web3.VersionedTransaction(message);
  };

  const core = runScenarios({
    key: value => new PublicKey(value),
    encodeKey: value => new PublicKey(value).encode(),
    findAddress: (seeds, programId) => PublicKey.findProgramAddressSync(seeds, new PublicKey(programId)),
    tokenAddress: (mint, owner, programId) =>
      spl.getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true, new PublicKey(programId)),
    tokenAmount: (data, owner, programId) =>
      spl.unpackAccount(PublicKey.default, { data, owner: new PublicKey(owner) }, new PublicKey(programId)).amount,
    computeUnitLimit: units => ComputeBudgetProgram.setComputeUnitLimit({ units }),
    computeUnitPrice: microLamports => ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    signer: seed => web3.Keypair.fromSeed(seed),
    compile: (payer, recentBlockhash, instructions) => {
      const message = new web3.TransactionMessage({
        payerKey: new PublicKey(payer),
        recentBlockhash,
        instructions: instructions.map(({ program, keys, data }) => ({
          programId: new PublicKey(program),
          keys: keys.map(({ address, ...flags }) => ({ pubkey: new PublicKey(address), ...flags })),
          data,
        })),
      }).compileToV0Message();
      const transaction = new web3.VersionedTransaction(message);
      return {
        transaction,
        sign: signers => transaction.sign(signers),
        addSignature: (key, signature) => transaction.addSignature(new PublicKey(key), signature),
      };
    },
    deserialize: bytes => web3.VersionedTransaction.deserialize(bytes),
    accountKeys: (bytes, { writable, readonly }) =>
      web3.VersionedTransaction.deserialize(bytes).message.getAccountKeys({
        accountKeysFromLookups: {
          writable: writable.map(key => new PublicKey(key)),
          readonly: readonly.map(key => new PublicKey(key)),
        },
      }),
  });

  const rpc = {};
  for (const scenario of SCENARIOS) {
    rpc[scenario.name] = await runRpcScenario(
      {
        connect: (commitment, fetch) => new web3.Connection('https://rpc.example', { commitment, fetch }),
        call: (connection, method, args) => connection[method](...args),
        key: value => new PublicKey(value),
        transaction,
      },
      scenario,
    );
  }

  const versions = ['@solana/web3.js', '@solana/spl-token'].map(name => `${name}@${versionOf(name)}`);
  return { versions, results: { core, rpc } };
}

const upstreamDirs = process.argv.slice(2);
if (upstreamDirs.length === 0)
  throw new Error('usage: node scripts/capture-fixtures.mjs <dir with upstream node_modules>...');
const captures = await Promise.all(upstreamDirs.map(capture));
const [{ results }] = captures;
if (!captures.every(other => isDeepStrictEqual(other.results, results)))
  throw new Error('The upstream versions disagree');

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'upstream.json');
writeFileSync(file, `${JSON.stringify({ upstream: captures.map(({ versions }) => versions), ...results })}\n`);
console.log(`wrote ${file}`);
