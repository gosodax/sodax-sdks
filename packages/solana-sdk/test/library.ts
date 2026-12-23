import { Keypair } from '../src/core/keypair.js';
import { TransactionMessage } from '../src/core/message.js';
import { VersionedTransaction } from '../src/core/transaction.js';
import type { SolanaLibrary } from './scenarios.js';
import {
  ComputeBudgetProgram,
  getAssociatedTokenAddress,
  PublicKey,
  TransactionInstruction,
  unpackTokenAmount,
} from '../src/index.js';
import { getPublicKey } from '../src/core/ed25519.js';

/** A keypair from its 32-byte seed; the package itself only accepts 64-byte secret keys. */
export const keypairFromSeed = (seed: Uint8Array): Keypair =>
  Keypair.fromSecretKey(Uint8Array.from([...seed, ...getPublicKey(seed)]));

export const slimLibrary: SolanaLibrary = {
  key: value => new PublicKey(value),
  encodeKey: value => new PublicKey(value).encode(),
  findAddress: (seeds, programId) => PublicKey.findProgramAddressSync(seeds, new PublicKey(programId)),
  tokenAddress: (mint, owner, programId) =>
    getAssociatedTokenAddress(new PublicKey(mint), new PublicKey(owner), new PublicKey(programId)),
  tokenAmount: (data, owner, programId) =>
    unpackTokenAmount({ data, owner: new PublicKey(owner) }, new PublicKey(programId)),
  computeUnitLimit: units => ComputeBudgetProgram.setComputeUnitLimit({ units }),
  computeUnitPrice: microLamports => ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
  signer: keypairFromSeed,
  compile: (payer, recentBlockhash, instructions) => {
    const message = new TransactionMessage({
      payerKey: new PublicKey(payer),
      recentBlockhash,
      instructions: instructions.map(
        ({ program, keys, data }) =>
          new TransactionInstruction({
            programId: new PublicKey(program),
            keys: keys.map(({ address, ...flags }) => ({ pubkey: new PublicKey(address), ...flags })),
            data,
          }),
      ),
    }).compileToV0Message();
    const transaction = new VersionedTransaction(message);
    return {
      transaction,
      sign: signers => transaction.sign(signers),
      addSignature: (key, signature) => transaction.addSignature(new PublicKey(key), signature),
    };
  },
  deserialize: bytes => VersionedTransaction.deserialize(bytes),
  accountKeys: (bytes, { writable, readonly }) =>
    VersionedTransaction.deserialize(bytes).message.getAccountKeys({
      accountKeysFromLookups: {
        writable: writable.map(key => new PublicKey(key)),
        readonly: readonly.map(key => new PublicKey(key)),
      },
    }),
};
