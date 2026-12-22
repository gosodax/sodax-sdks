import type { ChainType } from '@sodax/types';
import type { IXConnector } from '@/types/interfaces.js';
import { useXWalletStore } from '@/useXWalletStore.js';

/** Connectors for every enabled chain type, for multi-chain wallet pickers. For a single chain use `useXConnectors`. */
export function useXConnectorsByChain(): Partial<Record<ChainType, IXConnector[]>> {
  return useXWalletStore(state => state.xConnectorsByChain);
}
