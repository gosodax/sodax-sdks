import type { XAccount } from '@/types/index.js';
import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import type { IXConnector } from '@/types/interfaces.js';
import { useXWalletStore } from '@/useXWalletStore.js';

/**
 * Mutation that connects a wallet through an `IXConnector`; throws when the connector's chain type is not enabled.
 * EVM, Solana and Sui resolve with `undefined` because a Hydrator sets the account later: read `useXAccount` instead.
 *
 * @see {@link
 * https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/docs/CONNECT_FLOW.md#connect-a-wallet |
 * Connect Flow — Connect}
 */
export function useXConnect(): UseMutationResult<XAccount | undefined, Error, IXConnector> {
  const setXConnection = useXWalletStore(state => state.setXConnection);
  const actionsRegistry = useXWalletStore(state => state.chainActions);

  return useMutation({
    mutationFn: async (xConnector: IXConnector) => {
      const chainActions = actionsRegistry[xConnector.xChainType];
      if (!chainActions) {
        throw new Error(`Chain "${xConnector.xChainType}" is not enabled or ChainActions not registered`);
      }

      const xAccount = await chainActions.connect(xConnector.id);

      if (xAccount) {
        setXConnection(xConnector.xChainType, {
          xAccount,
          xConnectorId: xConnector.id,
        });
      }

      return xAccount;
    },
  });
}
