import { IndeterminateOutcomeError } from '@sodax/types';
import {
  type Address,
  type Hash,
  type Hex,
  UserRejectedRequestError,
  concat,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionData,
  encodePacked,
  erc20Abi,
  getAbiItem,
  getAddress,
  pad,
  parseAbi,
  toEventSelector,
  toFunctionSelector,
  toHex,
  zeroAddress,
  zeroHash,
} from 'viem';
import {
  entryPoint06Abi,
  entryPoint06Address,
  entryPoint07Abi,
  entryPoint07Address,
  entryPoint08Abi,
  entryPoint08Address,
} from 'viem/account-abstraction';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SPONSORED_HEAD_READ_MS } from '@/privy/constants.js';
import { PrivySponsoredTransactionError, PrivyUnavailableError } from '@/privy/errors.js';
import {
  type ChainReads,
  type LogFilter,
  readSponsoredTransaction,
  SPONSORED_POLL_MS,
  safeCause,
  SPONSORED_RECEIPT_MS,
  type SponsoredSendFn,
  SponsoredSender,
  type SponsoredTransaction,
} from './sponsoredSend.js';

const BASE = 8453;
const WALLET = getAddress('0x00000000000000000000000000000000000a11ce');
const OTHER_USER = getAddress('0x0000000000000000000000000000000000000b0b');
const TOKEN = getAddress('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913');
const SPENDER = getAddress('0x00000000000000000000000000000000005be4de');
const RECIPIENT = getAddress('0x000000000000000000000000000000000000beef');
const PAYMASTER = getAddress('0x0000000000000000000000000000000000009a7e');
const BENEFICIARY = getAddress('0x000000000000000000000000000000000000bede');
const EP06 = entryPoint06Address.toLowerCase();
const EP07 = entryPoint07Address.toLowerCase();
const EP08 = entryPoint08Address.toLowerCase();
const TOPIC = toEventSelector('UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)');
const HEAD = 100n;
const NONCE = 7n;
const HASH_A: Hash = pad('0xaa', { size: 32 });
const HASH_B: Hash = pad('0xbb', { size: 32 });
/** A distinct user operation hash per nonce, as on chain. */
const opHashOf = (nonce: bigint): Hash => pad(toHex(0x100n + nonce), { size: 32 });

type Call = { readonly to: Address; readonly value: bigint; readonly data: Hex };
type Op = { readonly sender: Address; readonly nonce: bigint; readonly callData: Hex };

/** This send: an ERC-20 approve on Base. */
const TX: SponsoredTransaction = {
  from: WALLET,
  to: TOKEN,
  data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [SPENDER, 1000n] }),
  value: 0n,
  chainId: BASE,
};
const THIS_CALL: Call = { to: TX.to, value: TX.value, data: TX.data ?? '0x' };
const OTHER_CALL: Call = {
  to: TOKEN,
  value: 0n,
  data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [SPENDER, 1n] }),
};

const executeAbi = parseAbi(['function execute(address target, uint256 value, bytes data)']);
const execute7579Abi = parseAbi(['function execute(bytes32 mode, bytes executionCalldata)']);
const executeBatchAbi = parseAbi(['function executeBatch((address target, uint256 value, bytes data)[] calls)']);

function executeCall({ to, value, data }: Call): Hex {
  return encodeFunctionData({ abi: executeAbi, args: [to, value, data] });
}

const EXECUTE_USER_OP_SELECTOR = toFunctionSelector(
  'function executeUserOp((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature) userOp, bytes32 userOpHash)',
);

/** EntryPoint v0.7+ `executeUserOp` prefix: its selector, then the call the account makes to itself. */
function executeUserOpPrefixed(inner: Hex): Hex {
  return concat([EXECUTE_USER_OP_SELECTOR, inner]);
}

/** Safe 4337 module `executeUserOp(to, value, data, operation)`. */
function safeCall({ to, value, data }: Call, operation = 0): Hex {
  return encodeFunctionData({
    abi: parseAbi(['function executeUserOp(address to, uint256 value, bytes data, uint8 operation)']),
    args: [to, value, data, operation],
  });
}

/** Kernel v2 `execute(to, value, data, operation)`. */
function kernelCall({ to, value, data }: Call, operation = 0): Hex {
  return encodeFunctionData({
    abi: parseAbi(['function execute(address to, uint256 value, bytes data, uint8 operation)']),
    args: [to, value, data, operation],
  });
}

/** SimpleAccount v0.7 `executeBatch(address[], uint256[], bytes[])`, or Biconomy v2's `executeBatch_y6U`. */
function arraysBatch(calls: readonly Call[], values = calls.map(call => call.value), biconomy = false): Hex {
  const signature = biconomy
    ? 'function executeBatch_y6U(address[] dest, uint256[] value, bytes[] func)'
    : 'function executeBatch(address[] dest, uint256[] value, bytes[] func)';
  return encodeFunctionData({
    abi: parseAbi([signature]),
    args: [calls.map(call => call.to), values, calls.map(call => call.data)],
  });
}

/** Biconomy v2 `execute_ncC(dest, value, func)`. */
function biconomyCall({ to, value, data }: Call): Hex {
  return encodeFunctionData({
    abi: parseAbi(['function execute_ncC(address dest, uint256 value, bytes func)']),
    args: [to, value, data],
  });
}

function toStruct({ to, value, data }: Call) {
  return { target: to, value, data };
}

/** An ERC-7579 mode: call type, exec type, then zero bytes. */
function mode7579(callType: Hex, execType: Hex = '0x00'): Hex {
  return pad(concat([callType, execType]), { dir: 'right', size: 32 });
}

/** ERC-7579 `execute(mode, to ++ value ++ data)`. */
function packedSingle({ to, value, data }: Call, mode: Hex = mode7579('0x00')): Hex {
  return encodeFunctionData({
    abi: execute7579Abi,
    args: [mode, encodePacked(['address', 'uint256', 'bytes'], [to, value, data])],
  });
}

/** ERC-7579 `execute(mode, abi.encode((address,uint256,bytes)[]))`. */
function packedBatch(calls: readonly Call[], mode: Hex = mode7579('0x01')): Hex {
  const executions = encodeAbiParameters(
    [
      {
        type: 'tuple[]',
        components: [
          { name: 'target', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'data', type: 'bytes' },
        ],
      },
    ],
    [calls.map(toStruct)],
  );
  return encodeFunctionData({ abi: execute7579Abi, args: [mode, executions] });
}

/** A timelock-style call whose arguments describe `call` without making it. */
function queueCall({ to, value, data }: Call): Hex {
  return encodeFunctionData({
    abi: parseAbi(['function queue(address target, uint256 value, bytes data)']),
    args: [to, value, data],
  });
}

