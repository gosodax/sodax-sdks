import type { XrpUnsignedTransaction, XrpUnsignedTrustSet } from '@sodax/types';

export type XrpWalletDefaults = {
  /**
   * rippled JSON-RPC used for reads and submission.
   *
   * @default 'https://xrplcluster.com'
   */
  rpcUrl?: string;
};

/** The GemWallet surface the provider needs, structural so this package takes no `@gemwallet/api` dependency. */
export interface GemWalletLike {
  /** Resolves to the connected classic `r…` address. */
  getAddress: () => Promise<{ result?: { address?: string } } | undefined>;
  /** Account public key, hex; the 33-byte `0xED`-prefixed form for ed25519, which scheme 3 requires. */
  getPublicKey: () => Promise<{ result?: { publicKey?: string; address?: string } } | undefined>;
  /** With `isHex` GemWallet signs the decoded bytes; without it, the string's UTF-8 text, which scheme 3 rejects. */
  signMessage: (message: string, isHex?: boolean) => Promise<{ result?: { signedMessage?: string } } | undefined>;
  /** Submits a Payment and returns its hash. */
  submitTransaction: (payload: {
    transaction: XrpUnsignedTransaction;
  }) => Promise<{ type?: 'response' | 'reject'; result?: { hash?: string } } | undefined>;
  /**
   * Submits a TrustSet through `submitTransaction`. Optional for older adapters, which then cannot set up trustlines.
   */
  submitTrustSet?: (payload: {
    transaction: XrpUnsignedTrustSet;
  }) => Promise<{ type?: 'response' | 'reject'; result?: { hash?: string } } | undefined>;
  /**
   * The ledger the wallet submits to (GemWallet also serves test networks and Xahau); submission requires XRPL Mainnet.
   */
  getNetwork?: () => Promise<{ result?: { chain?: string; network?: string } } | undefined>;
}

/** Raw-key mode: signing happens locally via `xrpl`, for headless flows and tests. */
export type PrivateKeyXrpWalletConfig = {
  /**
   * Ed25519 family seed (`sEd…`), or its 16 bytes of entropy as hex; any other length is refused. Secp256k1 is refused
   * because such an account could deposit but never withdraw.
   */
  privateKey: string;
  endpoint?: string;
  defaults?: XrpWalletDefaults;
};

/** Browser mode: GemWallet holds the key and performs signing. */
export type GemWalletXrpWalletConfig = {
  gemWallet: GemWalletLike;
  /** Connected classic address; falls back to `getAddress()`. */
  address?: string;
  endpoint?: string;
  defaults?: XrpWalletDefaults;
};

export type XrpWalletConfig = PrivateKeyXrpWalletConfig | GemWalletXrpWalletConfig;
