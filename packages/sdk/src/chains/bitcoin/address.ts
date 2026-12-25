import type { Hex } from 'viem';
import type { AddressCodec } from '../../shared/chain/AddressCodec.js';
import { bitcoinAddressFromRecipientBytes, bitcoinIdentityBytes, bitcoinRecipientBytes } from './bitcoin-address.js';

/** hash160 for P2PKH and P2WPKH (one identity for a key's `1…` and `bc1q…`), the output key for Taproot. */
function encodeBitcoinAddress(address: string): Hex {
  return bitcoinIdentityBytes(address);
}

/** Only the recipient script decodes: a 20-byte identity does not say whether it was a `1…` or `bc1q…` address. */
function decodeBitcoinAddress(encoded: Hex): string {
  return bitcoinAddressFromRecipientBytes(encoded);
}

/** A hub release pays the output script, not the identity. */
function encodeBitcoinRecipient(address: string): Hex {
  return bitcoinRecipientBytes(address);
}

export const bitcoinAddressCodec = {
  encode: encodeBitcoinAddress,
  decode: decodeBitcoinAddress,
  encodeRecipient: encodeBitcoinRecipient,
} satisfies AddressCodec;
