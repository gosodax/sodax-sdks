import { PublicKey } from '@sodax/solana-sdk';
import { hexToBytes, toHex, type Hex } from 'viem';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

function encodeSolanaAddress(address: string): Hex {
  return toHex(new PublicKey(address).toBytes());
}

function decodeSolanaAddress(encoded: Hex): string {
  return new PublicKey(hexToBytes(encoded)).toBase58();
}

export const solanaAddressCodec = {
  encode: encodeSolanaAddress,
  decode: decodeSolanaAddress,
} satisfies AddressCodec;
