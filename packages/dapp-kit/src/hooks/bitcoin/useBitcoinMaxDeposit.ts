import { canPayFrom, isBitcoinMpcChainKey, type SpokeChainKey } from '@sodax/sdk';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ReadHookParams } from '../shared/types.js';
import { useSodaxContext } from '../shared/useSodaxContext.js';

export type UseBitcoinMaxDepositParams = ReadHookParams<
  bigint,
  { chainKey: SpokeChainKey | undefined; address: string | undefined }
>;

/**
 * The most BTC (sats) one payment can send after its miner fee, which `useBalances` leaves in. Reads only for
 * `ChainKeys.BITCOIN_MPC_MAINNET` and an address that can pay; `data` stays `undefined` for anything else.
 */
export function useBitcoinMaxDeposit({
  params,
  queryOptions,
}: UseBitcoinMaxDepositParams = {}): UseQueryResult<bigint, Error> {
  const { sodax } = useSodaxContext();
  const chainKey = params?.chainKey;
  const address = params?.address;

  return useQuery<bigint, Error>({
    queryKey: ['bitcoin', 'maxDeposit', chainKey, address],
    queryFn: async () => {
      if (!address) throw new Error('address is required');
      return sodax.spoke.bitcoinMpc.getMaxDepositAmount(address);
    },
    enabled: !!chainKey && isBitcoinMpcChainKey(chainKey) && !!address && canPayFrom(chainKey, address),
    refetchInterval: 30_000,
    ...queryOptions,
  });
}
