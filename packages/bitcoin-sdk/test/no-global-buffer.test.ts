import { afterEach, describe, expect, it, vi } from 'vitest';

describe('without a global Buffer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('derives addresses and signs P2PKH messages', async () => {
    const { networks } = await import('bitcoinjs-lib');
    vi.stubGlobal('Buffer', undefined);
    vi.resetModules();
    const { Buffer } = await import('buffer');
    const { decodeBech32Address, KeyPair, p2wpkh, signBip322Message } = await import('../src/index.js');

    const keyPair = new KeyPair(Buffer.alloc(32, 1), networks.bitcoin);
    const { address } = p2wpkh({ pubkey: keyPair.publicKey, network: networks.bitcoin });
    expect(decodeBech32Address(address)).toMatchObject({ prefix: 'bc', version: 0 });
    expect(await signBip322Message(keyPair, 'P2PKH', 'hello')).toHaveLength(88);
  });
});
