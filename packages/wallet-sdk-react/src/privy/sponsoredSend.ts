import { IndeterminateOutcomeError } from '@sodax/types';
import {
  type Address,
  type Hash,
  type Hex,
  type AbiFunction,
  type DecodeFunctionDataReturnType,
  UserRejectedRequestError,
  decodeAbiParameters,
  decodeEventLog,
  decodeFunctionData,
  getAbiItem,
  getAddress,
  hexToBigInt,
  isAddress,
  isAddressEqual,
  isHash,
  pad,
  parseAbiItem,
  toEventSelector,
  toFunctionSelector,
  zeroAddress,
} from 'viem';
import { entryPoint06Abi, entryPoint07Abi, entryPoint08Abi } from 'viem/account-abstraction';
import { isRecord } from '@/shared/guards.js';
import { withDeadline } from '@/shared/withDeadline.js';
import { SPONSORED_HEAD_READ_MS } from './constants.js';
import { PrivySponsoredTransactionError, PrivyUnavailableError } from './errors.js';

/** Wall-clock budget for finding the operation on chain after a sponsored send. The login modal wait is not timed. */
export const SPONSORED_RECEIPT_MS = 60_000;
/** Poll interval for the on-chain search. */
export const SPONSORED_POLL_MS = 1_000;

export type SponsoredTransaction = {
  readonly from: Address; // checksummed, equal to the session address
  readonly to: Address;
  readonly data: Hex | undefined;
  readonly value: bigint; // 0n when the request has no value
  readonly chainId: number; // the wallet's current chain
};

export type LogFilter = {
  readonly address: readonly Address[];
  readonly topics: readonly (Hex | null)[];
  readonly fromBlock: bigint;
};

/** Raw reads from the chain's own RPC, never from the wallet, so the result does not depend on the wallet provider. */
export type ChainReads = {
  /** eth_blockNumber, uncached. */
  readonly getBlockNumber: () => Promise<bigint>;
  /** Raw eth_getLogs result for the filter, with toBlock 'latest'. */
  readonly getLogs: (filter: LogFilter) => Promise<unknown>;
  /**
   * The `to` and `input` fields of eth_getTransactionByHash, or undefined when the result has no hex input or no
   * valid `to` (null for a contract creation).
   */
  readonly getTransaction: (hash: Hash) => Promise<{ readonly to: Address | null; readonly input: Hex } | undefined>;
};

/**
 * runtime.sendSponsoredTransaction. Resolves to what Privy returns: usually '' (Privy's API reference says a
 * sponsored send returns an empty hash until it confirms), sometimes a hash.
 */
export type SponsoredSendFn = (tx: SponsoredTransaction) => Promise<string>;

const ENTRY_POINT_06: Address = '0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789';
const ENTRY_POINT_07: Address = '0x0000000071727de22e5e9d8baf0edac6f37da032';
const ENTRY_POINT_08: Address = '0x4337084d9e255ff0702461cf8895ce9e3b5ff108';
const ENTRY_POINTS: readonly Address[] = [ENTRY_POINT_06, ENTRY_POINT_07, ENTRY_POINT_08];

// Taken from viem's v0.7 ABI; v0.6 and v0.8 share the topic.
const USER_OPERATION_EVENT = getAbiItem({ abi: entryPoint07Abi, name: 'UserOperationEvent' });
const USER_OPERATION_EVENT_TOPIC = toEventSelector(USER_OPERATION_EVENT);

