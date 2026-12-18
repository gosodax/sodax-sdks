import { base64 } from '@scure/base';

const HEX_PATTERN = /^[0-9a-fA-F]*$/;

const normalizeHex = (hex: string): string => {
  if (hex.trim() === '') {
    throw new Error('Hex string cannot be empty');
  }

  const actualHex = hex.replace(/^0x/i, '');

  if (!HEX_PATTERN.test(actualHex) || actualHex.length % 2 !== 0) {
    throw new Error(`Invalid hex string: ${hex}`);
  }

  return actualHex;
};

const bigIntReplacer = (_key: string, value: unknown): unknown =>
  typeof value === 'bigint' ? value.toString() : value;

export function hexToUint8Array(hex: string): Uint8Array {
  const actualHex = normalizeHex(hex);

  return Uint8Array.from(actualHex.match(/.{1,2}/g)?.map(byte => Number.parseInt(byte, 16)) || []);
}

export function uint8ArrayToHex(arr: Uint8Array): string {
  return Array.from(arr, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function base64ToUint8Array(base64String: string): Uint8Array {
  if (base64String.trim() === '') {
    throw new Error('Base64 string cannot be empty');
  }

  try {
    return base64.decode(base64String);
  } catch {
    throw new Error(`Invalid base64 string: ${base64String}`);
  }
}

export function uint8ArrayToBase64(arr: Uint8Array): string {
  return base64.encode(arr);
}

export function fromUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

/** JSON-encodes an object (bigints as strings) and returns it as base64, e.g. a CosmWasm query. */
export function toBase64(data: object): string {
  return uint8ArrayToBase64(fromUtf8(JSON.stringify(data, bigIntReplacer)));
}

/** Decodes a base64 JSON payload, e.g. a CosmWasm query response. */
export function fromBase64(payload: string): unknown {
  if (typeof payload !== 'string') {
    throw new Error('Base64 payload must be a string');
  }
  if (payload.trim() === '') {
    throw new Error('Base64 payload cannot be empty');
  }

  try {
    return JSON.parse(new TextDecoder().decode(base64ToUint8Array(payload)));
  } catch {
    throw new Error(`Failed to decode base64 JSON: ${payload}`);
  }
}

export const safeBigIntStringify = (value: unknown): string => JSON.stringify(value, bigIntReplacer);
