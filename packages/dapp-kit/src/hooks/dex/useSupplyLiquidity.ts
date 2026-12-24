import type {
  ClIncreaseLiquidityParams,
  ClSupplyParams,
  GetWalletProviderType,
  SpokeChainKey,
  TxHashPair,
} from '@sodax/sdk';
import { useQueryClient } from '@tanstack/react-query';
import { useSodaxContext } from '../shared/useSodaxContext.js';
import { invalidateBalances } from '../shared/invalidateBalances.js';
import type { UseCreateSupplyLiquidityParamsResult } from './useCreateSupplyLiquidityParams.js';
import type { MutationHookParams } from '../shared/types.js';
import { useSafeMutation, type SafeUseMutationResult } from '../shared/useSafeMutation.js';
import { unwrapResult } from '../shared/unwrapResult.js';

export type UseSupplyLiquidityVars<K extends SpokeChainKey = SpokeChainKey> = {
  params: UseCreateSupplyLiquidityParamsResult & { srcChainKey: K; srcAddress: string };
  walletProvider: GetWalletProviderType<K>;
  /** Optional relay timeout in ms (default 60_000) */
  timeout?: number;
};

/** Calls `increaseLiquidity` when vars carry a valid `tokenId`, else mints via `supplyLiquidity`. Throws on SDK failure. */
export function useSupplyLiquidity<K extends SpokeChainKey = SpokeChainKey>({
  mutationOptions,
}: MutationHookParams<TxHashPair, UseSupplyLiquidityVars<K>> = {}): SafeUseMutationResult<
  TxHashPair,
  Error,
  UseSupplyLiquidityVars<K>
> {
  const { sodax } = useSodaxContext();
  const queryClient = useQueryClient();

  return useSafeMutation<TxHashPair, Error, UseSupplyLiquidityVars<K>>({
    mutationKey: ['dex', 'supplyLiquidity'],
    ...mutationOptions,
    mutationFn: async ({ params, walletProvider, timeout }) => {
      const sharedParams = {
        srcChainKey: params.srcChainKey,
        srcAddress: params.srcAddress as ClSupplyParams<K>['srcAddress'],
        poolKey: params.poolKey,
        tickLower: params.tickLower,
        tickUpper: params.tickUpper,
        liquidity: params.liquidity,
        amount0Max: params.amount0Max,
        amount1Max: params.amount1Max,
        sqrtPriceX96: params.sqrtPriceX96,
      } satisfies ClSupplyParams<K>;

      if (params.tokenId !== undefined && params.isValidPosition) {
        const increaseParams: ClIncreaseLiquidityParams<K> = {
          ...sharedParams,
          tokenId: typeof params.tokenId === 'bigint' ? params.tokenId : BigInt(params.tokenId),
        };
        return unwrapResult(
          await sodax.dex.clService.increaseLiquidity({ params: increaseParams, raw: false, walletProvider, timeout }),
        );
      }

      return unwrapResult(
        await sodax.dex.clService.supplyLiquidity({ params: sharedParams, raw: false, walletProvider, timeout }),
      );
    },
    onSuccess: async (data, vars, ctx) => {
      const { params } = vars;
      // Mint-new has no tokenId until the tx lands, so it falls back to invalidating all positions.
      if (params.tokenId !== undefined && params.isValidPosition) {
        // `usePositionInfo` keys by string tokenId; caller may pass bigint or string.
        const tokenIdStr = String(params.tokenId);
        void queryClient.invalidateQueries({ queryKey: ['dex', 'positionInfo', tokenIdStr, params.poolKey] });
      } else {
        void queryClient.invalidateQueries({ queryKey: ['dex', 'positionInfo'] });
      }
      void queryClient.invalidateQueries({ queryKey: ['dex', 'poolData', params.poolKey] });
      void queryClient.invalidateQueries({ queryKey: ['dex', 'poolBalances', params.srcChainKey, params.srcAddress] });
      invalidateBalances(queryClient, params.srcChainKey);
      await mutationOptions?.onSuccess?.(data, vars, ctx);
    },
  });
}