function bundleInput({ ops, entryPoint = EP07 }: { ops: readonly Op[]; entryPoint?: string }): Hex {
  if (entryPoint === EP06) {
    const v06Ops = ops.map(op => ({
      ...op,
      initCode: '0x' as const,
      callGasLimit: 0n,
      verificationGasLimit: 0n,
      preVerificationGas: 0n,
      maxFeePerGas: 0n,
      maxPriorityFeePerGas: 0n,
      paymasterAndData: '0x' as const,
      signature: '0x' as const,
    }));
    return encodeFunctionData({ abi: entryPoint06Abi, functionName: 'handleOps', args: [v06Ops, BENEFICIARY] });
  }
  const packedOps = ops.map(op => ({
    ...op,
    initCode: '0x' as const,
    accountGasLimits: zeroHash,
    preVerificationGas: 0n,
    gasFees: zeroHash,
    paymasterAndData: '0x' as const,
    signature: '0x' as const,
  }));
  const abi = entryPoint === EP08 ? entryPoint08Abi : entryPoint07Abi;
  return encodeFunctionData({ abi, functionName: 'handleOps', args: [packedOps, BENEFICIARY] });
}

/** A bundle holding one op from the wallet, with the default nonce and this `callData`. */
function walletBundleOf(callData: Hex): Hex {
  return bundleInput({ ops: [{ sender: WALLET, nonce: NONCE, callData }] });
}

/** A bundle holding one op from the wallet, with the default nonce, that carries `call`. */
function walletBundle(call: Call = THIS_CALL, entryPoint?: string): Hex {
  return bundleInput({ ops: [{ sender: WALLET, nonce: NONCE, callData: executeCall(call) }], entryPoint });
}

function eventLog({
  sender = WALLET,
  success = true,
  paymaster = PAYMASTER,
  txHash = HASH_A,
  block = HEAD + 1n,
  address = EP07,
  removed = false,
  nonce = NONCE,
  userOpHash = opHashOf(nonce),
}: {
  sender?: Address;
  success?: boolean;
  paymaster?: Address;
  txHash?: string;
  block?: bigint;
  address?: string;
  removed?: boolean;
  nonce?: bigint;
  userOpHash?: Hash;
} = {}) {
  return {
    address,
    topics: encodeEventTopics({
      abi: entryPoint07Abi,
      eventName: 'UserOperationEvent',
      args: { userOpHash, sender, paymaster },
    }),
    data: encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'bool' }, { type: 'uint256' }, { type: 'uint256' }],
      [nonce, success, 1n, 1n],
    ),
    transactionHash: txHash,
    blockNumber: toHex(block),
    logIndex: '0x0',
    removed,
  };
}

/** A transaction holding `input`, sent to `to` (the v0.7 EntryPoint by default). */
function mined(input: Hex, to: string | null = EP07) {
  return { to: to as Address | null, input };
}

function fakeReads() {
  return {
    getBlockNumber: vi.fn<() => Promise<bigint>>(async () => HEAD),
    getLogs: vi.fn<(filter: LogFilter) => Promise<unknown>>(async () => []),
    getTransaction: vi.fn<ChainReads['getTransaction']>(async () => mined(walletBundle())),
  };
}

function setup(send: SponsoredSendFn = async () => '') {
  const reads = fakeReads();
  const sendFn = vi.fn<SponsoredSendFn>(send);
  const readsFor = vi.fn((_chainId: number) => reads);
  return { reads, sendFn, readsFor, sender: new SponsoredSender(sendFn, readsFor) };
}

/** Runs the send past the deadline and returns its hash. */
async function settle(promise: Promise<Hash>): Promise<Hash> {
  promise.catch(() => {});
  await vi.advanceTimersByTimeAsync(SPONSORED_RECEIPT_MS + SPONSORED_POLL_MS);
  return promise;
}

/** Runs the send for `ms` of fake time only, so a timer left behind is still pending afterwards. */
async function settleWithin(promise: Promise<Hash>, ms: number): Promise<Hash> {
  promise.catch(() => {});
  await vi.advanceTimersByTimeAsync(ms);
  return promise;
}

/** Runs the send past the deadline and returns what it threw. */
async function failure(promise: Promise<Hash>): Promise<unknown> {
  return settle(promise).then(
    hash => {
      throw new Error(`expected a failure, got ${hash}`);
    },
    (error: unknown) => error,
  );
}

function expectNotFound(error: unknown, txHash: Hash | undefined) {
  expect(error).toBeInstanceOf(IndeterminateOutcomeError);
  expect(error).toHaveProperty('message', expect.stringContaining('not found on chain within 60 seconds'));
  expect(error).toHaveProperty('txHash', txHash);
}

describe('readSponsoredTransaction', () => {
  const read = (request: Record<string, unknown>) =>
    readSponsoredTransaction([{ from: WALLET, to: TOKEN, ...request }], BASE, WALLET);

  it('reads a full request and drops gas and nonce', () => {
    const result = readSponsoredTransaction(
      [
        {
          from: WALLET.toLowerCase(),
          to: TOKEN,
          data: '0x1234',
          value: '0x0',
          chainId: '0x2105',
          gas: '0x5208',
          nonce: '0x1',
        },
      ],
      BASE,
      WALLET,
    );
    expect(result).toStrictEqual({ from: WALLET, to: TOKEN, data: '0x1234', value: 0n, chainId: BASE });
  });

  it('reads a hex value', () => {
    expect(read({ value: '0xde0b6b3a7640000' }).value).toBe(10n ** 18n);
  });

  it('defaults value to 0n, requires `to` and takes the wallet chain', () => {
    expect(read({}).value).toBe(0n);
    expect(read({ value: null }).value).toBe(0n);
    expect(() => read({ to: undefined })).toThrow('A sponsored send needs a `to` address.');
    expect(() => read({ to: null })).toThrow('A sponsored send needs a `to` address.');
    expect(() => read({ to: '0x1234' })).toThrow('`to` is not a valid address.');
    expect(read({ chainId: '0x1' }).chainId).toBe(BASE);
  });

  it('accepts `from` in another case and rejects another address', () => {
    expect(read({ from: WALLET.toLowerCase() }).from).toBe(WALLET);
    expect(() => read({ from: OTHER_USER })).toThrow('The transaction is not from the Privy wallet.');
  });

  it('rejects any `input`', () => {
    expect(() => read({ input: '0x00' })).toThrow('`input` is not supported; send `data`.');
    expect(() => read({ input: '0x' })).toThrow('`input` is not supported; send `data`.');
    expect(read({}).data).toBeUndefined();
  });

  it.each(['authorizationList', 'blobs', 'maxFeePerBlobGas'])('rejects `%s`', field => {
    const value = field === 'maxFeePerBlobGas' ? '0x1' : [];
    expect(() => read({ [field]: value })).toThrow(`\`${field}\` is not supported on a sponsored send.`);
  });

  it('accepts empty data and rejects data that is not hex bytes', () => {
    expect(read({ data: '0x' }).data).toBe('0x');
    expect(() => read({ data: 'nothex' })).toThrow('`data` is not valid hex.');
    expect(() => read({ data: '0x123' })).toThrow('`data` is not valid hex.');
  });

  it.each<unknown>(['0x', 5, '0xzz'])('rejects value %s', value => {
    expect(() => read({ value })).toThrow('`value` is not a hex quantity.');
  });

  it.each<unknown>([{}, undefined, [], [null]])('rejects params %j', params => {
    expect(() => readSponsoredTransaction(params, BASE, WALLET)).toThrow('Malformed transaction request.');
  });

  it('throws errors with no txHash', () => {
    try {
      read({ to: null });
    } catch (error) {
      expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
      expect(error).toHaveProperty('txHash', undefined);
      return;
    }
    throw new Error('expected a throw');
  });
});

