import type { SpokeChainKey, UseRepayVars, UseSupplyVars } from '@sodax/dapp-kit';
import { type Mutation, useMutationState, useQueryClient } from '@tanstack/react-query';

type LastMmPaymentParams = {
  action: 'supply' | 'repay';
  srcChainKey: SpokeChainKey;
  srcAddress: string | undefined;
  token: string;
};

/**
 * The last supply or repay of this token from this account. It is read from the mutation cache, so a dialog closed and
 * opened again still shows one that is running, and the user cannot pay twice.
 */
export function useLastMmPayment({ action, srcChainKey, srcAddress, token }: LastMmPaymentParams) {
  const queryClient = useQueryClient();
  const ofAction = { mutationKey: ['mm', action], exact: true };
  const filters = {
    ...ofAction,
    predicate: ({ state }: Mutation) => {
      const params = (state.variables as UseSupplyVars | UseRepayVars | undefined)?.params;
      return params?.srcChainKey === srcChainKey && params.srcAddress === srcAddress && params.token === token;
    },
  };
  const last = useMutationState({ filters, select: ({ state }) => state }).at(-1);

  return {
    isPending: last?.status === 'pending',
    error: last?.error,
    /** Forgets failed payments, so the dialog does not show their error the next time it opens. */
    clearErrors: () => {
      const cache = queryClient.getMutationCache();
      for (const failed of cache.findAll({ ...ofAction, status: 'error' })) cache.remove(failed);
    },
  };
}