// The wallet's top-level executions an op may carry the send as.
const EXECUTE = parseAbiItem('function execute(address target, uint256 value, bytes data)');
const EXECUTE_BATCH = parseAbiItem('function executeBatch((address target, uint256 value, bytes data)[] calls)');
const EXECUTE_7579 = parseAbiItem('function execute(bytes32 mode, bytes executionCalldata)');
const EXECUTE_ARRAYS = parseAbiItem('function executeBatch(address[] dest, uint256[] value, bytes[] func)');
const EXECUTE_WITH_OPERATION = parseAbiItem('function execute(address to, uint256 value, bytes data, uint8 operation)');
const SAFE_EXECUTE_USER_OP = parseAbiItem(
  'function executeUserOp(address to, uint256 value, bytes data, uint8 operation)',
);
const BICONOMY_EXECUTE = parseAbiItem('function execute_ncC(address dest, uint256 value, bytes func)');
const BICONOMY_EXECUTE_ARRAYS = parseAbiItem(
  'function executeBatch_y6U(address[] dest, uint256[] value, bytes[] func)',
);
// v0.7+ EntryPoints call the account with the op itself when callData starts with this selector; the rest is the call.
const EXECUTE_USER_OP_SELECTOR = toFunctionSelector(
  'function executeUserOp((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature) userOp, bytes32 userOpHash)',
);

const HEX_BYTES = /^0x([0-9a-fA-F]{2})*$/;
const HEX_QUANTITY = /^0x[0-9a-fA-F]+$/;

type Operation = {
  readonly transactionHash: Hash;
  readonly logIndex: bigint;
  readonly userOpHash: Hash;
  readonly entryPoint: Address;
  readonly sender: Address;
  readonly nonce: bigint;
  readonly success: boolean;
  readonly paymaster: Address;
};

function invalid(message: string): PrivySponsoredTransactionError {
  return new PrivySponsoredTransactionError(message);
}

function isHexBytes(value: unknown): value is Hex {
  return typeof value === 'string' && HEX_BYTES.test(value);
}

function isHexQuantity(value: unknown): value is Hex {
  return typeof value === 'string' && HEX_QUANTITY.test(value);
}

/** Reads the params of eth_sendTransaction or wallet_sendTransaction. Throws PrivySponsoredTransactionError before anything is sent. */
export function readSponsoredTransaction(
  params: unknown,
  walletChainId: number,
  sessionAddress: Address,
): SponsoredTransaction {
  if (!Array.isArray(params) || !isRecord(params[0])) throw invalid('Malformed transaction request.');
  const request = params[0];
  if (request.input !== undefined) throw invalid('`input` is not supported; send `data`.');
  for (const field of ['authorizationList', 'blobs', 'maxFeePerBlobGas']) {
    if (request[field] !== undefined) throw invalid(`\`${field}\` is not supported on a sponsored send.`);
  }

  const { from, to, data, value } = request;
  if (typeof from !== 'string' || !isAddress(from) || !isAddressEqual(from, sessionAddress)) {
    throw invalid('The transaction is not from the Privy wallet.');
  }
  if (to === undefined || to === null) throw invalid('A sponsored send needs a `to` address.');
  if (typeof to !== 'string' || !isAddress(to)) throw invalid('`to` is not a valid address.');
  if (data !== undefined && !isHexBytes(data)) throw invalid('`data` is not valid hex.');
  if (value !== undefined && value !== null && !isHexQuantity(value)) {
    throw invalid('`value` is not a hex quantity.');
  }

  return {
    from: getAddress(from),
    to,
    data,
    value: typeof value === 'string' ? BigInt(value) : 0n,
    chainId: walletChainId,
  };
}

/** The wallet's UserOperationEvents in `logs`. Re-checks everything the RPC filter should have done. */
function findOperations(logs: readonly unknown[], sender: Address, fromBlock: bigint): Operation[] {
  const operations: Operation[] = [];
  for (const log of logs) {
    if (!isRecord(log) || log.removed === true) continue;
    const { address, topics, data, transactionHash, blockNumber, logIndex } = log;
    if (typeof transactionHash !== 'string' || !isHash(transactionHash)) continue;
    if (!isHexQuantity(logIndex)) continue;
    const entryPoint =
      typeof address === 'string' ? ENTRY_POINTS.find(known => known === address.toLowerCase()) : undefined;
    if (!entryPoint) continue;
    if (!Array.isArray(topics) || !topics.every(isHexBytes)) continue;
    if (topics[0]?.toLowerCase() !== USER_OPERATION_EVENT_TOPIC || !isHexBytes(data)) continue;
    // The RPC may ignore `fromBlock`; an identical earlier op of the wallet must not match.
    if (!isHexQuantity(blockNumber) || hexToBigInt(blockNumber) < fromBlock) continue;

    let args: { userOpHash: Hash; sender: Address; paymaster: Address; nonce: bigint; success: boolean };
    try {
      ({ args } = decodeEventLog({
        abi: [USER_OPERATION_EVENT],
        data,
        topics: [USER_OPERATION_EVENT_TOPIC, ...topics.slice(1)],
        strict: true,
      }));
    } catch {
      continue;
    }
    if (!isAddressEqual(args.sender, sender)) continue;
    operations.push({
      transactionHash,
      logIndex: hexToBigInt(logIndex),
      userOpHash: args.userOpHash,
      entryPoint,
      sender: args.sender,
      nonce: args.nonce,
      success: args.success,
      paymaster: args.paymaster,
    });
  }
  return operations;
}

