import { hexToBytes, type Hex } from 'viem';
import { invariant } from './tiny-invariant.js';

/** Reads hex bytes as UTF-8 text. `ignoreBOM` keeps a leading U+FEFF, which a default TextDecoder would drop. */
export function hexToUtf8(encoded: Hex): string {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(hexToBytes(encoded));
}

/** Accepts either the 20-byte identity or the padded `encodeRecipient` word intents store as srcAddress. */
export function mpcRelayIdentityHash(encoded: string, label: string): string {
  const hash = encoded.replace(/^0x/, '').toLowerCase();
  if (hash.length !== 64) return hash;
  invariant(hash.startsWith('0'.repeat(24)), `Invalid ${label} recipient word: ${encoded}`);
  return hash.slice(24);
}
