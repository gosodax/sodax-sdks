import { getPublicKey as derivePublicKey, hashes, sign as signWithSeed } from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';

/** Runs on use, not on import, so bundlers can drop this file when nothing signs. */
function setSha512(): void {
  hashes.sha512 ??= message => Uint8Array.from(sha512(message));
}

export function getPublicKey(seed: Uint8Array): Uint8Array {
  setSha512();
  return derivePublicKey(seed);
}

export function sign(message: Uint8Array, seed: Uint8Array): Uint8Array {
  setSha512();
  return signWithSeed(message, seed);
}
