import type { IBitcoinWalletProvider } from '@sodax/types';

/** Checked at runtime because a custom connector may not implement every method `IBitcoinWalletProvider` requires. */
export function hasSignBip322(p: IBitcoinWalletProvider): boolean {
  return typeof p.signBip322Message === 'function';
}

export function hasSignEcdsa(p: IBitcoinWalletProvider): boolean {
  return typeof p.signEcdsaMessage === 'function';
}
