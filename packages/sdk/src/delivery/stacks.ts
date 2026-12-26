import { bytesToHex, concatBytes, hexToBytes, sha256, stringToBytes, type Hex } from 'viem';
import type { AddressCodec, Delivery } from './Delivery.js';
import { noRecipientCheck } from './recipient.js';

const C32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const STANDARD_PRINCIPAL = 5;
const CONTRACT_PRINCIPAL = 6;
const HASH_BYTES = 20;
const CHECKSUM_BYTES = 4;
const MAX_NAME_BYTES = 127;

function checksum(version: number, hash: Uint8Array): Uint8Array {
  const versioned = concatBytes([Uint8Array.of(version), hash]);
  return sha256(sha256(versioned, 'bytes'), 'bytes').subarray(0, CHECKSUM_BYTES);
}

/** A leading `0` stands for one zero byte; the rest is one number in base 32. */
function c32Decode(text: string): Uint8Array {
  let value = 0n;
  for (const char of text) {
    const digit = C32.indexOf(char);
    if (digit < 0) throw new Error(`Invalid c32 character: ${char}`);
    value = value * 32n + BigInt(digit);
  }
  const zeros = text.length - text.replace(/^0+/, '').length;
  const hex = value === 0n ? '' : value.toString(16);
  return concatBytes([new Uint8Array(zeros), hexToBytes(`0x${hex.length % 2 ? '0' : ''}${hex}`)]);
}

function c32Encode(bytes: Uint8Array): string {
  let value = bytes.length ? BigInt(bytesToHex(bytes)) : 0n;
  let text = '';
  while (value > 0n) {
    text = C32[Number(value % 32n)] + text;
    value /= 32n;
  }
  const firstNonZero = bytes.findIndex(byte => byte !== 0);
  return '0'.repeat(firstNonZero < 0 ? bytes.length : firstNonZero) + text;
}

function principalText(version: number, hash: Uint8Array): string {
  return `S${C32[version]}${c32Encode(concatBytes([hash, checksum(version, hash)]))}`;
}

/** `S`, a version character, then the c32 of hash and checksum; lowercase and the look-alikes O, L and I are read as meant. */
function parsePrincipal(principal: string): { version: number; hash: Uint8Array } {
  const invalid = new Error(`Invalid Stacks address: ${principal}`);
  if (principal.length <= 5 || !principal.startsWith('S')) throw invalid;
  const text = principal.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
  const version = C32.indexOf(text.charAt(1));
  if (version < 0) throw invalid;
  const body = c32Decode(text.slice(2));
  const hash = body.subarray(0, -CHECKSUM_BYTES);
  if (
    hash.length !== HASH_BYTES ||
    bytesToHex(body.subarray(-CHECKSUM_BYTES)) !== bytesToHex(checksum(version, hash))
  ) {
    throw invalid;
  }
  return { version, hash };
}

/** A Clarity principal: `SP…` alone, or `SP….name` for a contract. Text after a second dot is not read. */
function encode(address: string): Hex {
  const [principal = '', name] = address.split('.');
  const { version, hash } = parsePrincipal(principal);
  if (!name) return bytesToHex(concatBytes([Uint8Array.of(STANDARD_PRINCIPAL, version), hash]));
  const nameBytes = stringToBytes(name);
  if (nameBytes.length > MAX_NAME_BYTES) throw new Error(`Invalid Stacks contract name: ${address}`);
  return bytesToHex(
    concatBytes([Uint8Array.of(CONTRACT_PRINCIPAL, version), hash, Uint8Array.of(nameBytes.length), nameBytes]),
  );
}

/** Reads one principal from the front of the bytes; a contract name cut short, or left out, is read as far as it goes. */
function decode(encoded: Hex): string {
  const invalid = new Error(`Invalid Stacks address bytes: ${encoded}`);
  const bytes = hexToBytes(encoded.startsWith('0x') ? encoded : `0x${encoded}`);
  const [type, version] = bytes;
  const hash = bytes.subarray(2, 2 + HASH_BYTES);
  if (version === undefined || version >= C32.length || hash.length !== HASH_BYTES) throw invalid;
  if (type === STANDARD_PRINCIPAL) return principalText(version, hash);
  const nameStart = 3 + HASH_BYTES;
  if (type !== CONTRACT_PRINCIPAL) throw invalid;
  const nameLength = bytes[nameStart - 1] ?? 0;
  const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLength));
  if (stringToBytes(name).length > MAX_NAME_BYTES) throw invalid;
  return `${principalText(version, hash)}.${name}`;
}

const address = { encode, decode, encodeRecipient: encode, encodeToken: encode } satisfies AddressCodec;

export const stacksDelivery = {
  address,
  checkRecipient: noRecipientCheck,
  receiptGrant: null,
  hubRelease: {},
} satisfies Delivery<'STACKS'>;
