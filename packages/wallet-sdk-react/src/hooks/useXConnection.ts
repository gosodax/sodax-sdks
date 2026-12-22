import type { ChainType } from '@sodax/types';
import type { XConnection } from '@/types/index.js';
import { useXWalletStore } from '@/useXWalletStore.js';

export type UseXConnectionOptions = {
  xChainType?: ChainType;
};

/**
 * The active `{ xAccount, xConnectorId }` for a chain type, or `undefined` when none is connected or `xChainType` is
 * omitted. For just the address, prefer `useXAccount`.
 */
export function useXConnection({ xChainType }: UseXConnectionOptions = {}): XConnection | undefined {
  return useXWalletStore(state => (xChainType ? state.xConnections?.[xChainType] : undefined));
}
