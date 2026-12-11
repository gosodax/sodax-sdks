import { ChainKeys, type CreateIntentParams } from '@sodax/sdk';
import { describe, expect, it, vi } from 'vitest';

type CapturedQuery = {
  queryKey: unknown[];
  refetchInterval: (query: { state: { data: boolean | undefined } }) => number | false;
};
let captured: CapturedQuery;

vi.mock('../shared/useSodaxContext.js', () => ({
  useSodaxContext: () => ({ sodax: { swaps: { isAllowanceValid: vi.fn() } } }),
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
  });
});
