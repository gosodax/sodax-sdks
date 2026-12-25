import { getChainType, type IWalletProvider, type SpokeChainKey } from '@sodax/types';
import { invariant } from '../utils/tiny-invariant.js';
import { isUndefinedOrValidWalletProviderForChainKey } from '../guards.js';

/** Refuses a wallet of another chain type than the chain's, before anything is built for it to sign. */
export function assertSignerFor(chainKey: SpokeChainKey, walletProvider: IWalletProvider | undefined): void {
  invariant(
    isUndefinedOrValidWalletProviderForChainKey(chainKey, walletProvider),
    `Invalid wallet provider for chain key: ${chainKey}, walletProvider.chainType: ${walletProvider?.chainType}`,
  );
}

/** A chain's wallet as feature errors have always named it: `Evm`, `Stellar`. */
export function walletNameOf(chainKey: SpokeChainKey): string {
  const chainType = getChainType(chainKey);
  return `${chainType.charAt(0)}${chainType.slice(1).toLowerCase()}`;
}
