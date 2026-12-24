import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { isSodaxError } from '@sodax/sdk';
import { useSodaxContext } from '../shared/useSodaxContext.js';
import type { CreateIntentParams, CreateLimitOrderParams } from '@sodax/sdk';
import type { GetWalletProviderType, SpokeChainKey } from '@sodax/sdk';
import type { ReadHookParams } from '../shared/types.js';

export type UseSwapAllowanceParams<K extends SpokeChainKey> = ReadHookParams<
  boolean,
  {
    payload: CreateIntentParams | CreateLimitOrderParams | undefined;
    srcChainKey: K | undefined;
    walletProvider: GetWalletProviderType<K> | undefined;
  }
>;

export function useSwapAllowance<K extends SpokeChainKey>({
  params,
  queryOptions,
}: UseSwapAllowanceParams<K> = {}): UseQueryResult<boolean, Error> {
  const { sodax } = useSodaxContext();
  const payload = params?.payload;
  // Limit orders carry no refund address.
  const refundAddress = payload && 'refundAddress' in payload ? payload.refundAddress : undefined;
  const srcChainKey = params?.srcChainKey;
  const walletProvider = params?.walletProvider;

  return useQuery<boolean, Error>({
    // Key on the scoping tuple only: raw payload objects hold bigints and churn every render.
    queryKey: [
      'swap',
      'allowance',
      payload?.srcChainKey,
      payload?.srcAddress,
      payload?.inputToken,
      payload?.inputAmount?.toString(),
      // The check also covers whether the refund and payout recipients can receive.
      refundAddress,
      payload?.dstChainKey,
      payload?.dstAddress,
      payload?.outputToken,
      payload?.minOutputAmount?.toString(),
    ],
    queryFn: async () => {
      if (!srcChainKey || !walletProvider || !payload) {
        return false;
      }
      const allowance = await sodax.swaps.isAllowanceValid({
        params: payload as CreateIntentParams,
        raw: false,
        walletProvider,
      });
      if (allowance.ok) return allowance.value;
      // Polling cannot fix invalid params (such as a malformed refundAddress): surface the error instead of `false`.
      if (isSodaxError(allowance.error) && allowance.error.code === 'VALIDATION_FAILED') throw allowance.error;
      return false;
    },
    enabled: !!srcChainKey && !!walletProvider && !!payload,
    // Polls until ready or refused: an approval only flips it to true, and each tick also reads the recipients' chains.
    refetchInterval: query => (query.state.data === true || query.state.status === 'error' ? false : 2000),
    ...queryOptions,
  });
}
