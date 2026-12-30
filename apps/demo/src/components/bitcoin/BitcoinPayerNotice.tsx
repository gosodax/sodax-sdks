import {
  type BtcWalletAddressType,
  canPayFrom,
  detectBitcoinAddressType,
  isBitcoinMpcChainKey,
  type SpokeChainKey,
} from '@sodax/dapp-kit';
import React from 'react';
import { WarningNotice } from '@/components/shared/WarningNotice';
import { useBitcoinAddressSwitch } from '@/hooks/useBitcoinAddressSwitch';

/** Warns when a connected Bitcoin address cannot pay, or may hold inscriptions that paying would spend. */
export function BitcoinPayerNotice({ chainKey, address }: { chainKey: SpokeChainKey; address: string | undefined }) {
  const { canSwitch, isSwitching, switchTo } = useBitcoinAddressSwitch();
  if (!address || !isBitcoinMpcChainKey(chainKey)) return null;

  const switchButton = (type: BtcWalletAddressType, prefix: string) =>
    canSwitch && (
      <button
        type="button"
        className="underline underline-offset-2 cursor-pointer"
        onClick={() => switchTo(type)}
        disabled={isSwitching}
      >
        {isSwitching ? 'Switching…' : `Switch to ${prefix}`}
      </button>
    );

  if (!canPayFrom(chainKey, address)) {
    // Asks for a reconnect because an address switched in the wallet is not picked up.
    return (
      <WarningNotice>
        This Bitcoin address can receive BTC but can't pay with it. Switch your wallet to a Native SegWit (
        <strong>bc1q…</strong>) or Taproot (<strong>bc1p…</strong>) address, then disconnect and connect again.{' '}
        {switchButton('taproot', 'bc1p…')}
      </WarningNotice>
    );
  }
  if (detectBitcoinAddressType(address) !== 'P2TR') return null;
  return (
    <WarningNotice>
      Wallets keep inscriptions and runes at Taproot (<strong>bc1p…</strong>) addresses, and paying from one may spend
      them. Pay from a Native SegWit (<strong>bc1q…</strong>) address instead. {switchButton('segwit', 'bc1q…')}
    </WarningNotice>
  );
}
