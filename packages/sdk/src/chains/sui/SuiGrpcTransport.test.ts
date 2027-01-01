import { bcs } from '@mysten/sui/bcs';
import { Transaction } from '@mysten/sui/transactions';
import { ChainKeys, spokeChainConfig } from '@sodax/types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SuiGrpcTransport } from './SuiGrpcTransport.js';

const suiConfig = spokeChainConfig[ChainKeys.SUI_MAINNET];
const SUI_BNUSD = suiConfig.bnUSD;
const SUI_ASSET_MGR_CONFIG_ID = suiConfig.addresses.assetManagerConfigId;
const OWNER = `0x${'11'.repeat(32)}`;
const TX_DIGEST = '7g6sQdY5RrZ4kRzBz7VLgY3qX2vN6Y4mT8L1J5K9A2Bx';

const transport = new SuiGrpcTransport(suiConfig.grpc_url);
// The tests spy on the core methods of the private client. The value type has to be callable —
// vitest 4's `spyOn` resolves to `never` for a key whose type is not a function.
type Core = Record<string, (...args: never[]) => Promise<unknown>>;
const { core } = (await transport['loadClient']()) as unknown as { core: Core };

// A locally-buildable transaction — nothing here touches the network.
const makeTx = (sender?: string): Transaction => {
  const tx = new Transaction();
  if (sender) tx.setSender(sender);
  return tx;
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SuiGrpcTransport client loading', () => {
  afterEach(() => {
    vi.doUnmock('@mysten/sui/grpc');
    vi.resetModules();
  });

  it('loads the client with the first read, once for reads that arrive together', async () => {
    const created: unknown[] = [];
    const listCoins = vi.fn(async () => ({ objects: [], hasNextPage: false, cursor: null }));
    vi.doMock('@mysten/sui/grpc', () => ({
      SuiGrpcClient: class {
        readonly core = { listCoins };
        constructor(options: unknown) {
          created.push(options);
        }
      },
    }));
    const lazy = new SuiGrpcTransport('https://sui.example');
    expect(created).toEqual([]);

    await Promise.all([lazy.getCoins(OWNER, SUI_BNUSD), lazy.getCoins(OWNER, SUI_BNUSD)]);

    expect(created).toEqual([{ network: 'mainnet', baseUrl: 'https://sui.example' }]);
    expect(listCoins).toHaveBeenCalledTimes(2);
  });

  it('SuiGrpcTransport.client is a cache: the next read makes it again when loading it failed', async () => {
    const listCoins = vi.fn(async () => ({ objects: [], hasNextPage: false, cursor: null }));
    let fails = true;
    vi.doMock('@mysten/sui/grpc', () => ({
      SuiGrpcClient: class {
        readonly core = { listCoins };
        constructor() {
          if (fails) throw new Error('chunk not loaded');
        }
      },
    }));
    const lazy = new SuiGrpcTransport('https://sui.example');
    await expect(lazy.getCoins(OWNER, SUI_BNUSD)).rejects.toThrow('chunk not loaded');

    fails = false;
    await expect(lazy.getCoins(OWNER, SUI_BNUSD)).resolves.toMatchObject({ data: [] });
  });

  it('polls for a receipt only for the time that loading the client left', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const waitForTransaction = vi.fn(async () => ({ Transaction: { digest: TX_DIGEST } }));
    vi.doMock('@mysten/sui/grpc', () => {
      vi.setSystemTime(Date.now() + 4_000);
      return {
        SuiGrpcClient: class {
          readonly core = { waitForTransaction };
        },
      };
    });
    const lazy = new SuiGrpcTransport('https://sui.example');

    await lazy.waitForTransaction({ digest: TX_DIGEST, timeoutMs: 15_000, pollingIntervalMs: 500 });

    // No `signal`: @mysten/sui would join it with `AbortSignal.any`, which older browsers lack.
    expect(waitForTransaction).toHaveBeenCalledWith({
      digest: TX_DIGEST,
      include: { effects: true },
      timeout: 11_000,
      pollSchedule: [0, 500],
    });
  });

  it('keeps waiting for a receipt when loading the client fails, and ends as a timeout, never as another error', async () => {
    const waitForTransaction = vi.fn(async () => ({ Transaction: { digest: TX_DIGEST } }));
    let failures = 2;
    vi.doMock('@mysten/sui/grpc', () => ({
      SuiGrpcClient: class {
        readonly core = { waitForTransaction };
        constructor() {
          if (failures-- > 0) throw new Error('chunk not loaded');
        }
      },
    }));
    const wait = { digest: TX_DIGEST, pollingIntervalMs: 1 };
    const recovers = new SuiGrpcTransport('https://sui.example');
    await expect(recovers.waitForTransaction({ ...wait, timeoutMs: 15_000 })).resolves.toMatchObject({
      digest: TX_DIGEST,
    });

    failures = Number.POSITIVE_INFINITY;
    const neverLoads = new SuiGrpcTransport('https://sui.example');
    await expect(neverLoads.waitForTransaction({ ...wait, timeoutMs: 20 })).rejects.toMatchObject({
      name: 'TimeoutError',
    });
  });

  it('ends the reads that have a time limit when the client never finishes loading', async () => {
    vi.doMock('@mysten/sui/grpc', () => new Promise(() => {}));
    const { timeout } = AbortSignal;
    const limits = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout.call(AbortSignal, 5));
    const stalled = new SuiGrpcTransport('https://sui.example');

    await expect(
      stalled.waitForTransaction({ digest: TX_DIGEST, timeoutMs: 15_000, pollingIntervalMs: 500 }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
    await expect(stalled.fetchLatestPackageId(SUI_ASSET_MGR_CONFIG_ID)).rejects.toMatchObject({
      message: 'Failed to fetch asset manager id',
      cause: { name: 'TimeoutError' },
    });
    expect(limits.mock.calls).toEqual([[15_000], [10_000]]);
  });
});

