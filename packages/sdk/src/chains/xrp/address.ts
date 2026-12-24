import type { Hex } from 'viem';
import { mpcRelayIdentityHash } from '../../shared/utils/address-bytes.js';
import { xrpHashToClassicAddress, xrpIdentityBytes } from './xrp-utils.js';

/** The 20-byte AccountID a classic `r…` address encodes, NOT the public key. */
export function encodeXrpAddress(address: string): Hex {
  return xrpIdentityBytes(address);
}

export function decodeXrpAddress(encoded: Hex): string {
  return xrpHashToClassicAddress(mpcRelayIdentityHash(encoded, 'XRP'));
}
