import type { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import type { SuiTransaction } from '@sodax/types';

/** The pre-flight dry-run is on by default; disable it only if paying gas for a doomed transaction is acceptable. */
export type SuiSignAndExecutePolicy = {
  dryRun?: { enabled?: boolean };
};

export type SuiGetCoinsPolicy = {
  limit?: number;
};

/** Per-call options shallow-merge over these. */
export type SuiWalletDefaults = {
  signAndExecuteTxn?: SuiSignAndExecutePolicy;
  getCoins?: SuiGetCoinsPolicy;
};

/** Base64 transaction bytes plus the wallet's signature, as returned by wallet-standard signers. */
export type SuiSignedTransaction = {
  bytes: string;
  signature: string;
};

/** gRPC-web endpoint under its current or pre-gRPC name. Mutually exclusive: passing both is an error. */
export type SuiEndpointConfig =
  | { grpcUrl: string; rpcUrl?: never }
  /** @deprecated Renamed to `grpcUrl`. A `sui-node` serves gRPC-web on the origin it served JSON-RPC on. */
  | { grpcUrl?: never; rpcUrl: string };

export type PrivateKeySuiWalletConfig = SuiEndpointConfig & {
  mnemonics: string;
  defaults?: SuiWalletDefaults;
};

export type BrowserExtensionSuiWalletConfig = SuiEndpointConfig & {
  address: string;
  /**
   * Signs without broadcasting. dApp Kit's and wallet-standard's signers take an options object, so wrap them (see
   * README).
   */
  signTransaction: (txn: SuiTransaction) => Promise<SuiSignedTransaction>;
  defaults?: SuiWalletDefaults;
};

export type SuiWalletConfig = PrivateKeySuiWalletConfig | BrowserExtensionSuiWalletConfig;

export type PkSuiWallet = {
  keyPair: Ed25519Keypair;
};

export type BrowserExtensionSuiWallet = {
  address: string;
  signTransaction: (txn: SuiTransaction) => Promise<SuiSignedTransaction>;
};

export type SuiWallet = PkSuiWallet | BrowserExtensionSuiWallet;
