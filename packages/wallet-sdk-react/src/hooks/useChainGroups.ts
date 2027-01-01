import { useMemo } from 'react';
import { baseChainInfo, CHAIN_KEYS, type SpokeChainKey, type ChainType } from '@sodax/types';
import type { XAccount, XConnection } from '@/types/index.js';
import { useEnabledChains } from './useEnabledChains.js';
import { useXConnections } from './useXConnections.js';
import type { SodaxChainWallets } from '@/chainWallets.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { compareChainByOrder } from '@/utils/chainOrder.js';

export type ChainGroup = {
  chainType: ChainType;
  /** All SpokeChainKeys that share this ChainType — e.g. every EVM network for `chainType: 'EVM'`. */
  chainIds: readonly SpokeChainKey[];
  displayName: string;
  /** Icon URL from the chain type's entry. `undefined` when SDK doesn't ship a default — consumer provides. */
  iconUrl: string | undefined;
  isConnected: boolean;
  account: XAccount | undefined;
  connectorId: string | undefined;
};

export type UseChainGroupsOptions = {
  /** Unlisted chains go last, alphabetically. Omit to follow the insertion order of `enabledChains`. */
  order?: readonly ChainType[];
};

function getSpokeChainKeysByType(chainType: ChainType): readonly SpokeChainKey[] {
  const ids: SpokeChainKey[] = [];
  for (const chainKey of CHAIN_KEYS) {
    if (baseChainInfo[chainKey].type === chainType) ids.push(chainKey);
  }
  return ids;
}

export function buildChainGroups(
  enabledChains: readonly ChainType[],
  xConnections: Partial<Record<ChainType, XConnection>>,
  wallets: SodaxChainWallets,
  order?: readonly ChainType[],
): ChainGroup[] {
  const chains = order ? [...enabledChains].sort((a, b) => compareChainByOrder(a, b, order)) : enabledChains;

  return chains.map(chainType => {
    const entry = wallets[chainType];
    const connection = xConnections[chainType];
    return {
      chainType,
      chainIds: getSpokeChainKeysByType(chainType),
      displayName: entry?.displayName ?? chainType,
      iconUrl: entry?.iconUrl,
      isConnected: !!connection?.xAccount.address,
      account: connection?.xAccount,
      connectorId: connection?.xConnectorId,
    };
  });
}

/**
 * One `ChainGroup` per enabled chain type, for chain pickers; EVM is a single group covering all its networks.
 *
 * @example
 * const groups = useChainGroups({ order: ['EVM', 'SOLANA', 'SUI'] });
 * return groups.map(g => <button key={g.chainType}>{g.displayName}</button>);
 */
export function useChainGroups({ order }: UseChainGroupsOptions = {}): ChainGroup[] {
  const enabledChains = useEnabledChains();
  const xConnections = useXConnections();
  const chainWallets = useXWalletStore(state => state.chainWallets);

  return useMemo(
    () => buildChainGroups(enabledChains, xConnections, chainWallets, order),
    [enabledChains, xConnections, chainWallets, order],
  );
}
