import type { JsonSafe, SavedBitcoinPayment, SignBitcoinPaymentParams } from '@sodax/sdk';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { type SafeUseMutationResult, useSafeMutation } from '../shared/useSafeMutation.js';
import { unwrapResult } from '../shared/unwrapResult.js';
import { useSodaxContext } from '../shared/useSodaxContext.js';
import { createLocalBitcoinPaymentStore } from './bitcoinPaymentStore.js';

export type UseBitcoinPaymentParams<Order> = {
  params: {
    /** The `localStorage` key. It holds one payment at a time. */
    storageKey: string;
    /**
     * Hands the sent payment to SODAX, usually through `submitTx`. Throw when SODAX did not accept it. It may run again
     * for the same payment.
     */
    submit: (order: JsonSafe<Order>, txHash: string) => Promise<unknown>;
  };
};

export type BitcoinPaymentVars<Order> = Omit<SignBitcoinPaymentParams<Order>, 'store'>;

export type BitcoinPayment<Order> = {
  /** The saved payment, also after a reload. While there is one, offer `resume` instead of `pay`. */
  payment: SavedBitcoinPayment<JsonSafe<Order>> | undefined;
  /** Checks the payment, asks the user to sign it, saves it, sends it and submits it. */
  pay: SafeUseMutationResult<SavedBitcoinPayment<JsonSafe<Order>>, Error, BitcoinPaymentVars<Order>>;
  /** Carries on with the saved payment. It cannot pay twice, and needs no wallet. */
  resume: SafeUseMutationResult<SavedBitcoinPayment<JsonSafe<Order>>, Error, void>;
  /**
   * Forgets the payment. Call it once SODAX has finished with it: paid out, or sent the BTC back. Also when it is too late
   * to send it again and no block explorer shows it.
   */
  clear: (txHash: string) => void;
};

/**
 * Pays from Bitcoin (`ChainKeys.BITCOIN_MPC_MAINNET`) for a swap or bridge that SODAX finishes. The signed payment is
 * saved in `localStorage` before it is sent, so a reload or an error leaves a payment to resume, never one to pay again.
 */
export function useBitcoinPayment<Order>({
  params: { storageKey, submit },
}: UseBitcoinPaymentParams<Order>): BitcoinPayment<Order> {
  const { sodax } = useSodaxContext();
  const queryClient = useQueryClient();

  const store = useMemo(
    () =>
      createLocalBitcoinPaymentStore<JsonSafe<Order>>(storageKey, payment =>
        queryClient.setQueryData(['bitcoin', 'payment', storageKey], payment ?? null),
      ),
    [queryClient, storageKey],
  );
  const { data: payment } = useQuery({
    queryKey: ['bitcoin', 'payment', storageKey],
    queryFn: () => store.load() ?? null,
    networkMode: 'always',
    // Another tab may have changed it.
    refetchOnWindowFocus: 'always',
  });

  const sendAndSubmit = async () => unwrapResult(await sodax.spoke.bitcoinMpc.resumePayment({ store, submit }));

  const pay = useSafeMutation<SavedBitcoinPayment<JsonSafe<Order>>, Error, BitcoinPaymentVars<Order>>({
    mutationKey: ['bitcoin', 'payment', 'pay'],
    // A second run would refuse the payment the first one saved, and hide why that one failed.
    retry: false,
    mutationFn: async vars => {
      unwrapResult(await sodax.spoke.bitcoinMpc.signPayment({ ...vars, store }));
      return sendAndSubmit();
    },
  });
  const resume = useSafeMutation<SavedBitcoinPayment<JsonSafe<Order>>, Error, void>({
    mutationKey: ['bitcoin', 'payment', 'resume'],
    mutationFn: sendAndSubmit,
  });

  return { payment: payment ?? undefined, pay, resume, clear: store.clear };
}
