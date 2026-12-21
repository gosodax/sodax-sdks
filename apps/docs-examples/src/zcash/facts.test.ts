import {
  ChainKeys,
  getIntentRelayChainId,
  getMpcPayoutMinimum,
  type Intent,
  isMpcRelayChainKeyType,
  Sodax,
  spokeChainConfig,
  type XToken,
  zcashSupportedTokens,
} from '@sodax/sdk';
import { type ZcashWalletLike, ZcashWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The Zcash guide states these in prose; a change here means the pages need one too.
const testKey = '11'.repeat(32);

describe('Zcash guide facts', () => {
  afterEach(() => vi.restoreAllMocks());

  it('settles Zcash through the MPC relay', () => {
    expect(isMpcRelayChainKeyType(ChainKeys.ZCASH_MAINNET)).toBe(true);
  });

  it('ships no Zcash RPC by default', () => {
    expect(spokeChainConfig[ChainKeys.ZCASH_MAINNET].rpcUrl).toBe('');
  });

  it('refuses a deposit without a Zcash RPC before any request is made', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const sodax = new Sodax();
    const walletProvider = new ZcashWalletProvider({ privateKey: testKey });
    const srcAddress = await walletProvider.getWalletAddress();

    await expect(
      sodax.spoke.zcash.deposit({
        srcChainKey: ChainKeys.ZCASH_MAINNET,
        srcAddress,
        to: '0x0000000000000000000000000000000000000001',
        token: zcashSupportedTokens.ZEC.address,
        amount: 1_000_000n,
        data: '0x',
        walletProvider,
      }),
    ).rejects.toThrow('no Zcash RPC configured');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses a deposit when the wallet's active account is not srcAddress, before any ZEC moves", async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const sodax = new Sodax({ chains: { [ChainKeys.ZCASH_MAINNET]: { rpcUrl: 'https://zcash.test.invalid' } } });
    const sendTransfer = vi.fn(async () => 'ab'.repeat(32));
    const walletProvider = new ZcashWalletProvider({
      wallet: {
        getAddress: async () => 't1ActiveAccount',
        sendTransfer,
        signMessage: async () => `0x${'00'.repeat(65)}`,
      },
    });

    await expect(
      sodax.spoke.zcash.deposit({
        srcChainKey: ChainKeys.ZCASH_MAINNET,
        srcAddress: 't1AnotherAccount',
        to: '0x0000000000000000000000000000000000000001',
        token: zcashSupportedTokens.ZEC.address,
        amount: 1_000_000n,
        data: '0x',
        walletProvider,
      }),
    ).rejects.toThrow('wallet account does not match the source address');
    expect(sendTransfer).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('has a payout minimum for ZEC paid out on Zcash', () => {
    const minimum = getMpcPayoutMinimum(zcashSupportedTokens.ZEC);
    expect(minimum).toBeDefined();
    expect(minimum).toBeGreaterThan(0n);
  });

  it('derives a t1 address and signs SDK-built transactions in private-key mode', async () => {
    const walletProvider = new ZcashWalletProvider({ privateKey: testKey });
    expect(await walletProvider.getWalletAddress()).toMatch(/^t1/);
    expect(walletProvider.signTransaction).toBeDefined();
    expect(walletProvider.sendTransfer).toBeUndefined();
  });

  it('lets a browser wallet send the payment itself in wallet mode', async () => {
    const wallet: ZcashWalletLike = {
      getAddress: async () => 't1TestAddress',
      sendTransfer: async () => 'ab'.repeat(32),
      signMessage: async () => `0x${'00'.repeat(65)}`,
    };
    const walletProvider = new ZcashWalletProvider({ wallet });
    expect(await walletProvider.getWalletAddress()).toBe('t1TestAddress');
    expect(walletProvider.sendTransfer).toBeDefined();
    expect(walletProvider.signTransaction).toBeUndefined();
  });
});

describe('Zcash swap refusals', () => {
  // Every claim below is decided before anything reaches the network.
  const sodax = new Sodax();
  const bySymbol = (tokens: readonly XToken[], symbol: string): XToken => {
    const token = tokens.find(t => t.symbol === symbol);
    if (!token) throw new Error(`${symbol} missing`);
    return token;
  };
  const zec = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.ZCASH_MAINNET), 'ZEC');
  const usdcBase = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BASE_MAINNET), 'USDC');
  const evmUser = '0x1468d3529032106291433B7e9e3026dF1Ff78F31';
  const zcashUser = new ZcashWalletProvider({ privateKey: testKey }).getWalletAddress();

  const swapParams = async () =>
    ({
      inputToken: zec.address,
      outputToken: usdcBase.address,
      inputAmount: 10n ** BigInt(zec.decimals), // 1 ZEC, well above the refund minimum
      minOutputAmount: 1_000_000n,
      deadline: 1_900_000_000n,
      allowPartialFill: false,
      srcChainKey: ChainKeys.ZCASH_MAINNET,
      dstChainKey: ChainKeys.BASE_MAINNET,
      srcAddress: await zcashUser,
      dstAddress: evmUser,
      solver: '0x0000000000000000000000000000000000000000',
      data: '0x',
    }) as const;

  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in tests'));
  });
  afterEach(() => vi.restoreAllMocks());

  it('needs no approval to swap from Zcash', async () => {
    const allowance = await sodax.swaps.isAllowanceValid({ params: await swapParams(), raw: true });
    expect(allowance).toEqual({ ok: true, value: true });
  });

  it('refuses allowPartialFill on a swap from Zcash', async () => {
    const created = await sodax.swaps.createIntent({
      params: { ...(await swapParams()), allowPartialFill: true },
      raw: true,
    });
    expect(created.ok).toBe(false);
    if (!created.ok) {
      expect(created.error.code).toBe('VALIDATION_FAILED');
      expect(created.error.context?.field).toBe('allowPartialFill');
    }
  });

  it('refuses a swap from Zcash without a deadline', async () => {
    const created = await sodax.swaps.createIntent({ params: { ...(await swapParams()), deadline: 0n }, raw: true });
    expect(created.ok).toBe(false);
    if (!created.ok) {
      expect(created.error.code).toBe('VALIDATION_FAILED');
      expect(created.error.context?.field).toBe('deadline');
    }
  });

  it('cannot cancel an intent from Zcash', async () => {
    const srcAddress = await zcashUser;
    const intent: Intent = {
      intentId: 1n,
      creator: evmUser,
      // The cancel is refused on the source chain alone, so the token fields are placeholders.
      inputToken: '0x0000000000000000000000000000000000000000',
      outputToken: '0x0000000000000000000000000000000000000000',
      inputAmount: 10n ** 8n,
      minOutputAmount: 1_000_000n,
      deadline: 1_900_000_000n,
      allowPartialFill: false,
      srcChain: getIntentRelayChainId(ChainKeys.ZCASH_MAINNET),
      dstChain: getIntentRelayChainId(ChainKeys.BASE_MAINNET),
      srcAddress: evmUser,
      dstAddress: evmUser,
      solver: '0x0000000000000000000000000000000000000000',
      data: '0x',
    };
    const cancelled = await sodax.swaps.createCancelIntent({
      params: { srcChainKey: ChainKeys.ZCASH_MAINNET, intent, srcAddress },
      raw: true,
    });
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(String(cancelled.error)).toMatch(/MPC-relay source chain/);
  });

  it('refuses a limit order from Zcash', async () => {
    const { deadline: _deadline, ...limitParams } = await swapParams();
    const created = await sodax.swaps.createLimitOrderIntent({ params: limitParams, raw: true });
    expect(created.ok).toBe(false);
    if (!created.ok) expect(String(created.error)).toMatch(/needs a deadline/);
  });
});
