'use client';

import { type ReactNode, useRef } from 'react';

import type { SodaxWalletConfig } from './types/config.js';
import { WalletConfigProvider } from './context/WalletConfigContext.js';
import { EvmProvider } from './providers/evm/index.js';
import { SolanaProvider } from './providers/solana/index.js';
import { SuiProvider } from './providers/sui/index.js';
import { useInitChainServices } from './hooks/useInitChainServices.js';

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
 * @see {@link https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/docs/CONFIGURE_PROVIDER.md | Configure SodaxWalletProvider}
 */
export const SodaxWalletProvider = ({ children, config }: SodaxWalletProviderProps) => {
  // Freeze config on first render so context, store and wagmi share one snapshot.
  const configRef = useRef<SodaxWalletConfig>(config);
  const frozen = configRef.current;

  useInitChainServices(frozen);

  let content = <>{children}</>;

  if (frozen.SOLANA) {
    content = <SolanaProvider config={frozen.SOLANA}>{content}</SolanaProvider>;
  }

  if (frozen.SUI) {
    content = <SuiProvider config={frozen.SUI}>{content}</SuiProvider>;
  }

  if (frozen.EVM) {
    content = <EvmProvider config={frozen.EVM}>{content}</EvmProvider>;
  }

  return <WalletConfigProvider value={frozen}>{content}</WalletConfigProvider>;
};
