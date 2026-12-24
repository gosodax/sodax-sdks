import { stringToHex, type Hex } from 'viem';
import { isValidInjectiveAddress } from '../../shared/guards.js';
import { hexToUtf8 } from '../../shared/utils/address-bytes.js';
import { invariant } from '../../shared/utils/tiny-invariant.js';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

function encodeInjectiveAddress(address: string): Hex {
  invariant(isValidInjectiveAddress(address), `Invalid Injective address: ${address}`);
  return stringToHex(address);
}

function decodeInjectiveAddress(encoded: Hex): string {
  return hexToUtf8(encoded);
}

export const injectiveAddressCodec = {
  encode: encodeInjectiveAddress,
  decode: decodeInjectiveAddress,
  encodeToken: token => stringToHex(token),
} satisfies AddressCodec;