/** One log: an RPC may return it twice, and two copies of one op are not two operations. */
function logKey({ transactionHash, logIndex }: Pick<Operation, 'transactionHash' | 'logIndex'>): string {
  return `${transactionHash.toLowerCase()}:${logIndex}`;
}

/** The user operations in a `handleOps` call to `entryPoint`; none when `input` is not one. */
function decodeHandleOps(
  entryPoint: Address,
  input: Hex,
): readonly { sender: Address; nonce: bigint; callData: Hex }[] {
  const abi =
    entryPoint === ENTRY_POINT_06 ? entryPoint06Abi : entryPoint === ENTRY_POINT_07 ? entryPoint07Abi : entryPoint08Abi;
  try {
    const call = decodeFunctionData({ abi, data: input });
    return call.functionName === 'handleOps' ? call.args[0] : [];
  } catch {
    return [];
  }
}

type Execution = { readonly target: Address; readonly value: bigint; readonly data: Hex };

/**
 * The arguments of a call to `item`. Dirty address padding or trailing bytes are accepted: the op is the user's own
 * signed call, and Solidity's decoder either reverts it (a failed op) or reads the same address.
 */
function argsOf<const item extends AbiFunction>(
  item: item,
  callData: Hex,
): DecodeFunctionDataReturnType<[item]>['args'] {
  const abi: readonly AbiFunction[] = [item];
  return decodeFunctionData({ abi, data: callData }).args as DecodeFunctionDataReturnType<[item]>['args'];
}

const ACCOUNT_DECODERS = new Map<string, (callData: Hex) => readonly Execution[]>([
  [
    toFunctionSelector(EXECUTE),
    callData => {
      const [target, value, data] = argsOf(EXECUTE, callData);
      return [{ target, value, data }];
    },
  ],
  [toFunctionSelector(EXECUTE_BATCH), callData => argsOf(EXECUTE_BATCH, callData)[0]],
  [
    toFunctionSelector(EXECUTE_7579),
    callData => {
      const [mode, executionCalldata] = argsOf(EXECUTE_7579, callData);
      return erc7579Calls(mode, executionCalldata);
    },
  ],
  [toFunctionSelector(EXECUTE_ARRAYS), callData => arrayCalls(argsOf(EXECUTE_ARRAYS, callData))],
  [toFunctionSelector(EXECUTE_WITH_OPERATION), callData => plainCall(argsOf(EXECUTE_WITH_OPERATION, callData))],
  [toFunctionSelector(SAFE_EXECUTE_USER_OP), callData => plainCall(argsOf(SAFE_EXECUTE_USER_OP, callData))],
  [
    toFunctionSelector(BICONOMY_EXECUTE),
    callData => {
      const [target, value, data] = argsOf(BICONOMY_EXECUTE, callData);
      return [{ target, value, data }];
    },
  ],
  [toFunctionSelector(BICONOMY_EXECUTE_ARRAYS), callData => arrayCalls(argsOf(BICONOMY_EXECUTE_ARRAYS, callData))],
]);

