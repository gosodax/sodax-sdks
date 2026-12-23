import type { BtcWalletAddressType } from '@sodax/types';
import type { AddressPurpose } from 'sats-connect';

// Importing the enum itself would load sats-connect before the user picks a wallet that needs it.
const isAddressPurpose = (purpose: string): purpose is AddressPurpose =>
  purpose === 'ordinals' || purpose === 'payment';

export function toAddressPurpose(type: BtcWalletAddressType): AddressPurpose {
  const purpose = type === 'taproot' ? 'ordinals' : 'payment';
  if (!isAddressPurpose(purpose)) throw new Error(`Unknown address purpose: ${purpose}`);
  return purpose;
}
