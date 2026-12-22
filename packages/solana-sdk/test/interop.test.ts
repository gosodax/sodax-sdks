import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import * as web3 from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { createConnection, createTransaction, PublicKey, TransactionInstruction } from '../src/index.js';
import { createRandom } from './scenarios.js';

const random = createRandom(6);
const samples = [
  new Uint8Array(32),
  new Uint8Array(32).fill(255),
  ...Array.from({ length: 100 }, () => random.bytes(32)),
];
samples.push(
  ...[1, 3, 4, 13, 31].map(zeros => Uint8Array.from([...new Uint8Array(zeros), ...random.bytes(32 - zeros)])),
);
const other = new web3.PublicKey(random.bytes(32));
const blockhash = other.toBase58();

// Every assignment to a web3.js type below is also a compile-time check that our classes fit it.
describe("our keys inside the app's own @solana/web3.js", () => {
  it.each(samples.map(bytes => [new PublicKey(bytes).toBase58(), bytes] as const))('%s', (_, bytes) => {
    const theirs = new web3.PublicKey(bytes);
    const ours: web3.PublicKey = new PublicKey(bytes);

    expect(new web3.PublicKey(ours).toBase58()).toBe(theirs.toBase58());
    expect(theirs.equals(ours)).toBe(true);
    expect(ours.equals(theirs)).toBe(true);
    expect(other.equals(ours)).toBe(false);
    expect(ours.encode()).toEqual(theirs.encode());
    expect(getAssociatedTokenAddressSync(ours, ours, true)).toEqual(
      getAssociatedTokenAddressSync(theirs, theirs, true),
    );

    const legacy = (key: web3.PublicKey) =>
      new web3.Transaction({ feePayer: key, blockhash, lastValidBlockHeight: 1 })
        .add(web3.SystemProgram.transfer({ fromPubkey: key, toPubkey: other, lamports: 1 }))
        .serialize({ requireAllSignatures: false });
    expect(legacy(ours)).toEqual(legacy(theirs));
  });

  it('accepts our instructions and transactions', () => {
    const payerKey = new PublicKey(random.bytes(32));
    const keys = [{ pubkey: payerKey, isSigner: true, isWritable: true }];
    const instruction = new TransactionInstruction({ programId: new PublicKey(other), keys, data: random.bytes(9) });
    const theirInstruction: web3.TransactionInstruction = instruction;
    const theirMessage = new web3.TransactionMessage({
      payerKey,
      recentBlockhash: blockhash,
      instructions: [theirInstruction],
    });
    const transaction: web3.VersionedTransaction = createTransaction({
      payerKey,
      recentBlockhash: blockhash,
      instructions: [instruction],
    });

    expect(transaction.message.serialize()).toEqual(theirMessage.compileToV0Message().serialize());
    expect(web3.VersionedTransaction.deserialize(transaction.serialize()).version).toBe(0);
  });
});

describe('createConnection', () => {
  const publicMethods = (target: object): string[] => {
    const own = Object.getOwnPropertyNames(target).filter(name => typeof Reflect.get(target, name) === 'function');
    return own.filter(name => name !== 'constructor' && !name.startsWith('_'));
  };

  it('has every method of the web3.js Connection', () => {
    const theirs = new web3.Connection('https://rpc.example');
    // Private in web3.js's types and only called by its own confirmTransaction.
    const internal = [
      'confirmTransactionUsingBlockHeightExceedanceStrategy',
      'confirmTransactionUsingDurableNonceStrategy',
      'confirmTransactionUsingLegacyTimeoutStrategy',
      'getCancellationPromise',
      'getTransactionConfirmationPromise',
    ];
    const expected = new Set([...publicMethods(web3.Connection.prototype), ...publicMethods(theirs)]);
    const ours = createConnection('https://rpc.example');
    expect(publicMethods(ours).sort()).toEqual([...expected].filter(name => !internal.includes(name)).sort());
  });

  it("simulates the app's own legacy transactions and messages", async () => {
    const sent: string[] = [];
    const latest = { blockhash, lastValidBlockHeight: 9 };
    const fetch = async (_url: unknown, init?: { body?: unknown }) => {
      const { id, method, params } = JSON.parse(String(init?.body));
      if (method === 'simulateTransaction') sent.push(params[0]);
      const value = method === 'simulateTransaction' ? { err: null, logs: ['ran'] } : latest;
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: { context: { slot: 1 }, value } }));
    };
    const transaction = new web3.Transaction({ feePayer: other, ...latest });
    transaction.add(web3.SystemProgram.transfer({ fromPubkey: other, toPubkey: other, lamports: 1 }));

    const theirs = new web3.Connection('https://rpc.example', { fetch });
    const ours = createConnection('https://rpc.example', { fetch });
    for (const connection of [theirs, ours]) {
      expect((await connection.simulateTransaction(transaction)).value.logs).toEqual(['ran']);
      await connection.simulateTransaction(transaction.compileMessage());
    }

    expect(sent.slice(2)).toEqual(sent.slice(0, 2));
  });
});
