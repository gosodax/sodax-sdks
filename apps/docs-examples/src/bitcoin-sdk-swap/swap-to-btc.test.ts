import { ChainKeys, type IEvmWalletProvider, Sodax, SodaxError } from '@sodax/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finishSwap } from './finish-swap.js';
import { submitSwap } from './swap-btc.js';
import { type SavedUsdcSwap, sendUsdcForBtc } from './swap-to-btc.js';

const USDC_TX = `0x${'22'.repeat(32)}` as const;
const HUB_TX = `0x${'11'.repeat(32)}` as const;
const BITCOIN_ADDRESS = 'bc1q0xcqpzrky6eff2g52qdye53xkk9jxkvrh6yhyw';
const intent = { intentId: 123_456_789_012_345_678_901n, inputAmount: 100_000_000n };

function setup({ allowed = true, saved }: { allowed?: boolean; saved?: SavedUsdcSwap } = {}) {
  const sodax = new Sodax();
  const steps: string[] = [];
  const waitForTransactionReceipt = vi.fn(async () => {
    steps.push('approval mined');
    return { status: 'success' } as never;
  });
  const walletProvider = {
    chainType: 'EVM',
    getWalletAddress: async () => '0x152740b9dB0C232a2909d4BeE5Ee83F565785813',
    sendTransaction: vi.fn(),
    waitForTransactionReceipt,
  } satisfies IEvmWalletProvider;
  vi.spyOn(sodax.swaps, 'getSupportedSwapTokensByChainId').mockImplementation(
    chain => [chain === ChainKeys.BASE_MAINNET ? { symbol: 'USDC', address: '0xusdc' } : { symbol: 'BTC' }] as never,
  );
  const deadline = vi
    .spyOn(sodax.api.swaps, 'getDeadline')
    .mockResolvedValue({ ok: true, value: { deadline: '10000' } });
  vi.spyOn(sodax.swaps, 'isAllowanceValid').mockResolvedValue({ ok: true, value: allowed });
  vi.spyOn(sodax.swaps, 'approve').mockImplementation(async () => {
    steps.push('approve');
    return { ok: true, value: USDC_TX } as never;
  });
  const create = vi.spyOn(sodax.swaps, 'createIntent').mockImplementation(async () => {
    steps.push('send');
    return { ok: true, value: { tx: USDC_TX, intent, relayData: { address: '0x', payload: '0xbeef' } } } as never;
  });

  let entry = saved;
  const store = {
    load: () => entry,
    save: (swap: SavedUsdcSwap) => {
      entry = swap;
    },
    clear: () => {
      entry = undefined;
    },
  };
  const input = { sodax, walletProvider, amount: 100_000_000n, recipient: BITCOIN_ADDRESS, quotedSats: 1_000n };
  return { sodax, input, store, create, deadline, steps };
}

afterEach(() => vi.restoreAllMocks());

describe('sendUsdcForBtc', () => {
  it('approves, waits, sends, and saves a swap that submitSwap takes', async () => {
    const t = setup({ allowed: false });
    await sendUsdcForBtc(t.input, t.store);
    expect(t.steps).toEqual(['approve', 'approval mined', 'send']);
    expect(t.create.mock.calls[0]?.[0].params).toMatchObject({
      dstChainKey: ChainKeys.BITCOIN_MPC_MAINNET,
      dstAddress: BITCOIN_ADDRESS,
      minOutputAmount: 980n,
      deadline: 10_000n,
      allowPartialFill: false,
    });
    expect(t.deadline).toHaveBeenCalledWith({ offsetSeconds: 1_800 });

    const body = { success: true, data: { status: 'inserted', message: 'ok' } };
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body)));
    const saved = t.store.load();
    expect(saved?.txHash).toBe(USDC_TX);
    if (saved?.submission) await submitSwap(t.sodax, saved.submission);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      txHash: USDC_TX,
      srcChainKey: ChainKeys.BASE_MAINNET,
      intent: { intentId: '123456789012345678901', inputAmount: '100000000' },
      relayData: '0xbeef',
    });
  });

  it('skips the approval when the allowance is enough', async () => {
    const t = setup();
    await sendUsdcForBtc(t.input, t.store);
    expect(t.steps).toEqual(['send']);
  });

  it('stops without an API key, before the approval', async () => {
    const t = setup({ allowed: false });
    t.deadline.mockResolvedValueOnce({ ok: false, error: new Error('401') });
    await expect(sendUsdcForBtc(t.input, t.store)).rejects.toThrow('401');
    expect(t.steps).toEqual([]);
    expect(t.store.load()).toBeUndefined();
  });

  it('never sends while a swap is saved', async () => {
    const t = setup({ saved: {} });
    await expect(sendUsdcForBtc(t.input, t.store)).rejects.toThrow('Finish the saved swap first');
    expect(t.create).not.toHaveBeenCalled();
  });

  it('pays once when two tabs send at once', async () => {
    const t = setup();
    const tabs = await Promise.allSettled([sendUsdcForBtc(t.input, t.store), sendUsdcForBtc(t.input, t.store)]);
    expect(tabs.map(tab => tab.status)).toEqual(['fulfilled', 'rejected']);
    expect(t.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'keeps the hash of a send that may have worked',
      'INTENT_CREATION_FAILED',
      { srcTxHash: USDC_TX },
      { txHash: USDC_TX },
    ],
    ['keeps the attempt when the wallet does not say', 'INTENT_CREATION_FAILED', {}, { txHash: undefined }],
    ['clears the attempt when the user refuses', 'USER_REJECTED', {}, undefined],
  ] as const)('%s', async (_label, code, context, expected) => {
    const t = setup();
    t.create.mockResolvedValueOnce({
      ok: false,
      error: new SodaxError(code, 'x', { feature: 'swap', context }),
    } as never);
    await expect(sendUsdcForBtc(t.input, t.store)).rejects.toThrow('x');
    expect(t.store.load()).toEqual(expected);
  });
});

describe('finishSwap', () => {
  it('settles the deposit, then asks for the fill with the hub transaction', async () => {
    const { sodax } = setup();
    const settle = vi
      .spyOn(sodax.spoke, 'settle')
      .mockResolvedValue({ ok: true, value: { srcChainTxHash: USDC_TX, dstChainTxHash: HUB_TX } } as never);
    const post = vi.spyOn(sodax.swaps, 'postExecution').mockResolvedValue({ ok: true, value: {} } as never);
    await finishSwap(sodax, ChainKeys.BASE_MAINNET, USDC_TX);
    expect(settle).toHaveBeenCalledWith(expect.objectContaining({ tx: USDC_TX, direction: 'inbound' }));
    expect(post).toHaveBeenCalledWith({ intent_tx_hash: HUB_TX });
  });
});
