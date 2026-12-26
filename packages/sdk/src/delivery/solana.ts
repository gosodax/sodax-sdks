import { base58 } from '@scure/base';
import { bytesToHex, hexToBytes, pad, type Hex } from 'viem';
import type { AddressCodec, Delivery } from './Delivery.js';
import { noRecipientCheck } from './recipient.js';

const KEY_BYTES = 32;

function encode(address: string): Hex {
  const key = base58.decode(address);
  if (key.length !== KEY_BYTES) throw new Error(`Invalid Solana address: ${address}`);
  return bytesToHex(key);
}

/** The bytes are read as one number, so leading zeros neither count nor are needed; more than 32 bytes are no key. */
function decode(encoded: Hex): string {
  const bytes = hexToBytes(encoded);
  const firstNonZero = bytes.findIndex(byte => byte !== 0);
  return base58.encode(pad(bytes.subarray(firstNonZero < 0 ? bytes.length : firstNonZero), { size: KEY_BYTES }));
}

const address = { encode, decode, encodeRecipient: encode, encodeToken: encode } satisfies AddressCodec;

export const solanaDelivery = {
  address,
  checkRecipient: noRecipientCheck,
  receiptGrant: null,
  hubRelease: {},
} satisfies Delivery<'SOLANA'>;
