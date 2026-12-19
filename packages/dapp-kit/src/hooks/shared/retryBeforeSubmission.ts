import { ATOMIC_BATCH_UNCONFIRMED, isIndeterminateOutcomeError, isSodaxError } from '@sodax/sdk';
import type { UseMutationOptions } from '@tanstack/react-query';

/** A mutation may have moved funds. Only retry errors without an existing operation to resume. */
export function retryBeforeSubmission<TError>(retry: UseMutationOptions<unknown, TError>['retry']) {
  return (failureCount: number, error: TError): boolean => {
    if (hasIndeterminateOutcome(error)) return false;
    if (isSodaxError(error)) {
      const { srcTxHash, hubTxHash, dstTxHash, trackingId, recovery, batchId, reason } = error.context ?? {};
      if (
        srcTxHash ||
        hubTxHash ||
        dstTxHash ||
        trackingId ||
        recovery ||
        batchId ||
        reason === ATOMIC_BATCH_UNCONFIRMED
      ) {
        return false;
      }
    }
    if (typeof retry === 'function') return retry(failureCount, error);
    if (typeof retry === 'number') return failureCount < retry;
    return retry === true;
  };
}

// The SDK wraps an unknown send outcome in a SodaxError's `cause`, often with no hash (sponsored sends).
// No depth cap: a missed unknown outcome would be resent. The visited set stops cause loops.
function hasIndeterminateOutcome(error: unknown): boolean {
  const seen = new Set<object>();
  let current = error;
  while (true) {
    if (isIndeterminateOutcomeError(current)) return true;
    if (current == null || typeof current !== 'object' || seen.has(current)) return false;
    seen.add(current);
    if (!('cause' in current)) return false;
    current = current.cause;
  }
}
