import type { Hex } from 'viem';
import { mpcRelayIdentityHash } from '../../shared/utils/address-bytes.js';
import { tronHashToBase58, tronIdentityBytes } from './tron-utils.js';

/** Tron's hub-wallet identity is the 20-byte address hash: base58 payload without the 0x41 byte. */
export function encodeTronAddress(address: string): Hex {
  return tronIdentityBytes(address);
}

export function decodeTronAddress(encoded: Hex): string {
  return tronHashToBase58(mpcRelayIdentityHash(encoded, 'Tron'));
}
