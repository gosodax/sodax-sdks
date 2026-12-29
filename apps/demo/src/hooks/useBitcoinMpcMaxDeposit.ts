import { isBitcoinMpcChainKey, type SpokeChainKey, useSodaxContext } from '@sodax/dapp-kit';
import { useQuery } from '@tanstack/react-query';
import { canPayFrom } from '@/lib/bitcoinMpc';

/** The most MPC Bitcoin (sats) one payment can send after its miner fee, which `useBalances` leaves in. */
export function useBitcoinMpcMaxDeposit(chainKey: SpokeChainKey, address: string | undefined) {
  const { sodax } = useSodaxContext();
  const isBitcoinMpc = isBitcoinMpcChainKey(chainKey);
  const { data: maxDeposit } = useQuery({
    queryKey: ['demo', 'bitcoinMpc', 'maxDeposit', address],
    queryFn: () => sodax.spoke.bitcoinMpc.getMaxDepositAmount(address as string),
    enabled: isBitcoinMpc && !!address && canPayFrom(chainKey, address),
    refetchInterval: 30_000,
  });
  return { isBitcoinMpc, maxDeposit };
}
