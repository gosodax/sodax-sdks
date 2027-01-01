import type { ReactNode } from 'react';
import { type ChainType, ChainTypeArr } from '@sodax/types';
import type { SodaxChainWallets } from './chainWallets.js';
import { WalletConfigProvider } from './context/WalletConfigContext.js';
import { useInitChainServices } from './hooks/useInitChainServices.js';
import type { SodaxWalletConfig } from './types/config.js';

type MountedWalletsProps = {
  /** Which chain types to mount, and their settings. Must not change while mounted. */
  config: SodaxWalletConfig;
  /** The code of at least the chain types in `config`. */
  wallets: SodaxChainWallets;
  children: ReactNode;
};

function mountChainType<T extends ChainType>(
  chainType: T,
  { config, wallets, children }: MountedWalletsProps,
): ReactNode {
  const settings: SodaxWalletConfig[T] = config[chainType];
  const Provider = wallets[chainType]?.Provider;
  return settings && Provider ? <Provider config={settings}>{children}</Provider> : children;
}

/** What both public providers render: the chain types in `config`, with their code taken from `wallets`. */
export const MountedWallets = ({ config, wallets, children }: MountedWalletsProps) => {
  useInitChainServices(config, wallets);

  // Right to left, so the first chain type is the outermost provider.
  const content = ChainTypeArr.reduceRight<ReactNode>(
    (inner, chainType) => mountChainType(chainType, { config, wallets, children: inner }),
    children,
  );

  return <WalletConfigProvider value={config}>{content}</WalletConfigProvider>;
};
