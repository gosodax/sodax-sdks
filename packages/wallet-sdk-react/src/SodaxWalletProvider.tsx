'use client';

import { type ReactNode, useState } from 'react';

import { chainRegistry } from './chainRegistry.js';
import { MountedWallets } from './MountedWallets.js';
import type { SodaxWalletConfig } from './types/config.js';

export type SodaxWalletProviderProps = {
  children: ReactNode;
  /**
   * Captured once on mount: a new reference on a later render has no effect. Remount with a new `key` to swap config.
   */
  config: SodaxWalletConfig;
};

/**
 * Root provider: mounts only the chain types present in `config` (`{}` = defaults) and bridges them to
 * `@sodax/wallet-sdk-core`. Config is captured on mount; must sit inside `<QueryClientProvider>`.
 *
 * It brings the wallet code of every chain type into the app. `SodaxChainWalletsProvider` brings only what you list.
 *
 * @see {@link https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/docs/CONFIGURE_PROVIDER.md | Configure SodaxWalletProvider}
 */
export const SodaxWalletProvider = ({ children, config }: SodaxWalletProviderProps) => {
  const [mounted] = useState(config);

  return (
    <MountedWallets config={mounted} wallets={chainRegistry}>
      {children}
    </MountedWallets>
  );
};
