import { stringToHex, type Hex } from 'viem';
import { isValidNearAccountId } from '../../shared/guards.js';
import { hexToUtf8 } from '../../shared/utils/address-bytes.js';
import { invariant } from '../../shared/utils/tiny-invariant.js';

export function encodeNearAddress(address: string): Hex {
  invariant(isValidNearAccountId(address), `Invalid NEAR account id: ${address}`);
  return stringToHex(address);
}

export function decodeNearAddress(encoded: Hex): string {
  return hexToUtf8(encoded);
}