describe('safeCause', () => {
  it('keeps an error whose cause chain ends', () => {
    const error = new Error('outer', { cause: new Error('inner', { cause: { code: 1 } }) });
    expect(safeCause(error)).toBe(error);
    expect(safeCause('text')).toBe('text');
  });

  it('replaces an error whose cause chain loops with a stand-in carrying its message', () => {
    const inner = new Error('inner');
    const outer = new Error('outer', { cause: inner });
    inner.cause = outer;
    const standIn = safeCause(outer);
    expect(standIn).not.toBe(outer);
    expect(standIn).toStrictEqual(new Error('outer'));
    expect(standIn).not.toHaveProperty('cause');
  });

  /** An error with `links` cause links, the outermost carrying `fields`. */
  function chain(links: number, fields: Record<string, unknown> = {}): Error {
    let error = new Error('innermost');
    for (let i = 0; i < links; i++) error = new Error(`link ${i}`, { cause: error });
    return Object.assign(error, fields);
  }

  it('keeps an error with 100 cause links and replaces one with 101', () => {
    const hundred = chain(100);
    expect(safeCause(hundred)).toBe(hundred);
    const deeper = chain(101);
    expect(safeCause(deeper)).not.toBe(deeper);
    expect(safeCause(deeper)).not.toHaveProperty('cause');
  });

  describe("the SDK's own errors", () => {
    const own = (cause: unknown) => [
      new IndeterminateOutcomeError('unknown', { cause, txHash: HASH_A }),
      new PrivySponsoredTransactionError('refused', HASH_A, cause),
    ];

    it.each([99, 100, 101])('keeps one whose cause has %i links, with its txHash and a cause', links => {
      for (const error of own(chain(links))) {
        expect(safeCause(error)).toBe(error);
        expect(error).toHaveProperty('txHash', HASH_A);
        expect(error).toHaveProperty('cause.message', `link ${links - 1}`);
      }
    });

    it('keeps the cause of one with 100 links below and truncates one with 101', () => {
      const [kept] = own(chain(100));
      const below = kept?.cause;
      safeCause(kept);
      expect(kept?.cause).toBe(below);
      const [cut] = own(chain(101));
      safeCause(cut);
      expect(cut?.cause).not.toHaveProperty('cause');
    });

    it('keeps one whose cause loops back to it, or to itself', () => {
      for (const [error] of [own(undefined), own(undefined)]) {
        if (!error) throw new Error('no error');
        error.cause = new Error('privy', { cause: error });
        expect(safeCause(error)).toBe(error);
        expect(error).toHaveProperty('cause.message', 'privy');
        expect(error.cause).not.toHaveProperty('cause');
      }
      const [self] = own(undefined);
      if (!self) throw new Error('no error');
      self.cause = self;
      expect(safeCause(self)).toBe(self);
      expect(self.cause).not.toBe(self);
      expect(self.cause).not.toHaveProperty('cause');
    });
  });

  it.each<{ name: string; make: () => Error }>([
    {
      name: 'loops',
      make: () => {
        const error = Object.assign(new Error('closed'), { code: 4001, name: 'UserRejected' });
        error.cause = error;
        return error;
      },
    },
    { name: 'is too deep', make: () => chain(101, { message: 'closed', code: 4001, name: 'UserRejected' }) },
  ])('keeps the code and name of an error whose cause $name', ({ make }) => {
    const error = make();
    const standIn = safeCause(error);
    expect(standIn).not.toBe(error);
    expect(standIn).not.toHaveProperty('cause');
    expect(standIn).toMatchObject({ message: 'closed', code: 4001, name: 'UserRejected' });
  });
});

