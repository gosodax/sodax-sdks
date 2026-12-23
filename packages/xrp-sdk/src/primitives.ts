import { decodeAddress, decodeXAddress } from './address.js';
import { hexToBytes } from './bytes.js';
import { isNumber, isString } from './guards.js';

const ACCOUNT_ID_LENGTH = 20;
const CURRENCY_LENGTH = 20;
const MAX_UINT32 = 0xffffffff;
const HEX_160 = /^[A-F0-9]{40}$/;

/** Accepts a decimal string too, as upstream does. */
export function encodeUInt32(value: unknown): Uint8Array {
  const number = isString(value) ? Number.parseInt(value, 10) : value;
  if (!isNumber(number) || !Number.isInteger(number)) throw new Error('Cannot construct UInt32 from given value');
  if (number < 0 || number > MAX_UINT32) {
    throw new Error(`Invalid UInt32: ${number} must be >= 0 and <= ${MAX_UINT32}`);
  }
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, number);
  return bytes;
}

export function encodeUInt64(value: bigint): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, value);
  return bytes;
}

export function encodeBlob(value: unknown): Uint8Array {
  if (!isString(value)) throw new Error('Cannot construct Blob from value given');
  return hexToBytes(value);
}

export function encodeHash(value: unknown, length: 24 | 32): Uint8Array {
  if (!isString(value)) throw new Error('Cannot construct Hash from given value');
  const bytes = hexToBytes(value);
  if (bytes.length !== length) throw new Error(`Invalid Hash length ${bytes.length}`);
  return bytes;
}

/** Accepts an address, an X-address without a tag, or the 20 bytes as upper-case hex; empty is the zero account. */
export function encodeAccountId(value: unknown): Uint8Array {
  if (!isString(value)) throw new Error('Cannot construct AccountID from value given');
  if (value === '') return new Uint8Array(ACCOUNT_ID_LENGTH);
  if (HEX_160.test(value)) return hexToBytes(value);
  const xAddress = decodeXAddress(value);
  if (xAddress?.tag !== undefined) throw new Error('Only allowed to have tag on Account or Destination');
  return xAddress?.accountId ?? decodeAddress(value);
}

/** Accepts a three-character code or the 20 bytes as upper-case hex. */
export function encodeCurrency(value: string): Uint8Array {
  if (HEX_160.test(value)) return hexToBytes(value);
  if (value.length !== 3) throw new Error(`Unsupported Currency representation: ${value}`);
  const bytes = new Uint8Array(CURRENCY_LENGTH);
  if (value !== 'XRP')
    bytes.set(
      [0, 1, 2].map(index => value.charCodeAt(index)),
      12,
    );
  return bytes;
}
