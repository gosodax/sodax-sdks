import { afterEach, describe, expect, it, vi } from 'vitest';

describe('without a global Buffer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads both entries and builds, signs and sends a transaction', async () => {
    // Node's own `Response` reads its body through the global, so answer without it.
    const text = async () => JSON.stringify({ jsonrpc: '2.0', id: '1', result: 'sent' });
    const response = Object.assign(new Response(), { text });
    vi.stubGlobal('Buffer', undefined);
    vi.resetModules();

    const {
      ComputeBudgetProgram,
      createConnection,
      getAssociatedTokenAddress,
      createTransaction,
      deserializeTransaction,
    } = await import('../src/index.js');
    const { Keypair } = await import('../src/wallet.js');
    const { getPublicKey } = await import('../src/core/ed25519.js');

    const seed = new Uint8Array(32).fill(1);
    const payer = Keypair.fromSecretKey(Uint8Array.from([...seed, ...getPublicKey(seed)]));
    const transaction = createTransaction({
      payerKey: payer.publicKey,
      recentBlockhash: payer.publicKey.toBase58(),
      instructions: [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 })],
    });
    transaction.sign([payer]);

    const fetch: typeof globalThis.fetch = async () => response;
    const connection = createConnection('https://rpc.example', { fetch });
    expect(await connection.sendRawTransaction(transaction.serialize())).toBe('sent');
    expect(deserializeTransaction(transaction.serialize()).signatures).toEqual(transaction.signatures);
    expect(getAssociatedTokenAddress(payer.publicKey, payer.publicKey).toBytes()).toHaveLength(32);
  });
});
