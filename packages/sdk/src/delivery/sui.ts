import { bytesToHex, hexToBytes, type Hex } from 'viem';
import type { AddressCodec, Delivery } from './Delivery.js';
import { noRecipientCheck } from './recipient.js';

const ADDRESS_BYTES = 32;

/** A Sui address is 32 bytes; the text may drop the `0x` and the leading zeros. */
function encode(address: string): Hex {
  const digits = address.toLowerCase().replace(/^0x/, '');
  if (address === '' || !/^[0-9a-f]{0,64}$/.test(digits)) throw new Error(`Invalid Sui address: ${address}`);
  return `0x${digits.padStart(ADDRESS_BYTES * 2, '0')}`;
}

/** Reads the first 32 bytes, as the BCS reader does. */
function decode(encoded: Hex): string {
  const bytes = hexToBytes(encoded);
  if (bytes.length < ADDRESS_BYTES) throw new Error(`Invalid Sui address bytes: ${encoded}`);
  return bytesToHex(bytes.subarray(0, ADDRESS_BYTES));
}

const address = { encode, decode, encodeRecipient: encode, encodeToken: encode } satisfies AddressCodec;

export const suiDelivery = {
  address,
  checkRecipient: noRecipientCheck,
  receiptGrant: null,
  hubRelease: {},
} satisfies Delivery<'SUI'>;
