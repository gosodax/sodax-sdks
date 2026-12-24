import { isAddress, type Hex } from 'viem';
import { invariant } from '../../shared/utils/tiny-invariant.js';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

function encodeEvmAddress(address: string): Hex {
  // Strict: a wrong-length recipient ABI-encodes cleanly, the hub burns the tokens, and the spoke
  // reverts with no refund path. Lowercase passes.
  invariant(isAddress(address), `Invalid EVM address: ${address}`);
  return address;
}

function decodeEvmAddress(encoded: Hex): string {
  return encoded;
}

export const evmAddressCodec = {
  encode: encodeEvmAddress,
  decode: decodeEvmAddress,
} satisfies AddressCodec;
