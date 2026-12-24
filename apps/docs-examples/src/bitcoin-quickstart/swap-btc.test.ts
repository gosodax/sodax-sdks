import { ChainKeys, Sodax, SodaxError, SolverIntentStatusCode } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SavedSwap, swapBtcToUsdc } from './swap-btc.js';

const BTC_TX = 'ab'.repeat(32);
const HUB_TX = `0x${'11'.repeat(32)}` as const;
const DEADLINE = 10_000n;
const btc = { symbol: 'BTC', address: 'btc' };
const usdc = { symbol: 'USDC', address: '0xusdc' };

function setup({ saved, now = 1n }: { saved?: SavedSwap; now?: bigint } = {}) {
  const sodax = new Sodax();
  const walletProvider = new BitcoinWalletProvider({
    type: 'PRIVATE_KEY',
    privateKey: `0x${'01'.repeat(32)}`, // throwaway key, never funded
    network: 'MAINNET',
  });
  const { swaps, spoke } = sodax;

  vi.spyOn(swaps, 'getSupportedSwapTokensByChainId').mockImplementation(
    chain => [chain === ChainKeys.BITCOIN_MPC_MAINNET ? btc : usdc] as never,
  );
  vi.spyOn(swaps, 'getSwapDeadline').mockResolvedValue({ ok: true, value: DEADLINE });
  vi.spyOn(sodax.hubProvider.publicClient, 'getBlock').mockResolvedValue({ timestamp: now } as never);
  const settle = vi
    .spyOn(spoke, 'settle')
    .mockResolvedValue({ ok: true, value: { srcChainTxHash: BTC_TX, dstChainTxHash: HUB_TX } } as never);
  const post = vi.spyOn(swaps, 'postExecution').mockResolvedValue({ ok: true, value: {} } as never);
  const solver = (status: SolverIntentStatusCode) =>
    ({ ok: true, value: { source: 'solver', dstTxHash: HUB_TX, data: { status } } }) as never;
  const status = vi
    .spyOn(swaps, 'getDetailedStatus')
    .mockResolvedValue(solver(SolverIntentStatusCode.SOLVED))
    .mockResolvedValueOnce(solver(SolverIntentStatusCode.STARTED_NOT_FINISHED));

  let entry = saved;
  const store = {
    load: () => entry,
    save: (swap: SavedSwap) => {
      entry = swap;
    },
    clear: () => {
      entry = undefined;
    },
  };
  // Records what was already saved when the deposit went out.
  let savedAtSend: SavedSwap | undefined;
  const create = vi.spyOn(swaps, 'createIntent').mockImplementation(async () => {
    savedAtSend = entry;
    return { ok: true, value: { tx: BTC_TX } } as never;
  });
  const input = { sodax, walletProvider, amount: 100_000n, recipient: '0x01', quotedUsdc: 1_000n };
  return { input, store, create, settle, post, status, solver, savedAtSend: () => savedAtSend };
}

const createError = (context: { srcTxHash?: string }) =>
  ({ ok: false, error: new SodaxError('INTENT_CREATION_FAILED', 'x', { feature: 'swap', context }) }) as never;

afterEach(() => vi.restoreAllMocks());

describe('swapBtcToUsdc', () => {
  it('saves the attempt before signing, then settles, notifies the solver and clears it once solved', async () => {
    const t = setup();
    await expect(swapBtcToUsdc(t.input, t.store)).resolves.toBe('solved');

    expect(t.savedAtSend()).toEqual({ deadline: '10000' });
    expect(t.create.mock.calls[0]?.[0].params).toMatchObject({ minOutputAmount: 980n, allowPartialFill: false });
    expect(t.settle.mock.calls[0]?.[0]).toMatchObject({ tx: BTC_TX, direction: 'inbound' });
    expect(t.post).toHaveBeenCalledWith({ intent_tx_hash: HUB_TX });
    expect(t.store.load()).toBeUndefined();
  });

  it('does not start without a quote', async () => {
    const t = setup();
    await expect(swapBtcToUsdc({ ...t.input, quotedUsdc: undefined }, t.store)).rejects.toThrow('Get a quote first');
    expect(t.create).not.toHaveBeenCalled();
    expect(t.store.load()).toBeUndefined();
  });

  it('resumes a saved swap without a quote and without sending BTC again', async () => {
    const t = setup({ saved: { deadline: '10000', txHash: BTC_TX } });
    await expect(swapBtcToUsdc({ ...t.input, quotedUsdc: undefined }, t.store)).resolves.toBe('solved');
    expect(t.create).not.toHaveBeenCalled();
  });

  it('keeps the hash of a failed settlement, so the next call resumes it', async () => {
    const t = setup();
    t.settle.mockResolvedValueOnce({ ok: false, error: { phase: 'relay', cause: new Error('timeout') } });
    await expect(swapBtcToUsdc(t.input, t.store)).rejects.toThrow('timeout');
    expect(t.store.load()).toEqual({ deadline: '10000', txHash: BTC_TX });

    await expect(swapBtcToUsdc(t.input, t.store)).resolves.toBe('solved');
    expect(t.create).toHaveBeenCalledOnce();
  });

  it('continues with the hash an uncertain broadcast reports', async () => {
    const t = setup();
    t.create.mockResolvedValueOnce(createError({ srcTxHash: BTC_TX }));
    await expect(swapBtcToUsdc(t.input, t.store)).resolves.toBe('solved');
    expect(t.settle.mock.calls[0]?.[0]).toMatchObject({ tx: BTC_TX });
  });

  it('clears the attempt when nothing was sent', async () => {
    const t = setup();
    t.create.mockResolvedValueOnce(createError({}));
    await expect(swapBtcToUsdc(t.input, t.store)).rejects.toThrow();
    expect(t.store.load()).toBeUndefined();
  });

  it('refuses to send again after an interruption while signing', async () => {
    const t = setup({ saved: { deadline: '10000' } });
    await expect(swapBtcToUsdc(t.input, t.store)).rejects.toThrow('Interrupted');
    expect(t.create).not.toHaveBeenCalled();
  });

  it('does not notify the solver past the deadline, and keeps a failed swap for its refund', async () => {
    const t = setup({ saved: { deadline: '10000', txHash: BTC_TX }, now: DEADLINE });
    t.status.mockReset();
    t.status
      .mockResolvedValue(t.solver(SolverIntentStatusCode.FAILED))
      .mockResolvedValueOnce(t.solver(SolverIntentStatusCode.NOT_STARTED_YET));
    await expect(swapBtcToUsdc(t.input, t.store)).resolves.toBe('failed');
    expect(t.post).not.toHaveBeenCalled();
    expect(t.store.load()).toBeDefined();
  });
});
