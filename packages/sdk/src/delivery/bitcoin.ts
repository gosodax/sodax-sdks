// Bitcoin mainnet addresses, sender identities and recipient scripts, without Buffer or bitcoinjs-lib.
import { bech32, bech32m, createBase58check } from '@scure/base';
import { bytesToHex, hexToBytes, sha256, type Hex } from 'viem';
import type { AddressCodec, Delivery } from './Delivery.js';
import { noRecipientCheck } from './recipient.js';

/** Floor over the caller's settlement timeout: the relay waits a confirmation, and a Bitcoin block can take an hour. */
export const BITCOIN_SETTLEMENT_FLOOR_MS = 3_600_000;

/** How often to re-notify the relay while waiting; `/notify` is idempotent. */
export const BITCOIN_RENOTIFY_INTERVAL_MS = 60_000;

const base58check = /* @__PURE__ */ createBase58check(data => sha256(data, 'bytes'));

const HASH160_LENGTH = 20;
/** 2²⁵⁶ − 2³² − 977. */
const SECP256K1_FIELD_PRIME = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;

/** A segwit address of any network; a version 0 program is written in bech32, any later version in bech32m. */
function decodeBech32Address(address: string): { prefix: string; version: number | undefined; data: Uint8Array } {
  const segwitV0 = bech32.decodeUnsafe(address);
  const decoded = segwitV0 ?? bech32m.decodeUnsafe(address);
  if (!decoded) throw new TypeError(`${address} is not a segwit address`);
  const [version, ...program] = decoded.words;
  if ((version === 0) !== (segwitV0 !== undefined)) throw new TypeError(`${address} uses wrong encoding`);
  return { prefix: decoded.prefix, version, data: bech32.fromWords(program) };
}

const encodeBech32Address = (prefix: string, version: number, program: Uint8Array): string =>
  (version === 0 ? bech32 : bech32m).encode(prefix, [version, ...bech32.toWords(program)]);

/** A P2PKH or P2SH address of any network. */
function decodeBase58CheckAddress(address: string): { version: number; hash: Uint8Array } {
  const [version, ...hash] = base58check.decode(address);
  if (version === undefined || hash.length !== HASH160_LENGTH) throw new TypeError(`${address} has the wrong length`);
  return { version, hash: Uint8Array.from(hash) };
}

const encodeBase58CheckAddress = (version: number, hash: Uint8Array): string =>
  base58check.encode(Uint8Array.from([version, ...hash]));

function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n;
  for (let b = base % modulus, e = exponent; e > 0n; e >>= 1n, b = (b * b) % modulus) {
    if (e & 1n) result = (result * b) % modulus;
  }
  return result;
}

/** Whether 32 bytes are the x coordinate of a point on secp256k1: `x³ + 7` must have a square root in the field. */
function isXOnlyPoint(xOnly: Uint8Array): boolean {
  if (xOnly.length !== 32) return false;
  const x = BigInt(bytesToHex(xOnly));
  if (x === 0n || x >= SECP256K1_FIELD_PRIME) return false;
  const ySquared = (x ** 3n + 7n) % SECP256K1_FIELD_PRIME;
  const y = modPow(ySquared, (SECP256K1_FIELD_PRIME + 1n) / 4n, SECP256K1_FIELD_PRIME);
  return (y * y) % SECP256K1_FIELD_PRIME === ySquared;
}

const MAINNET_BECH32_PREFIX = 'bc';
const MAINNET_P2PKH_VERSION = 0x00;
const MAINNET_P2SH_VERSION = 0x05;

/** Sender address types the relay binds a hub wallet to. P2SH and P2WSH carry no single key, so they cannot own one. */
export type BitcoinAddressKind = 'p2pkh' | 'p2wpkh' | 'p2tr';

export type ParsedBitcoinAddress = {
  kind: BitcoinAddressKind;
  /** The scriptPubKey the address pays. */
  script: Uint8Array;
  /** Hub-wallet and withdraw-auth identity: hash160 for P2PKH/P2WPKH (shared by a key's `1…` and `bc1q…`), the
   * 32-byte output key for Taproot. */
  identity: Uint8Array;
};

type StandardScript = { kind: BitcoinAddressKind | 'p2sh' | 'p2wsh'; hash: Uint8Array };

/** The five standard output templates, with the key or script hash each one carries. */
function matchStandardScript(s: Uint8Array): StandardScript | undefined {
  if (s.length === 25 && s[0] === 0x76 && s[1] === 0xa9 && s[2] === 0x14 && s[23] === 0x88 && s[24] === 0xac) {
    return { kind: 'p2pkh', hash: s.slice(3, 23) };
  }
  if (s.length === 23 && s[0] === 0xa9 && s[1] === 0x14 && s[22] === 0x87)
    return { kind: 'p2sh', hash: s.slice(2, 22) };
  if (s.length === 22 && s[0] === 0x00 && s[1] === 0x14) return { kind: 'p2wpkh', hash: s.slice(2) };
  if (s.length === 34 && s[0] === 0x00 && s[1] === 0x20) return { kind: 'p2wsh', hash: s.slice(2) };
  if (s.length === 34 && s[0] === 0x51 && s[1] === 0x20) return { kind: 'p2tr', hash: s.slice(2) };
  return undefined;
}

