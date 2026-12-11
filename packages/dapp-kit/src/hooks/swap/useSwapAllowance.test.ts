import { ChainKeys, SodaxError, type CreateIntentParams } from '@sodax/sdk';
import { describe, expect, it, vi } from 'vitest';

type CapturedQuery = {
  queryKey: unknown[];
  queryFn: () => Promise<boolean>;
  refetchInterval: (query: {
    state: { data: boolean | undefined; status?: 'pending' | 'success' | 'error' };
  }) => number | false;
};
let captured: CapturedQuery;
const isAllowanceValid = vi.hoisted(() => vi.fn());

vi.mock('../shared/useSodaxContext.js', () => ({
  useSodaxContext: () => ({ sodax: { swaps: { isAllowanceValid } } }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: CapturedQuery) => {
    captured = options;
    return {};
  },
}));

const { useSwapAllowance } = await import('./useSwapAllowance.js');

const PAYLOAD = {
  srcChainKey: ChainKeys.BSC_MAINNET,
  srcAddress: '0x1111111111111111111111111111111111111111',
  inputToken: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
  inputAmount: 1_000_000n,
  dstChainKey: ChainKeys.STELLAR_MAINNET,
  dstAddress: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  outputToken: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
  minOutputAmount: 900_000n,
} as CreateIntentParams; // Only the fields the key and the check read.

describe('useSwapAllowance', () => {
  it('keys on the destination too, since the check covers the payout recipient', () => {
    useSwapAllowance({
      params: { payload: PAYLOAD, srcChainKey: ChainKeys.BSC_MAINNET, walletProvider: { chainType: 'EVM' } as never },
    });

    expect(captured.queryKey).toEqual([
      'swap',
      'allowance',
      PAYLOAD.srcChainKey,
      PAYLOAD.srcAddress,
      PAYLOAD.inputToken,
      '1000000',
      undefined,
      PAYLOAD.dstChainKey,
      PAYLOAD.dstAddress,
      PAYLOAD.outputToken,
      '900000',
    ]);
  });

  it('keys on the refund address, since the check covers the refund recipient', () => {
    const keyFor = (payload: CreateIntentParams) => {
      useSwapAllowance({
        params: { payload, srcChainKey: ChainKeys.BSC_MAINNET, walletProvider: { chainType: 'EVM' } as never },
      });
      return captured.queryKey;
    };
    const plain = keyFor(PAYLOAD);
    const withRefund = keyFor({ ...PAYLOAD, refundAddress: '0x2222222222222222222222222222222222222222' });

    expect(withRefund).not.toEqual(plain);
    expect(withRefund).toContain('0x2222222222222222222222222222222222222222');
  });

  it('polls every 2 s until the swap is ready, then stops', () => {
    useSwapAllowance({ params: { payload: PAYLOAD, srcChainKey: undefined, walletProvider: undefined } });

    expect(captured.refetchInterval({ state: { data: undefined } })).toBe(2000);
    expect(captured.refetchInterval({ state: { data: false } })).toBe(2000);
    expect(captured.refetchInterval({ state: { data: true } })).toBe(false);
    expect(captured.refetchInterval({ state: { data: false, status: 'error' } })).toBe(false);
  });

  it('throws a validation error, such as an invalid refund address, instead of reading it as not ready', async () => {
    useSwapAllowance({
      params: { payload: PAYLOAD, srcChainKey: ChainKeys.BSC_MAINNET, walletProvider: { chainType: 'EVM' } as never },
    });
    const invalid = new SodaxError('VALIDATION_FAILED', 'Invalid refundAddress', {
      feature: 'swap',
      context: { field: 'refundAddress' },
    });
    isAllowanceValid.mockResolvedValueOnce({ ok: false, error: invalid });
    await expect(captured.queryFn()).rejects.toBe(invalid);

    // A failed read may clear up, so it still reads as not ready and keeps polling.
    isAllowanceValid.mockResolvedValueOnce({ ok: false, error: new Error('rpc timeout') });
    await expect(captured.queryFn()).resolves.toBe(false);
  });
});
