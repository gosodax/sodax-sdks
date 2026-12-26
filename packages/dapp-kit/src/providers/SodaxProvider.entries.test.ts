// The provider with two entries, rendered for real: the hook of the listed feature works, and a hook of a
// feature that is not listed reports the SDK's error, which names the import that lists it.

import { ChainKeys, type FeatureEntries, type IEvmWalletProvider, type PartnerFee } from '@sodax/sdk';
import { evm } from '@sodax/sdk/chains/evm';
import { swaps } from '@sodax/sdk/features/swaps';
import { QueryClient, QueryClientProvider, type UseQueryResult } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGetBridgeableTokens } from '../hooks/bridge/useGetBridgeableTokens.js';
import { usePools } from '../hooks/dex/usePools.js';
import { useLeveragePositions } from '../hooks/leverageYield/useLeveragePositions.js';
import { useMigrationAllowance } from '../hooks/migrate/useMigrationAllowance.js';
import { useReservesData } from '../hooks/mm/useReservesData.js';
import { useSupply } from '../hooks/mm/useSupply.js';
import { useGetAutoSwapPreferences } from '../hooks/partner/useGetAutoSwapPreferences.js';
import { useHubAssetBalances } from '../hooks/recovery/useHubAssetBalances.js';
import { useXrpGate } from '../hooks/shared/useXrpGate.js';
import { useSponsorConfig } from '../hooks/sponsoring/useSponsorConfig.js';
import { useStakingConfig } from '../hooks/staking/useStakingConfig.js';
import { useQuote } from '../hooks/swap/useQuote.js';
import { SodaxProvider } from './SodaxProvider.js';

const USER = '0x1111111111111111111111111111111111111111';
const TOKEN = '0x2170Ed0880ac9A755fd29B2688956BD959F933F8';
const BNUSD = '0x8d0D0d0d0D0d0D0D0D0d0d0D0D0d0D0d0D0d0D0d';

const QUOTE_PAYLOAD = {
  token_src: TOKEN,
  token_src_blockchain_id: ChainKeys.BSC_MAINNET,
  token_dst: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f',
  token_dst_blockchain_id: ChainKeys.ARBITRUM_MAINNET,
  amount: 1_000_000n,
  quote_type: 'exact_input',
} as const;

const notReached = async (): Promise<never> => {
  throw new Error('the wallet is not reached');
};
const WALLET: IEvmWalletProvider = {
  chainType: 'EVM',
  getWalletAddress: notReached,
  sendTransaction: notReached,
  waitForTransactionReceipt: notReached,
};

const notListed = (feature: string): string =>
  `sodax.${feature} was read, and "${feature}" is not in \`features\`. Add it: import { ${feature} } from '@sodax/sdk/features/${feature}' and pass it in \`features\` of new Sodax({ chains, features }).`;

/** Renders the hook once under a provider that lists the EVM chain type and the given features, and returns what it returned. */
function renderHook<T>(useHook: () => T, features: Partial<FeatureEntries>, client = new QueryClient()): T {
  const rendered: T[] = [];
  const Probe = (): null => {
    rendered.push(useHook());
    return null;
  };
  renderToString(
    createElement(SodaxProvider, {
      config: { chains: { evm }, features, logger: 'silent' },
      children: createElement(QueryClientProvider, { client }, createElement(Probe)),
    }),
  );
  const [result] = rendered;
  if (result === undefined) throw new Error('the hook did not render');
  return result;
}

/** What a query hook returns on the render after its query ran. */
async function afterItsQueryRan<T>(
  useHook: () => UseQueryResult<T>,
  features: Partial<FeatureEntries> = { swaps },
): Promise<UseQueryResult<T>> {
  // Without a browser no render subscribes to the query, so the next render must show the failure instead of retrying it.
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  await renderHook(useHook, features, client).refetch();
  return renderHook(useHook, features, client);
}

