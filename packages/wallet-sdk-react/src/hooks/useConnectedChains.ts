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
  /** One entry per chain currently holding a connected account. */
  chains: ConnectedChain[];
  /** Number of connected chains. */
  total: number;
  /**
   * `'loading'` until the store rehydrates from localStorage. Gate UI that
   * switches visibly on connection state (e.g. `total >= 1 ? Connected : Cta`)
   * with this flag to avoid flicker on reload.
   */
  status: 'loading' | 'ready';
};

export type UseConnectedChainsOptions = {
  /**
   * Display order by `chainType`. Chains not listed fall to the bottom,
   * sorted alphabetically among themselves. Omit to use the default
   * `ChainTypeArr` order from `@sodax/types` (stable across page reloads).
   */
  order?: readonly ChainType[];
};

/**
 * Pure helper — extracted for testability. Same logic as `useConnectedChains`
 * but without React hook bindings. `isReady` defaults to `true` so tests that
 * don't care about loading state don't need to pass it.
 */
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
 * Aggregate view of every currently-connected chain with enriched connector
 * metadata (name + icon) looked up from the store. Useful for "Manage
 * connections" UIs and status badges.
 *
 * Gate rendering on `status === 'ready'` to avoid the "Connect wallet" to
 * "Connected" flicker on reload while the store rehydrates from localStorage.
 *
 * @example
 * const { chains, total, status } = useConnectedChains();
 * if (status === 'loading') return <Skeleton />;
 * return total >= 1 ? <ConnectedChainsDisplay chains={chains} /> : <ConnectCta />;
 *
 * @example
 * // Deterministic display order, required if rendering a list that must
 * // be stable across page reloads (hydrator race otherwise randomizes
 * // insertion order).
 * const { chains } = useConnectedChains({ order: ['EVM', 'SOLANA', 'SUI'] });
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