/**
 * The plain calls the wallet's own top-level execution in `callData` makes; none for delegatecall, try mode, an
 * unknown selector or a decode failure. Arguments of a call to another contract that merely describe this send
 * never count.
 */
function topLevelCalls(entryPoint: Address, callData: Hex): readonly Execution[] {
  const selector = callData.slice(0, 10).toLowerCase();
  // Unwrapped once: the EntryPoint only checks the outer selector.
  if (selector === EXECUTE_USER_OP_SELECTOR && entryPoint !== ENTRY_POINT_06) {
    return accountCalls(`0x${callData.slice(10)}`);
  }
  return accountCalls(callData);
}

function accountCalls(callData: Hex): readonly Execution[] {
  const decode = ACCOUNT_DECODERS.get(callData.slice(0, 10).toLowerCase());
  try {
    return decode?.(callData) ?? [];
  } catch {
    return [];
  }
}

/** A 4-argument execution: operation 0 is a call; 1 (delegatecall) carries no call of the send. */
function plainCall([target, value, data, operation]: readonly [Address, bigint, Hex, number]): readonly Execution[] {
  return operation === 0 ? [{ target, value, data }] : [];
}

/** Parallel arrays, as the account checks them: an empty value array means no value. */
function arrayCalls([targets, values, datas]: readonly [
  readonly Address[],
  readonly bigint[],
  readonly Hex[],
]): readonly Execution[] {
  if (targets.length !== datas.length || (values.length !== 0 && values.length !== targets.length)) return [];
  return targets.map((target, i) => ({ target, value: values[i] ?? 0n, data: datas[i] ?? '0x' }));
}

/**
 * ERC-7579 single or batch calls in the default exec type only: in try mode a failed call leaves the op
 * successful. Delegatecall, static and other call types carry no call of the send.
 */
function erc7579Calls(mode: Hex, executionCalldata: Hex): readonly Execution[] {
  const callType = mode.slice(2, 4);
  const execType = mode.slice(4, 6);
  if (execType !== '00') return [];
  if (callType === '01') {
    return decodeAbiParameters(EXECUTE_BATCH.inputs, executionCalldata)[0];
  }
  if (callType !== '00') return [];
  // A single call is target (20 bytes) ‖ value (32 bytes) ‖ data; a shorter one does not decode.
  if (executionCalldata.length < 2 + 2 * 52) throw new Error('Short ERC-7579 single call.');
  return [
    {
      target: `0x${executionCalldata.slice(2, 42)}`,
      value: BigInt(`0x${executionCalldata.slice(42, 106)}`),
      data: `0x${executionCalldata.slice(106)}`,
    },
  ];
}

/** The top-level calls of the wallet's own op in the bundle; none when the bundle has no such op. */
function opCalls(event: Operation, input: Hex, from: Address): readonly Execution[] {
  const op = decodeHandleOps(event.entryPoint, input).find(
    candidate => isAddressEqual(candidate.sender, from) && candidate.nonce === event.nonce,
  );
  return op ? topLevelCalls(event.entryPoint, op.callData) : [];
}

function isThisCall(call: Execution, tx: SponsoredTransaction): boolean {
  return (
    isAddressEqual(call.target, tx.to) &&
    call.value === tx.value &&
    call.data.toLowerCase() === (tx.data ?? '0x').toLowerCase()
  );
}

type Settled<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: unknown };

/**
 * Runs `read`, giving up after `ms` (clamped at 0, since Node warns on a negative timeout).
 * A rejection or timeout is `{ ok: false }`; a late rejection is swallowed.
 */
