import { ChainKeys, spokeChainConfig, type XToken } from '@sodax/types';
import { Address, beginCell } from '@sodax/ton-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { construct, account } = vi.hoisted(() => ({
  construct: vi.fn(),
  account: { address: `0:${'ab'.repeat(32)}`, publicKey: 'cd'.repeat(32) },
}));
vi.mock('@tonconnect/ui', () => ({
  TonConnectUI: class {
    account = account;
    constructor(options: unknown) {
      construct(options);
    }
  },
}));

afterEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
  vi.doUnmock('@sodax/ton-sdk');
  construct.mockReset();
});

describe('TonXService lazy initialization', () => {
  it('constructs once for concurrent callers and returns the same instance', async () => {
    const { TonXService } = await import('./TonXService.js');
    const service = TonXService.getInstance({ manifestUrl: 'https://example.com/tonconnect-manifest.json' });
    await import('@tonconnect/ui');
    const [a, b] = await Promise.all([service.tonConnect(), service.tonConnect()]);
    expect(construct).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it('allows a failed initialization to be retried', async () => {
    const { TonXService } = await import('./TonXService.js');
    const service = TonXService.getInstance({ manifestUrl: 'https://example.com/tonconnect-manifest.json' });
    construct.mockImplementationOnce(() => {
      throw new Error('init failed');
    });
    await expect(service.tonConnect()).rejects.toThrow('init failed');
    await expect(service.tonConnect()).resolves.toBeDefined();
    expect(construct).toHaveBeenCalledTimes(2);
  });
});

describe('TonXService.getBalance', () => {
  const { USDT: jetton, TON: native } = spokeChainConfig[ChainKeys.TON_MAINNET].supportedTokens;
  const jettonWallet = Address.parseRaw(`0:${'12'.repeat(32)}`);
  const owner = Address.parseRaw(account.address);

  /** Answers toncenter calls by method name and records their params. */
  function stubToncenter(answer: (method: string) => unknown) {
    const calls: { method: string; params: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const { method, params } = JSON.parse(init.body);
      calls.push({ method, params });
      return { json: async () => ({ ok: true, result: answer(params.method ?? method) }) };
    });
    return calls;
  }

  async function balance(token: XToken): Promise<bigint> {
    const { TonXService } = await import('./TonXService.js');
    const service = TonXService.getInstance({ manifestUrl: 'https://example.com/tonconnect-manifest.json' });
    await service.tonConnect();
    return service.getBalance(`0x${account.publicKey}`, token);
  }

  it('reads TON at the friendly address of the connected account', async () => {
    const calls = stubToncenter(() => '42');
    expect(await balance(native)).toBe(42n);
    expect(calls).toEqual([{ method: 'getAddressBalance', params: { address: owner.toString() } }]);
  });

  it("reads a jetton from the owner's jetton wallet", async () => {
    const boc = (address: Address) => beginCell().storeAddress(address).endCell().toBoc().toString('base64');
    const calls = stubToncenter(method =>
      method === 'get_wallet_address'
        ? { exit_code: 0, stack: [['cell', { bytes: boc(jettonWallet) }]] }
        : { exit_code: 0, stack: [['num', '0x2a']] },
    );
    expect(await balance(jetton)).toBe(42n);
    expect(calls[0]?.params.stack).toEqual([['tvm.Slice', boc(owner)]]);
    expect(calls[1]?.params.address).toBe(jettonWallet.toString());
  });

  it('rejects instead of reporting a zero balance when the TON code fails to load', async () => {
    vi.doMock('@sodax/ton-sdk', () => {
      throw new Error('chunk failed');
    });
    stubToncenter(() => '42');
    await expect(balance(native)).rejects.toThrow();
  });
});
