import { useQueryClient } from '@tanstack/react-query';
import { ChainKeys, type IBitcoinWalletProvider } from '@sodax/sdk';
import { useSodaxContext } from '../shared/useSodaxContext.js';
import { invalidateBalances } from '../shared/invalidateBalances.js';
import type { MutationHookParams } from '../shared/types.js';
import { useSafeMutation, type SafeUseMutationResult } from '../shared/useSafeMutation.js';

export type UseFundTradingWalletVars = {
  amount: bigint;
  walletProvider: IBitcoinWalletProvider;
};

export function useFundTradingWallet({
  mutationOptions,
}: MutationHookParams<string, UseFundTradingWalletVars> = {}): SafeUseMutationResult<
  string,
  Error,
  UseFundTradingWalletVars
> {
  const { sodax } = useSodaxContext();
  const queryClient = useQueryClient();

  return useSafeMutation<string, Error, UseFundTradingWalletVars>({
    mutationKey: ['bitcoin', 'fundTradingWallet'],
    ...mutationOptions,
    mutationFn: async ({ amount, walletProvider }) => {
      const walletAddress = await walletProvider.getWalletAddress();
      return sodax.spoke.bitcoin.fundTradingWallet(amount, walletAddress, walletProvider);
    },
    onSuccess: async (data, vars, ctx) => {
      void queryClient.invalidateQueries({ queryKey: ['bitcoin', 'balance'] });
      void queryClient.invalidateQueries({ queryKey: ['bitcoin', 'tradingWalletBalance'] });
      invalidateBalances(queryClient, ChainKeys.BITCOIN_MAINNET);
      await mutationOptions?.onSuccess?.(data, vars, ctx);
    },
  });
}
