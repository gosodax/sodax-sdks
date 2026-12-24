import { beforeEach, describe, expect, it, vi } from 'vitest';

// The captured options bag is opaque, like the real wrapper's.
let captured: any;

const read = vi.fn(async (_query: unknown, _config: unknown) => ({ ok: true, value: {} }));
vi.mock('../shared/useSodaxContext.js', () => ({
  useSodaxContext: () => ({
    sodax: { api: { swaps: { getSubmitTxStatus: read }, leverageYield: { getSubmitTxStatus: read } } },
  }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: any) => {
    captured = options;
    return {};
  },
}));

const { useSwapsApiSubmitTxStatus } = await import('./useSwapsApiSubmitTxStatus.js');
const { useLeverageYieldApiSubmitTxStatus } = await import('../leverageYieldApi/useLeverageYieldApiSubmitTxStatus.js');

describe.each([
  { name: 'useSwapsApiSubmitTxStatus', hook: useSwapsApiSubmitTxStatus, scope: 'swapsApi' },
  { name: 'useLeverageYieldApiSubmitTxStatus', hook: useLeverageYieldApiSubmitTxStatus, scope: 'leverageYieldApi' },
])('$name', ({ hook, scope }) => {
  const tx = { txHash: '0xabc', srcChainKey: 'sonic' };

  beforeEach(() => read.mockClear());

  it('keys and reads by intentHash, which tells two swaps of one source tx apart', async () => {
    hook({ params: { ...tx, intentHash: '0x1' } });

    expect(captured.queryKey).toEqual([scope, 'submitTx', 'status', '0xabc', 'sonic', '0x1']);
    await captured.queryFn();
    expect(read).toHaveBeenCalledWith({ ...tx, intentHash: '0x1' }, undefined);
  });

  it('keeps the key it had when there is no intentHash', () => {
    hook({ params: tx });
    expect(captured.queryKey).toEqual([scope, 'submitTx', 'status', '0xabc', 'sonic']);
  });
});
