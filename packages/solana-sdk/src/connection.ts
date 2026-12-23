import type { Connection as Web3Connection } from '@solana/web3.js';
import { Connection } from './rpc/connection.js';
import { isObjectOf } from './rpc/guards.js';
import type { Commitment, ConnectionConfig } from './rpc/types.js';
import type { SolanaConnection } from './web3-types.js';

type AnyFunction = (...args: unknown[]) => unknown;

const isFunction = (value: unknown): value is AnyFunction => typeof value === 'function';
const isObject = /* @__PURE__ */ isObjectOf<object>({});

const takesOnlyTarget = (args: unknown[]): boolean => args.slice(1).every(arg => arg === undefined);

/** The calls `Connection` serves itself, each with a check that it supports the given arguments. */
const BUILT_IN: Record<string, (args: unknown[], connection: Connection) => boolean> = {
  getBalance: takesOnlyTarget,
  getTokenAccountBalance: takesOnlyTarget,
  getAccountInfo: takesOnlyTarget,
  getMultipleAccountsInfo: takesOnlyTarget,
  getLatestBlockhash: () => true,
  sendRawTransaction: () => true,
  getTransaction: ([, config], connection) => {
    const commitment = isObject(config) && 'commitment' in config ? config.commitment : undefined;
    return ['confirmed', 'finalized', undefined].some(level => level === (commitment ?? connection.commitment));
  },
  simulateTransaction: args => takesOnlyTarget(args) && isObject(args[0]) && 'message' in args[0],
  confirmTransaction: ([strategy]) =>
    isObject(strategy) && 'lastValidBlockHeight' in strategy && !('abortSignal' in strategy),
};

const ON_DEMAND = [
  '_rpcBatchRequest',
  '_rpcRequest',
  'getAccountInfoAndContext',
  'getAddressLookupTable',
  'getBalanceAndContext',
  'getBlock',
  'getBlockHeight',
  'getBlockProduction',
  'getBlockSignatures',
  'getBlockTime',
  'getBlocks',
  'getClusterNodes',
  'getConfirmedBlock',
  'getConfirmedBlockSignatures',
  'getConfirmedSignaturesForAddress',
  'getConfirmedSignaturesForAddress2',
  'getConfirmedTransaction',
  'getEpochInfo',
  'getEpochSchedule',
  'getFeeCalculatorForBlockhash',
  'getFeeForMessage',
  'getFirstAvailableBlock',
  'getGenesisHash',
  'getInflationGovernor',
  'getInflationRate',
  'getInflationReward',
  'getLargestAccounts',
  'getLatestBlockhashAndContext',
  'getLeaderSchedule',
  'getMinimumBalanceForRentExemption',
  'getMinimumLedgerSlot',
  'getMultipleAccountsInfoAndContext',
  'getMultipleParsedAccounts',
  'getNonce',
  'getNonceAndContext',
  'getParsedAccountInfo',
  'getParsedBlock',
  'getParsedConfirmedTransaction',
  'getParsedConfirmedTransactions',
  'getParsedProgramAccounts',
  'getParsedTokenAccountsByOwner',
  'getParsedTransaction',
  'getParsedTransactions',
  'getProgramAccounts',
  'getRecentBlockhash',
  'getRecentBlockhashAndContext',
  'getRecentPerformanceSamples',
  'getRecentPrioritizationFees',
  'getSignatureStatus',
  'getSignatureStatuses',
  'getSignaturesForAddress',
  'getSlot',
  'getSlotLeader',
  'getSlotLeaders',
  'getStakeActivation',
  'getStakeMinimumDelegation',
  'getSupply',
  'getTokenAccountsByOwner',
  'getTokenLargestAccounts',
  'getTokenSupply',
  'getTotalSupply',
  'getTransactionCount',
  'getTransactions',
  'getVersion',
  'getVoteAccounts',
  'isBlockhashValid',
  'requestAirdrop',
  'sendEncodedTransaction',
  'sendTransaction',
];

const SUBSCRIBE = [
  'onAccountChange',
  'onLogs',
  'onProgramAccountChange',
  'onRootChange',
  'onSignature',
  'onSignatureWithOptions',
  'onSlotChange',
  'onSlotUpdate',
];

const UNSUBSCRIBE = [
  'removeAccountChangeListener',
  'removeOnLogsListener',
  'removeProgramAccountChangeListener',
  'removeRootChangeListener',
  'removeSignatureListener',
  'removeSlotChangeListener',
  'removeSlotUpdateListener',
];

function methodOf(target: object, name: string): AnyFunction {
  const method: unknown = Reflect.get(target, name);
  if (!isFunction(method)) throw new TypeError(`Connection.${name} is not a function`);
  return (...args) => Reflect.apply(method, target, args);
}

/** Has web3.js's whole `Connection` API: loads web3.js on the first call that `Connection` does not serve itself. */
class OnDemandConnection extends Connection {
  #web3: Promise<object> | undefined;
  readonly #subscriptions: Promise<unknown>[] = [];

  constructor(endpoint: string, commitmentOrConfig?: Commitment | ConnectionConfig) {
    super(endpoint, commitmentOrConfig);

    const load = (): Promise<object> => {
      this.#web3 ??= import('./on-demand/web3.js').then(
        web3 => new web3.Connection(endpoint, commitmentOrConfig),
        (error: unknown) => {
          this.#web3 = undefined;
          throw error;
        },
      );
      return this.#web3;
    };
    const callWeb3 = async (name: string, args: unknown[]): Promise<unknown> => methodOf(await load(), name)(...args);
    const define = (name: string, value: AnyFunction): void => {
      Object.defineProperty(this, name, { value, configurable: true, writable: true });
    };

    for (const [name, supports] of Object.entries(BUILT_IN)) {
      const builtIn = methodOf(this, name);
      define(name, (...args) => (supports(args, this) ? builtIn(...args) : callWeb3(name, args)));
    }
    for (const name of ON_DEMAND) define(name, (...args) => callWeb3(name, args));
    // web3.js returns subscription ids synchronously, so hand out our own and map them once it has loaded.
    const subscribe = (name: string, args: unknown[]): number => {
      const subscription = callWeb3(name, args);
      subscription.catch((error: unknown) => console.error(`Solana ${name} subscription failed`, error));
      return this.#subscriptions.push(subscription) - 1;
    };
    for (const name of SUBSCRIBE) define(name, (...args) => subscribe(name, args));
    for (const name of UNSUBSCRIBE) {
      define(name, async id => callWeb3(name, [typeof id === 'number' ? await this.#subscriptions[id] : id]));
    }
  }
}

const isWeb3Connection = (connection: object): connection is Web3Connection => connection instanceof OnDemandConnection;

export function createConnection(
  endpoint: string,
  commitmentOrConfig?: Commitment | ConnectionConfig,
): SolanaConnection {
  const connection = new OnDemandConnection(endpoint, commitmentOrConfig);
  if (!isWeb3Connection(connection)) throw new TypeError('Unexpected Solana connection');
  return connection;
}
