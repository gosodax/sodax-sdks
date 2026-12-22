import type { ChainType } from '@sodax/types';
import type { XConnection } from '@/types/index.js';
import { useXWalletStore } from '@/useXWalletStore.js';

/**
 * Active connections keyed by `ChainType`; unlike `useXAccounts`, disconnected chains are absent. This is the live
 * store slice: change it only through `useXConnect` / `useXDisconnect`.
 */
export function useXConnections(): Partial<Record<ChainType, XConnection>> {
  return useXWalletStore(state => state.xConnections);
}
