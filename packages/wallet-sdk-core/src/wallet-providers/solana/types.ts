import type {
  Commitment,
  ConnectionConfig,
  PublicKeyLike,
  SendOptions,
  SolanaVersionedTransaction,
} from '@sodax/solana-sdk';

/** The wallet to sign with. What `useWallet()` of `@solana/wallet-adapter-react` returns fits as is. */
export interface WalletContextState {
  publicKey: PublicKeyLike | null;
  signTransaction: ((transaction: SolanaVersionedTransaction) => Promise<SolanaVersionedTransaction>) | undefined;
}

/** Defaults applied to every call. Per-call options shallow-merge over these. */
export type SolanaWalletDefaults = {
  /** Commitment for `Connection`. Default `'confirmed'`. */
  connectionCommitment?: Commitment;
  /** Full ConnectionConfig (overrides `connectionCommitment` if present). */
  connectionConfig?: ConnectionConfig;
  /** Default `SendOptions` for `sendRawTransaction`. */
  sendOptions?: SendOptions;
  /** Commitment for confirmation polling. Default `'finalized'`. */
  confirmCommitment?: Commitment;
};

/** Configuration for constructing a `SolanaWalletProvider` backed by a raw private key. */
export type PrivateKeySolanaWalletConfig = {
  privateKey: Uint8Array;
  endpoint: string;
  defaults?: SolanaWalletDefaults;
};

/** Configuration for constructing a `SolanaWalletProvider` backed by a browser-extension wallet adapter. */
export type BrowserExtensionSolanaWalletConfig = {
  wallet: WalletContextState;
  endpoint: string;
  defaults?: SolanaWalletDefaults;
};

export type SolanaWalletConfig = PrivateKeySolanaWalletConfig | BrowserExtensionSolanaWalletConfig;
