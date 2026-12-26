import { getChainType, isXrpChainKey, type SpokeChainKey } from '@sodax/types';
import { isAddress } from 'viem';
import { delivery } from './index.js';

/** Whether a refund can be paid to `address`. EVM is checked here because its encoding passes any address through. */
export function isRefundAddress(chainKey: SpokeChainKey, address: string): boolean {
  if (getChainType(chainKey) === 'EVM' && (!isAddress(address) || /^0x0{40}$/i.test(address))) return false;
  try {
    delivery[getChainType(chainKey)].address.encodeRecipient(address, chainKey);
    return true;
  } catch {
    return false;
  }
}

/** Whether two spellings name one token on `chainKey`. Only an EVM address is the same in any letter case. */
export function isSameToken(chainKey: SpokeChainKey, token: string, other: string): boolean {
  return token === other || (getChainType(chainKey) === 'EVM' && token.toLowerCase() === other.toLowerCase());
}

/**
 * Whether a payout of `token` needs an upper bound before its recipient is checked. An XRPL trustline has a limit,
 * so an issued token can be refused for the room a fill above the minimum would need.
 */
export function payoutNeedsUpperBound(chainKey: SpokeChainKey, token: string, nativeToken: string): boolean {
  return isXrpChainKey(chainKey) && token !== nativeToken;
}
