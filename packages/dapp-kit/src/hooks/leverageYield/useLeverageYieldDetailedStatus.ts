import type {
  DetailedLeverageYieldStatus,
  LeverageYieldDetailedStatusError,
  RequestOverrideConfig,
  Result,
  SpokeChainKey,
} from '@sodax/sdk';
import { useRef } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useSodaxContext } from '../shared/useSodaxContext.js';
import type { ReadHookParams } from '../shared/types.js';
import { advanceNotFoundStreak, INITIAL_NOT_FOUND_STREAK, mpcRelayPollMs } from '../shared/notFoundStreak.js';
import {
  getSolverDetailedStatusRefetchInterval,
  isNotDelivered,
  isSolverNotFound,
  toNotFoundBudgetRead,
} from '../shared/solverStatusPolicy.js';

export type UseLeverageYieldDetailedStatusResult =
  | Result<DetailedLeverageYieldStatus, LeverageYieldDetailedStatusError>
  | undefined;

export type UseLeverageYieldDetailedStatusParams = ReadHookParams<
  UseLeverageYieldDetailedStatusResult,
  {
    srcChainKey: SpokeChainKey | undefined;
    srcTxHash: string | undefined;
    apiConfig?: RequestOverrideConfig;
  }
>;

/**
 * Vault-swap status from `(srcChainKey, srcTxHash)`, routed to whichever source can answer. Polls until terminal,
 * auth rejection, or 40 consecutive ambiguous reads (solver NOT_FOUND / relay not delivered); outages keep polling.
 * A deposit the MPC relay has not minted yet gets 120 reads at its chain's `pollingConfig` interval if longer, 30s on Bitcoin.
 */
export const useLeverageYieldDetailedStatus = ({
  params,
  queryOptions,
}: UseLeverageYieldDetailedStatusParams = {}): UseQueryResult<UseLeverageYieldDetailedStatusResult> => {
  const { sodax } = useSodaxContext();
  const srcChainKey = params?.srcChainKey;
  const srcTxHash = params?.srcTxHash;
  const apiConfig = params?.apiConfig;
  // Composite identity: a new vault swap must start its own NOT_FOUND budget.
  const pollKey = srcChainKey && srcTxHash ? `${srcChainKey}:${srcTxHash}` : undefined;
  const notFoundStreakRef = useRef({ ...INITIAL_NOT_FOUND_STREAK });

  return useQuery({
    queryKey: ['leverageYield', 'detailedStatus', srcChainKey, srcTxHash],
    queryFn: async () => {
      if (!srcChainKey || !srcTxHash) return undefined;
      return sodax.leverageYield.getDetailedStatus({ srcChainKey, srcTxHash }, apiConfig);
    },
    enabled: !!srcChainKey && !!srcTxHash,
    refetchInterval: query => {
      const { data } = query.state;
      // Waiting for the MPC relay to mint has its own budget; the solver starts a fresh one.
      const mintPollMs = isNotDelivered(data) ? mpcRelayPollMs(sodax.config, srcChainKey) : undefined;
      notFoundStreakRef.current = advanceNotFoundStreak(
        notFoundStreakRef.current,
        mintPollMs ? `${pollKey}:mpcRelay` : pollKey,
        isSolverNotFound(toNotFoundBudgetRead(data)),
        query.state.dataUpdateCount,
      );
      return getSolverDetailedStatusRefetchInterval(data, notFoundStreakRef.current.consecutiveNotFound, mintPollMs);
    },
    ...queryOptions,
  });
};
