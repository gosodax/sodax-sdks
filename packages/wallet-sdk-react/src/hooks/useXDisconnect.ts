import type { ChainType } from '@sodax/types';
import { useCallback } from 'react';
import { useXWalletStore } from '@/useXWalletStore.js';

export type UseXDisconnectArgs = {
  xChainType: ChainType;
};

/**
 * Returns a callback that disconnects a chain type's wallet. Never throws: a chain that is not enabled only warns, and
 * the store is cleared even if the wallet's own disconnect fails.
 *
 * @see {@link https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/docs/CONNECT_FLOW.md#disconnect | Connect Flow — Disconnect}
 */
export function useXDisconnect(): (args: UseXDisconnectArgs) => Promise<void> {
  const actionsRegistry = useXWalletStore(state => state.chainActions);

  return useCallback(
    async ({ xChainType }: UseXDisconnectArgs) => {
      const chainActions = actionsRegistry[xChainType];
      if (chainActions) {
        await chainActions.disconnect();
      } else {
        console.warn(
          `[useXDisconnect] No chain actions registered for "${xChainType}". Is it enabled by the mounted wallet provider?`,
        );
      }
    },
    [actionsRegistry],
  );
}
