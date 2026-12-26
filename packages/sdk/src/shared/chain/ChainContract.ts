import type {
  Address,
  DepositReturnType,
  GetEstimateGasReturnType,
  GetWalletProviderType,
  Hex,
  IWalletProvider,
  Result,
  SendMessageReturnType,
  SpokeChainKey,
  TxReturnType,
  WalletProviderSlot,
} from '@sodax/types';
import type { SodaxError } from '../../errors/SodaxError.js';
import type { MpcRelaySettlement } from '../services/mpcRelay/MpcRelayApiService.js';
import type { WalletBalanceMap } from '../services/spoke/balance-utils.js';
import type { GetSpokeServiceType } from '../services/spoke/SpokeService.js';
import type {
  ApprovalTxs,
  DepositParams,
  EstimateGasParams,
  GetBalanceParams,
  GetBalancesParams,
  GetDepositParams,
  SendMessageParams,
  WaitForTxReceiptParams,
  WaitForTxReceiptReturnType,
} from '../types/spoke-types.js';
import type {
  ApprovalBatchErrorCode,
  ApprovalOptions,
  ApprovalBatchResult,
  ConfirmApprovalBatchParams,
  SendApprovalBatchParams,
} from '../utils/approvalBatch.js';

/**
 * What `SpokeService` calls on a chain. Each is a property, not a method, so TypeScript compares the parameters
 * strictly: a chain whose operation takes narrower params than these does not compile.
 */
export type ChainOperations<K extends SpokeChainKey> = {
  readonly estimateGas: (params: EstimateGasParams<K>) => Promise<GetEstimateGasReturnType<K>>;
  readonly getDeposit: (params: GetDepositParams<K>) => Promise<bigint>;
  readonly getWalletBalance: (params: GetBalanceParams<K>) => Promise<bigint>;
  readonly getWalletBalances: (params: GetBalancesParams<K>) => Promise<WalletBalanceMap>;
  readonly waitForTransactionReceipt: (
    params: WaitForTxReceiptParams<K>,
  ) => Promise<Result<WaitForTxReceiptReturnType<K>>>;
  /** `Raw` ties the result to the `raw` flag; the chain service is where that link is implemented. */
  readonly deposit: <Raw extends boolean>(params: DepositParams<K, Raw>) => Promise<DepositReturnType<K, Raw>>;
  readonly sendMessage: <Raw extends boolean>(
    params: SendMessageParams<K, Raw>,
  ) => Promise<SendMessageReturnType<K, Raw>>;
};

/**
 * How a chain's transactions reach the hub. An intent-relay deposit is always simulated on the hub first;
 * an MPC-relay chain opts in with `simulatesDeposit`.
 */
export type ChainSettlement =
  | { readonly via: 'hub' }
  | { readonly via: 'intentRelay' }
  | { readonly via: 'mpcRelay'; readonly relay: MpcRelaySettlement; readonly simulatesDeposit?: boolean };

/** A grant of `amount` of `token` by `owner`. Only the hub is told the `spender`: a spoke knows who takes its deposits. */
export type ApprovalRequest<K extends SpokeChainKey> = {
  readonly chainKey: K;
  readonly token: string;
  readonly amount: bigint;
  readonly owner: string;
  readonly spender?: Address;
};

/** The batch's transaction stands in as the deposit transaction. */
type ApprovalBatchOutcome<K extends SpokeChainKey> = Promise<
  Result<Omit<ApprovalBatchResult, 'txHash'> & { txHash: TxReturnType<K, false> }, SodaxError<ApprovalBatchErrorCode>>
>;

