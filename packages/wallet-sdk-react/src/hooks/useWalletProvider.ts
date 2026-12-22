import type { ChainType, GetChainType, GetWalletProviderType, IWalletProvider, SpokeChainKey } from '@sodax/types';
import { assert } from '@/shared/guards.js';
import { getXChainType } from '@/actions/index.js';
import { useXWalletStore, type GetWalletProviderReturnType } from '@/useXWalletStore.js';
import { shouldWarnChainDisabled } from './warnChainDisabled.js';

export type UseWalletProviderOptions = {
  xChainId?: SpokeChainKey;
  xChainType?: ChainType;
};

const warnedChains = new Set<ChainType>();

/**
 * The connected wallet's typed provider for a `@sodax/sdk` call's `walletProvider`; `xChainId` infers the narrowest
 * type. `undefined` when the chain is not enabled (warns once) or no wallet is connected.
 *
 * @see {@link https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/docs/WALLET_PROVIDER_BRIDGE.md | Wallet Provider Bridge}
 */
export function useWalletProvider<S extends SpokeChainKey>(options: {
  xChainId: S;
  xChainType?: never;
}): GetWalletProviderType<GetChainType<S>> | undefined;
export function useWalletProvider<K extends ChainType | undefined>(options?: {
  xChainId?: never;
  xChainType?: K;
}): GetWalletProviderReturnType<K> | undefined;
export function useWalletProvider({
  xChainId,
  xChainType,
}: UseWalletProviderOptions = {}): IWalletProvider | undefined {
  assert(!(xChainId && xChainType), '[useWalletProvider] pass either xChainId or xChainType, not both');
  const target = xChainType ?? (xChainId ? getXChainType(xChainId) : undefined);

  return useXWalletStore(state => {
    if (!target) return undefined;
    if (shouldWarnChainDisabled(target, state, warnedChains)) {
      console.warn(
        `[useWalletProvider] chain "${target}" is not enabled in SodaxWalletProvider config.chains — returning undefined`,
      );
    }
    return state.getWalletProvider(target);
  });
}
