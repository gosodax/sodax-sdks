import { createContext, useContext } from 'react';
import type { ChainType } from '@sodax/types';
import type { SodaxWalletConfig } from '@/types/config.js';

/**
 * What the consumer configured, before service init; for initialized services read `enabledChains` from
 * useXWalletStore.
 */
const WalletConfigContext = createContext<SodaxWalletConfig | null>(null);

export const WalletConfigProvider = WalletConfigContext.Provider;

export function useWalletConfig(): SodaxWalletConfig {
  const config = useContext(WalletConfigContext);
  if (!config) {
    throw new Error('useWalletConfig must be used within SodaxWalletProvider');
  }
  return config;
}

/** A chain type is "enabled" only when its slot is present in SodaxWalletConfig. */
export function useIsChainEnabled(chainType: ChainType): boolean {
  const config = useWalletConfig();
  return config[chainType] !== undefined;
}

export function useEnabledChainTypes(): ChainType[] {
  const config = useWalletConfig();
  return (Object.keys(config) as ChainType[]).filter(t => config[t] !== undefined);
}