function settleWithin<T>(read: () => Promise<T>, ms: number): Promise<Settled<T>> {
  return withDeadline(new Promise<T>(start => start(read())), Math.max(ms, 0), () => new Error('Timed out')).then(
    (value): Settled<T> => ({ ok: true, value }),
    (error: unknown): Settled<T> => ({ ok: false, error }),
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** Cause links an error may have before `safeCause` replaces it. */
const MAX_CAUSE_LINKS = 100;

/**
 * `error`, or a cause-less stand-in keeping its message, `name` and numeric `code` when its `cause` chain loops or
 * exceeds `MAX_CAUSE_LINKS`: viem walks causes recursively, and the RangeError would replace the error.
 * The SDK's own errors are kept, with their `txHash` and `cause`: only the `cause` value is made safe, so an
 * unknown outcome is never lost.
 */
export function safeCause(error: unknown): unknown {
  if (error instanceof IndeterminateOutcomeError || error instanceof PrivySponsoredTransactionError) {
    const cause = capCause(error.cause);
    if (cause !== error.cause) error.cause = cause;
    return error;
  }
  return capCause(error);
}

function capCause(error: unknown): unknown {
  const seen = new Set<unknown>();
  for (let current = error; isRecord(current) && 'cause' in current; current = current.cause) {
    if (seen.has(current) || seen.size >= MAX_CAUSE_LINKS) return standIn(error);
    seen.add(current);
  }
  return error;
}

function standIn(error: unknown): Error {
  const fields = isRecord(error) ? error : {};
  const replacement: Error & { code?: number } = new Error(
    typeof fields.message === 'string' ? fields.message : 'Cyclic or too deep error cause.',
  );
  if (typeof fields.name === 'string' && fields.name !== replacement.name) replacement.name = fields.name;
  if (typeof fields.code === 'number') replacement.code = fields.code;
  return replacement;
}

/**
 * What a rejected send means: a refusal (nothing sent) is rethrown as such. Any other rejection means the send
 * may have gone out, so it is an unknown outcome.
 */
function sendFailure(error: unknown): unknown {
  if (error instanceof UserRejectedRequestError || (isRecord(error) && error.code === 4001)) return error;
  if (error instanceof PrivySponsoredTransactionError) return error;
  if (error instanceof PrivyUnavailableError) {
    return new PrivySponsoredTransactionError('The Privy provider is not mounted; nothing was sent.', undefined, error);
  }
  return new IndeterminateOutcomeError(
    'The sponsored send may have been broadcast. Check the wallet on the block explorer before sending again.',
    { cause: error },
  );
}

/** Sends sponsored transactions and finds each one on chain, since Privy returns an empty hash until it confirms. */
export class SponsoredSender {
  // Ops an earlier send of this sender already settled on (`settledKey`), so a repeated identical send never takes one again.
  private readonly settled = new Set<string>();

  constructor(
    private readonly sendFn: SponsoredSendFn,
    private readonly reads: (chainId: number) => ChainReads,
  ) {}

  /**
   * Resolves to the transaction hash once a successful UserOperationEvent of the wallet, after the send's block,
   * has an op that carries this send's call. An op is claimed in the step that decides, so two sends in flight
   * never settle on one op. `guard` runs right before Privy is called; if it throws, nothing is sent and its
   * error is rethrown as is.
   */
  async send(tx: SponsoredTransaction, guard?: () => void): Promise<Hash> {
    const reads = this.reads(tx.chainId);
    const head = await settleWithin(() => reads.getBlockNumber(), SPONSORED_HEAD_READ_MS);
    if (!head.ok) {
      throw new PrivySponsoredTransactionError(
        'Could not read the chain before sending; nothing was sent.',
        undefined,
        head.error,
      );
    }
    const fromBlock = head.value + 1n;

    // Outside the try below: a refusal here means nothing was sent.
    guard?.();
    let result: string;
    try {
      result = await this.sendFn(tx);
    } catch (error) {
      throw sendFailure(error);
    }
    const hint = isHash(result) ? result : undefined;
    const why = (what: string) => new Error(hint ? `${what}. Privy returned ${hint}.` : what);
    const deadline = Date.now() + SPONSORED_RECEIPT_MS;
    const filter: LogFilter = {
      address: ENTRY_POINTS,
      topics: [USER_OPERATION_EVENT_TOPIC, null, pad(tx.from)],
      fromBlock,
    };
    // Each transaction's `to` and input, keyed by its lowercased hash, read once per send.
    const transactions = new Map<string, { readonly to: Address | null; readonly input: Hex }>();
    // Every event matching the hint seen in any poll, one per op: a lagging replica may omit one an earlier poll
    // showed, and an op seen in two transactions (a reorg) counts once, as the latest poll shows it.
    const seen = new Map<string, Operation>();
    const eligibleEvents = () => [...seen.values()].filter(event => !this.settled.has(settledKey(tx.chainId, event)));
    const callsOf = (event: Operation) => {
      const mined = transactions.get(event.transactionHash.toLowerCase());
      // Sent to the EntryPoint itself, so a wrapper whose calldata is a fake handleOps does not pass.
      return mined?.to?.toLowerCase() === event.entryPoint ? opCalls(event, mined.input, tx.from) : [];
    };

    while (Date.now() < deadline) {
      const logs = await settleWithin(() => reads.getLogs(filter), deadline - Date.now());
      // Logs of this poll: only an op the chain still shows now can be the outcome.
      const current = new Set<string>();
      for (const event of findOperations(logs.ok && Array.isArray(logs.value) ? logs.value : [], tx.from, fromBlock)) {
        if (!matchesHint(event, hint)) continue;
        seen.set(operationKey(tx.chainId, event), event);
        current.add(logKey(event));
      }
      const hashes = new Map(
        eligibleEvents().map(event => [event.transactionHash.toLowerCase(), event.transactionHash]),
      );
      await Promise.all(
        [...hashes].map(async ([key, hash]) => {
          if (transactions.has(key)) return;
          const read = await settleWithin(() => reads.getTransaction(hash), deadline - Date.now());
          if (read.ok && read.value !== undefined) transactions.set(key, read.value);
        }),
      );

      // Settled ops are re-checked here, in the step that claims one: another send may have settled during the reads.
      const eligible = eligibleEvents();
      // Decide only once every eligible transaction is read, so an unread one cannot hide a second match.
      if (eligible.every(event => transactions.has(event.transactionHash.toLowerCase()))) {
        const candidates = eligible.filter(event => callsOf(event).some(call => isThisCall(call, tx)));
        if (candidates.length > 1) {
          throw new IndeterminateOutcomeError('More than one sponsored operation matches this send.', {
            cause: why('Ambiguous operations'),
          });
        }
        const [operation] = candidates;
        if (operation && current.has(logKey(operation))) {
          this.settled.add(settledKey(tx.chainId, operation));
          return outcome(operation);
        }
      }

      const left = deadline - Date.now();
      if (left > 0) await sleep(Math.min(SPONSORED_POLL_MS, left));
    }

    throw new IndeterminateOutcomeError(
      'The sponsored transaction was not found on chain within 60 seconds. Check the wallet on the block explorer before sending again.',
      { cause: why('No operation before the deadline') },
    );
  }
}

/** One op per chain, EntryPoint, sender and nonce: EntryPoints, wallet addresses and nonces repeat across chains. */
function operationKey(chainId: number, { entryPoint, sender, nonce }: Operation): string {
  return `${chainId}:${entryPoint}:${sender.toLowerCase()}:${nonce}`;
}

/** A settled op, by its user operation hash: after a reorg drops it, another op may reuse its nonce. */
function settledKey(chainId: number, { userOpHash }: Operation): string {
  return `${chainId}:${userOpHash.toLowerCase()}`;
}

/** Privy documents a transaction hash; a user operation hash is accepted too, so either form narrows the search. */
function matchesHint({ transactionHash, userOpHash }: Operation, hint: Hash | undefined): boolean {
  const wanted = hint?.toLowerCase();
  return wanted === undefined || wanted === transactionHash.toLowerCase() || wanted === userOpHash.toLowerCase();
}

function outcome({ transactionHash, success, paymaster }: Operation): Hash {
  if (!success) throw new PrivySponsoredTransactionError('The sponsored operation failed on chain.', transactionHash);
  if (isAddressEqual(paymaster, zeroAddress)) {
    console.warn('[wallet-sdk-react/privy] The sponsored transaction ran, but the wallet paid its gas.');
  }
  return transactionHash;
}
