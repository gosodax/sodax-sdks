import { bcs } from '@mysten/sui/bcs';
import { hexToBytes, toHex, type Hex } from 'viem';

export function encodeSuiAddress(address: string): Hex {
  return toHex(bcs.Address.serialize(address).toBytes());
}

export function decodeSuiAddress(encoded: Hex): string {
  return bcs.Address.parse(hexToBytes(encoded));
}
