/**
 * Types and runtime values (e.g. Stellar `Networks`) from the chain SDKs, so consumers need no direct dependency on
 * them.
 */

export type {
  Account,
  Address,
  Chain,
  Transport,
  PublicClient,
  WalletClient,
  HttpTransportConfig,
  PublicClientConfig,
  WalletClientConfig,
  SendTransactionParameters,
  WaitForTransactionReceiptParameters,
  TransactionReceipt,
} from 'viem';

export type { Transaction, TransactionArgument } from '@mysten/sui/transactions';

export type { Commitment, ConnectionConfig, SendOptions } from '@sodax/solana-sdk';

export type { Network, ChainId, EvmChainId } from '@sodax/injective-sdk';
export type { MsgBroadcaster } from '../wallet-providers/injective/types.js';

export { Networks } from '@sodax/stellar-sdk';

export { PostConditionMode } from '@sodax/libs/stacks/core';
export type { ClarityValue, PostConditionModeName } from '@sodax/libs/stacks/core';
export type { StacksNetwork } from '@sodax/libs/stacks/core';
export type { StacksProvider } from '@sodax/libs/stacks/connect';

export type { KeyPairString } from 'near-api-js';
export type { NearConnector } from '@hot-labs/near-connect';

export type { Network as BitcoinJsNetwork } from 'bitcoinjs-lib/src/networks.js';
