import { Address as StellarAddress } from '@sodax/stellar-sdk';
import * as xdr from '@sodax/stellar-sdk/xdr';
import type { Hex } from 'viem';

export function encodeStellarAddress(address: string): Hex {
  return `0x${StellarAddress.fromString(address).toScVal().toXDR('hex')}`;
}

export function decodeStellarAddress(encoded: Hex): string {
  const rawHex = encoded.startsWith('0x') ? encoded.slice(2) : encoded;
  const scVal = xdr.ScVal.fromXDR(rawHex, 'hex');
  return StellarAddress.fromScVal(scVal).toString();
}
