import type { SavedBitcoinPayment } from '@sodax/sdk';

/** A synchronous `BitcoinPaymentStore` over `localStorage`. `onChange` runs after every write. */
export type LocalBitcoinPaymentStore<Order> = {
  load: () => SavedBitcoinPayment<Order> | undefined;
  save: (payment: SavedBitcoinPayment<Order>) => void;
  clear: (txHash: string) => void;
};

export function createLocalBitcoinPaymentStore<Order>(
  storageKey: string,
  onChange: (payment: SavedBitcoinPayment<Order> | undefined) => void,
): LocalBitcoinPaymentStore<Order> {
  const load = (): SavedBitcoinPayment<Order> | undefined =>
    JSON.parse(localStorage.getItem(storageKey) ?? 'null') ?? undefined;
  return {
    load,
    save: payment => {
      localStorage.setItem(storageKey, JSON.stringify(payment));
      onChange(payment);
    },
    clear: txHash => {
      if (load()?.txHash === txHash) localStorage.removeItem(storageKey);
      onChange(load());
    },
  };
}
