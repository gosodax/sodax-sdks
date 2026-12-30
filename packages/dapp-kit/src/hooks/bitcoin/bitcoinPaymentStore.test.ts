import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SavedBitcoinPayment } from '@sodax/sdk';
import { createLocalBitcoinPaymentStore } from './bitcoinPaymentStore.js';

type Order = { walletAddress: string };

const KEY = 'btc-swap';
const payment: SavedBitcoinPayment<Order> = {
  txHash: 'aa'.repeat(32),
  rawTx: '0200',
  order: { walletAddress: 'bc1q' },
  deadline: 1_900_000_000,
};

describe('createLocalBitcoinPaymentStore', () => {
  const items = new Map<string, string>();
  const onChange = vi.fn();
  const store = createLocalBitcoinPaymentStore<Order>(KEY, onChange);

  beforeEach(() => {
    items.clear();
    onChange.mockClear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    });
  });

  it('holds nothing at first', () => {
    expect(store.load()).toBeUndefined();
  });

  it('keeps the payment for a store made after a reload, and reports the change', () => {
    store.save(payment);
    expect(createLocalBitcoinPaymentStore<Order>(KEY, onChange).load()).toEqual(payment);
    expect(onChange).toHaveBeenCalledWith(payment);
  });

  it('keeps payments of other storage keys apart', () => {
    store.save(payment);
    expect(createLocalBitcoinPaymentStore<Order>('btc-bridge', onChange).load()).toBeUndefined();
  });

  it('clears the saved payment', () => {
    store.save(payment);
    store.clear(payment.txHash);
    expect(store.load()).toBeUndefined();
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it('does not clear a newer payment, and reports the one that is saved', () => {
    store.save(payment);
    store.clear('bb'.repeat(32));
    expect(store.load()).toEqual(payment);
    expect(onChange).toHaveBeenLastCalledWith(payment);
  });

  it('does not report a payment the browser refused to save', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    expect(() => store.save(payment)).toThrow('QuotaExceededError');
    expect(onChange).not.toHaveBeenCalled();
  });
});