describe('SponsoredSender.send', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('before and during the send', () => {
    it('sends nothing when the block number cannot be read', async () => {
      const { reads, sendFn, sender } = setup();
      const cause = new Error('rpc down');
      reads.getBlockNumber.mockRejectedValue(cause);
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
      expect(error).toHaveProperty('message', expect.stringContaining('nothing was sent'));
      expect(error).toHaveProperty('cause', cause);
      expect(sendFn).not.toHaveBeenCalled();
    });

    it('sends nothing when the block number read never settles within its own limit', async () => {
      const { reads, sendFn, sender } = setup();
      reads.getBlockNumber.mockReturnValue(new Promise(() => {}));
      let error: unknown;
      sender.send(TX).then(
        () => {
          error = 'resolved';
        },
        (caught: unknown) => {
          error = caught;
        },
      );
      await vi.advanceTimersByTimeAsync(SPONSORED_HEAD_READ_MS - 1);
      expect(error).toBeUndefined();
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
      expect(error).toHaveProperty('message', expect.stringContaining('nothing was sent'));
      expect(error).toHaveProperty('cause', new Error('Timed out'));
      expect(sendFn).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('runs the guard after the head read and sends nothing when it throws', async () => {
      const { reads, sendFn, sender } = setup();
      const head = Promise.withResolvers<bigint>();
      reads.getBlockNumber.mockReturnValue(head.promise);
      const refusal = new Error('disconnected');
      let connected = true;
      const guard = vi.fn(() => {
        if (!connected) throw refusal;
      });
      const outcome = sender.send(TX, guard).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(0);
      expect(guard).not.toHaveBeenCalled();

      connected = false;
      head.resolve(HEAD);
      expect(await outcome).toBe(refusal);
      expect(guard).toHaveBeenCalledOnce();
      expect(sendFn).not.toHaveBeenCalled();
      expect(reads.getLogs).not.toHaveBeenCalled();
    });

    it.each<{ name: string; error: unknown }>([
      { name: 'UserRejectedRequestError', error: new UserRejectedRequestError(new Error('closed')) },
      { name: 'code 4001', error: { code: 4001, message: 'closed' } },
    ])('rethrows a user cancel unchanged ($name)', async ({ error }) => {
      const { reads, sender } = setup(() => Promise.reject(error));
      expect(await failure(sender.send(TX))).toBe(error);
      expect(reads.getLogs).not.toHaveBeenCalled();
    });

    it('turns PrivyUnavailableError into a nothing-sent error', async () => {
      const unavailable = new PrivyUnavailableError();
      const { sender } = setup(() => Promise.reject(unavailable));
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
      expect(error).toHaveProperty('cause', unavailable);
      expect(error).toHaveProperty('txHash', undefined);
    });

    it("rethrows the bridge's PrivySponsoredTransactionError unchanged", async () => {
      const refusal = new PrivySponsoredTransactionError('Not a TEE wallet.');
      const { reads, sender } = setup(() => Promise.reject(refusal));
      expect(await failure(sender.send(TX))).toBe(refusal);
      expect(reads.getLogs).not.toHaveBeenCalled();
    });

    it('treats any other rejection as an unknown outcome', async () => {
      const cause = new Error('network');
      const { sender } = setup(() => Promise.reject(cause));
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(IndeterminateOutcomeError);
      expect(error).toHaveProperty('cause', cause);
      expect(error).toHaveProperty('txHash', undefined);
    });

    it('reads the chain of the transaction and filters the logs by entry point, topic and wallet', async () => {
      const { reads, readsFor, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog()]);
      await settle(sender.send(TX));
      expect(readsFor).toHaveBeenCalledWith(BASE);
      expect(reads.getLogs).toHaveBeenCalledWith({
        address: [EP06, EP07, EP08],
        topics: [TOPIC, null, pad(WALLET)],
        fromBlock: HEAD + 1n,
      });
      for (const abi of [entryPoint06Abi, entryPoint07Abi, entryPoint08Abi]) {
        expect(toEventSelector(getAbiItem({ abi, name: 'UserOperationEvent' }))).toBe(TOPIC);
      }
    });
  });

  describe('finding the operation', () => {
    it('polls at once and then every second until the event appears', async () => {
      const { reads, sender } = setup();
      const times: number[] = [];
      reads.getLogs.mockImplementation(async () => {
        times.push(Date.now());
        return times.length < 3 ? [] : [eventLog()];
      });
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(times).toEqual([0, 1000, 2000]);
    });

    it("narrows the candidates to Privy's hash when it returns one", async () => {
      const upper: Hash = `0x${HASH_A.slice(2).toUpperCase()}`;
      const { reads, sender } = setup(async () => HASH_A);
      reads.getLogs.mockResolvedValue([eventLog({ txHash: HASH_B }), eventLog({ txHash: upper })]);
      expect(await settle(sender.send(TX))).toBe(upper);
    });

    it("narrows the candidates to Privy's hash when it is the event's user operation hash", async () => {
      const opHash: Hash = pad('0x0a', { size: 32 });
      const { reads, sender } = setup(async () => `0x${opHash.slice(2).toUpperCase()}`);
      reads.getLogs.mockResolvedValue([eventLog({ txHash: HASH_B }), eventLog({ txHash: HASH_A, userOpHash: opHash })]);
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });

    it('ignores a result from the send that is not a hash', async () => {
      const { reads, sender } = setup(async () => '0xabc');
      reads.getLogs.mockResolvedValue([eventLog()]);
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });

    it('gives up after 60 seconds with no txHash', async () => {
      const { reads, sender } = setup();
      expectNotFound(await failure(sender.send(TX)), undefined);
      expect(reads.getLogs).toHaveBeenCalledTimes(SPONSORED_RECEIPT_MS / SPONSORED_POLL_MS);
    });

    it("gives up with no txHash and Privy's hash in the cause when no event has it", async () => {
      const opHash: Hash = pad('0x0a', { size: 32 });
      const { sender } = setup(async () => opHash);
      const error = await failure(sender.send(TX));
      expectNotFound(error, undefined);
      expect(error).toHaveProperty('cause.message', expect.stringContaining(`Privy returned ${opHash}`));
    });

    it.each<{ name: string; arrange: (reads: ReturnType<typeof fakeReads>) => void }>([
      {
        name: 'its op carries another call',
        arrange: reads => reads.getTransaction.mockResolvedValue(mined(walletBundle(OTHER_CALL))),
      },
      {
        name: 'its op does not decode',
        arrange: reads => reads.getTransaction.mockResolvedValue(mined(walletBundleOf(queueCall(THIS_CALL)))),
      },
      { name: 'it was never read', arrange: reads => reads.getTransaction.mockResolvedValue(undefined) },
    ])('gives up with no txHash when the transaction Privy names is observed but $name', async ({ arrange }) => {
      const { reads, sender } = setup(async () => HASH_A);
      reads.getLogs.mockResolvedValue([eventLog({ txHash: HASH_A })]);
      arrange(reads);
      const error = await failure(sender.send(TX));
      expectNotFound(error, undefined);
      expect(error).toHaveProperty('cause.message', expect.stringContaining(`Privy returned ${HASH_A}`));
    });

    it('gives up at the deadline when a read never settles, leaving no timer', async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockReturnValue(new Promise(() => {}));
      expectNotFound(await failure(sender.send(TX)), undefined);
      expect(reads.getLogs).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('treats a rejected read or a non-array result as nothing yet', async () => {
      const { reads, sender } = setup();
      reads.getLogs
        .mockRejectedValueOnce(new Error('rpc'))
        .mockRejectedValueOnce(new Error('rpc'))
        .mockResolvedValueOnce({ result: [] })
        .mockResolvedValue([eventLog()]);
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(reads.getLogs).toHaveBeenCalledTimes(4);
    });

    it('leaves no timer after a success', async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog()]);
      expect(await settleWithin(sender.send(TX), 0)).toBe(HASH_A);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('leaves no timer after a failure found on chain, past a rejected read', async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockRejectedValueOnce(new Error('rpc')).mockResolvedValue([eventLog({ success: false })]);
      await expect(settleWithin(sender.send(TX), SPONSORED_POLL_MS)).rejects.toBeInstanceOf(
        PrivySponsoredTransactionError,
      );
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each<{ name: string; logs: unknown[] }>([
      { name: 'the same log', logs: [eventLog(), eventLog()] },
      {
        name: 'a logIndex spelled two ways',
        logs: [
          { ...eventLog(), logIndex: '0x0a' },
          { ...eventLog(), logIndex: '0xA' },
        ],
      },
    ])('counts a log returned twice once ($name)', async ({ logs }) => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue(logs);
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });

    it('counts two logs of one transaction with different logIndex as two operations', async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([
        { ...eventLog(), logIndex: '0x0' },
        { ...eventLog({ nonce: NONCE + 1n }), logIndex: '0x1' },
      ]);
      reads.getTransaction.mockResolvedValue(
        mined(
          bundleInput({
            ops: [
              { sender: WALLET, nonce: NONCE, callData: executeCall(THIS_CALL) },
              { sender: WALLET, nonce: NONCE + 1n, callData: executeCall(THIS_CALL) },
            ],
          }),
        ),
      );
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(IndeterminateOutcomeError);
      expect(error).toHaveProperty('message', 'More than one sponsored operation matches this send.');
    });

    it('skips an identical earlier op below fromBlock when the RPC ignores the filter', async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([
        eventLog({ txHash: HASH_A, block: HEAD, nonce: NONCE - 1n }),
        eventLog({ txHash: HASH_B }),
      ]);
      reads.getTransaction.mockImplementation(async hash =>
        mined(
          hash === HASH_A
            ? bundleInput({ ops: [{ sender: WALLET, nonce: NONCE - 1n, callData: executeCall(THIS_CALL) }] })
            : walletBundle(),
        ),
      );
      expect(await settle(sender.send(TX))).toBe(HASH_B);
    });

    it('is indeterminate when two operations carry the call', async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog({ txHash: HASH_A }), eventLog({ txHash: HASH_B, nonce: NONCE + 1n })]);
      reads.getTransaction.mockImplementation(async hash =>
        mined(
          bundleInput({
            ops: [{ sender: WALLET, nonce: hash === HASH_A ? NONCE : NONCE + 1n, callData: executeCall(THIS_CALL) }],
          }),
        ),
      );
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(IndeterminateOutcomeError);
      expect(error).toHaveProperty('message', 'More than one sponsored operation matches this send.');
      expect(error).toHaveProperty('txHash', undefined);
    });

    it("skips an event whose transaction and user operation hashes both differ from Privy's", async () => {
      const { reads, sender } = setup(async () => HASH_A);
      reads.getLogs.mockResolvedValue([eventLog({ txHash: HASH_B })]);
      expectNotFound(await failure(sender.send(TX)), undefined);
    });

    it("is indeterminate with no txHash and Privy's hash in the cause when two of its operations match", async () => {
      const { reads, sender } = setup(async () => HASH_A);
      reads.getLogs.mockResolvedValue([
        { ...eventLog(), logIndex: '0x0' },
        { ...eventLog({ nonce: NONCE + 1n }), logIndex: '0x1' },
      ]);
      reads.getTransaction.mockResolvedValue(
        mined(
          bundleInput({
            ops: [
              { sender: WALLET, nonce: NONCE, callData: executeCall(THIS_CALL) },
              { sender: WALLET, nonce: NONCE + 1n, callData: executeCall(THIS_CALL) },
            ],
          }),
        ),
      );
      const error = await failure(sender.send(TX));
      expect(error).toHaveProperty('message', 'More than one sponsored operation matches this send.');
      expect(error).toHaveProperty('txHash', undefined);
      expect(error).toHaveProperty('cause.message', expect.stringContaining(`Privy returned ${HASH_A}`));
    });

    it('fails when the operation failed on chain', async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog({ success: false })]);
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
      expect(error).toHaveProperty('txHash', HASH_A);
    });

    it('returns the hash and warns once, naming no address or hash, when the wallet paid the gas', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog({ paymaster: zeroAddress })]);
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        '[wallet-sdk-react/privy] The sponsored transaction ran, but the wallet paid its gas.',
      );
      warn.mockRestore();
    });

    it('starts the 60-second search only once Privy returns', async () => {
      const privy = Promise.withResolvers<string>();
      const { reads, sender } = setup(() => privy.promise);
      reads.getLogs.mockResolvedValue([eventLog()]);
      const result = sender.send(TX);
      await vi.advanceTimersByTimeAsync(2 * SPONSORED_RECEIPT_MS);
      privy.resolve('');
      expect(await settle(result)).toBe(HASH_A);
    });

    it.each<{ name: string; log: Record<string, unknown> }>([
      { name: 'an address that is not an entry point', log: eventLog({ address: TOKEN }) },
      {
        name: 'a wrong topic',
        log: { ...eventLog(), topics: [pad('0x01', { size: 32 }), ...eventLog().topics.slice(1)] },
      },
      { name: 'another sender', log: eventLog({ sender: OTHER_USER }) },
      { name: 'a removed log', log: eventLog({ removed: true }) },
      { name: 'a bad transactionHash', log: eventLog({ txHash: '0x1234' }) },
      { name: 'a missing blockNumber', log: { ...eventLog(), blockNumber: undefined } },
      { name: 'a missing logIndex', log: { ...eventLog(), logIndex: undefined } },
      { name: 'a logIndex that is a number', log: { ...eventLog(), logIndex: 0 } },
      { name: 'a logIndex that is not hex', log: { ...eventLog(), logIndex: 'zz' } },
      { name: 'a logIndex without 0x', log: { ...eventLog(), logIndex: '1' } },
      { name: 'data that does not decode', log: { ...eventLog(), data: '0x' } },
    ])('ignores a log with $name', async ({ log }) => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([log]);
      expectNotFound(await failure(sender.send(TX)), undefined);
    });

    it('decodes the account layouts by their known selectors', () => {
      expect(EXECUTE_USER_OP_SELECTOR).toBe('0x8dd7712f');
      expect(safeCall(THIS_CALL).slice(0, 10)).toBe('0x7bb37428');
      expect(kernelCall(THIS_CALL).slice(0, 10)).toBe('0x51945447');
      expect(arraysBatch([THIS_CALL]).slice(0, 10)).toBe('0x47e1da2a');
      expect(biconomyCall(THIS_CALL).slice(0, 10)).toBe('0x0000189a');
      expect(arraysBatch([THIS_CALL], undefined, true).slice(0, 10)).toBe('0x00004680');
    });

    it.each([EP06, EP07, EP08])('accepts an event from entry point %s', async entryPoint => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog({ address: entryPoint })]);
      reads.getTransaction.mockResolvedValue(mined(walletBundle(THIS_CALL, entryPoint), entryPoint));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });
  });

  describe('matching by content', () => {
    const previous = eventLog({ txHash: HASH_A, nonce: NONCE - 1n });
    const current = (block = HEAD + 1n) => eventLog({ txHash: HASH_B, block });
    const inputsByHash = (hash: Hash) =>
      Promise.resolve(
        mined(
          hash === HASH_A
            ? bundleInput({ ops: [{ sender: WALLET, nonce: NONCE - 1n, callData: executeCall(OTHER_CALL) }] })
            : walletBundle(),
        ),
      );

    it.each<{ name: string; polls: unknown[][] }>([
      { name: 'older, same poll', polls: [[previous, current(HEAD + 2n)]] },
      { name: 'newer, same poll', polls: [[current(), { ...previous, blockNumber: toHex(HEAD + 2n) }]] },
      { name: 'in an earlier poll', polls: [[previous], [previous, current(HEAD + 2n)]] },
    ])('picks the op carrying this call over another op from the wallet ($name)', async ({ polls }) => {
      const { reads, sender } = setup();
      for (const logs of polls) reads.getLogs.mockResolvedValueOnce(logs);
      reads.getTransaction.mockImplementation(inputsByHash);
      expect(await settle(sender.send(TX))).toBe(HASH_B);
      expect(reads.getTransaction.mock.calls.filter(([hash]) => hash === HASH_A)).toHaveLength(1);
    });

    it("skips a bundle where only another user's op carries the call", async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog()]);
      reads.getTransaction.mockResolvedValue(
        mined(
          bundleInput({
            ops: [
              { sender: OTHER_USER, nonce: NONCE, callData: executeCall(THIS_CALL) },
              { sender: WALLET, nonce: NONCE, callData: executeCall(OTHER_CALL) },
            ],
          }),
        ),
      );
      expectNotFound(await failure(sender.send(TX)), undefined);
    });

    const native: SponsoredTransaction = { ...TX, to: RECIPIENT, data: '0x', value: 5n };
    const contractCall: SponsoredTransaction = { ...TX, value: 5n };
    const approve = (spender: Address, amount: bigint) =>
      encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] });
    const transfer = (to: Address, amount: bigint) =>
      encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] });
    const mixedCaseTx: SponsoredTransaction = { ...TX, data: `0x${TX.data?.slice(2).toUpperCase()}` };

    it.each<{ name: string; callData: Hex; tx?: SponsoredTransaction; entryPoint?: string; address?: string }>([
      { name: 'ABI execute(address,uint256,bytes) with data', callData: executeCall(THIS_CALL) },
      {
        name: 'ABI execute(address,uint256,bytes) with empty data',
        callData: executeCall({ to: RECIPIENT, value: 5n, data: '0x' }),
        tx: native,
      },
      { name: 'ERC-7579 packed single with data', callData: packedSingle(THIS_CALL) },
      {
        name: 'ERC-7579 packed single with empty data',
        callData: packedSingle({ to: RECIPIENT, value: 5n, data: '0x' }),
        tx: native,
      },
      { name: 'an ERC-7579 batch holding the call second', callData: packedBatch([OTHER_CALL, THIS_CALL]) },
      { name: 'an ERC-7579 batch holding the call first', callData: packedBatch([THIS_CALL, OTHER_CALL]) },
      {
        name: 'an executeBatch of structs',
        callData: encodeFunctionData({ abi: executeBatchAbi, args: [[OTHER_CALL, THIS_CALL].map(toStruct)] }),
      },
      { name: 'v0.6 handleOps', callData: executeCall(THIS_CALL), entryPoint: EP06 },
      { name: 'v0.7 handleOps', callData: executeCall(THIS_CALL), entryPoint: EP07 },
      { name: 'v0.8 handleOps', callData: executeCall(THIS_CALL), entryPoint: EP08 },
      { name: 'mixed case', callData: executeCall(THIS_CALL), tx: mixedCaseTx, address: entryPoint07Address },
      {
        name: 'the v0.7 executeUserOp prefix',
        callData: executeUserOpPrefixed(executeCall(THIS_CALL)),
        entryPoint: EP07,
      },
      {
        name: 'the v0.8 executeUserOp prefix',
        callData: executeUserOpPrefixed(packedSingle(THIS_CALL)),
        entryPoint: EP08,
      },
      { name: 'a Safe 4337 module executeUserOp call', callData: safeCall(THIS_CALL) },
      { name: 'a Kernel v2 execute call', callData: kernelCall(THIS_CALL) },
      { name: 'an executeBatch of arrays', callData: arraysBatch([OTHER_CALL, THIS_CALL]) },
      { name: 'an executeBatch of arrays with no values', callData: arraysBatch([OTHER_CALL, THIS_CALL], []) },
      { name: 'a Biconomy v2 execute_ncC', callData: biconomyCall(THIS_CALL) },
      { name: 'a Biconomy v2 executeBatch_y6U', callData: arraysBatch([OTHER_CALL, THIS_CALL], undefined, true) },
      {
        name: 'a Biconomy v2 executeBatch_y6U with no values',
        callData: arraysBatch([THIS_CALL], [], true),
      },
    ])('matches $name', async ({ callData, tx = TX, entryPoint = EP07, address = entryPoint }) => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog({ address })]);
      reads.getTransaction.mockResolvedValue(
        mined(bundleInput({ ops: [{ sender: WALLET, nonce: NONCE, callData }], entryPoint }), address),
      );
      expect(await settle(sender.send(tx))).toBe(HASH_A);
    });

    // The op is the user's own signed call: Solidity's decoder reverts dirty padding (a failed op) or masks it to
    // the same address, so accepting it never returns a wrong hash.
    it('matches an execute whose address word has dirty padding', async () => {
      const callData = executeCall(THIS_CALL);
      const dirty: Hex = `0x${callData.slice(2, 10)}${'ff'.repeat(12)}${callData.slice(34)}`;
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog()]);
      reads.getTransaction.mockResolvedValue(mined(walletBundleOf(dirty)));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });

    const fullCall = executeCall(THIS_CALL);
    it.each<{ name: string; input: Hex; tx?: SponsoredTransaction; entryPoint?: string }>([
      { name: 'an input that is not handleOps', input: fullCall },
      {
        name: "no op with the wallet's sender and the event's nonce",
        input: bundleInput({ ops: [{ sender: WALLET, nonce: NONCE + 1n, callData: fullCall }] }),
      },
      {
        name: 'the call only at an odd hex offset',
        input: bundleInput({
          ops: [{ sender: WALLET, nonce: NONCE, callData: `0x0${packedSingle(THIS_CALL).slice(2)}0` }],
        }),
      },
      {
        name: 'a callData cut inside the data',
        input: bundleInput({
          ops: [{ sender: WALLET, nonce: NONCE, callData: `0x${fullCall.slice(2, -2 * 40)}` }],
        }),
      },
      {
        name: 'a native send against an approve naming the recipient',
        input: walletBundle({ to: TOKEN, value: 0n, data: approve(RECIPIENT, 5n) }),
        tx: native,
      },
      {
        name: 'a native send against a transfer to the recipient',
        input: walletBundle({ to: TOKEN, value: 0n, data: transfer(RECIPIENT, 5n) }),
        tx: native,
      },
      {
        name: 'a native send against a call to the recipient with data',
        input: walletBundle({ to: RECIPIENT, value: 5n, data: OTHER_CALL.data }),
        tx: native,
      },
      {
        name: 'a native send against another value to the recipient',
        input: walletBundle({ to: RECIPIENT, value: 6n, data: '0x' }),
        tx: native,
      },
      {
        name: 'a native send against a packed approve naming the recipient',
        input: bundleInput({
          ops: [
            {
              sender: WALLET,
              nonce: NONCE,
              callData: packedSingle({ to: TOKEN, value: 0n, data: approve(RECIPIENT, 5n) }),
            },
          ],
        }),
        tx: native,
      },
      {
        name: 'a contract call against a batch that splits its target and its data',
        input: bundleInput({
          ops: [
            {
              sender: WALLET,
              nonce: NONCE,
              callData: packedBatch([
                { to: TOKEN, value: 5n, data: OTHER_CALL.data },
                { to: SPENDER, value: 0n, data: THIS_CALL.data },
              ]),
            },
          ],
        }),
        tx: contractCall,
      },
      {
        name: 'a call to another contract whose arguments describe the call',
        input: walletBundle({ to: SPENDER, value: 0n, data: queueCall(THIS_CALL) }),
      },
      { name: 'an op callData that is not an execution of the wallet', input: walletBundleOf(queueCall(THIS_CALL)) },
      { name: 'the same target and value with other data', input: walletBundle(OTHER_CALL) },
      {
        name: 'an ERC-7579 single call in try mode',
        input: walletBundleOf(packedSingle(THIS_CALL, mode7579('0x00', '0x01'))),
      },
      {
        name: 'an ERC-7579 batch in try mode',
        input: walletBundleOf(packedBatch([THIS_CALL], mode7579('0x01', '0x01'))),
      },
      { name: 'an ERC-7579 delegatecall', input: walletBundleOf(packedSingle(THIS_CALL, mode7579('0xff'))) },
      { name: 'an ERC-7579 static call', input: walletBundleOf(packedSingle(THIS_CALL, mode7579('0xfe'))) },
      { name: 'a Safe 4337 module delegatecall', input: walletBundleOf(safeCall(THIS_CALL, 1)) },
      { name: 'a Kernel v2 delegatecall', input: walletBundleOf(kernelCall(THIS_CALL, 1)) },
      {
        name: 'an executeBatch of arrays with fewer values than targets',
        input: walletBundleOf(arraysBatch([OTHER_CALL, THIS_CALL], [0n])),
      },
      {
        name: 'an executeBatch of arrays with more data than targets',
        input: walletBundleOf(
          encodeFunctionData({
            abi: parseAbi(['function executeBatch(address[] dest, uint256[] value, bytes[] func)']),
            args: [[THIS_CALL.to], [], [THIS_CALL.data, OTHER_CALL.data]],
          }),
        ),
      },
      {
        name: 'a Biconomy v2 executeBatch_y6U with fewer values than targets',
        input: walletBundleOf(arraysBatch([OTHER_CALL, THIS_CALL], [0n], true)),
      },
      {
        name: 'a native send of value against an executeBatch of arrays with no values',
        input: walletBundleOf(arraysBatch([{ to: RECIPIENT, value: 5n, data: '0x' }], [])),
        tx: native,
      },
      {
        name: 'the executeUserOp prefix on v0.6',
        input: bundleInput({
          ops: [{ sender: WALLET, nonce: NONCE, callData: executeUserOpPrefixed(executeCall(THIS_CALL)) }],
          entryPoint: EP06,
        }),
        entryPoint: EP06,
      },
      {
        name: 'the executeUserOp prefix twice',
        input: walletBundleOf(executeUserOpPrefixed(executeUserOpPrefixed(executeCall(THIS_CALL)))),
      },
      {
        name: 'an ERC-7579 single call shorter than a target and a value',
        input: walletBundleOf(encodeFunctionData({ abi: execute7579Abi, args: [mode7579('0x00'), TOKEN] })),
      },
    ])('does not match $name', async ({ input, tx = TX, entryPoint = EP07 }) => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog({ address: entryPoint })]);
      reads.getTransaction.mockResolvedValue(mined(input, entryPoint));
      expectNotFound(await failure(sender.send(tx)), undefined);
    });

    it.each<{ name: string; to: string | null }>([
      { name: 'another contract', to: TOKEN },
      { name: 'another entry point', to: EP06 },
      { name: 'no address (null)', to: null },
    ])('skips an event whose transaction was sent to $name', async ({ to }) => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog()]);
      reads.getTransaction.mockResolvedValue(mined(walletBundle(), to));
      expectNotFound(await failure(sender.send(TX)), undefined);
    });

    it('retries a failed input read on the next poll and caches a successful one', async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog()]);
      reads.getTransaction.mockRejectedValueOnce(new Error('rpc')).mockResolvedValueOnce(undefined);
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(reads.getLogs).toHaveBeenCalledTimes(3);
      expect(reads.getTransaction).toHaveBeenCalledTimes(3);
    });

    it.each<{ name: string; second: Call; expected: (result: unknown) => void }>([
      {
        name: 'is indeterminate when both carry the call',
        second: THIS_CALL,
        expected: result => {
          expect(result).toBeInstanceOf(IndeterminateOutcomeError);
          expect(result).toHaveProperty('message', 'More than one sponsored operation matches this send.');
        },
      },
      {
        name: 'takes the one that carries the call',
        second: OTHER_CALL,
        expected: result => expect(result).toBe(HASH_A),
      },
    ])('waits for an unread transaction before deciding, then $name', async ({ second, expected }) => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([eventLog({ txHash: HASH_A }), eventLog({ txHash: HASH_B, nonce: NONCE + 1n })]);
      let secondReads = 0;
      reads.getTransaction.mockImplementation(async hash => {
        if (hash === HASH_A) return mined(walletBundle());
        secondReads += 1;
        if (secondReads === 1) return undefined;
        return mined(bundleInput({ ops: [{ sender: WALLET, nonce: NONCE + 1n, callData: executeCall(second) }] }));
      });
      expected(await settle(sender.send(TX)).catch((error: unknown) => error));
      expect(reads.getLogs).toHaveBeenCalledTimes(2);
    });

    it('keeps an unread event a later poll omits, so it cannot hide a second match', async () => {
      const { reads, sender } = setup();
      const a = eventLog({ txHash: HASH_A });
      const b = eventLog({ txHash: HASH_B, nonce: NONCE + 1n });
      // A lagging replica answers the second and later polls without B.
      reads.getLogs.mockResolvedValueOnce([a, b]).mockResolvedValue([a]);
      let bReads = 0;
      reads.getTransaction.mockImplementation(async hash => {
        if (hash === HASH_A) return mined(walletBundle());
        bReads += 1;
        if (bReads === 1) return undefined;
        return mined(bundleInput({ ops: [{ sender: WALLET, nonce: NONCE + 1n, callData: executeCall(THIS_CALL) }] }));
      });
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(IndeterminateOutcomeError);
      expect(error).toHaveProperty('message', 'More than one sponsored operation matches this send.');
      expect(bReads).toBe(2);
    });

    describe('events across polls', () => {
      const a = eventLog({ txHash: HASH_A });

      it.each<{ name: string; log: ReturnType<typeof eventLog>; expected: (result: unknown) => void }>([
        { name: 'a success', log: a, expected: result => expect(result).toBe(HASH_A) },
        {
          name: 'a failure',
          log: eventLog({ txHash: HASH_A, success: false }),
          expected: result => expect(result).toBeInstanceOf(PrivySponsoredTransactionError),
        },
      ])('reports $name only while the current poll shows its op', async ({ log, expected }) => {
        const { reads, sender } = setup();
        reads.getLogs.mockResolvedValueOnce([log]).mockResolvedValueOnce([]).mockResolvedValue([log]);
        reads.getTransaction.mockResolvedValueOnce(undefined);
        expected(await settle(sender.send(TX)).catch((error: unknown) => error));
        expect(reads.getLogs).toHaveBeenCalledTimes(3);
      });

      it('ends not found when the op is gone from every later poll', async () => {
        const { reads, sender } = setup();
        reads.getLogs.mockResolvedValueOnce([a]).mockResolvedValue([]);
        reads.getTransaction.mockResolvedValueOnce(undefined);
        expectNotFound(await failure(sender.send(TX)), undefined);
      });

      it('counts one op seen in two transactions once, as the latest poll shows it', async () => {
        const { reads, sender } = setup();
        // A reorg moved the op from transaction A to B, and the RPC never reported A's log removed.
        reads.getLogs.mockResolvedValueOnce([a]).mockResolvedValue([eventLog({ txHash: HASH_B })]);
        reads.getTransaction.mockResolvedValueOnce(undefined);
        expect(await settle(sender.send(TX))).toBe(HASH_B);
      });
    });

    it('swallows reads that reject after the deadline', async () => {
      const unhandled = vi.fn();
      process.on('unhandledRejection', unhandled);
      try {
        const late: Array<(error: Error) => void> = [];
        const hang = <T>() => new Promise<T>((_, reject) => late.push(reject));
        for (const stalled of ['getLogs', 'getTransaction'] as const) {
          const { reads, sender } = setup();
          reads.getLogs.mockResolvedValue([eventLog()]);
          if (stalled === 'getLogs') reads.getLogs.mockReturnValue(hang());
          else reads.getTransaction.mockReturnValue(hang());
          expectNotFound(await failure(sender.send(TX)), undefined);
        }
        for (const reject of late) reject(new Error('late'));
        await new Promise(resolve => setImmediate(resolve));
        expect(late).toHaveLength(2);
        expect(unhandled).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandled);
      }
    });

    it('never sets a negative timeout when a read returns past the deadline', async () => {
      const { reads, sender } = setup();
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
      reads.getLogs.mockImplementation(async () => {
        vi.setSystemTime(Date.now() + SPONSORED_RECEIPT_MS + 1);
        return [eventLog()];
      });
      await settle(sender.send(TX)).catch(() => {});
      expect(reads.getTransaction).toHaveBeenCalled();
      expect(setTimeoutSpy.mock.calls.map(([, ms]) => ms ?? 0).filter(ms => ms < 0)).toEqual([]);
    });
  });

  describe('repeated identical sends on one sender', () => {
    const opA = (options: { success?: boolean } = {}) => eventLog({ txHash: HASH_A, ...options });
    const opB = eventLog({ txHash: HASH_B, nonce: NONCE + 1n });
    const byHash = async (hash: Hash) =>
      mined(
        bundleInput({
          ops: [{ sender: WALLET, nonce: hash === HASH_A ? NONCE : NONCE + 1n, callData: executeCall(THIS_CALL) }],
        }),
      );

    it.each<{ name: string; a: ReturnType<typeof eventLog>; first: (result: unknown) => void }>([
      { name: 'succeeded', a: opA(), first: result => expect(result).toBe(HASH_A) },
      {
        name: 'failed on chain',
        a: opA({ success: false }),
        first: result => {
          expect(result).toBeInstanceOf(PrivySponsoredTransactionError);
          expect(result).toHaveProperty('txHash', HASH_A);
        },
      },
    ])('a second send skips the op of a first send that $name', async ({ a, first }) => {
      const { reads, sender } = setup();
      reads.getTransaction.mockImplementation(byHash);
      reads.getLogs.mockResolvedValue([a]);
      first(await settle(sender.send(TX)).catch((error: unknown) => error));

      // The head lags, so the second send's window still holds A; B shows up one poll later.
      reads.getLogs.mockClear().mockResolvedValueOnce([a]).mockResolvedValue([a, opB]);
      expect(await settle(sender.send(TX))).toBe(HASH_B);
      expect(reads.getLogs).toHaveBeenCalledTimes(2);
    });

    it('lets only one of two sends in flight settle on an op both read', async () => {
      const { reads, sender } = setup();
      reads.getLogs.mockResolvedValue([opA()]);
      const gate = Promise.withResolvers<void>();
      reads.getTransaction.mockImplementation(async hash => {
        await gate.promise;
        return byHash(hash);
      });
      const first = sender.send(TX).catch((error: unknown) => error);
      const second = sender.send(TX).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(0);
      expect(reads.getTransaction).toHaveBeenCalledTimes(2);

      gate.resolve();
      await vi.advanceTimersByTimeAsync(SPONSORED_RECEIPT_MS + SPONSORED_POLL_MS);
      const results = [await first, await second];
      expect(results.filter(result => result === HASH_A)).toHaveLength(1);
      expectNotFound(
        results.find(result => result !== HASH_A),
        undefined,
      );
    });

    it('takes a new op that reuses the nonce of a settled op a reorg dropped', async () => {
      const { reads, sender } = setup();
      reads.getTransaction.mockImplementation(byHash);
      reads.getLogs.mockResolvedValue([opA()]);
      expect(await settle(sender.send(TX))).toBe(HASH_A);

      // The reorg dropped A; B, another op with A's nonce, carries the same call.
      reads.getTransaction.mockResolvedValue(mined(walletBundle()));
      reads.getLogs.mockResolvedValue([eventLog({ txHash: HASH_B, userOpHash: opHashOf(NONCE + 100n) })]);
      expect(await settle(sender.send(TX))).toBe(HASH_B);
    });

    it('does not skip an op with the same EntryPoint, sender and nonce on another chain', async () => {
      const { reads, sender } = setup();
      reads.getTransaction.mockImplementation(byHash);
      reads.getLogs.mockResolvedValue([opA()]);
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(await settle(sender.send({ ...TX, chainId: 42_161 }))).toBe(HASH_A);
    });
  });

  it('gives code 4001 only to a user cancel', async () => {
    const cancel = new UserRejectedRequestError(new Error('closed'));
    const errors: unknown[] = [await failure(setup(() => Promise.reject(cancel)).sender.send(TX))];
    for (const send of [() => Promise.reject(new PrivyUnavailableError()), () => Promise.reject(new Error('x'))]) {
      errors.push(await failure(setup(send).sender.send(TX)));
    }
    const noBlock = setup();
    noBlock.reads.getBlockNumber.mockRejectedValue(new Error('rpc'));
    errors.push(await failure(noBlock.sender.send(TX)));
    const failed = setup();
    failed.reads.getLogs.mockResolvedValue([eventLog({ success: false })]);
    errors.push(await failure(failed.sender.send(TX)));
    errors.push(await failure(setup().sender.send(TX)));

    expect(errors[0]).toHaveProperty('code', 4001);
    for (const error of errors.slice(1)) expect(error).not.toHaveProperty('code', 4001);
  });
});
