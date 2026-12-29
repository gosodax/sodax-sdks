import React from 'react';
import { WarningNotice } from '@/components/shared/WarningNotice';

/** Shown where `canPayFrom` is false. Asks for a reconnect because an address switched in the wallet is not picked up. */
export function BitcoinCannotPayNotice() {
  return (
    <WarningNotice>
      This Bitcoin address can receive BTC but can't pay with it. Switch your wallet to a Native SegWit (
      <strong>bc1q…</strong>) or Taproot (<strong>bc1p…</strong>) address, then disconnect and connect again.
    </WarningNotice>
  );
}
