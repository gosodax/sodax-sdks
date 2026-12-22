import { IndeterminateOutcomeError } from '@sodax/types';
import {
  type Address,
  type Hash,
  type Hex,
  UserRejectedRequestError,
  decodeEventLog,
  decodeFunctionData,
  getAbiItem,
  getAddress,
  hexToBigInt,
  isAddress,
  isAddressEqual,
  isHash,
  toEventSelector,
  zeroAddress,
} from 'viem';
import { entryPoint06Abi, entryPoint07Abi, entryPoint08Abi } from 'viem/account-abstraction';
import { ENTRY_POINT_06, ENTRY_POINT_07, ENTRY_POINTS, SPONSORED_HEAD_READ_MS } from '@/privy/constants.js';
import { PrivySponsoredTransactionError, PrivyUnavailableError } from '@/privy/errors.js';
import { isRecord } from '@/shared/guards.js';
import { withDeadline } from '@/shared/withDeadline.js';
import { type Execution, topLevelCalls } from './decodeCalls.js';

/** Wall-clock budget for reading the receipt of Privy's hash after a sponsored send. The login modal wait is not timed. */
export const SPONSORED_RECEIPT_MS = 60_000;
/** Poll interval for the receipt. */
export const SPONSORED_POLL_MS = 1_000;

export type SponsoredTransaction = {
  readonly from: Address; // checksummed, equal to the session address
  readonly to: Address;
  readonly data: Hex | undefined;
  readonly value: bigint; // 0n when the request has no value
  readonly chainId: number; // the wallet's current chain
};

/** Raw reads from the chain's own RPC, never from the wallet, so the result does not depend on the wallet provider. */
export type ChainReads = {
  /** eth_blockNumber, uncached. */
  readonly getBlockNumber: () => Promise<bigint>;
  /** Raw eth_getTransactionReceipt result: null until the transaction is mined. */
  readonly getTransactionReceipt: (hash: Hash) => Promise<unknown>;
  /**
   * The `to` and `input` fields of eth_getTransactionByHash, or undefined when the result has no hex input or no
   * valid `to` (null for a contract creation).
   */
  readonly getTransaction: (hash: Hash) => Promise<MinedTransaction | undefined>;
};

type MinedTransaction = { readonly to: Address | null; readonly input: Hex };

/** runtime.sendSponsoredTransaction. Resolves to what Privy returns: the hash of the bundle's transaction. */
export type SponsoredSendFn = (tx: SponsoredTransaction) => Promise<string>;

// Taken from viem's v0.7 ABI; v0.6 and v0.8 share the topic.
const USER_OPERATION_EVENT = getAbiItem({ abi: entryPoint07Abi, name: 'UserOperationEvent' });
const USER_OPERATION_EVENT_TOPIC = toEventSelector(USER_OPERATION_EVENT);

const HEX_BYTES = /^0x([0-9a-fA-F]{2})*$/;
const HEX_QUANTITY = /^0x[0-9a-fA-F]+$/;

type Operation = {
  readonly userOpHash: Hash;
  readonly entryPoint: Address;
  readonly nonce: bigint;
  readonly success: boolean;
  readonly paymaster: Address;
  readonly actualGasCost: bigint;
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

/** The block and logs of a mined receipt; undefined while there is none or it is malformed. */
function readReceipt(value: unknown): { readonly block: bigint; readonly logs: readonly unknown[] } | undefined {
  if (!isRecord(value) || !isHexQuantity(value.blockNumber) || !Array.isArray(value.logs)) return undefined;
  return { block: hexToBigInt(value.blockNumber), logs: value.logs };
}

/** The wallet's UserOperationEvents among the logs of transaction `hash`. */
function findOperations(logs: readonly unknown[], sender: Address, hash: Hash): Operation[] {
  const operations: Operation[] = [];
  for (const log of logs) {
    if (!isRecord(log) || log.removed === true) continue;
    const { address, topics, data, transactionHash } = log;
    if (typeof transactionHash !== 'string' || transactionHash.toLowerCase() !== hash.toLowerCase()) continue;
    const entryPoint =
      typeof address === 'string' ? ENTRY_POINTS.find(known => known === address.toLowerCase()) : undefined;
    if (!entryPoint) continue;
    if (!Array.isArray(topics) || !topics.every(isHexBytes)) continue;
    if (topics[0]?.toLowerCase() !== USER_OPERATION_EVENT_TOPIC || !isHexBytes(data)) continue;

    let args: {
      userOpHash: Hash;
      sender: Address;
      paymaster: Address;
      nonce: bigint;
      success: boolean;
      actualGasCost: bigint;
    };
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
      userOpHash: args.userOpHash,
      entryPoint,
      nonce: args.nonce,
      success: args.success,
      paymaster: args.paymaster,
      actualGasCost: args.actualGasCost,
    });
  }
  return operations;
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

