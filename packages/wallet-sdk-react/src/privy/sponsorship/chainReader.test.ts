import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Chain, createPublicClient, type Hash, pad, type Transport } from 'viem';
import { base, sonic } from 'viem/chains';
import { createChainReader } from './chainReader.js';

const rpc = vi.hoisted(() => ({
  answer: vi.fn<(args: { method: string; params?: unknown }) => unknown>(),
  /** The RPC's eth_chainId answer; the client's own chain by default. */
  chainId: vi.fn<(clientChainId: number) => unknown>(id => `0x${id.toString(16)}`),
}));

vi.mock('viem', async importOriginal => ({
  ...(await importOriginal<typeof import('viem')>()),
  createPublicClient: vi.fn(({ chain }: { chain: { id: number } }) => ({
    request: async (args: { method: string; params?: unknown }) =>
      args.method === 'eth_chainId' ? rpc.chainId(chain.id) : rpc.answer(args),
  })),
}));

const BASE_URL = 'https://base.example';
const HASH: Hash = pad('0xaa', { size: 32 });
const TO = '0x0000000071727de22e5e9d8baf0edac6f37da032';

afterEach(() => {
  vi.clearAllMocks();
  rpc.answer.mockReset();
  rpc.chainId.mockReset().mockImplementation(id => `0x${id.toString(16)}`);
});

/** The URL of the http transport handed to the nth `createPublicClient` call. */
function urlOf(call: number): unknown {
  const [options] = vi.mocked(createPublicClient).mock.calls[call] ?? [];
  const { chain, transport } = options as { chain: Chain; transport: Transport }; // test double: the mock drops the generic shape
  return transport({ chain }).value?.url;
}

describe('createChainReader', () => {
  it("reads a chain through its configured URL, else the chain's default", async () => {
    const reads = createChainReader({ [base.id]: BASE_URL });
    rpc.answer.mockResolvedValue('0x1');

    await reads(base.id).getBlockNumber();
    await reads(sonic.id).getBlockNumber();

    expect(urlOf(0)).toBe(BASE_URL);
    expect(urlOf(1)).toBe(sonic.rpcUrls.default.http[0]);
  });

  it('creates one client per chain', async () => {
    const reads = createChainReader({});
    rpc.answer.mockResolvedValue('0x1');

    await reads(base.id).getBlockNumber();
    await reads(base.id).getBlockNumber();
    expect(createPublicClient).toHaveBeenCalledOnce();

    await reads(sonic.id).getBlockNumber();
    expect(createPublicClient).toHaveBeenCalledTimes(2);
  });

  it('rejects every read for a chain the SDK does not carry', async () => {
    const reads = createChainReader({})(999_999);
    const message = 'No EVM chain 999999 in this SDK.';

    await expect(reads.getBlockNumber()).rejects.toThrow(message);
    await expect(reads.getLogs({ address: [], topics: [], fromBlock: 0n })).rejects.toThrow(message);
    await expect(reads.getTransaction(HASH)).rejects.toThrow(message);
    expect(createPublicClient).not.toHaveBeenCalled();
  });

  it('reads the block number raw on every call, with no cache', async () => {
    const reads = createChainReader({})(base.id);
    rpc.answer.mockResolvedValue('0x64');

    expect(await reads.getBlockNumber()).toBe(100n);
    expect(await reads.getBlockNumber()).toBe(100n);
    expect(rpc.answer.mock.calls).toEqual([[{ method: 'eth_blockNumber' }], [{ method: 'eth_blockNumber' }]]);
  });

  it('asks for logs from the given block to latest and returns them unchanged', async () => {
    const reads = createChainReader({})(base.id);
    const address = ['0x0000000071727de22e5e9d8baf0edac6f37da032'] as const;
    const topics = [HASH, null] as const;
    const logs = [{ anything: 'as the RPC sent it' }];
    rpc.answer.mockResolvedValue(logs);

    const result = await reads.getLogs({ address, topics, fromBlock: 101n });

    expect(rpc.answer.mock.calls).toEqual([
      [{ method: 'eth_getLogs', params: [{ address, topics, fromBlock: '0x65', toBlock: 'latest' }] }],
    ]);
    expect(result).toBe(logs);
  });

  // The event already places the transaction in a block, so its hash and block number are not read.
  it("returns a transaction's `to` and hex input", async () => {
    const reads = createChainReader({})(base.id);
    rpc.answer.mockResolvedValueOnce({ to: TO, input: '0xabcd' });

    expect(await reads.getTransaction(HASH)).toStrictEqual({ to: TO, input: '0xabcd' });
    expect(rpc.answer).toHaveBeenCalledWith({ method: 'eth_getTransactionByHash', params: [HASH] });

    rpc.answer.mockResolvedValueOnce({ to: null, input: '0x' });
    expect(await reads.getTransaction(HASH)).toStrictEqual({ to: null, input: '0x' });
  });

  it('checks once that the RPC serves the chain', async () => {
    const reads = createChainReader({});
    rpc.answer.mockResolvedValue('0x1');

    await reads(base.id).getBlockNumber();
    await reads(base.id).getLogs({ address: [], topics: [], fromBlock: 0n });

    expect(rpc.chainId).toHaveBeenCalledOnce();
  });

  it('rejects every read, before sending it, when the RPC serves another chain', async () => {
    const reads = createChainReader({ [base.id]: 'https://wrong.example' })(base.id);
    rpc.chainId.mockReturnValue('0x1');
    const message = `The RPC for chain ${base.id} serves chain 0x1.`;

    await expect(reads.getBlockNumber()).rejects.toThrow(message);
    await expect(reads.getLogs({ address: [], topics: [], fromBlock: 0n })).rejects.toThrow(message);
    await expect(reads.getTransaction(HASH)).rejects.toThrow(message);
    expect(rpc.chainId).toHaveBeenCalledOnce();
    expect(rpc.answer).not.toHaveBeenCalled();
  });

  it('asks for the chain again after a failed read', async () => {
    const reads = createChainReader({})(base.id);
    rpc.chainId.mockRejectedValueOnce(new Error('rpc down'));
    rpc.answer.mockResolvedValue('0x64');

    await expect(reads.getBlockNumber()).rejects.toThrow('rpc down');
    expect(await reads.getBlockNumber()).toBe(100n);
    expect(rpc.chainId).toHaveBeenCalledTimes(2);
  });

  it.each<{ name: string; transaction: unknown }>([
    { name: 'a missing transaction', transaction: null },
    { name: 'no input', transaction: { to: TO } },
    { name: 'an input that is not hex', transaction: { to: TO, input: 'not hex' } },
    { name: 'no `to`', transaction: { input: '0xabcd' } },
    { name: 'a `to` that is not an address', transaction: { to: '0x1234', input: '0xabcd' } },
  ])('returns undefined for $name', async ({ transaction }) => {
    const reads = createChainReader({})(base.id);
    rpc.answer.mockResolvedValueOnce(transaction);
    expect(await reads.getTransaction(HASH)).toBeUndefined();
  });
});
