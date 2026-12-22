import { useMemo } from 'react';

import type { ChainType, SpokeChainKey } from '@sodax/types';

import type { XAccount } from '@/types/index.js';
import { assert } from '@/shared/guards.js';
import { getXChainType } from '@/actions/index.js';
import { useXConnection } from './useXConnection.js';

export type UseXAccountOptions =
  | { xChainId: SpokeChainKey; xChainType?: never }
  | { xChainType: ChainType; xChainId?: never };

/**
 * The connected `XAccount` for a chain family, by `xChainId` or `xChainType`, never both. Always an object: `address`
 * is `undefined` when no wallet is connected.
 *
 * @see {@link https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/docs/CONNECT_FLOW.md#read-connected-account-state | Connect Flow — Read state}
 */
export function useXAccount({ xChainId, xChainType }: UseXAccountOptions): XAccount {
  assert(!(xChainId && xChainType), '[useXAccount] pass either xChainId or xChainType, not both');
  assert(xChainId || xChainType, '[useXAccount] pass xChainId or xChainType');

  const target = xChainType ?? getXChainType(xChainId);
  const xConnection = useXConnection({ xChainType: target });

  return useMemo(
    (): XAccount => xConnection?.xAccount ?? { address: undefined, xChainType: target },
    [target, xConnection],
  );
}
