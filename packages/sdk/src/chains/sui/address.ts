import { bcs } from '@mysten/sui/bcs';
import { hexToBytes, toHex, type Hex } from 'viem';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

function encodeSuiAddress(address: string): Hex {
  return toHex(bcs.Address.serialize(address).toBytes());
}

function decodeSuiAddress(encoded: Hex): string {
  return bcs.Address.parse(hexToBytes(encoded));
}

export const suiAddressCodec = {
  encode: encodeSuiAddress,
  decode: decodeSuiAddress,
} satisfies AddressCodec;
