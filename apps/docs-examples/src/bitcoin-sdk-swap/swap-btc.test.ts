import { ChainKeys, Sodax, SodaxError, SolverIntentStatusCode } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSwapState, type SavedSwap, sendBtc, submitSwap } from './swap-btc.js';

const BTC_TX = 'ab'.repeat(32);
const HUB_TX = `0x${'11'.repeat(32)}` as const;
const btc = { symbol: 'BTC', address: 'btc' };
const usdc = { symbol: 'USDC', address: '0xusdc' };
const intent = {
  intentId: 123_456_789_012_345_678_901n,
  creator: '0x152740b9dB0C232a2909d4BeE5Ee83F565785813',
  inputToken: '0xb66cB7D841272AF6BaA8b8119007EdEE35d2C24F',
  outputToken: '0x9Ee17486571917837210824b0d4CAdfe3B324D12',
  inputAmount: 100_000n,
  minOutputAmount: 980n,
  deadline: 10_000n,
  allowPartialFill: false,
  srcChain: 322n,
  dstChain: 30n,
  srcAddress: '0x01',
  dstAddress: '0x02',
  solver: '0x0000000000000000000000000000000000000000',
  data: '0x',
  feeAmount: 5n,
};

function setup(saved?: SavedSwap) {
  const sodax = new Sodax();
  const walletProvider = new BitcoinWalletProvider({
    type: 'PRIVATE_KEY',
    privateKey: `0x${'01'.repeat(32)}`, // throwaway key, never funded
    network: 'MAINNET',
  });
  vi.spyOn(sodax.swaps, 'getSupportedSwapTokensByChainId').mockImplementation(
    chain => [chain === ChainKeys.BITCOIN_MPC_MAINNET ? btc : usdc] as never,
  );
  vi.spyOn(sodax.swaps, 'getSwapDeadline').mockResolvedValue({ ok: true, value: 10_000n });

  // Round-trips through JSON, as localStorage and a file do.
  let entry = saved && JSON.stringify(saved);
  const store = {
    load: (): SavedSwap | undefined => (entry ? JSON.parse(entry) : undefined),
    save: (swap: SavedSwap) => {
      entry = JSON.stringify(swap);
    },
    clear: () => {
      entry = undefined;
    },
  };
  let savedAtSend: SavedSwap | undefined;
  const create = vi.spyOn(sodax.swaps, 'createIntent').mockImplementation(async () => {
    savedAtSend = store.load();
    return { ok: true, value: { tx: BTC_TX, intent, relayData: { address: '0x', payload: '0xbeef' } } } as never;
  });
  const input = { sodax, walletProvider, amount: 100_000n, recipient: '0x01', quotedUsdc: 1_000n };
  return { sodax, input, store, create, savedAtSend: () => savedAtSend };
}

const mockSubmitResponse = (body: object, status = 200) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), { status }));
const accepted = { success: true, data: { status: 'inserted', message: 'ok' } };
const createError = (context: { srcTxHash?: string }) =>
  ({ ok: false, error: new SodaxError('INTENT_CREATION_FAILED', 'x', { feature: 'swap', context }) }) as never;

afterEach(() => vi.restoreAllMocks());

describe('sendBtc', () => {
  it('saves the attempt before signing and the submission after', async () => {
    const t = setup();
    await sendBtc(t.input, t.store);
    expect(t.savedAtSend()).toEqual({});
    expect(t.create.mock.calls[0]?.[0].params).toMatchObject({ minOutputAmount: 980n, allowPartialFill: false });
    expect(t.store.load()).toMatchObject({ txHash: BTC_TX, submission: expect.any(String) });
  });

  it('never sends while a swap is saved', async () => {
    for (const saved of [{}, { txHash: BTC_TX }]) {
      const t = setup(saved);
      await expect(sendBtc(t.input, t.store)).rejects.toThrow('Finish the saved swap first');
      expect(t.create).not.toHaveBeenCalled();
    }
  });

  it('keeps the hash an uncertain broadcast reports', async () => {
    const t = setup();
    t.create.mockResolvedValueOnce(createError({ srcTxHash: BTC_TX }));
    await expect(sendBtc(t.input, t.store)).rejects.toThrow();
    expect(t.store.load()).toEqual({ txHash: BTC_TX });
    await expect(submitSwap(t.sodax, t.store)).rejects.toThrow('may have been sent');
  });

  it('clears the attempt when nothing was sent', async () => {
    const t = setup();
    t.create.mockResolvedValueOnce(createError({}));
    await expect(sendBtc(t.input, t.store)).rejects.toThrow();
    expect(t.store.load()).toBeUndefined();
  });
});

describe('submitSwap', () => {
  it('sends the saved intent with exact decimal amounts, and the same body on a repeat', async () => {
    const t = setup();
    await sendBtc(t.input, t.store);
    const fetch = mockSubmitResponse(accepted);
    await expect(submitSwap(t.sodax, t.store)).resolves.toBe(BTC_TX);
    await expect(submitSwap(t.sodax, t.store)).resolves.toBe(BTC_TX);

    const bodies = fetch.mock.calls.map(call => String(call[1]?.body));
    expect(bodies[1]).toBe(bodies[0]);
    const { feeAmount: _, ...sent } = intent;
    expect(JSON.parse(bodies[0] ?? '')).toEqual({
      txHash: BTC_TX,
      srcChainKey: ChainKeys.BITCOIN_MPC_MAINNET,
      walletAddress: await t.input.walletProvider.getWalletAddress(),
      relayData: '0xbeef',
      intent: {
        ...sent,
        intentId: '123456789012345678901',
        inputAmount: '100000',
        minOutputAmount: '980',
        deadline: '10000',
        srcChain: '322',
        dstChain: '30',
      },
    });
  });

  it('keeps the saved swap when the server does not accept it', async () => {
    const t = setup();
    await sendBtc(t.input, t.store);
    const saved = t.store.load();
    mockSubmitResponse({ success: false, data: { status: 'inserted', message: 'not accepted' } });
    await expect(submitSwap(t.sodax, t.store)).rejects.toThrow('not accepted');
    expect(t.store.load()).toEqual(saved);
  });

  it('refuses a swap that was interrupted while signing', async () => {
    const t = setup({});
    await expect(submitSwap(t.sodax, t.store)).rejects.toThrow('Interrupted');
  });
});

describe('getSwapState', () => {
  it('reads the state, and treats an unreadable status as pending', async () => {
    const { sodax } = setup();
    const status = vi.spyOn(sodax.swaps, 'getDetailedStatus').mockResolvedValue({
      ok: true,
      value: { source: 'solver', dstTxHash: HUB_TX, data: { status: SolverIntentStatusCode.SOLVED } },
    });
    await expect(getSwapState(sodax, BTC_TX)).resolves.toBe('solved');
    status.mockResolvedValue({ ok: false, error: new Error('down') } as never);
    await expect(getSwapState(sodax, BTC_TX)).resolves.toBe('pending');
  });
});
