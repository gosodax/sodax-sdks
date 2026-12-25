import type { Hex } from 'viem';
import { mpcRelayIdentityHash } from '../../shared/utils/address-bytes.js';
import { zcashHashToAddress, zcashIdentityBytes } from './zcash-utils.js';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

/** The 20-byte hash160 a transparent t1 address encodes — the identity scheme 6 recovers. */
function encodeZcashAddress(address: string): Hex {
  return zcashIdentityBytes(address);
}

function decodeZcashAddress(encoded: Hex): string {
  return zcashHashToAddress(mpcRelayIdentityHash(encoded, 'Zcash'));
}

export const zcashAddressCodec = {
  encode: encodeZcashAddress,
  decode: decodeZcashAddress,
} satisfies AddressCodec;
