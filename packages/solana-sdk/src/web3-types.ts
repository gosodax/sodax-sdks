import type {
  SolanaWeb3Connection as CopiedConnection,
  SolanaWeb3VersionedTransaction as CopiedTransaction,
} from '@sodax/types';
import type { Connection, VersionedTransaction } from '@solana/web3.js';

/** `Installed`, or the copy when the app lacks the package `Installed` comes from and TypeScript reads it as `any`. */
export type InstalledOr<Copy, Installed> = string extends keyof Installed ? Copy : Installed;

/** web3.js's own `Connection` type where the app installs web3.js, so ours can be passed to any code that takes one. */
export type SolanaConnection = InstalledOr<CopiedConnection, Connection>;

/** web3.js's own `VersionedTransaction` type where the app installs web3.js. */
export type SolanaVersionedTransaction = InstalledOr<CopiedTransaction, VersionedTransaction>;
