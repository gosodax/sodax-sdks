import { baseChainInfo, type SpokeChainKey, type GetChainType, type ChainType } from '@sodax/types';

/** `GetChainType` rejects `undefined`, so exclude it from the input and union it back onto the result. */
export type GetXChainReturnType<K extends SpokeChainKey | undefined> = K extends SpokeChainKey
  ? GetChainType<K>
  : K extends undefined
    ? undefined
    : ChainType | undefined;

export function getXChainType<K extends SpokeChainKey>(xChainId: K | undefined): GetXChainReturnType<K | undefined> {
  if (!xChainId) {
    return undefined as GetXChainReturnType<K | undefined>;
  }
  return baseChainInfo[xChainId].type as GetXChainReturnType<K | undefined>;
}
