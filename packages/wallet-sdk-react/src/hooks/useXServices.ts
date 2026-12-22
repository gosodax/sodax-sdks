import type { ChainType } from '@sodax/types';
import type { XService } from '@/core/index.js';
import { useXWalletStore } from '@/useXWalletStore.js';

/** The `XService` of every enabled chain, keyed by `ChainType`. For a single chain use `useXService`. */
export function useXServices(): Partial<Record<ChainType, XService>> {
  return useXWalletStore(state => state.xServices);
}
