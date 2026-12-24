import { Address as StellarAddress } from '@sodax/stellar-sdk';
import * as xdr from '@sodax/stellar-sdk/xdr';
import type { Hex } from 'viem';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';

function encodeStellarAddress(address: string): Hex {
  return `0x${StellarAddress.fromString(address).toScVal().toXDR('hex')}`;
}

function decodeStellarAddress(encoded: Hex): string {
  const rawHex = encoded.startsWith('0x') ? encoded.slice(2) : encoded;
  const scVal = xdr.ScVal.fromXDR(rawHex, 'hex');
  return StellarAddress.fromScVal(scVal).toString();
}

export const stellarAddressCodec = {
  encode: encodeStellarAddress,
  decode: decodeStellarAddress,
} satisfies AddressCodec;
