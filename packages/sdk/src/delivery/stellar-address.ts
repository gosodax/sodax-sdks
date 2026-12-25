import { base32nopad } from '@scure/base';
import { bytesToHex, concatBytes, hexToBytes, type Hex } from 'viem';
import type { AddressCodec } from './Delivery.js';

const SC_VAL_ADDRESS = [0, 0, 0, 18];
const KEY_BYTES = 32;
const MUX_ID_BYTES = 8;

/**
 * One kind of Stellar address: the strkey version byte, the bytes that follow the ScVal type, and the bytes that lead
 * the strkey payload. A muxed kind carries an 8-byte id, written after the key in text and before it in an ScVal.
 */
type Kind = { version: number; scVal: number[]; text: number[]; muxed: boolean };

const ACCOUNT: Kind = { version: 6 << 3, scVal: [0, 0, 0, 0, 0, 0, 0, 0], text: [], muxed: false }; // G…
const CONTRACT: Kind = { version: 2 << 3, scVal: [0, 0, 0, 1], text: [], muxed: false }; // C…
const MUXED_ACCOUNT: Kind = { version: 12 << 3, scVal: [0, 0, 0, 2], text: [], muxed: true }; // M…
const CLAIMABLE_BALANCE: Kind = { version: 1 << 3, scVal: [0, 0, 0, 3, 0, 0, 0, 0], text: [0], muxed: false }; // B…
const LIQUIDITY_POOL: Kind = { version: 11 << 3, scVal: [0, 0, 0, 4], text: [], muxed: false }; // L…
const MUXED_CONTRACT: Kind = { version: 22 << 3, scVal: [0, 0, 0, 5], text: [], muxed: true }; // W…
const KINDS = [ACCOUNT, CONTRACT, MUXED_ACCOUNT, CLAIMABLE_BALANCE, LIQUIDITY_POOL, MUXED_CONTRACT];

const startsWith = (bytes: Uint8Array, lead: number[]): boolean => lead.every((byte, i) => bytes[i] === byte);

const bodyBytes = (kind: Kind): number => KEY_BYTES + (kind.muxed ? MUX_ID_BYTES : 0);

/** CRC16-XMODEM, which a strkey carries little-endian after its payload. */
function checksum(bytes: Uint8Array): Uint8Array {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return Uint8Array.of(crc & 0xff, crc >> 8);
}

function strkey(kind: Kind, body: Uint8Array): string {
  const payload = concatBytes([Uint8Array.of(kind.version), Uint8Array.from(kind.text), body]);
  return base32nopad.encode(concatBytes([payload, checksum(payload)]));
}

/** Moves the id of a muxed kind between its place in text (last) and in an ScVal (first). */
function swapMuxId(kind: Kind, body: Uint8Array, idFirst: boolean): Uint8Array {
  if (!kind.muxed) return body;
  const split = idFirst ? MUX_ID_BYTES : KEY_BYTES;
  return concatBytes([body.subarray(split), body.subarray(0, split)]);
}

/** The kind and body of a strkey, or `undefined` for text that is none. */
function readStrkey(address: string): { kind: Kind; body: Uint8Array } | undefined {
  let raw: Uint8Array;
  try {
    raw = base32nopad.decode(address);
  } catch {
    return undefined;
  }
  const kind = KINDS.find(k => k.version === raw[0]);
  if (!kind) return undefined;
  const body = raw.subarray(1 + kind.text.length, -2);
  // Rebuilding the text refuses a wrong checksum, a wrong length and any second spelling of the same bytes.
  return body.length === bodyBytes(kind) && strkey(kind, body) === address ? { kind, body } : undefined;
}

function encode(address: string): Hex {
  const parsed = readStrkey(address);
  if (!parsed) throw new Error(`Invalid Stellar address: ${address}`);
  const { kind, body } = parsed;
  return bytesToHex(
    concatBytes([Uint8Array.from(SC_VAL_ADDRESS), Uint8Array.from(kind.scVal), swapMuxId(kind, body, false)]),
  );
}

function decode(encoded: Hex): string {
  const digits = encoded.startsWith('0x') ? encoded.slice(2) : encoded;
  if (!/^([0-9a-fA-F]{2})*$/.test(digits)) throw new Error(`Invalid Stellar address bytes: ${encoded}`);
  const bytes = hexToBytes(`0x${digits}`);
  const arm = bytes.subarray(SC_VAL_ADDRESS.length);
  const kind = KINDS.find(k => startsWith(arm, k.scVal) && arm.length === k.scVal.length + bodyBytes(k));
  if (!kind || !startsWith(bytes, SC_VAL_ADDRESS)) throw new Error(`Invalid Stellar address bytes: ${encoded}`);
  return strkey(kind, swapMuxId(kind, arm.subarray(kind.scVal.length), true));
}

export const stellarAddress = { encode, decode, encodeRecipient: encode, encodeToken: encode } satisfies AddressCodec;

/** Whether `address` is a contract (`C…`), which holds assets without an account or a trustline. */
export function isStellarContract(address: string): boolean {
  return readStrkey(address)?.kind === CONTRACT;
}

/** The account a muxed account (`M…`) is a label on; any other address as it is. */
export function stellarBaseAccount(address: string): string {
  const parsed = readStrkey(address);
  return parsed?.kind === MUXED_ACCOUNT ? strkey(ACCOUNT, parsed.body.subarray(0, KEY_BYTES)) : address;
}
