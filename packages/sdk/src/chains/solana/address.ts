import { PublicKey } from '@sodax/solana-sdk';
import { hexToBytes, toHex, type Hex } from 'viem';

export function encodeSolanaAddress(address: string): Hex {
  return toHex(new PublicKey(address).toBytes());
}

export function decodeSolanaAddress(encoded: Hex): string {
  return new PublicKey(hexToBytes(encoded)).toBase58();
}
