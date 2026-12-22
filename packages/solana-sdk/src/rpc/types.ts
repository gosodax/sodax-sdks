import type { Buffer } from 'buffer';
import type { Agent as HttpAgent } from 'node:http';
import type { Agent as HttpsAgent } from 'node:https';
import type { ConnectionConfig as Web3ConnectionConfig } from '@solana/web3.js';
import type { LoadedAddresses, VersionedMessage } from '../core/message.js';
import type { PublicKey } from '../core/public-key.js';
import type { InstalledWeb3Or } from '../web3-types.js';

export type Commitment =
  | 'processed'
  | 'confirmed'
  | 'finalized'
  | 'recent'
  | 'single'
  | 'singleGossip'
  | 'root'
  | 'max';

type FetchFn = typeof globalThis.fetch;

type FetchMiddleware = (
  info: Parameters<FetchFn>[0],
  init: Parameters<FetchFn>[1],
  fetch: (...args: Parameters<FetchFn>) => void,
) => void;

type OwnConnectionConfig = {
  /** Passed to `fetch` as `agent`; Node's own `fetch` ignores it. */
  httpAgent?: HttpAgent | HttpsAgent | false;
  commitment?: Commitment;
  /** Accepted for web3.js compatibility; confirmation polls over HTTP and opens no WebSocket. */
  wsEndpoint?: string;
  httpHeaders?: Record<string, string>;
  fetch?: FetchFn;
  fetchMiddleware?: FetchMiddleware;
  /** Turns off the retry with backoff on HTTP 429. */
  disableRetryOnRateLimit?: boolean;
  /** Accepted for web3.js compatibility; block-height expiry bounds confirmation instead. */
  confirmTransactionInitialTimeout?: number;
};

/** web3.js's own `ConnectionConfig` type where the app installs web3.js 1.x, whose Node types may differ from ours. */
export type ConnectionConfig = InstalledWeb3Or<OwnConnectionConfig, Web3ConnectionConfig>;

export type SendOptions = {
  skipPreflight?: boolean;
  preflightCommitment?: Commitment;
  maxRetries?: number;
  minContextSlot?: number;
};

export type RpcResponseAndContext<T> = {
  context: { slot: number };
  value: T;
};

export type TokenAmount = {
  amount: string;
  decimals: number;
  uiAmount: number | null;
  uiAmountString?: string;
};

export type AccountInfo = {
  executable: boolean;
  owner: PublicKey;
  lamports: number;
  data: Buffer;
  rentEpoch?: number;
};

export type BlockhashWithExpiryBlockHeight = {
  blockhash: string;
  lastValidBlockHeight: number;
};

export type TransactionError = object | string;

export type SignatureResult = { err: TransactionError | null };

type TokenBalance = {
  accountIndex: number;
  mint: string;
  owner?: string;
  programId?: string;
  uiTokenAmount: TokenAmount;
};

type CompiledInnerInstruction = {
  index: number;
  instructions: { programIdIndex: number; accounts: number[]; data: string }[];
};

export type TransactionMeta = {
  fee: number;
  innerInstructions?: CompiledInnerInstruction[] | null;
  preBalances: number[];
  postBalances: number[];
  logMessages?: string[] | null;
  preTokenBalances?: TokenBalance[] | null;
  postTokenBalances?: TokenBalance[] | null;
  err: TransactionError | null;
  loadedAddresses?: LoadedAddresses;
  computeUnitsConsumed?: number;
};

export type TransactionResponse = {
  slot: number;
  transaction: { message: VersionedMessage; signatures: string[] };
  meta: TransactionMeta | null;
  blockTime?: number | null;
  version?: 'legacy' | 0;
};

export type SimulatedTransaction = {
  err: TransactionError | null;
  logs: string[] | null;
  unitsConsumed?: number;
};
