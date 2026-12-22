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
const EP09 = '0x433709009b8330fda32311df1c2afa402ed8d009';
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
  gasCost = 1n,
  address = EP07,
  removed = false,
  nonce = NONCE,
  userOpHash = opHashOf(nonce),
}: {
  sender?: Address;
  success?: boolean;
  paymaster?: Address;
  txHash?: string;
  gasCost?: bigint;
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
      [nonce, success, gasCost, 1n],
    ),
    transactionHash: txHash,
    blockNumber: toHex(HEAD + 1n),
    logIndex: '0x0',
    removed,
  };
}

/** A transaction holding `input`, sent to `to` (the v0.7 EntryPoint by default). */
function mined(input: Hex, to: string | null = EP07) {
  return { to: to as Address | null, input };
}

/** A mined receipt holding `logs`, in a block after the send's head by default. */
function receipt(logs: readonly unknown[], block = HEAD + 1n) {
  return { blockNumber: toHex(block), status: '0x1', logs };
}

function fakeReads() {
  return {
    getBlockNumber: vi.fn<() => Promise<bigint>>(async () => HEAD),
    getTransactionReceipt: vi.fn<ChainReads['getTransactionReceipt']>(async () => null),
    getTransaction: vi.fn<ChainReads['getTransaction']>(async () => mined(walletBundle())),
  };
}

