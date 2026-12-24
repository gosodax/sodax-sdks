import type { Hex } from 'viem';
import { tonAddressHash, tonIdentityBytes, tonWalletAddress } from './ton-utils.js';

/** The 32-byte ed25519 public key: a TON address hashes the StateInit and cannot be inverted. */
export function encodeTonAddress(address: string): Hex {
  return tonIdentityBytes(address);
}

/** The identity encoding is the public key verbatim. */
export function decodeTonAddress(encoded: Hex): string {
  return tonIdentityBytes(encoded);
}

/** A hub release pays the hash of the wallet address, not the public key. */
export function encodeTonRecipient(address: string): Hex {
  return tonAddressHash(tonWalletAddress(address));
}
