import { useMemo } from 'react';
import type { ChainType } from '@sodax/types';
import type { XAccount } from '@/types/index.js';
import { useEnabledChains } from './useEnabledChains.js';
import { useXConnections } from './useXConnections.js';

/**
 * Accounts for every enabled chain type; disconnected ones are present with `address: undefined`. For connector
 * metadata and a hydration `status`, use `useConnectedChains`.
 *
 * @see {@link https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/docs/CONNECT_FLOW.md#read-connected-account-state | Connect Flow — Read state}
 */
export function useXAccounts() {
  const enabledChains = useEnabledChains();
  const xConnections = useXConnections();

  return useMemo(() => {
    const result: Partial<Record<ChainType, XAccount>> = {};
    for (const xChainType of enabledChains) {
      const xConnection = xConnections[xChainType];
      result[xChainType] = xConnection?.xAccount ?? { address: undefined, xChainType };
    }
    return result;
  }, [enabledChains, xConnections]);
}
