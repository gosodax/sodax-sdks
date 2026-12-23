import { afterEach, describe, expect, it, vi } from 'vitest';

describe('without a global Buffer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('derives an account and signs a payment', async () => {
    vi.stubGlobal('Buffer', undefined);
    vi.resetModules();
    const { Wallet } = await import('../src/index.js');

    const wallet = new Wallet(new Uint8Array(16).fill(0x11));
    expect(wallet.address).toBe('raJ8s1YsReiYm53wEvZnnq2wveTDaEaSL4');
    const signed = wallet.signTransaction({
      TransactionType: 'Payment',
      Account: wallet.address,
      Destination: 'rBTwLga3i2gz3doX6Gva3MgEV8ZCD8jjah',
      Amount: { currency: 'USD', issuer: 'rBTwLga3i2gz3doX6Gva3MgEV8ZCD8jjah', value: '1.5' },
    });
    expect(signed.hash).toMatch(/^[0-9A-F]{64}$/);
  });
});
