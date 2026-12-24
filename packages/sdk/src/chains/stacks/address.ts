import { Cl, cvToString, deserializeCV, serializeCV } from '@sodax/libs/stacks/core';
import { hexToBytes, type Hex } from 'viem';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

function encodeStacksAddress(address: string): Hex {
  return `0x${serializeCV(Cl.principal(address))}`;
}

function decodeStacksAddress(encoded: Hex): string {
  const rawHex = encoded.startsWith('0x') ? encoded.slice(2) : encoded;
  const cv = deserializeCV(hexToBytes(`0x${rawHex}`));
  return cvToString(cv);
}

export const stacksAddressCodec = {
  encode: encodeStacksAddress,
  decode: decodeStacksAddress,
} satisfies AddressCodec;
