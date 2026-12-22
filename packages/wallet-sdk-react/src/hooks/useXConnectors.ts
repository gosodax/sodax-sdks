import type { ChainType } from '@sodax/types';
import { useXWalletStore } from '@/useXWalletStore.js';
import type { IXConnector } from '@/types/interfaces.js';
import { shouldWarnChainDisabled } from './warnChainDisabled.js';

export type UseXConnectorsOptions = {
  xChainType?: ChainType;
};

const warnedChains = new Set<ChainType>();

/**
 * Wallet connectors for one chain type; `[]` and a one-time warning when the chain is not enabled. Rank them with
 * `sortConnectors`; for multi-chain pickers use `useXConnectorsByChain`.
 *
 * @see {@link https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/docs/CONNECT_FLOW.md#discover-connectors | Connect Flow — Discover}
 */
export function useXConnectors({ xChainType }: UseXConnectorsOptions = {}): IXConnector[] {
  return useXWalletStore(state => {
    if (!xChainType) return [];
    if (shouldWarnChainDisabled(xChainType, state, warnedChains)) {
      console.warn(
        `[useXConnectors] chain "${xChainType}" is not enabled in SodaxWalletProvider config.chains — returning empty list`,
      );
    }
    return state.xConnectorsByChain[xChainType] ?? [];
  });
}
