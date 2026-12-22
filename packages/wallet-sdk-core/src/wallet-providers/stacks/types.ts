import type { PostConditionMode } from '@sodax/libs/stacks/core';
import type { StacksProvider } from '@sodax/libs/stacks/connect';

/** Per-call options shallow-merge over these. */
export type StacksWalletDefaults = {
  /** @default 'mainnet' */
  network?: 'mainnet' | 'testnet';
  /** Used when the transaction sets no post-condition mode. */
  postConditionMode?: PostConditionMode;
};

export type PrivateKeyStacksWalletConfig = {
  privateKey: string;
  endpoint?: string;
  defaults?: StacksWalletDefaults;
};

export type BrowserExtensionStacksWalletConfig = {
  address: string;
  endpoint?: string;
  provider?: StacksProvider;
  defaults?: StacksWalletDefaults;
};

export type StacksWalletConfig = PrivateKeyStacksWalletConfig | BrowserExtensionStacksWalletConfig;

export type StacksPkWallet = {
  type: 'PRIVATE_KEY';
  privateKey: string;
};

export type StacksBrowserExtensionWallet = {
  type: 'BROWSER_EXTENSION';
  address: string;
  provider?: StacksProvider;
};

export type StacksWallet = StacksPkWallet | StacksBrowserExtensionWallet;
