import type { Hex } from 'viem';
import { cardanoAddressFromRecipientBytes, cardanoIdentityBytes, cardanoRecipientBytes } from './cardano-utils.js';

/** The 28-byte payment key hash — the identity scheme 7 proves with `signData`. */
export function encodeCardanoAddress(address: string): Hex {
  return cardanoIdentityBytes(address);
}

/** Only the raw recipient bytes decode: the 28-byte identity does not say which stake part its address had. */
export function decodeCardanoAddress(encoded: Hex): string {
  return cardanoAddressFromRecipientBytes(encoded);
}

/** A hub release pays the raw address bytes, not the payment key hash. */
export function encodeCardanoRecipient(address: string): Hex {
  return cardanoRecipientBytes(address);
}
