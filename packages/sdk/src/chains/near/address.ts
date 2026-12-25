import { stringToHex, type Hex } from 'viem';
import { isValidNearAccountId } from '../../shared/guards.js';
import { hexToUtf8 } from '../../shared/utils/address-bytes.js';
import { invariant } from '../../shared/utils/tiny-invariant.js';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

function encodeNearAddress(address: string): Hex {
  invariant(isValidNearAccountId(address), `Invalid NEAR account id: ${address}`);
  return stringToHex(address);
}

function decodeNearAddress(encoded: Hex): string {
  return hexToUtf8(encoded);
}

export const nearAddressCodec = {
  encode: encodeNearAddress,
  decode: decodeNearAddress,
  encodeToken: token => stringToHex(token),
} satisfies AddressCodec;
