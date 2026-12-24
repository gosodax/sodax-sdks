import { stringToHex, type Hex } from 'viem';
import { isValidInjectiveAddress } from '../../shared/guards.js';
import { hexToUtf8 } from '../../shared/utils/address-bytes.js';
import { invariant } from '../../shared/utils/tiny-invariant.js';

export function encodeInjectiveAddress(address: string): Hex {
  invariant(isValidInjectiveAddress(address), `Invalid Injective address: ${address}`);
  return stringToHex(address);
}

export function decodeInjectiveAddress(encoded: Hex): string {
  return hexToUtf8(encoded);
}
