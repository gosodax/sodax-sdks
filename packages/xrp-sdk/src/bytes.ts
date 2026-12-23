import { sha512 } from '@noble/hashes/sha2';
import { bytesToHex as nobleBytesToHex, hexToBytes as nobleHexToBytes } from '@noble/hashes/utils';

export const bytesToHex = (bytes: Uint8Array): string => nobleBytesToHex(bytes).toUpperCase();

/** Ignores a trailing half byte, as upstream does. */
export function hexToBytes(hex: string): Uint8Array {
  if (!/^[A-F0-9]*$/i.test(hex)) throw new Error('Invalid hex string');
  return nobleHexToBytes(hex.slice(0, hex.length - (hex.length % 2)));
}

/** The first half of SHA-512, the hash the XRP Ledger uses for keys and transactions. */
export const sha512Half = (bytes: Uint8Array): Uint8Array => sha512(bytes).slice(0, 32);
