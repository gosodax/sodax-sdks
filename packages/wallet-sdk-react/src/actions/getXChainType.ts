import { baseChainInfo, type SpokeChainKey, type GetChainType, type ChainType } from '@sodax/types';
import type { WalletChainType, WalletChainTypeOf } from '../types/config.js';

/** The wallet slot of a chain type: MPC Bitcoin connects through the Bitcoin wallet. */
export function toWalletChainType(chainType: ChainType): WalletChainType {
  return chainType === 'BITCOIN_MPC' ? 'BITCOIN' : chainType;
}

/**
 * `GetChainType` only accepts `SpokeChainKey | ChainType` — it cannot be given `undefined`.
 * When the generic may include `undefined`, narrow with `Exclude` and only union `undefined` on the result.
 */
export type GetXChainReturnType<K extends SpokeChainKey | undefined> = K extends SpokeChainKey
  ? WalletChainTypeOf<GetChainType<K>>
  : K extends undefined
    ? undefined
    : WalletChainType | undefined;

export function getXChainType<K extends SpokeChainKey>(xChainId: K | undefined): GetXChainReturnType<K | undefined> {
  if (!xChainId) {
    return undefined as GetXChainReturnType<K | undefined>;
  }
  return toWalletChainType(baseChainInfo[xChainId].type) as GetXChainReturnType<K | undefined>;
}
