import { ChainKeys, getIntentRelayChainId, type Intent, Sodax } from '@sodax/sdk';
import { ZcashWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The Monad and Zcash guides both state these in prose; a change here means both need one too.
const evmUser = '0x1468d3529032106291433B7e9e3026dF1Ff78F31';
const zcashUser = await new ZcashWalletProvider({ privateKey: '11'.repeat(32) }).getWalletAddress();

const sodax = new Sodax();
const tokenOn = (chainKey: Parameters<typeof sodax.swaps.getSupportedSwapTokensByChainId>[0], symbol: string) => {
  const token = sodax.swaps.getSupportedSwapTokensByChainId(chainKey).find(t => t.symbol === symbol);
  if (!token) throw new Error(`${symbol} missing on ${chainKey}`);
  return token;
};
const usdcBase = tokenOn(ChainKeys.BASE_MAINNET, 'USDC');

describe.each([
  { srcChainKey: ChainKeys.MONAD_MAINNET, symbol: 'MON', srcAddress: evmUser },
  { srcChainKey: ChainKeys.ZCASH_MAINNET, symbol: 'ZEC', srcAddress: zcashUser },
] as const)('a swap from $srcChainKey, through the MPC relay', ({ srcChainKey, symbol, srcAddress }) => {
  const token = tokenOn(srcChainKey, symbol);
  const limitParams = {
    inputToken: token.address,
    outputToken: usdcBase.address,
    inputAmount: 10n ** BigInt(token.decimals),
    minOutputAmount: 1_000_000n,
    allowPartialFill: false,
    srcChainKey,
    dstChainKey: ChainKeys.BASE_MAINNET,
    srcAddress,
    dstAddress: evmUser,
    solver: '0x0000000000000000000000000000000000000000',
    data: '0x',
  } as const;
  const swapParams = { ...limitParams, deadline: 1_900_000_000n };

  // Every claim below is decided before anything reaches the network.
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in tests'));
  });
  afterEach(() => vi.restoreAllMocks());

  it('needs no approval', async () => {
    const allowance = await sodax.swaps.isAllowanceValid({ params: swapParams, raw: true });
    expect(allowance).toEqual({ ok: true, value: true });
  });

  it.each([
    ['allowPartialFill', { allowPartialFill: true }],
    ['deadline', { deadline: 0n }],
  ])('is refused on an invalid %s', async (field, override) => {
    const created = await sodax.swaps.createIntent({ params: { ...swapParams, ...override }, raw: true });
    expect(created.ok).toBe(false);
    if (!created.ok) {
      expect(created.error.code).toBe('VALIDATION_FAILED');
      expect(created.error.context?.field).toBe(field);
    }
  });

  it('cannot be cancelled', async () => {
    const intent: Intent = {
      ...swapParams,
      intentId: 1n,
      creator: evmUser,
      // The cancel is refused on the source chain alone, so the token and address fields are placeholders.
      inputToken: '0x0000000000000000000000000000000000000000',
      outputToken: '0x0000000000000000000000000000000000000000',
      srcChain: getIntentRelayChainId(srcChainKey),
      dstChain: getIntentRelayChainId(ChainKeys.BASE_MAINNET),
      srcAddress: evmUser,
    };
    const cancelled = await sodax.swaps.createCancelIntent({ params: { srcChainKey, intent, srcAddress }, raw: true });
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(String(cancelled.error)).toMatch(/MPC-relay source chain/);
  });

  it('cannot be a limit order', async () => {
    const created = await sodax.swaps.createLimitOrderIntent({ params: limitParams, raw: true });
    expect(created.ok).toBe(false);
    if (!created.ok) expect(String(created.error)).toMatch(/needs a deadline/);
  });
});