describe('SuiGrpcTransport.getCoins', () => {
  it('maps a ListCoinsResponse onto SuiPaginatedCoins, with a default or explicit limit', async () => {
    const spy = vi.spyOn(core, 'listCoins').mockResolvedValueOnce({
      objects: [
        {
          objectId: '0xc1',
          version: '7',
          digest: 'deadbeef',
          owner: { $kind: 'AddressOwner', AddressOwner: OWNER },
          type: `0x2::coin::Coin<${SUI_BNUSD}>`,
          balance: '100',
        },
      ],
      hasNextPage: true,
      cursor: 'next-page',
    } as never);

    await expect(transport.getCoins(OWNER, SUI_BNUSD)).resolves.toEqual({
      // `coinType` echoes the requested filter — gRPC reports the full `0x2::coin::Coin<T>` tag.
      data: [{ balance: '100', coinObjectId: '0xc1', coinType: SUI_BNUSD, digest: 'deadbeef', version: '7' }],
      hasNextPage: true,
      nextCursor: 'next-page',
    });
    expect(spy).toHaveBeenCalledWith({ owner: OWNER, coinType: SUI_BNUSD, limit: 10 });

    spy.mockResolvedValueOnce({ objects: [], hasNextPage: false, cursor: null } as never);
    await transport.getCoins(OWNER, SUI_BNUSD, 3);

    expect(spy).toHaveBeenCalledWith({ owner: OWNER, coinType: SUI_BNUSD, limit: 3 });
  });
});

