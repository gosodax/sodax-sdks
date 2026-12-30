import type { DetailedStatusError, DetailedSwapStatus, Result, SpokeChainKey } from '@sodax/sdk';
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

export type UseDetailedStatusResult = Result<DetailedSwapStatus, DetailedStatusError> | undefined;

export type UseDetailedStatusParams = ReadHookParams<
  UseDetailedStatusResult,
  { srcChainKey: SpokeChainKey | undefined; srcTxHash: string | undefined }
>;

/**
 * Status by source tx `(srcChainKey, srcTxHash)`, routed to whichever source can answer; `data.value` is discriminated on `source`.
 * Polls every 3s until terminal, API-key rejection, or 40 consecutive ambiguous reads (solver NOT_FOUND / no relay packet); outages keep polling.
 * A deposit the MPC relay has not minted yet gets 120 reads at its chain's `pollingConfig` interval if longer, 30s on Bitcoin.
 */
export const useDetailedStatus = ({
  params,
  queryOptions,
}: UseDetailedStatusParams = {}): UseQueryResult<UseDetailedStatusResult> => {
  const { sodax } = useSodaxContext();
  const srcChainKey = params?.srcChainKey;
  const srcTxHash = params?.srcTxHash;
  // Composite identity: a new swap must start its own NOT_FOUND budget.
  const pollKey = srcChainKey && srcTxHash ? `${srcChainKey}:${srcTxHash}` : undefined;
  const notFoundStreakRef = useRef({ ...INITIAL_NOT_FOUND_STREAK });

  return useQuery({
    queryKey: ['swap', 'detailedStatus', srcChainKey, srcTxHash],
    queryFn: async () => {
      if (!srcChainKey || !srcTxHash) return undefined;
      return sodax.swaps.getDetailedStatus({ srcChainKey, srcTxHash });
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