const HOOKS_OF_UNLISTED_FEATURES: ReadonlyArray<readonly [string, () => UseQueryResult<unknown>]> = [
  ['moneyMarket', () => useReservesData()],
  ['staking', () => useStakingConfig()],
  ['dex', () => usePools()],
  ['sponsoring', () => useSponsorConfig()],
  ['leverageYield', () => useLeveragePositions({ params: { owner: USER } })],
  ['recovery', () => useHubAssetBalances({ params: { chainKey: ChainKeys.BSC_MAINNET, srcAddress: USER } })],
  ['partners', () => useGetAutoSwapPreferences({ params: { queryAddress: USER } })],
  [
    'bridge',
    () =>
      useGetBridgeableTokens({ params: { from: ChainKeys.BSC_MAINNET, to: ChainKeys.ARBITRUM_MAINNET, token: TOKEN } }),
  ],
  [
    'migration',
    () =>
      useMigrationAllowance({
        params: {
          action: 'migrate',
          params: {
            srcChainKey: ChainKeys.BSC_MAINNET,
            srcAddress: USER,
            srcbnUSD: BNUSD,
            dstChainKey: ChainKeys.ARBITRUM_MAINNET,
            dstbnUSD: BNUSD,
            amount: 1n,
            dstAddress: USER,
          },
        },
      }),
  ],
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SodaxProvider with two entries', () => {
  it('runs the hook of the listed feature', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>(
      async () => new Response(JSON.stringify({ quoted_amount: '990000' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const { data, error } = await afterItsQueryRan(() => useQuote({ params: { payload: QUOTE_PAYLOAD } }));

    expect(error).toBeNull();
    expect(data).toEqual({ ok: true, value: { quoted_amount: 990_000n } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keys the quote on the fee that the swaps entry sets', () => {
    const client = new QueryClient();
    const partnerFee: PartnerFee = { address: USER, percentage: 100 };

    renderHook(() => useQuote({ params: { payload: QUOTE_PAYLOAD } }), { swaps: swaps.with({ partnerFee }) }, client);

    const [query] = client.getQueryCache().getAll();
    expect(query?.queryKey).toEqual(['swap', 'quote', expect.objectContaining({ partnerFee })]);
  });

  it('blocks a payout to a chain type that is not listed, and holds the error that names its import', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
    const useGate = () =>
      useXrpGate({
        dstChainKey: ChainKeys.XRP_MAINNET,
        token: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De',
        address: 'rJB8dmrf4JxkLKHPUfdxyPwpXMyxjkQsyG',
        amount: 1n,
        walletProvider: undefined,
      });

    const first = renderHook(useGate, { swaps }, client);
    expect(first.blocksAction).toBe(true);
    first.retry();
    await vi.waitFor(() => expect(client.isFetching()).toBe(0));
    const gate = renderHook(useGate, { swaps }, client);

    expect(gate).toMatchObject({ checkFailed: true, blocksAction: true });
    expect(gate.error?.message).toContain("from '@sodax/sdk/chains/xrp'");
  });

  it.each(HOOKS_OF_UNLISTED_FEATURES)(
    'a query hook of %s, which is not listed, holds the error that says how to list it',
    async (feature, useHook) => {
      const { error, data } = await afterItsQueryRan(useHook);

      expect(error?.message).toBe(notListed(feature));
      expect(data).toBeUndefined();
    },
  );

  it('the query hook of swaps renders when swaps is not listed, and holds the same error', async () => {
    const { error } = await afterItsQueryRan(() => useQuote({ params: { payload: QUOTE_PAYLOAD } }), {});

    expect(error?.message).toBe(notListed('swaps'));
  });

  it('a mutation hook of a feature that is not listed fails with the same error and never reaches the wallet', async () => {
    const supply = renderHook(() => useSupply(), { swaps });

    const result = await supply.mutateAsyncSafe({
      params: { srcChainKey: ChainKeys.BSC_MAINNET, srcAddress: USER, token: TOKEN, amount: 1n, action: 'supply' },
      walletProvider: WALLET,
    });

    expect(result).toEqual({ ok: false, error: new Error(notListed('moneyMarket')) });
  });
});
