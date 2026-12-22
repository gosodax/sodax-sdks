import type { Hex, XDR } from '@sodax/types';
import type { Keypair } from '@sodax/stellar-sdk';

/**
 * The slice of the Stellar wallets kit this provider uses. `address` selects the signer; only some wallets report
 * `signerAddress`.
 */
export interface StellarWalletsKit {
  getAddress(): Promise<{ address: string }>;
  signTransaction(
    tx: XDR,
    options: { networkPassphrase: string; address?: string },
  ): Promise<{ signedTxXdr: XDR; signerAddress?: string }>;
}

export type StellarNetwork = 'TESTNET' | 'PUBLIC';

export type StellarAddress = string;

/** Per-call options shallow-merge over these. */
export type StellarWalletDefaults = {
  /**
   * Polling interval (ms) for `waitForTransactionReceipt`.
   *
   * @default 2000
   */
  pollInterval?: number;
  /**
   * Total wait (ms) before timeout; use at least `30_000` on mainnet.
   *
   * @default 60_000
   */
  pollTimeout?: number;
  /** For FUTURENET or private networks. */
  networkPassphrase?: string;
};

export type PrivateKeyStellarWalletConfig = {
  type: 'PRIVATE_KEY';
  privateKey: Hex;
  network: StellarNetwork;
  /** Horizon server URL. Defaults per network. */
  rpcUrl?: string;
  /** Soroban RPC server URL used to broadcast transactions. Defaults per network. */
  sorobanRpcUrl?: string;
  defaults?: StellarWalletDefaults;
};

export type BrowserExtensionStellarWalletConfig = {
  type: 'BROWSER_EXTENSION';
  walletsKit: StellarWalletsKit;
  network: StellarNetwork;
  /** Horizon server URL. Defaults per network. */
  rpcUrl?: string;
  /** Soroban RPC server URL used to broadcast transactions. Defaults per network. */
  sorobanRpcUrl?: string;
  defaults?: StellarWalletDefaults;
};

export type StellarWalletConfig = PrivateKeyStellarWalletConfig | BrowserExtensionStellarWalletConfig;

export type StellarPkWallet = {
  type: 'PRIVATE_KEY';
  keypair: Keypair;
};

export type StellarBrowserExtensionWallet = {
  type: 'BROWSER_EXTENSION';
  walletsKit: StellarWalletsKit;
};

export type StellarWallet = StellarPkWallet | StellarBrowserExtensionWallet;
