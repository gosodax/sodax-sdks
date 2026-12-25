import type { Hex } from 'viem';
import { mpcRelayIdentityHash } from '../../shared/utils/address-bytes.js';
import { xrpHashToClassicAddress, xrpIdentityBytes } from './xrp-utils.js';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

/** The 20-byte AccountID a classic `r…` address encodes, NOT the public key. */
function encodeXrpAddress(address: string): Hex {
  return xrpIdentityBytes(address);
}

function decodeXrpAddress(encoded: Hex): string {
  return xrpHashToClassicAddress(mpcRelayIdentityHash(encoded, 'XRP'));
}

export const xrpAddressCodec = {
  encode: encodeXrpAddress,
  decode: decodeXrpAddress,
} satisfies AddressCodec;