describe('SuiGrpcTransport.simulate', () => {
  const commandResult = (value: bigint) => ({
    $kind: 'Transaction',
    Transaction: { digest: TX_DIGEST },
    commandResults: [{ returnValues: [{ bcs: bcs.U64.serialize(value).toBytes() }], mutatedReferences: [] }],
  });

  it('returns BCS bytes as a number[] with an empty type tag, simulating with checks off and the sender set', async () => {
    const spy = vi.spyOn(core, 'simulateTransaction').mockResolvedValueOnce(commandResult(7_500n) as never);
    const tx = makeTx();

    const result = await transport.simulate(tx, OWNER);

    expect(result.returnValues).toHaveLength(1);
    const [bytes, typeTag] = result.returnValues?.[0] ?? [];
    expect(bcs.U64.parse(Uint8Array.from(bytes ?? []))).toBe('7500');
    expect(typeTag).toBe('');
    // Checks off so public non-entry Move functions can be inspected.
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ checksEnabled: false }));
    // simulateTransaction reads the sender off the tx, not a param.
    expect(tx.getData().sender).toBe(OWNER);
  });

  it('leaves an already-set sender alone', async () => {
    vi.spyOn(core, 'simulateTransaction').mockResolvedValueOnce(commandResult(1n) as never);
    const preset = `0x${'22'.repeat(32)}`;
    const tx = makeTx(preset);

    await transport.simulate(tx, OWNER);

    expect(tx.getData().sender).toBe(preset);
  });

  it('rebuilds a transaction that only exposes toJSON() — the SuiTransport contract guarantees nothing more', async () => {
    const spy = vi.spyOn(core, 'simulateTransaction').mockResolvedValueOnce(commandResult(1n) as never);
    const json = await makeTx().toJSON();

    await transport.simulate({ toJSON: () => Promise.resolve(json) }, OWNER);

    const { transaction } = (spy.mock.calls[0]?.[0] ?? {}) as unknown as { transaction: Transaction };
    expect(transaction).toBeInstanceOf(Transaction);
    expect(transaction.getData().sender).toBe(OWNER);
  });

  it('throws when the simulation produced no command results', async () => {
    vi.spyOn(core, 'simulateTransaction').mockResolvedValueOnce({
      $kind: 'Transaction',
      Transaction: { digest: TX_DIGEST },
      commandResults: [],
    } as never);

    await expect(transport.simulate(makeTx(OWNER), OWNER)).rejects.toThrow(/transaction didn't return any values/);
  });
});

describe('SuiGrpcTransport.estimateGas', () => {
  const gasUsed = {
    computationCost: '1000',
    storageCost: '2000',
    storageRebate: '500',
    nonRefundableStorageFee: '100',
  };

  it('returns the gas summary unchanged, off a failed transaction too — a reverted tx still reports gas', async () => {
    const spy = vi
      .spyOn(core, 'simulateTransaction')
      .mockResolvedValueOnce({
        $kind: 'Transaction',
        Transaction: { digest: TX_DIGEST, effects: { gasUsed } },
      } as never)
      .mockResolvedValueOnce({
        $kind: 'FailedTransaction',
        FailedTransaction: { digest: TX_DIGEST, effects: { gasUsed } },
      } as never);

    // GasCostSummary already matches SuiGasEstimate.
    await expect(transport.estimateGas(makeTx(OWNER), OWNER)).resolves.toEqual(gasUsed);
    // Unlike `simulate`, gas estimation keeps validation on for dry-run parity.
    expect(spy).toHaveBeenCalledWith(expect.not.objectContaining({ checksEnabled: false }));
    await expect(transport.estimateGas(makeTx(OWNER), OWNER)).resolves.toEqual(gasUsed);
  });

  it('throws when the simulation returned no effects', async () => {
    vi.spyOn(core, 'simulateTransaction').mockResolvedValueOnce({
      $kind: 'Transaction',
      Transaction: { digest: TX_DIGEST },
    } as never);

    await expect(transport.estimateGas(makeTx(OWNER), OWNER)).rejects.toThrow(
      'Transaction simulation returned no effects',
    );
  });
});