export const p2pkhScript = (hash: Uint8Array): Uint8Array => Uint8Array.from([0x76, 0xa9, 0x14, ...hash, 0x88, 0xac]);
const p2shScript = (hash: Uint8Array): Uint8Array => Uint8Array.from([0xa9, 0x14, ...hash, 0x87]);

/** The scriptPubKey of a standard mainnet address. A Taproot key off the curve is refused: nobody could spend it. */
function toOutputScript(address: string): Uint8Array {
  if (/^bc1/i.test(address)) {
    const { prefix, version, data } = decodeBech32Address(address);
    if (prefix !== MAINNET_BECH32_PREFIX) throw new Error(`unexpected prefix ${prefix}`);
    if (version === 0 && (data.length === 20 || data.length === 32)) {
      return Uint8Array.from([0x00, data.length, ...data]);
    }
    if (version === 1 && isXOnlyPoint(data)) return Uint8Array.from([0x51, data.length, ...data]);
    throw new Error(`unsupported witness version ${version} program of ${data.length} bytes`);
  }
  const { version, hash } = decodeBase58CheckAddress(address);
  if (version === MAINNET_P2PKH_VERSION) return p2pkhScript(hash);
  if (version === MAINNET_P2SH_VERSION) return p2shScript(hash);
  throw new Error(`unexpected address version ${version}`);
}

function fromStandardScript({ kind, hash }: StandardScript): string {
  switch (kind) {
    case 'p2pkh':
      return encodeBase58CheckAddress(MAINNET_P2PKH_VERSION, hash);
    case 'p2sh':
      return encodeBase58CheckAddress(MAINNET_P2SH_VERSION, hash);
    case 'p2wpkh':
    case 'p2wsh':
      return encodeBech32Address(MAINNET_BECH32_PREFIX, 0, hash);
    case 'p2tr':
      return encodeBech32Address(MAINNET_BECH32_PREFIX, 1, hash);
  }
}

/** Parses a mainnet sender address; throws for P2SH, P2WSH, other networks and malformed input. */
export function parseBitcoinAddress(address: string): ParsedBitcoinAddress {
  let outputScript: Uint8Array;
  try {
    outputScript = toOutputScript(address);
  } catch (error) {
    throw new Error(`[bitcoin] ${address} is not a Bitcoin mainnet address`, { cause: error });
  }
  const standard = matchStandardScript(outputScript);
  if (!standard || standard.kind === 'p2sh' || standard.kind === 'p2wsh') {
    throw new Error(
      `[bitcoin] ${address} cannot own Bitcoin funds: use a legacy 1…, native SegWit bc1q… or Taproot bc1p… address`,
    );
  }
  return { kind: standard.kind, script: outputScript, identity: standard.hash };
}

export function bitcoinIdentityBytes(address: string): Hex {
  return bytesToHex(parseBitcoinAddress(address).identity);
}

/** Mirrors the bridge contract's `assert_standard_recipient`: the five standard templates with a non-zero hash. */
export function isStandardBitcoinRecipientScript(s: Uint8Array): boolean {
  return matchStandardScript(s)?.hash.some(x => x !== 0) ?? false;
}

/** The scriptPubKey a release pays (`AssetManager.transfer` `to`); any standard mainnet address may receive. */
export function bitcoinRecipientBytes(address: string): Hex {
  let outputScript: Uint8Array;
  try {
    outputScript = toOutputScript(address);
  } catch (error) {
    throw new Error(`[bitcoin] invalid Bitcoin mainnet recipient: ${address}`, { cause: error });
  }
  if (!isStandardBitcoinRecipientScript(outputScript)) {
    throw new Error(`[bitcoin] ${address} is not a standard recipient the relay can pay`);
  }
  return bytesToHex(outputScript);
}

/** Inverse of {@link bitcoinRecipientBytes}. */
export function bitcoinAddressFromRecipientBytes(encoded: Hex): string {
  const script = hexToBytes(encoded);
  const standard = matchStandardScript(script);
  if (!standard || !isStandardBitcoinRecipientScript(script)) {
    throw new Error(`[bitcoin] ${encoded} is not a standard recipient script`);
  }
  return fromStandardScript(standard);
}

/**
 * `encode` gives hash160 for P2PKH and P2WPKH (one identity for a key's `1…` and `bc1q…`) and the output key for
 * Taproot. Only the recipient script decodes: a 20-byte identity does not say which kind of address it came from.
 */
const address = {
  encode: bitcoinIdentityBytes,
  decode: bitcoinAddressFromRecipientBytes,
  encodeRecipient: bitcoinRecipientBytes,
  encodeToken: bitcoinIdentityBytes,
} satisfies AddressCodec;

export const bitcoinDelivery = {
  address,
  checkRecipient: noRecipientCheck,
  receiptGrant: null,
  hubRelease: {
    'bitcoin-mpc': {
      settlementFloorMs: BITCOIN_SETTLEMENT_FLOOR_MS,
      renotifyIntervalMs: BITCOIN_RENOTIFY_INTERVAL_MS,
    },
  },
} satisfies Delivery<'BITCOIN'>;
