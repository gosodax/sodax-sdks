import { readFileSync } from 'node:fs';
import { ChainKeys, type IBitcoinWalletProvider, Sodax, SodaxError } from '@sodax/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ActionStore, finishSupply, sendSupply } from './supply-btc.js';
import { chains, features } from '@sodax/sdk/all';

const BTC_TX = '11'.repeat(32);
const HUB_TX = `0x${'22'.repeat(32)}`;
const ADDRESS = 'bc1q0xcqpzrky6eff2g52qdye53xkk9jxkvrh6yhyw';

const walletProvider = {
  chainType: 'BITCOIN',
  getWalletAddress: async () => ADDRESS,
  getPublicKey: async () => '',
  signTransaction: async () => '',
  signEcdsaMessage: async () => '',
  signBip322Message: async () => '',
  sendBitcoin: async () => '',
} satisfies IBitcoinWalletProvider;

function setup(saved?: { id?: string }) {
  const sodax = new Sodax({ chains, features });
  let entry = saved;
  const store: ActionStore = {
    load: () => entry,
    save: action => {
      entry = action;
    },
    clear: () => {
      entry = undefined;
    },
  };
  const create = vi.spyOn(sodax.moneyMarket, 'createSupplyIntent');
  const settle = vi.spyOn(sodax.spoke, 'settle');
  return { sodax, store, create, settle };
}
const failure = (context: { srcTxHash?: string }) => ({
  ok: false as const,
  error: new SodaxError('INTENT_CREATION_FAILED', 'failed', { feature: 'moneyMarket', context }),
});

afterEach(() => vi.restoreAllMocks());

describe('supply BTC', () => {
  it('marks the start, saves the ID, then settles it', async () => {
    const { sodax, store, create, settle } = setup();
    create.mockImplementation(async () => {
      expect(store.load()).toEqual({});
      return { ok: true, value: { tx: BTC_TX, relayData: { address: '0x01', payload: '0x02' } } } as never;
    });
    await sendSupply(sodax, walletProvider, 100_000n, store);
    expect(create.mock.calls[0]?.[0].params).toMatchObject({
      srcChainKey: ChainKeys.BITCOIN_MPC_MAINNET,
      srcAddress: ADDRESS,
      amount: 100_000n,
      action: 'supply',
    });
    expect(store.load()).toEqual({ id: BTC_TX });

    settle.mockResolvedValue({ ok: true, value: { srcChainTxHash: BTC_TX, dstChainTxHash: HUB_TX } });
    await finishSupply(sodax, store);
    expect(settle.mock.calls[0]?.[0]).toMatchObject({ tx: BTC_TX, direction: 'inbound' });
    expect(store.load()).toBeUndefined();
  });

  it('keeps the ID of an error that carries one, and refuses a second supply', async () => {
    const { sodax, store, create } = setup();
    create.mockResolvedValue(failure({ srcTxHash: BTC_TX }));
    await expect(sendSupply(sodax, walletProvider, 100_000n, store)).rejects.toThrow('failed');
    expect(store.load()).toEqual({ id: BTC_TX });
    await expect(sendSupply(sodax, walletProvider, 100_000n, store)).rejects.toThrow('Finish the saved supply');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('pays once when two tabs send at once', async () => {
    const { sodax, store, create } = setup();
    create.mockResolvedValue({
      ok: true,
      value: { tx: BTC_TX, relayData: { address: '0x01', payload: '0x02' } },
    } as never);
    const send = () => sendSupply(sodax, walletProvider, 100_000n, store);
    const tabs = await Promise.allSettled([send(), send()]);
    expect(tabs.map(tab => tab.status)).toEqual(['fulfilled', 'rejected']);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('starts clean after an error without an ID', async () => {
    const { sodax, store, create } = setup();
    create.mockResolvedValue(failure({}));
    await expect(sendSupply(sodax, walletProvider, 100_000n, store)).rejects.toThrow('failed');
    expect(store.load()).toBeUndefined();
  });

  it('keeps the ID when settling fails, so it can be repeated', async () => {
    const { sodax, store, settle } = setup({ id: BTC_TX });
    settle.mockResolvedValue({ ok: false, error: { phase: 'relay', cause: new Error('timeout') } });
    await expect(finishSupply(sodax, store)).rejects.toThrow('timeout');
    expect(store.load()).toEqual({ id: BTC_TX });
  });

  it('does not settle when the app closed while signing', async () => {
    const { sodax, store, settle } = setup({});
    await expect(finishSupply(sodax, store)).rejects.toThrow('Interrupted while signing');
    expect(settle).not.toHaveBeenCalled();
  });

  // The guide is a package doc, which `docs:sync-examples` does not fill, so compare it here.
  it('is the code the guide shows', () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
    const example = read('./supply-btc.ts').replace(/^\/\/ #(end)?region.*\n/gm, '');
    expect(read('../../../../packages/sdk/docs/BITCOIN_INTEGRATION.md')).toContain(example.trim());
  });
});
