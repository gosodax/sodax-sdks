import type {
  DepositReturnType,
  GetEstimateGasReturnType,
  Hex,
  Result,
  SendMessageReturnType,
  SpokeChainKey,
} from '@sodax/types';
import type { MpcRelaySettlement } from '../services/mpcRelay/MpcRelayApiService.js';
import type { WalletBalanceMap } from '../services/spoke/balance-utils.js';
import type { GetSpokeServiceType } from '../services/spoke/SpokeService.js';
import type {
  DepositParams,
  EstimateGasParams,
  GetBalanceParams,
  GetBalancesParams,
  GetDepositParams,
  SendMessageParams,
  WaitForTxReceiptParams,
  WaitForTxReceiptReturnType,
} from '../types/spoke-types.js';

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

/** How a chain's transactions reach the hub. Only a chain the intent relay serves can be simulated on the hub first. */
export type ChainSettlement =
  | { readonly via: 'hub' }
  | { readonly via: 'intentRelay' }
  | { readonly via: 'mpcRelay'; readonly relay: MpcRelaySettlement };

/**
 * What a chain family provides for one of its chain keys. `SpokeService` looks it up by chain key, which keeps the
 * params and the result of every call typed by that key.
 */
export type ChainContract<K extends SpokeChainKey> = {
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

/** How a chain family writes its addresses for the hub. */
export type AddressCodec = {
  readonly encode: (address: string) => Hex;
  readonly decode: (encoded: Hex) => string;
  /** Set when a hub release pays to other bytes than `encode` gives. */
  readonly encodeRecipient?: (address: string) => Hex;
  /** Set when the family names a token by text that is not an address. */
  readonly encodeToken?: (token: string) => Hex;
};
