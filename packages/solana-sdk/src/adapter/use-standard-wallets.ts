import { DEPRECATED_getWallets } from '@wallet-standard/app';
import type { Wallet } from '@wallet-standard/base';
import { useEffect, useRef, useState } from 'react';
import { isSolanaWallet } from './features.js';
import { StandardWalletAdapter, type WalletReadyState } from './standard-wallet-adapter.js';

export type StandardWallet = { adapter: StandardWalletAdapter; readyState: WalletReadyState };

const toSolanaWallets = (wallets: readonly Wallet[]): StandardWallet[] =>
  wallets.filter(isSolanaWallet).flatMap(wallet => {
    const adapter = new StandardWalletAdapter(wallet);
    return adapter.readyState === 'Unsupported' ? [] : [{ adapter, readyState: adapter.readyState }];
  });

/** The Solana wallets on the page, each with an adapter, kept up to date as wallets register and unregister. */
export function useStandardWallets(): StandardWallet[] {
  // Unlike `getWallets`, this also picks up wallets that announce themselves through `navigator.wallets`.
  const [registry] = useState(() => DEPRECATED_getWallets());
  const [solanaWallets, setSolanaWallets] = useState(() => toSolanaWallets(registry.get()));

  useEffect(() => {
    const stopListening = [
      registry.on('register', (...wallets) => setSolanaWallets(current => [...current, ...toSolanaWallets(wallets)])),
      registry.on('unregister', (...wallets) =>
        setSolanaWallets(current =>
          current.filter(({ adapter }) => !wallets.some(wallet => wallet === adapter.wallet)),
        ),
      ),
    ];
    return () => {
      for (const stop of stopListening) stop();
    };
  }, [registry]);

  const mounted = useRef(solanaWallets);
  useEffect(() => {
    for (const wallet of mounted.current) {
      if (!solanaWallets.includes(wallet)) wallet.adapter.destroy();
    }
    mounted.current = solanaWallets;
  }, [solanaWallets]);

  useEffect(
    () => () => {
      for (const { adapter } of mounted.current) adapter.destroy();
    },
    [],
  );

  return solanaWallets;
}
