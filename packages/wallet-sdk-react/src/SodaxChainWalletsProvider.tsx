'use client';

import { type ReactNode, useState } from 'react';

import { type SodaxChainWallets, walletConfigOf } from './chainWallets.js';
import { MountedWallets } from './MountedWallets.js';

export type SodaxChainWalletsProviderProps = {
  children: ReactNode;
  /**
   * The chain types to enable, each imported from its own path. Captured once on mount: a new reference on a later
   * render has no effect. Remount with a new `key` to swap them.
   */
  wallets: SodaxChainWallets;
};

/**
 * `SodaxWalletProvider` for an app that lists its chain types: the app's bundle holds the wallet code of those and of
 * no other. Each slot takes the settings of the same slot in `SodaxWalletConfig`, through `.with()`.
 *
 * @example
 * import { SodaxChainWalletsProvider } from '@sodax/wallet-sdk-react';
 * import { evmWallets } from '@sodax/wallet-sdk-react/xchains/evm';
 * import { solanaWallets } from '@sodax/wallet-sdk-react/xchains/solana';
 *
 * const wallets = { EVM: evmWallets.with({ ssr: true }), SOLANA: solanaWallets };
 *
 * <SodaxChainWalletsProvider wallets={wallets}>{children}</SodaxChainWalletsProvider>
 */
export const SodaxChainWalletsProvider = ({ children, wallets }: SodaxChainWalletsProviderProps) => {
  const [mounted] = useState(() => ({ config: walletConfigOf(wallets), wallets }));

  return <MountedWallets {...mounted}>{children}</MountedWallets>;
};
