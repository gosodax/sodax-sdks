import { stringToHex, type Hex } from 'viem';
import { hexToUtf8 } from '../../shared/utils/address-bytes.js';
import { invariant } from '../../shared/utils/tiny-invariant.js';
import { canonicalizeBitcoinAddress, isValidBitcoinAddress } from './btc-utils.js';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

function encodeBitcoinAddress(address: string): Hex {
  invariant(isValidBitcoinAddress(address), `Invalid Bitcoin address: ${address}`);
  return stringToHex(canonicalizeBitcoinAddress(address));
}

function decodeBitcoinAddress(encoded: Hex): string {
  return hexToUtf8(encoded);
}

export const bitcoinAddressCodec = {
  encode: encodeBitcoinAddress,
  decode: decodeBitcoinAddress,
  encodeToken: token => stringToHex(token),
} satisfies AddressCodec;
