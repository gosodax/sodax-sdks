import { ChainKeys, type Sodax, type SpokeChainKey, type StellarDestinationReadiness } from '@sodax/sdk';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ReadHookParams } from './types.js';
import { useSodaxContext } from './useSodaxContext.js';

export type UseStellarDestinationCheckParams = ReadHookParams<
  StellarDestinationReadiness,
  {
    chainId: SpokeChainKey | undefined;
    token: string | undefined;
    address: string | undefined;
    /** The most that can arrive, in the token's decimals, which the trustline needs room for. */
    amount: bigint | undefined;
  }
>;

type StellarDestinationReader = { spoke: { stellar: Pick<Sodax['spoke']['stellar'], 'checkDestination'> } };

export function getStellarDestinationCheckQueryOptions({
  sodax,
  chainId,
  token,
  address,
  amount,
}: {
  sodax: StellarDestinationReader;
  chainId: SpokeChainKey | undefined;
  token: string | undefined;
  address: string | undefined;
  amount: bigint | undefined;
}) {
  return {
    queryKey: ['shared', 'stellarDestinationCheck', chainId, token, address, amount?.toString()] as const,
    queryFn: async (): Promise<StellarDestinationReadiness> => {
      if (!address || !token || amount === undefined) throw new Error('address, token and amount are required');
      return sodax.spoke.stellar.checkDestination({ address, token, amount });
    },
    enabled: chainId === ChainKeys.STELLAR_MAINNET && !!address && !!token && amount !== undefined,
  };
}

/** Whether a Stellar address can receive `amount` of `token`, and if not, why: the check the SDK runs before signing. */
export function useStellarDestinationCheck({
  params,
  queryOptions,
}: UseStellarDestinationCheckParams = {}): UseQueryResult<StellarDestinationReadiness, Error> {
  const { sodax } = useSodaxContext();
  return useQuery<StellarDestinationReadiness, Error>({
    ...getStellarDestinationCheckQueryOptions({
      sodax,
      chainId: params?.chainId,
      token: params?.token,
      address: params?.address,
      amount: params?.amount,
    }),
    ...queryOptions,
  });
}
