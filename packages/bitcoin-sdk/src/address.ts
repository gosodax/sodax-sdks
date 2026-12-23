import { sha256 } from '@noble/hashes/sha2';
import { bech32, bech32m, createBase58check } from '@scure/base';

const base58check = /* @__PURE__ */ createBase58check(sha256);

const HASH160_LENGTH = 20;

export type Bech32Address = { prefix: string; version: number | undefined; data: Uint8Array };

/** Decodes a segwit address of any network; throws when it is not one. */
export function decodeBech32Address(address: string): Bech32Address {
  const segwitV0 = bech32.decodeUnsafe(address);
  const decoded = segwitV0 ?? bech32m.decodeUnsafe(address);
  if (!decoded) throw new TypeError(`${address} is not a segwit address`);
  const { prefix, words } = decoded;
  const [version, ...program] = words;
  if ((version === 0) !== (segwitV0 !== undefined)) throw new TypeError(`${address} uses wrong encoding`);
  return { prefix, version, data: bech32.fromWords(program) };
}

/** Decodes a P2PKH or P2SH address of any network; throws when it is not one. */
export function decodeBase58CheckAddress(address: string): { version: number; hash: Uint8Array } {
  const [version, ...hash] = base58check.decode(address);
  if (version === undefined || hash.length < HASH160_LENGTH) throw new TypeError(`${address} is too short`);
  if (hash.length > HASH160_LENGTH) throw new TypeError(`${address} is too long`);
  return { version, hash: Uint8Array.from(hash) };
}

/** A segwit version 0 program is encoded with bech32, any later version with bech32m. */
export const encodeBech32Address = (prefix: string, version: number, program: Uint8Array): string =>
  (version === 0 ? bech32 : bech32m).encode(prefix, [version, ...bech32.toWords(program)]);

export const encodeBase58CheckAddress = (version: number, hash: Uint8Array): string =>
  base58check.encode(Uint8Array.from([version, ...hash]));

export const encodeWif = (version: number, privateKey: Uint8Array): string =>
  // The trailing 1 marks a compressed public key.
  base58check.encode(Uint8Array.from([version, ...privateKey, 1]));
