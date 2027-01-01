import { INJECTIVE_METAMASK, isInjectiveXService } from '@/xchains/injective/isInjectiveXService.js';
import { useEffect, useState } from 'react';
import { useXService } from './useXService.js';
import { assert, hasFunctionProperty, isRecord } from '@/shared/guards.js';

/** MetaMask's current chain ID for an Injective connection, following chain changes; `null` with any other wallet. */
export default function useEthereumChainId(): number | null {
  const xService = useXService({ xChainType: 'INJECTIVE' });
  const injectiveXService = isInjectiveXService(xService) ? xService : undefined;
  const [ethereumChainId, setEthereumChainId] = useState<number | null>(null);
  useEffect(() => {
    if (!injectiveXService?.walletStrategy?.getWallet()) return;
    const walletStrategy = injectiveXService.walletStrategy;
    if (walletStrategy.getWallet() !== INJECTIVE_METAMASK) return;

    const getEthereumChainId = async () => {
      try {
        const chainId = await walletStrategy.getEthereumChainId();
        setEthereumChainId(Number.parseInt(chainId));
      } catch (error) {
        console.warn('Failed to get Ethereum chain ID:', error);
      }
    };
    void getEthereumChainId();

    try {
      const strategy = walletStrategy.getStrategy();
      const isEvmStrategy = isRecord(strategy) && hasFunctionProperty(strategy, 'onChainIdChanged');
      assert(isEvmStrategy, '[useEthereumChainId] walletStrategy.getStrategy() is not an EvmWalletStrategy');
      strategy.onChainIdChanged(getEthereumChainId);
    } catch (error) {
      console.warn('Failed to subscribe to chain ID changes:', error);
    }
  }, [injectiveXService?.walletStrategy]);

  return ethereumChainId;
}
