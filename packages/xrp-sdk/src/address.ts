import { sha256 } from '@noble/hashes/sha2';
import { concatBytes } from '@noble/hashes/utils';
import { base58xrp } from '@scure/base';
import { bytesToHex } from './bytes.js';

const ACCOUNT_ID_PREFIX = /* @__PURE__ */ Uint8Array.of(0x00);
const ED25519_SEED_PREFIX = /* @__PURE__ */ Uint8Array.of(0x01, 0xe1, 0x4b);
const SECP256K1_SEED_PREFIX = /* @__PURE__ */ Uint8Array.of(0x21);
const X_ADDRESS_PREFIXES = [/* @__PURE__ */ Uint8Array.of(0x05, 0x44), /* @__PURE__ */ Uint8Array.of(0x04, 0x93)]; // Mainnet, testnet

const ACCOUNT_ID_LENGTH = 20;
const SEED_LENGTH = 16;

export type Seed = { type: 'ed25519' | 'secp256k1'; entropy: Uint8Array };
export type XAddress = { accountId: Uint8Array; tag?: number };

const equalBytes = (a: Uint8Array, b: Uint8Array): boolean => bytesToHex(a) === bytesToHex(b);

const checksum = (payload: Uint8Array): Uint8Array => sha256(sha256(payload)).slice(0, 4);

function decodeChecked(text: string): Uint8Array {
  const bytes = base58xrp.decode(text);
  if (bytes.length < 5) throw new Error('invalid_input_size: decoded data must have length >= 5');
  const payload = bytes.slice(0, -4);
  if (!equalBytes(checksum(payload), bytes.slice(-4))) throw new Error('checksum_invalid');
  return payload;
}

/** Returns the bytes after `prefix`, or undefined when the prefix or the length is another one. */
function stripPrefix(payload: Uint8Array, prefix: Uint8Array, length: number): Uint8Array | undefined {
  const matches = payload.length === prefix.length + length && equalBytes(payload.slice(0, prefix.length), prefix);
  return matches ? payload.slice(prefix.length) : undefined;
}

const versionError = () => new Error('version_invalid: version bytes do not match any of the provided version(s)');

export function decodeSeed(seed: string): Seed {
  const payload = decodeChecked(seed);
  const ed25519 = stripPrefix(payload, ED25519_SEED_PREFIX, SEED_LENGTH);
  if (ed25519) return { type: 'ed25519', entropy: ed25519 };
  const secp256k1 = stripPrefix(payload, SECP256K1_SEED_PREFIX, SEED_LENGTH);
  if (secp256k1) return { type: 'secp256k1', entropy: secp256k1 };
  throw versionError();
}

export function encodeAddress(accountId: Uint8Array): string {
  const payload = concatBytes(ACCOUNT_ID_PREFIX, accountId);
  return base58xrp.encode(concatBytes(payload, checksum(payload)));
}

export function decodeAddress(address: string): Uint8Array {
  const accountId = stripPrefix(decodeChecked(address), ACCOUNT_ID_PREFIX, ACCOUNT_ID_LENGTH);
  if (!accountId) throw versionError();
  return accountId;
}

/** Decodes an X-address, which packs an account and an optional tag, or returns undefined when it is not one. */
export function decodeXAddress(address: string): XAddress | undefined {
  try {
    const payload = decodeChecked(address);
    if (!X_ADDRESS_PREFIXES.some(prefix => equalBytes(payload.slice(0, 2), prefix))) return undefined;
    const accountId = payload.slice(2, 22);
    const tag = new DataView(payload.buffer).getBigUint64(23, true);
    if (payload[22] === 1) return { accountId, tag: Number(BigInt.asUintN(32, tag)) };
    return payload[22] === 0 && tag === 0n ? { accountId } : undefined;
  } catch {
    return undefined;
  }
}

export function isAddress(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    decodeAddress(value);
    return true;
  } catch {
    return decodeXAddress(value) !== undefined;
  }
}