/** Sends sponsored transactions and confirms each one from the receipt of the hash Privy returns. */
export class SponsoredSender {
  // Ops an earlier send of this sender already settled on (`settledKey`), so a repeated identical send never takes one again.
  private readonly settled = new Set<string>();

  constructor(
    private readonly sendFn: SponsoredSendFn,
    private readonly reads: (chainId: number) => ChainReads,
  ) {}

  /**
   * Resolves to Privy's transaction hash once its receipt, mined after the send began, shows a successful
   * UserOperationEvent of the wallet whose op carries this send's call. An op is claimed in the step that decides, so
   * two sends in flight never settle on one op. `guard` runs right before Privy is called; if it throws, nothing is
   * sent and its error is rethrown as is.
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
    if (!isHash(result)) {
      throw new IndeterminateOutcomeError(
        'The sponsored send returned no transaction hash. Check the wallet on the block explorer before sending again.',
        { cause: new Error('No transaction hash from Privy') },
      );
    }
    const hash = result;
    const deadline = Date.now() + SPONSORED_RECEIPT_MS;
    let mined: MinedTransaction | undefined;

    while (Date.now() < deadline) {
      const read = await settleWithin(() => reads.getTransactionReceipt(hash), deadline - Date.now());
      const receipt = read.ok ? readReceipt(read.value) : undefined;
      if (receipt) {
        if (receipt.block < fromBlock) {
          throw new IndeterminateOutcomeError(
            'The sponsored send returned the hash of an earlier transaction. Check the wallet on the block explorer before sending again.',
            { cause: new Error(`Privy returned ${hash}`) },
          );
        }
        if (!mined) {
          const transaction = await settleWithin(() => reads.getTransaction(hash), deadline - Date.now());
          if (transaction.ok) mined = transaction.value;
        }
        if (mined) return this.claim(tx, hash, receipt.logs, mined);
      }
      const left = deadline - Date.now();
      if (left > 0) await sleep(Math.min(SPONSORED_POLL_MS, left));
    }

    throw new IndeterminateOutcomeError(
      // No `txHash`: the bundle's hash can be shared, so a status lookup by it could show another user's action.
      `The sponsored transaction ${hash} was not found on chain within 60 seconds. It can also contain other users' operations. Check the wallet on the block explorer before sending again.`,
      { cause: new Error(`No receipt for ${hash} before the deadline`) },
    );
  }

  /** Settles on the one op in the transaction that is the wallet's, carries this call and was not settled before. */
  private claim(tx: SponsoredTransaction, hash: Hash, logs: readonly unknown[], mined: MinedTransaction): Hash {
    const candidates = findOperations(logs, tx.from, hash).filter(
      event =>
        // Sent to the EntryPoint itself, so a wrapper whose calldata is a fake handleOps does not pass.
        mined.to?.toLowerCase() === event.entryPoint &&
        !this.settled.has(settledKey(tx.chainId, event)) &&
        opCalls(event, mined.input, tx.from).some(call => isThisCall(call, tx)),
    );
    const [operation, ...others] = candidates;
    if (!operation) {
      throw new IndeterminateOutcomeError(
        "The sponsored transaction does not show this send's operation. Check the wallet on the block explorer before sending again.",
        { cause: new Error(`Privy returned ${hash}`) },
      );
    }
    if (others.length > 0) {
      throw new IndeterminateOutcomeError('More than one sponsored operation matches this send.', {
        cause: new Error(`Privy returned ${hash}`),
      });
    }
    this.settled.add(settledKey(tx.chainId, operation));
    return outcome(operation, hash);
  }
}

/** A settled op, by its user operation hash: after a reorg drops it, another op may reuse its nonce. */
function settledKey(chainId: number, { userOpHash }: Operation): string {
  return `${chainId}:${userOpHash.toLowerCase()}`;
}

function outcome({ success, paymaster, actualGasCost }: Operation, hash: Hash): Hash {
  if (!success) throw new PrivySponsoredTransactionError('The sponsored operation failed on chain.', hash);
  // Privy's bundler pays out of band, with no paymaster and no gas cost; a cost with no paymaster came from the wallet.
  if (isAddressEqual(paymaster, zeroAddress) && actualGasCost > 0n) {
    console.warn('[wallet-sdk-react/privy] The sponsored transaction ran, but the wallet paid its gas.');
  }
  return hash;
}