/** Grant and deposit as one transaction batch that lands whole or not at all. */
export type ApprovalBatch<K extends SpokeChainKey> = {
  /** Whether this wallet can send the batch on this chain. Any wallet may be asked, and one of another chain cannot. */
  readonly isOffered: (params: ApprovalOptions & { chainKey: K; walletProvider: IWalletProvider }) => Promise<boolean>;
  /** Sends the grant's transactions and then the deposit, all unsigned, and waits for the batch. */
  readonly send: (
    params: Omit<SendApprovalBatchParams, 'srcChainKey' | 'walletProvider' | 'txs'> & {
      chainKey: K;
      walletProvider: GetWalletProviderType<K>;
      grant: ApprovalTxs<K>;
      deposit: TxReturnType<K, true> | DepositReturnType<K, true>;
    },
  ) => ApprovalBatchOutcome<K>;
  /** Waits again for a batch that was sent and not seen to land. */
  readonly confirm: (
    params: Omit<ConfirmApprovalBatchParams, 'walletProvider'> & { walletProvider: GetWalletProviderType<K> },
  ) => ApprovalBatchOutcome<K>;
};

/** What a chain needs granted before a token moves. None of these throw: a failure is the result. */
export type ChainApproval<K extends SpokeChainKey> = {
  /** What the grant gates: the chain taking the token as a deposit, or the account receiving the token at all. */
  readonly gates: 'deposit' | 'receipt';
  /** Whether `token` can name a token here, for a feature to refuse a malformed one before it asks for a grant. */
  readonly isToken: (token: string) => boolean;
  readonly isGranted: (request: ApprovalRequest<K>) => Promise<Result<boolean>>;
  /** One transaction, unsigned for a raw `signer`. A signed grant that first has to clear an old one sends two. */
  readonly grant: <Raw extends boolean>(
    request: ApprovalRequest<K>,
    signer: WalletProviderSlot<K, Raw>,
  ) => Promise<Result<TxReturnType<K, Raw>>>;
  /** Every unsigned transaction of the grant, in the order to send them. */
  readonly buildGrantTxs: (request: ApprovalRequest<K>) => Promise<Result<ApprovalTxs<K>>>;
  readonly batch: ApprovalBatch<K> | null;
};

/** A transaction as its own chain reports it, checked before it is relayed. */
export type ConfirmBeforeRelay<K extends SpokeChainKey> = (params: {
  txHash: string;
  chainKey: K;
}) => Promise<Result<boolean>>;

/** How much of a token a chain lets leave it. */
export type WithdrawalLimits<K extends SpokeChainKey> = {
  readonly getLimit: (token: string, chainKey: K) => Promise<bigint>;
  readonly getAvailable: (token: string, chainKey: K) => Promise<bigint>;
};

/** How a deposit's token and the chain's asset manager are written when the deposit is simulated on the hub. */
export type SimulationEncoding = (token: string, assetManager: string) => { encodedToken: Hex; encodedSrcAddress: Hex };

/**
 * The questions shared and feature code asks about a chain. A chain answers every one, and `null` says it has
 * nothing to do there, so a chain type that leaves one out does not compile.
 */
export type ChainQuestions<K extends SpokeChainKey> = {
  readonly approval: ChainApproval<K> | null;
  /** `null` relays without asking the chain. */
  readonly confirmBeforeRelay: ConfirmBeforeRelay<K> | null;
  readonly withdrawalLimits: WithdrawalLimits<K> | null;
  /** `null` writes both as delivery writes the chain's addresses. */
  readonly simulationEncoding: SimulationEncoding | null;
  /** The address behind a raw caller's `srcAddress`, where that is a public key and not an address. */
  readonly rawSender: ((srcAddress: string) => string) | null;
};

/**
 * What a chain family provides for one of its chain keys. `SpokeService` looks it up by chain key, which keeps the
 * params and the result of every call typed by that key.
 */
export type ChainContract<K extends SpokeChainKey> = ChainQuestions<K> & {
  /** The family's service, as `getSpokeService` returns it. */
  readonly service: GetSpokeServiceType<K>;
  readonly operations: ChainOperations<K>;
  readonly settlement: ChainSettlement;
};

export type ChainContracts<K extends SpokeChainKey = SpokeChainKey> = { readonly [Key in K]: ChainContract<Key> };

/** One contract for all of a family's chain keys. */
export function contractsFor<K extends SpokeChainKey>(
  chainKeys: readonly K[],
  contract: ChainContract<K>,
): Record<K, ChainContract<K>> {
  const contracts: Record<string, ChainContract<K>> = {};
  for (const chainKey of chainKeys) contracts[chainKey] = contract;
  return contracts;
}