describe('SuiGrpcTransport.fetchLatestPackageId', () => {
  const objectWithJson = (json: unknown) => ({ object: { objectId: SUI_ASSET_MGR_CONFIG_ID, json } });
  const PKG = 'af63819d3ad01f93eb0a17b18077b8ef59ab657f0486c23ed384d38b38d9b54c';

  it('reads latest_package_id out of the object JSON, bounding the read with a live timeout signal', async () => {
    let seen: AbortSignal | undefined;
    vi.spyOn(core, 'getObject').mockImplementationOnce((async (options: { signal?: AbortSignal }) => {
      seen = options.signal;
      return objectWithJson({ latest_package_id: PKG });
    }) as never);

    await expect(transport.fetchLatestPackageId(SUI_ASSET_MGR_CONFIG_ID)).resolves.toBe(PKG);

    // No signal, or one that already fired, would let a hung node stall every caller sharing the read.
    expect(seen).toBeInstanceOf(AbortSignal);
    expect(seen?.aborted).toBe(false);
  });

  it('throws when getObject rejects, keeping the transport error as cause', async () => {
    const transportError = new Error('not found');
    vi.spyOn(core, 'getObject').mockRejectedValueOnce(transportError);

    // The cause is the only place the gRPC status survives — the wrapper message is fixed.
    await expect(transport.fetchLatestPackageId(SUI_ASSET_MGR_CONFIG_ID)).rejects.toThrow(
      expect.objectContaining({ message: 'Failed to fetch asset manager id', cause: transportError }),
    );
  });

  it('throws on a response without a Move object or without a string latest_package_id', async () => {
    const rows = [
      { label: 'no object', response: {}, error: 'Asset manager id not found (no data)' },
      {
        label: 'no JSON payload',
        response: objectWithJson(null),
        error: 'Asset manager id not found (not a move object)',
      },
      { label: 'id missing', response: objectWithJson({}), error: 'Asset manager id not found (no latest package id)' },
      {
        label: 'id empty',
        response: objectWithJson({ latest_package_id: '' }),
        error: 'Asset manager id not found (no latest package id)',
      },
      {
        label: 'id not a string',
        response: objectWithJson({ latest_package_id: 12345 }),
        error: 'Asset manager id invalid (latest package id is not a string)',
      },
    ];
    const getObject = vi.spyOn(core, 'getObject');

    for (const { label, response, error } of rows) {
      getObject.mockResolvedValueOnce(response as never);
      await expect(transport.fetchLatestPackageId(SUI_ASSET_MGR_CONFIG_ID), label).rejects.toThrow(error);
    }
  });
});

describe('SuiGrpcTransport.waitForTransaction', () => {
  const executed = (overrides: Record<string, unknown> = {}) => ({
    $kind: 'Transaction',
    Transaction: {
      digest: TX_DIGEST,
      epoch: '1215',
      effects: {
        status: { success: true, error: null },
        gasUsed: {
          computationCost: '1000',
          storageCost: '2000',
          storageRebate: '500',
          nonRefundableStorageFee: '100',
        },
        transactionDigest: TX_DIGEST,
        gasObject: {
          objectId: '0xg1',
          outputVersion: '9',
          outputDigest: 'gasdigest',
          outputOwner: { $kind: 'AddressOwner', AddressOwner: OWNER },
        },
        dependencies: [],
        eventsDigest: null,
        ...overrides,
      },
    },
  });

  it('translates a successful result into a SuiRawTransactionReceipt, polling on a two-step schedule', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const spy = vi.spyOn(core, 'waitForTransaction').mockResolvedValueOnce(executed() as never);

    const receipt = await transport.waitForTransaction({
      digest: TX_DIGEST,
      timeoutMs: 15_000,
      pollingIntervalMs: 500,
    });

    expect(receipt.digest).toBe(TX_DIGEST);
    expect(receipt.effects?.status).toEqual({ status: 'success' });
    expect(receipt.effects?.executedEpoch).toBe('1215');
    expect(receipt.effects?.gasObject).toEqual({
      owner: { AddressOwner: OWNER },
      reference: { objectId: '0xg1', version: '9', digest: 'gasdigest' },
    });
    expect(spy).toHaveBeenCalledWith({
      digest: TX_DIGEST,
      include: { effects: true },
      timeout: 15_000,
      pollSchedule: [0, 500],
    });

    // The poll interval is floored at 1ms so a 0 can never busy-loop.
    spy.mockResolvedValueOnce(executed() as never);
    await transport.waitForTransaction({ digest: TX_DIGEST, timeoutMs: 15_000, pollingIntervalMs: 0 });
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ pollSchedule: [0, 1] }));
  });

  it('carries the abort message through on a failed transaction', async () => {
    vi.spyOn(core, 'waitForTransaction').mockResolvedValueOnce({
      $kind: 'FailedTransaction',
      FailedTransaction: {
        ...executed().Transaction,
        effects: {
          ...executed().Transaction.effects,
          status: { success: false, error: { message: 'MoveAbort' } },
        },
      },
    } as never);

    const receipt = await transport.waitForTransaction({
      digest: TX_DIGEST,
      timeoutMs: 15_000,
      pollingIntervalMs: 500,
    });

    expect(receipt.effects?.status).toEqual({ status: 'failure', error: 'MoveAbort' });
  });
});
