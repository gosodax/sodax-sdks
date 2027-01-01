import { useEffect } from 'react';
import { ChainTypeArr } from '@sodax/types';
import type { SodaxChainWallets } from '@/chainWallets.js';
import type { SodaxWalletConfig } from '@/types/config.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { whenPersistReady } from './usePersistHydrated.js';

/**
 * Initializes chain services once. After hydration it replays `setXConnection`, because wallet providers are not
 * persisted and must be rebuilt for non-provider chains.
 */
export function useInitChainServices(walletConfig: SodaxWalletConfig, wallets: SodaxChainWallets) {
  const initChainServices = useXWalletStore(state => state.initChainServices);
  const cleanupDisabledConnections = useXWalletStore(state => state.cleanupDisabledConnections);

  // biome-ignore lint/correctness/useExhaustiveDependencies: run-once on mount, config is immutable; dynamic changes require remounting the provider
  useEffect(() => {
    initChainServices(walletConfig, wallets);

    const afterHydration = () => {
      cleanupDisabledConnections();

      const store = useXWalletStore.getState();
      for (const chainType of ChainTypeArr) {
        if (!wallets[chainType]?.createWalletProvider) continue;
        const conn = store.xConnections[chainType];
        if (conn) store.setXConnection(chainType, conn);
      }

      for (const chainType of store.enabledChains) {
        const entry = wallets[chainType];
        entry?.reconnect?.().catch(error => {
          console.warn(`[wallet-sdk-react] ${entry.displayName} reconnect failed:`, error);
        });
      }
    };

    whenPersistReady(afterHydration);
  }, []);
}
