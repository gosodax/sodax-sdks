import {
  isMpcRelayChainKey,
  type BridgeDetailedStatusError,
  type DetailedBridgeStatus,
  type RequestOverrideConfig,
  type Result,
  type SpokeChainKey,
} from '@sodax/sdk';
import { useRef } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useSodaxContext } from '../shared/useSodaxContext.js';
import type { ReadHookParams } from '../shared/types.js';
import { advanceNotFoundStreak, INITIAL_NOT_FOUND_STREAK, STATUS_POLL_MS } from '../shared/notFoundStreak.js';
import {
  getBridgeDetailedStatusRefetchInterval,
  isBridgeMpcRelayRead,
  isBridgeNotDelivered,
} from './getBridgeDetailedStatusRefetchInterval.js';

export type UseBridgeDetailedStatusResult = Result<DetailedBridgeStatus, BridgeDetailedStatusError> | undefined;

export type UseBridgeDetailedStatusParams = ReadHookParams<
  UseBridgeDetailedStatusResult,
  {
    srcChainKey: SpokeChainKey | undefined;
    srcTxHash: string | undefined;
    /** The bridge's destination; from Tron to another spoke the read waits for that leg. */
    dstChainKey?: SpokeChainKey;
    apiConfig?: RequestOverrideConfig;
  }
>;

/** The hub tx a miss is waiting on past, once its first leg has reached the hub. */
function onwardHubTxHash(data: UseBridgeDetailedStatusResult): string | undefined {
  const hubTxHash = data && !data.ok ? data.error.context?.hubTxHash : undefined;
  return typeof hubTxHash === 'string' ? hubTxHash : undefined;
}

/**
 * Status by source tx (plus `dstChainKey` from Tron), routed to whichever source can answer; `data.value` is discriminated on `source`.
 * Polls every 3s (an MPC-relay end: its chain's `pollingConfig` interval if longer, 30s on Bitcoin) until terminal, API-key
 * rejection, or 40 (MPC-relay: 120) consecutive no-packet misses; outages keep polling.
 */
export const useBridgeDetailedStatus = ({
  params,
  queryOptions,
}: UseBridgeDetailedStatusParams = {}): UseQueryResult<UseBridgeDetailedStatusResult> => {
  const { sodax } = useSodaxContext();
  const srcChainKey = params?.srcChainKey;
  const srcTxHash = params?.srcTxHash;
  const dstChainKey = params?.dstChainKey;
  const apiConfig = params?.apiConfig;
  // Composite identity: a new bridge must start its own not-delivered budget.
  const pollKey = srcChainKey && srcTxHash ? `${srcChainKey}:${srcTxHash}:${dstChainKey ?? ''}` : undefined;
  const notFoundStreakRef = useRef({ ...INITIAL_NOT_FOUND_STREAK });
  // The miss budget counts reads, so an end that settles slowly is read at its own chain's pace.
  const mpcRelayPollMs = (key: SpokeChainKey | undefined): number =>
    key && isMpcRelayChainKey(key) ? sodax.config.getChainConfig(key).pollingConfig.pollingIntervalMs : 0;
  const pollMs = Math.max(STATUS_POLL_MS, mpcRelayPollMs(srcChainKey), mpcRelayPollMs(dstChainKey));

  return useQuery({
    queryKey: ['bridge', 'detailedStatus', srcChainKey, srcTxHash, ...(dstChainKey ? [dstChainKey] : [])],
    queryFn: async () => {
      if (!srcChainKey || !srcTxHash) return undefined;
      return sodax.bridge.getDetailedStatus({ srcChainKey, srcTxHash, dstChainKey }, apiConfig);
    },
    enabled: !!srcChainKey && !!srcTxHash,
    refetchInterval: query => {
      // Reaching the hub starts a fresh budget for the next leg; MPC-relay misses keep their own streak.
      const { data } = query.state;
      const leg = [onwardHubTxHash(data), isBridgeMpcRelayRead(data) ? 'mpcRelay' : undefined].filter(Boolean);
      notFoundStreakRef.current = advanceNotFoundStreak(
        notFoundStreakRef.current,
        pollKey && [pollKey, ...leg].join(':'),
        isBridgeNotDelivered(data),
        query.state.dataUpdateCount,
      );
      const { consecutiveNotFound } = notFoundStreakRef.current;
      return getBridgeDetailedStatusRefetchInterval(data, consecutiveNotFound) && pollMs;
    },
    ...queryOptions,
  });
};
