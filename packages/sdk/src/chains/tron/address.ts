import type { Hex } from 'viem';
import { mpcRelayIdentityHash } from '../../shared/utils/address-bytes.js';
import { tronHashToBase58, tronIdentityBytes } from './tron-utils.js';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

/** Tron's hub-wallet identity is the 20-byte address hash: base58 payload without the 0x41 byte. */
function encodeTronAddress(address: string): Hex {
  return tronIdentityBytes(address);
}

function decodeTronAddress(encoded: Hex): string {
  return tronHashToBase58(mpcRelayIdentityHash(encoded, 'Tron'));
}

export const tronAddressCodec = {
  encode: encodeTronAddress,
  decode: decodeTronAddress,
} satisfies AddressCodec;
