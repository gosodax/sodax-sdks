import type {
  SolanaWeb3Connection as CopiedConnection,
  SolanaWeb3VersionedTransaction as CopiedTransaction,
} from '@sodax/types';
import type { Connection, VersionedTransaction } from '@solana/web3.js';

/** `Installed`, or the copy when the app lacks the package `Installed` comes from and TypeScript reads it as `any`. */
export type InstalledOr<Copy, Installed> = string extends keyof Installed ? Copy : Installed;

/**
 * `Installed`, or the copy when the app has no web3.js 1.x. Version 3 is a different library with the same class names,
 * recognised by the Kit client on its `Connection`. The check also holds for `any`.
 */
export type InstalledWeb3Or<Copy, Installed> = 'rpc' extends keyof Connection ? Copy : Installed;

/** web3.js's own `Connection` type where the app installs web3.js 1.x, so ours can be passed to any code that takes one. */
export type SolanaConnection = InstalledWeb3Or<CopiedConnection, Connection>;

/** web3.js's own `VersionedTransaction` type where the app installs web3.js 1.x. */
export type SolanaVersionedTransaction = InstalledWeb3Or<CopiedTransaction, VersionedTransaction>;
