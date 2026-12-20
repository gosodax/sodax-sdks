import { isIndeterminateOutcomeError } from '@sodax/sdk';

/** True when `error` or anything in its `cause` chain is an unknown send outcome, often with no hash (sponsored sends). */
export function hasIndeterminateOutcome(error: unknown): boolean {
  // No depth cap: a missed unknown outcome would be resent. The visited set stops cause loops.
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