/** Privy returns HASH_A by default; its receipt is null until a test mines it. */
function setup(send: SponsoredSendFn = async () => HASH_A) {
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

function expectNoOperation(error: unknown) {
  expect(error).toBeInstanceOf(IndeterminateOutcomeError);
  expect(error).toHaveProperty('message', expect.stringContaining("does not show this send's operation"));
  expect(error).toHaveProperty('txHash', undefined);
  expect(error).toHaveProperty('cause.message', `Privy returned ${HASH_A}`);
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
      expect(reads.getTransactionReceipt).not.toHaveBeenCalled();
    });

    it.each<{ name: string; error: unknown }>([
      { name: 'UserRejectedRequestError', error: new UserRejectedRequestError(new Error('closed')) },
      { name: 'code 4001', error: { code: 4001, message: 'closed' } },
    ])('rethrows a user cancel unchanged ($name)', async ({ error }) => {
      const { reads, sender } = setup(() => Promise.reject(error));
      expect(await failure(sender.send(TX))).toBe(error);
      expect(reads.getTransactionReceipt).not.toHaveBeenCalled();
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
      expect(reads.getTransactionReceipt).not.toHaveBeenCalled();
    });

    it('treats any other rejection as an unknown outcome', async () => {
      const cause = new Error('network');
      const { sender } = setup(() => Promise.reject(cause));
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(IndeterminateOutcomeError);
      expect(error).toHaveProperty('cause', cause);
      expect(error).toHaveProperty('txHash', undefined);
    });

    it("reads the chain of the transaction, then the receipt and the transaction of Privy's hash", async () => {
      const { reads, readsFor, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(readsFor).toHaveBeenCalledWith(BASE);
      expect(reads.getTransactionReceipt).toHaveBeenCalledExactlyOnceWith(HASH_A);
      expect(reads.getTransaction).toHaveBeenCalledExactlyOnceWith(HASH_A);
      for (const abi of [entryPoint06Abi, entryPoint07Abi, entryPoint08Abi]) {
        expect(toEventSelector(getAbiItem({ abi, name: 'UserOperationEvent' }))).toBe(TOPIC);
      }
    });
  });

  describe("reading Privy's hash", () => {
    it('polls the receipt at once and then every second until it is mined', async () => {
      const { reads, sender } = setup();
      const times: number[] = [];
      reads.getTransactionReceipt.mockImplementation(async () => {
        times.push(Date.now());
        return times.length < 3 ? null : receipt([eventLog()]);
      });
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(times).toEqual([0, 1000, 2000]);
    });

    it("matches Privy's hash in any case", async () => {
      const upper: Hash = `0x${HASH_A.slice(2).toUpperCase()}`;
      const { reads, sender } = setup(async () => upper);
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
      expect(await settle(sender.send(TX))).toBe(upper);
    });

    it.each([
      '',
      '0xabc',
      HASH_A.slice(0, -2),
    ])('ends at once, reading nothing, when Privy returns %j', async result => {
      const { reads, sender } = setup(async () => result);
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(IndeterminateOutcomeError);
      expect(error).toHaveProperty('message', expect.stringContaining('returned no transaction hash'));
      expect(error).toHaveProperty('txHash', undefined);
      expect(reads.getTransactionReceipt).not.toHaveBeenCalled();
    });

    it("gives up after 60 seconds with no txHash and Privy's hash in the message and the cause", async () => {
      const { reads, sender } = setup();
      const error = await failure(sender.send(TX));
      expectNotFound(error, undefined);
      expect(error).toHaveProperty('message', expect.stringContaining(HASH_A));
      expect(error).toHaveProperty('cause.message', expect.stringContaining(HASH_A));
      expect(reads.getTransactionReceipt).toHaveBeenCalledTimes(SPONSORED_RECEIPT_MS / SPONSORED_POLL_MS);
      expect(reads.getTransaction).not.toHaveBeenCalled();
    });

    it('gives up at the deadline when Privy returns a user operation hash', async () => {
      const { reads, sender } = setup(async () => opHashOf(NONCE));
      reads.getTransactionReceipt.mockImplementation(async hash => (hash === HASH_A ? receipt([eventLog()]) : null));
      expectNotFound(await failure(sender.send(TX)), undefined);
    });

    it('gives up at the deadline when a read never settles, leaving no timer', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockReturnValue(new Promise(() => {}));
      expectNotFound(await failure(sender.send(TX)), undefined);
      expect(reads.getTransactionReceipt).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each<{ name: string; value: unknown }>([
      { name: 'a receipt with no block number', value: { logs: [eventLog()] } },
      { name: 'a receipt with no logs array', value: { blockNumber: toHex(HEAD + 1n), logs: {} } },
      { name: 'a result that is not a record', value: '0x1' },
    ])('treats a rejected read or $name as not mined yet', async ({ value }) => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt
        .mockRejectedValueOnce(new Error('rpc'))
        .mockResolvedValueOnce(value)
        .mockResolvedValue(receipt([eventLog()]));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(reads.getTransactionReceipt).toHaveBeenCalledTimes(3);
    });

    it('retries a failed transaction read on the next poll', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
      reads.getTransaction.mockRejectedValueOnce(new Error('rpc')).mockResolvedValueOnce(undefined);
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(reads.getTransactionReceipt).toHaveBeenCalledTimes(3);
      expect(reads.getTransaction).toHaveBeenCalledTimes(3);
    });

    it('leaves no timer after a success', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
      expect(await settleWithin(sender.send(TX), 0)).toBe(HASH_A);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('leaves no timer after a failure found on chain, past a rejected read', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt
        .mockRejectedValueOnce(new Error('rpc'))
        .mockResolvedValue(receipt([eventLog({ success: false })]));
      await expect(settleWithin(sender.send(TX), SPONSORED_POLL_MS)).rejects.toBeInstanceOf(
        PrivySponsoredTransactionError,
      );
      expect(vi.getTimerCount()).toBe(0);
    });

    it('ends at once when the transaction was mined before the send', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()], HEAD));
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(IndeterminateOutcomeError);
      expect(error).toHaveProperty('message', expect.stringContaining('the hash of an earlier transaction'));
      expect(error).toHaveProperty('txHash', undefined);
      expect(reads.getTransactionReceipt).toHaveBeenCalledOnce();
      expect(reads.getTransaction).not.toHaveBeenCalled();
    });

    it('ends at once when the bundle reverted and left no logs', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue({ ...receipt([]), status: '0x0' });
      expectNoOperation(await failure(sender.send(TX)));
      expect(reads.getTransactionReceipt).toHaveBeenCalledOnce();
    });

    it('starts the 60-second wait only once Privy returns', async () => {
      const privy = Promise.withResolvers<string>();
      const { reads, sender } = setup(() => privy.promise);
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
      const result = sender.send(TX);
      await vi.advanceTimersByTimeAsync(2 * SPONSORED_RECEIPT_MS);
      expect(reads.getTransactionReceipt).not.toHaveBeenCalled();
      privy.resolve(HASH_A);
      expect(await settle(result)).toBe(HASH_A);
    });

    it('swallows reads that reject after the deadline', async () => {
      const unhandled = vi.fn();
      process.on('unhandledRejection', unhandled);
      try {
        const late: Array<(error: Error) => void> = [];
        const hang = <T>() => new Promise<T>((_, reject) => late.push(reject));
        for (const stalled of ['getTransactionReceipt', 'getTransaction'] as const) {
          const { reads, sender } = setup();
          reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
          if (stalled === 'getTransactionReceipt') reads.getTransactionReceipt.mockReturnValue(hang());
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
      reads.getTransactionReceipt.mockImplementation(async () => {
        vi.setSystemTime(Date.now() + SPONSORED_RECEIPT_MS + 1);
        return receipt([eventLog()]);
      });
      await settle(sender.send(TX)).catch(() => {});
      expect(reads.getTransaction).toHaveBeenCalled();
      expect(setTimeoutSpy.mock.calls.map(([, ms]) => ms ?? 0).filter(ms => ms < 0)).toEqual([]);
    });
  });

  describe('finding the operation in the transaction', () => {
    it('fails when the operation failed on chain', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog({ success: false })]));
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
      expect(error).toHaveProperty('txHash', HASH_A);
    });

    it.each<{ name: string; paymaster: Address; gasCost: bigint; warns: boolean }>([
      { name: "Privy's bundler paid out of band", paymaster: zeroAddress, gasCost: 0n, warns: false },
      { name: 'a paymaster paid', paymaster: PAYMASTER, gasCost: 1n, warns: false },
      { name: 'the wallet paid', paymaster: zeroAddress, gasCost: 1n, warns: true },
    ])('returns the hash and warns, naming no address or hash, only when the wallet paid ($name)', async ({
      paymaster,
      gasCost,
      warns,
    }) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog({ paymaster, gasCost })]));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(warn.mock.calls).toEqual(
        warns ? [['[wallet-sdk-react/privy] The sponsored transaction ran, but the wallet paid its gas.']] : [],
      );
      warn.mockRestore();
    });

    it("takes this send's op, and its outcome, in a bundle with another op of the wallet", async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(
        receipt([eventLog({ nonce: NONCE - 1n, success: false, userOpHash: opHashOf(NONCE - 1n) }), eventLog()]),
      );
      reads.getTransaction.mockResolvedValue(
        mined(
          bundleInput({
            ops: [
              { sender: WALLET, nonce: NONCE - 1n, callData: executeCall(OTHER_CALL) },
              { sender: WALLET, nonce: NONCE, callData: executeCall(THIS_CALL) },
            ],
          }),
        ),
      );
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });

    it("is indeterminate, with no txHash and Privy's hash in the cause, when two operations carry the call", async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog(), eventLog({ nonce: NONCE + 1n })]));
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
      expect(error).toHaveProperty('txHash', undefined);
      expect(error).toHaveProperty('cause.message', `Privy returned ${HASH_A}`);
    });

    it.each<{ name: string; log: Record<string, unknown> }>([
      { name: 'an address that is not an entry point', log: eventLog({ address: TOKEN }) },
      {
        name: 'a wrong topic',
        log: { ...eventLog(), topics: [pad('0x01', { size: 32 }), ...eventLog().topics.slice(1)] },
      },
      { name: 'another sender', log: eventLog({ sender: OTHER_USER }) },
      { name: 'a removed log', log: eventLog({ removed: true }) },
      { name: "another transaction's hash", log: eventLog({ txHash: HASH_B }) },
      { name: 'no transactionHash', log: { ...eventLog(), transactionHash: undefined } },
      { name: 'data that does not decode', log: { ...eventLog(), data: '0x' } },
    ])('ends at once when the only log has $name', async ({ log }) => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([log]));
      expectNoOperation(await failure(sender.send(TX)));
      expect(reads.getTransactionReceipt).toHaveBeenCalledOnce();
    });

    it.each([EP06, EP07, EP08, EP09])('accepts an event from entry point %s', async entryPoint => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog({ address: entryPoint })]));
      reads.getTransaction.mockResolvedValue(mined(walletBundle(THIS_CALL, entryPoint), entryPoint));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });
  });

  describe('matching by content', () => {
    it("ends when only another user's op in the bundle carries the call", async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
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
      expectNoOperation(await failure(sender.send(TX)));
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
      { name: 'v0.9 handleOps', callData: executeCall(THIS_CALL), entryPoint: EP09 },
      { name: 'mixed case', callData: executeCall(THIS_CALL), tx: mixedCaseTx, address: entryPoint07Address },
    ])('matches $name', async ({ callData, tx = TX, entryPoint = EP07, address = entryPoint }) => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog({ address })]));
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
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
      reads.getTransaction.mockResolvedValue(mined(walletBundleOf(dirty)));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });

    it.each<{ name: string; input: Hex; tx?: SponsoredTransaction }>([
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
    ])('does not match $name', async ({ input, tx = TX }) => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
      reads.getTransaction.mockResolvedValue(mined(input));
      expectNoOperation(await failure(sender.send(tx)));
    });

    const fullCall = executeCall(THIS_CALL);
    const unreadable: { name: string; input: Hex; to?: string | null }[] = [
      { name: 'a transaction sent to another contract', input: walletBundle(), to: TOKEN },
      { name: 'a transaction sent to another entry point', input: walletBundle(), to: EP06 },
      { name: 'a transaction sent to no address', input: walletBundle(), to: null },
      { name: 'an input that is not handleOps', input: fullCall },
      {
        name: "no op with the wallet's sender and the event's nonce",
        input: bundleInput({ ops: [{ sender: WALLET, nonce: NONCE + 1n, callData: fullCall }] }),
      },
      { name: 'an account layout this SDK does not know', input: walletBundleOf(queueCall(THIS_CALL)) },
      { name: 'a callData cut inside the data', input: walletBundleOf(`0x${fullCall.slice(2, -2 * 40)}`) },
      {
        name: 'an ERC-7579 single call shorter than a target and a value',
        input: walletBundleOf(encodeFunctionData({ abi: execute7579Abi, args: [mode7579('0x00'), TOKEN] })),
      },
    ];

    it.each(unreadable)("takes the wallet's only op, and its outcome, when its calls cannot be read: $name", async ({
      input,
      to,
    }) => {
      const { reads, sender } = setup();
      reads.getTransaction.mockResolvedValue(mined(input, to));
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog({ sender: OTHER_USER }), eventLog()]));
      expect(await settle(sender.send(TX))).toBe(HASH_A);

      reads.getTransactionReceipt.mockResolvedValue(
        receipt([eventLog({ success: false, userOpHash: opHashOf(NONCE + 1n) })]),
      );
      const error = await failure(sender.send(TX));
      expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
      expect(error).toHaveProperty('txHash', HASH_A);
    });

    it('refuses an op it cannot read when the wallet has another new op in the transaction', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog(), eventLog({ nonce: NONCE + 1n })]));
      const bundle = (first: Hex, second: Hex) =>
        mined(
          bundleInput({
            ops: [
              { sender: WALLET, nonce: NONCE, callData: first },
              { sender: WALLET, nonce: NONCE + 1n, callData: second },
            ],
          }),
        );
      for (const other of [queueCall(THIS_CALL), executeCall(OTHER_CALL)]) {
        reads.getTransaction.mockResolvedValue(bundle(queueCall(THIS_CALL), other));
        expectNoOperation(await failure(sender.send(TX)));
      }

      // A wrapper's calldata may describe calls it never makes, so it cannot tell the two apart.
      reads.getTransaction.mockResolvedValue({ ...bundle(fullCall, executeCall(OTHER_CALL)), to: TOKEN });
      expectNoOperation(await failure(sender.send(TX)));

      // The one whose call can be read and matches is this send's.
      reads.getTransaction.mockResolvedValue(bundle(queueCall(THIS_CALL), fullCall));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });

    it('does not settle a second send on an op it could not read', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
      reads.getTransaction.mockResolvedValue(mined(walletBundleOf(queueCall(THIS_CALL))));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expectNoOperation(await failure(sender.send(TX)));
    });

    it('takes an op it cannot read when the only other op of the wallet was settled before', async () => {
      const { reads, sender } = setup();
      reads.getTransaction.mockResolvedValue(mined(walletBundleOf(queueCall(THIS_CALL))));
      reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog()]));
      expect(await settle(sender.send(TX))).toBe(HASH_A);

      reads.getTransactionReceipt.mockResolvedValue(
        receipt([eventLog(), eventLog({ nonce: NONCE + 1n, userOpHash: opHashOf(NONCE + 1n) })]),
      );
      expect(await settle(sender.send(TX))).toBe(HASH_A);
    });
  });

  describe('repeated identical sends on one sender', () => {
    const opA = (options: { success?: boolean } = {}) => eventLog({ txHash: HASH_A, ...options });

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
    ])('does not settle a second send on the op of a first send that $name', async ({ a, first }) => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([a]));
      first(await settle(sender.send(TX)).catch((error: unknown) => error));

      // Privy names the first transaction again, and the lagging head keeps it above the second send's start.
      expectNoOperation(await failure(sender.send(TX)));
    });

    it('lets only one of two sends in flight settle on an op both read', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([opA()]));
      const gate = Promise.withResolvers<void>();
      reads.getTransaction.mockImplementation(async () => {
        await gate.promise;
        return mined(walletBundle());
      });
      const first = sender.send(TX).catch((error: unknown) => error);
      const second = sender.send(TX).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(0);
      expect(reads.getTransaction).toHaveBeenCalledTimes(2);

      gate.resolve();
      await vi.advanceTimersByTimeAsync(SPONSORED_RECEIPT_MS + SPONSORED_POLL_MS);
      const results = [await first, await second];
      expect(results.filter(result => result === HASH_A)).toHaveLength(1);
      expectNoOperation(results.find(result => result !== HASH_A));
    });

    it('takes a new op that reuses the nonce of a settled op a reorg dropped', async () => {
      const { reads, sendFn, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([opA()]));
      expect(await settle(sender.send(TX))).toBe(HASH_A);

      // The reorg dropped A; B, another op with A's nonce, carries the same call.
      sendFn.mockResolvedValue(HASH_B);
      reads.getTransactionReceipt.mockResolvedValue(
        receipt([eventLog({ txHash: HASH_B, userOpHash: opHashOf(NONCE + 100n) })]),
      );
      expect(await settle(sender.send(TX))).toBe(HASH_B);
    });

    it('does not skip an op with the same user operation hash on another chain', async () => {
      const { reads, sender } = setup();
      reads.getTransactionReceipt.mockResolvedValue(receipt([opA()]));
      expect(await settle(sender.send(TX))).toBe(HASH_A);
      expect(await settle(sender.send({ ...TX, chainId: 42_161 }))).toBe(HASH_A);
    });
  });

  it('gives code 4001 only to a user cancel', async () => {
    const cancel = new UserRejectedRequestError(new Error('closed'));
    const errors: unknown[] = [await failure(setup(() => Promise.reject(cancel)).sender.send(TX))];
    for (const send of [
      () => Promise.reject(new PrivyUnavailableError()),
      () => Promise.reject(new Error('x')),
      async () => '',
    ]) {
      errors.push(await failure(setup(send).sender.send(TX)));
    }
    const noBlock = setup();
    noBlock.reads.getBlockNumber.mockRejectedValue(new Error('rpc'));
    errors.push(await failure(noBlock.sender.send(TX)));
    const failed = setup();
    failed.reads.getTransactionReceipt.mockResolvedValue(receipt([eventLog({ success: false })]));
    errors.push(await failure(failed.sender.send(TX)));
    const noOperation = setup();
    noOperation.reads.getTransactionReceipt.mockResolvedValue(receipt([]));
    errors.push(await failure(noOperation.sender.send(TX)));
    errors.push(await failure(setup().sender.send(TX)));

    expect(errors[0]).toHaveProperty('code', 4001);
    for (const error of errors.slice(1)) expect(error).not.toHaveProperty('code', 4001);
  });
});
