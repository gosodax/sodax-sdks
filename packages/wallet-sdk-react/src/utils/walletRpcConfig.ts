import { getEvmChainKeyByChainId, type ChainKey, type EvmChainKey } from '@sodax/types';
import type { EvmWalletDefaults } from '@sodax/wallet-sdk-core';
import type { ChainEntry, EvmChainEntry, WalletDefaultsByKey } from '@/types/config.js';

export type { ChainEntry, WalletDefaultsByKey };

/** `undefined` when the entry is missing or is a Stacks preset name, which has no `defaults`. */
export function getEntryDefaults<K extends ChainKey>(
  entry: ChainEntry<K> | undefined,
): WalletDefaultsByKey<K> | undefined {
  if (!entry || typeof entry === 'string') return undefined;
  return (entry as { defaults?: WalletDefaultsByKey<K> }).defaults;
}

/** `undefined` when the entry has no `rpcUrl` (missing, or a Stacks preset name); callers then use a public default. */
export function getRpcUrl<K extends ChainKey>(entry: ChainEntry<K> | undefined): string | undefined {
  if (!entry || typeof entry === 'string') return undefined;
  return (entry as { rpcUrl?: string }).rpcUrl;
}

/**
 * Defaults for the chain the wagmi client is on, so `EvmHydrator` rebuilds the provider correctly after a chain switch.
 */
export function resolveEvmDefaults(
  activeChainId: number | undefined,
  evmChains: Partial<Record<EvmChainKey, EvmChainEntry>> | undefined,
): EvmWalletDefaults | undefined {
  const key = getEvmChainKeyByChainId(activeChainId);
  if (!key || !evmChains) return undefined;
  return evmChains[key]?.defaults;
}
