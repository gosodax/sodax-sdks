import { useMemo } from 'react';
import { ChainTypeArr, type ChainType } from '@sodax/types';
import type { XAccount, XConnection } from '@/types/index.js';
import type { IXConnector } from '@/types/interfaces.js';
import { useXConnections } from './useXConnections.js';
import { useXConnectorsByChain } from './useXConnectorsByChain.js';
import { usePersistHydrated } from './usePersistHydrated.js';
import { compareChainByOrder } from '@/utils/chainOrder.js';

export type ConnectedChain = {
  chainType: ChainType;
  account: XAccount;
  connectorId: string;
  connectorName: string | undefined;
  connectorIcon: string | undefined;
};

export type UseConnectedChainsResult = {
  chains: ConnectedChain[];
  total: number;
  /**
   * `'loading'` until the store rehydrates from localStorage; gate connection-dependent UI on it to avoid reload
   * flicker.
   */
  status: 'loading' | 'ready';
};

export type UseConnectedChainsOptions = {
  /** Unlisted chains go last, alphabetically. Omit to use the `ChainTypeArr` order from `@sodax/types`. */
  order?: readonly ChainType[];
};

export function buildConnectedChains(
  xConnections: Partial<Record<ChainType, XConnection>>,
  xConnectorsByChain: Partial<Record<ChainType, IXConnector[]>>,
  isReady = true,
  order?: readonly ChainType[],
): UseConnectedChainsResult {
  const chains: ConnectedChain[] = [];
  for (const chainType of ChainTypeArr) {
    const connection = xConnections[chainType];
    if (!connection?.xAccount.address) continue;
    const connectors = xConnectorsByChain[chainType] ?? [];
    const connector = connectors.find(c => c.id === connection.xConnectorId);
    chains.push({
      chainType,
      account: connection.xAccount,
      connectorId: connection.xConnectorId,
      connectorName: connector?.name,
      connectorIcon: connector?.icon,
    });
  }

  if (order) {
    chains.sort((a, b) => compareChainByOrder(a.chainType, b.chainType, order));
  }

  return {
    chains,
    total: chains.length,
    status: isReady ? 'ready' : 'loading',
  };
}

/**
 * Every connected chain with its connector's name and icon. Gate rendering on `status === 'ready'`: until the store
 * rehydrates, a connected user would flash as disconnected.
 *
 * @example
 * const { chains, total, status } = useConnectedChains({ order: ['EVM', 'SOLANA', 'SUI'] });
 * if (status === 'loading') return <Skeleton />;
 * return total >= 1 ? <ConnectedChainsDisplay chains={chains} /> : <ConnectCta />;
 */
export function useConnectedChains({ order }: UseConnectedChainsOptions = {}): UseConnectedChainsResult {
  const xConnections = useXConnections();
  const xConnectorsByChain = useXConnectorsByChain();
  const isReady = usePersistHydrated();

  return useMemo(
    () => buildConnectedChains(xConnections, xConnectorsByChain, isReady, order),
    [xConnections, xConnectorsByChain, isReady, order],
  );
}
