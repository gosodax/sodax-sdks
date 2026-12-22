import type { ChainType } from '@sodax/types';
import type { XService } from '@/core/index.js';
import { useXWalletStore } from '@/useXWalletStore.js';

export type UseXServiceOptions = {
  xChainType?: ChainType;
};

/**
 * The chain's `XService`, e.g. for `useXBalances` from `@sodax/dapp-kit`; `undefined` when the chain is not enabled.
 * Most apps want `useWalletProvider` or `useXConnectors` instead.
 */
export function useXService({ xChainType }: UseXServiceOptions = {}): XService | undefined {
  const xService = useXWalletStore(state => (xChainType ? state.xServices[xChainType] : undefined));
  return xService;
}
