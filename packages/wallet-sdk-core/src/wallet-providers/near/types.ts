import type { NearConnector } from '@hot-labs/near-connect';

export type NearTxExecutionStatus =
  | 'NONE'
  | 'INCLUDED'
  | 'EXECUTED_OPTIMISTIC'
  | 'INCLUDED_FINAL'
  | 'EXECUTED'
  | 'FINAL';

/** Per-call options shallow-merge over these. */
export type NearWalletDefaults = {
  /**
   * Private-key mode only: throw when `signAndSendTransaction` fails on-chain.
   *
   * @default true
   */
  throwOnFailure?: boolean;
  /**
   * Confirmation level to wait for.
   *
   * @default 'FINAL'
   */
  waitUntil?: NearTxExecutionStatus;
  /** Used when the transaction sets no gas. */
  gasDefault?: bigint;
  /** Used when the transaction sets no deposit. */
  depositDefault?: bigint;
};

export type PrivateKeyNearWalletConfig = {
  rpcUrl: string;
  accountId: string;
  privateKey: string;
  defaults?: NearWalletDefaults;
};

export type BrowserExtensionNearWalletConfig = {
  wallet: NearConnector;
  defaults?: NearWalletDefaults;
};

export type NearWalletConfig = PrivateKeyNearWalletConfig | BrowserExtensionNearWalletConfig;
