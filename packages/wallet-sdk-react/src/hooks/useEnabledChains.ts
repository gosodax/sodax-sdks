import type { ChainType } from '@sodax/types';
import { useXWalletStore } from '@/useXWalletStore.js';

/**
 * Chain types present in the `SodaxWalletProvider` config, not the connected ones (see `useConnectedChains`). The array
 * reference is stable after mount.
 */
export function useEnabledChains(): ChainType[] {
  return useXWalletStore(state => state.enabledChains);
}
